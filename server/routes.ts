import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  clonePlain,
  commitMutation,
  deleteUserRecords,
  isInDateRange,
  probeStoreHealth,
  store,
  toPublicUser,
  type UserBudgetRecord,
  type UserRecord,
} from './store.ts';
import {
  DUMMY_PASSWORD_HASH,
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  createAccessToken,
  createAutoTrackToken,
  createRefreshToken,
  ensureUserSecurityDefaults,
  generateUserId,
  getActiveAutoTrackJtis,
  getRefreshSessions,
  getRevokedAccessJtis,
  getUsedRefreshJtis,
  hashIdentifierForRateLimit,
  hashOtpForTarget,
  hashPassword,
  hashResetOtp,
  hashTokenId,
  isValidEmail,
  normalizePhone,
  parseCookies,
  parseStrictBoolean,
  phoneEquals,
  requireAuth,
  requireAutoTrackAuth,
  setRefreshCookie,
  timingSafeEqualHex,
  validatePasswordComplexity,
  verifyAutoTrackToken,
  verifyBearerToken,
  verifyPassword,
  verifyRefreshToken,
  type AuthenticatedRequest,
  type IssuedRefreshToken,
  type UserSecurityFields,
} from './security.ts';
import { isEmailServiceConfigured, sendContactVerificationEmail, sendPasswordResetEmail } from './email.ts';
import { queryGeminiAdvisor } from './advisor.ts';
import {
  MAX_MONEY_AMOUNT,
  extractUpiOrReceipt,
  normalizeCategory,
  normalizeDateStr,
  parseBankStatement,
} from './imports.ts';
import {
  hasEmbeddedBareCode,
  hasOtpKeywordText,
  hasOtpLeak,
  maskUtrForDisplay,
  sanitizeDedupReason,
  stripEmbeddedBareCodes,
  processAndIngestNotification,
  sanitizeStoredOtpText,
  canonicalAutoTrackPackage,
  canonicalAutoTrackApp,
  AUTO_TRACK_RAW_PLACEHOLDER,
} from './notifications.ts';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function stripControlChars(value: unknown): string {
  const str = String(value ?? '');
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += str[i];
    }
  }
  return out;
}

export function istTodayYmd(nowMs = Date.now()): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istCurrentMonth(nowMs = Date.now()): string {
  return istTodayYmd(nowMs).slice(0, 7);
}

/** IST calendar month of an ISO timestamp, for analytics bucketing. */
export function istMonthOf(iso: string): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso.slice(0, 7);
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 7);
}

export function istDateOf(iso: string): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

type MonthParse =
  | { ok: true; month: string | null; range: { start: Date; end: Date } | null }
  | { ok: false };

/**
 * Parse a ?month=YYYY-MM query value against IST month boundaries.
 * Absent month means all-time; a present-but-invalid month is a 400, never
 * silently treated as all-time.
 */
function parseMonthQuery(raw: unknown): MonthParse {
  if (raw === undefined || raw === null || raw === '') return { ok: true, month: null, range: null };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (!m) return { ok: false };
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (year < 1970 || year > 2100 || mon < 1 || mon > 12) return { ok: false };
  const start = new Date(Date.UTC(year, mon - 1, 1) - IST_OFFSET_MS);
  const end = new Date(Date.UTC(mon === 12 ? year + 1 : year, mon === 12 ? 0 : mon, 1) - IST_OFFSET_MS);
  return { ok: true, month: trimmed, range: { start, end } };
}

function sendInvalidMonth(res: Response): void {
  res.status(400).json({ detail: 'Invalid month. Use YYYY-MM (e.g. 2026-12).' });
}

function previousMonthOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
}

function findUserByIdentifier(identifier: string): { user: UserRecord | null; error?: string } {
  const ident = (identifier || '').trim();
  if (!ident) {
    return { user: null, error: 'Please enter your email ID or phone number' };
  }
  if (ident.includes('@')) {
    const email = ident.toLowerCase();
    return { user: store.users.find((u) => u.email === email) || null };
  }
  const norm = normalizePhone(ident);
  if (norm.error) return { user: null, error: norm.error };
  if (!norm.value) return { user: null };
  return { user: store.users.find((u) => phoneEquals(u.phone, norm.value)) || null };
}

function safePositiveNumber(val: unknown): number | null {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 && n <= MAX_MONEY_AMOUNT ? n : null;
}

function safeNonNegativeBudget(val: unknown): { ok: true; value: number | null } | { ok: false } {
  if (val === null || val === undefined || val === '') return { ok: true, value: null };
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > MAX_MONEY_AMOUNT) return { ok: false };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

function parseTransactionDateInput(raw: unknown): { ok: true; iso: string | null } | { ok: false } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, iso: null };
  }
  const norm = normalizeDateStr(String(raw));
  if (!norm) return { ok: false };
  // normalizeDateStr enforces the future policy (at most IST tomorrow).
  if (norm === istTodayYmd()) {
    return { ok: true, iso: new Date().toISOString() };
  }
  // Noon UTC is 17:30 IST on the same calendar day, so IST month bucketing
  // of backdated entries matches the date the user picked.
  return { ok: true, iso: new Date(`${norm}T12:00:00.000Z`).toISOString() };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection, including cells that hide the
  // formula behind leading spaces/tabs (spreadsheets trim before evaluating).
  if (/^\s*[=+\-@|%]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function paginateItems<T>(
  items: T[],
  req: Request,
  defaultLimit = 200,
  maxLimit = 500,
): { slice: T[]; total: number; limit: number; offset: number; hasMore: boolean } {
  const rawLimit = Number(req.query.limit ?? defaultLimit);
  const rawOffset = Number(req.query.offset ?? 0);
  const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? Math.floor(rawLimit) : defaultLimit, maxLimit));
  const offset = Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0);
  const slice = items.slice(offset, offset + limit);
  return {
    slice,
    total: items.length,
    limit,
    offset,
    hasMore: offset + slice.length < items.length,
  };
}

function sendPaginatedList<T>(req: Request, res: Response, items: T[], defaultLimit = 200, maxLimit = 500): void {
  const page = paginateItems(items, req, defaultLimit, maxLimit);
  res.setHeader('X-Total-Count', String(page.total));
  res.setHeader('X-Limit', String(page.limit));
  res.setHeader('X-Offset', String(page.offset));
  res.setHeader('X-Has-More', String(page.hasMore));
  const wantsEnvelope = req.query.envelope === '1' || req.query.envelope === 'true';
  if (wantsEnvelope) {
    res.json({
      items: page.slice,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
      has_more: page.hasMore,
    });
    return;
  }
  res.json(page.slice);
}

interface IdempotencyEntry {
  bodyHash: string;
  status: number | null; // null while the first request is in flight
  body: unknown;
  expiresAt: number;
  settled: Promise<void>;
  settle: () => void;
}

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IDEMPOTENCY_MAX_ENTRIES = 2000;
const idempotencyCache = new Map<string, IdempotencyEntry>();

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function pruneIdempotencyCache(): void {
  const now = Date.now();
  for (const [k, v] of idempotencyCache.entries()) {
    if (v.status !== null && now > v.expiresAt) idempotencyCache.delete(k);
  }
  // Evict oldest settled entries beyond the cap (Map preserves insert order).
  if (idempotencyCache.size > IDEMPOTENCY_MAX_ENTRIES) {
    for (const [k, v] of idempotencyCache.entries()) {
      if (idempotencyCache.size <= IDEMPOTENCY_MAX_ENTRIES) break;
      if (v.status !== null) idempotencyCache.delete(k);
    }
  }
}

/**
 * Idempotency-Key handling bound to the request body:
 * - same key + same body  -> replay the first response (X-Idempotent-Replay)
 * - same key + other body -> 409 (the key was already spent on another request)
 * - same key while first request is in flight -> wait, then replay/409
 * Only 2xx responses are cached; failures release the key for a real retry.
 * Returns true when the response has been fully handled.
 */
async function handleIdempotency(
  req: AuthenticatedRequest,
  res: Response,
  routeTag: string,
): Promise<boolean> {
  const raw = req.header('Idempotency-Key') || req.header('X-Idempotency-Key') || '';
  const cleaned = raw.trim();
  if (cleaned.length < 8 || cleaned.length > 128) return false;
  const userId = req.currentUser?.user_id || 'anon';
  const scope = `${userId}:${routeTag}:${cleaned}`;
  const bodyHash = crypto.createHash('sha256').update(stableStringify(req.body ?? null)).digest('hex');

  pruneIdempotencyCache();
  let existing = idempotencyCache.get(scope);
  if (existing && existing.status !== null && Date.now() > existing.expiresAt) {
    idempotencyCache.delete(scope);
    existing = undefined;
  }
  if (existing) {
    if (existing.status === null) {
      // Wait for the in-flight twin (bounded), then re-evaluate.
      await Promise.race([
        existing.settled,
        new Promise((resolve) => setTimeout(resolve, 15_000)),
      ]);
      existing = idempotencyCache.get(scope);
    }
    if (existing && existing.status !== null) {
      if (existing.bodyHash !== bodyHash) {
        res.status(409).json({
          detail: 'Idempotency-Key was already used with a different request body.',
        });
        return true;
      }
      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(existing.status).json(clonePlain(existing.body));
      return true;
    }
    if (existing && existing.status === null) {
      res.setHeader('Retry-After', '2');
      res.status(409).json({ detail: 'A request with this Idempotency-Key is still in progress.' });
      return true;
    }
  }

  let settle!: () => void;
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const entry: IdempotencyEntry = {
    bodyHash,
    status: null,
    body: null,
    expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
    settled,
    settle,
  };
  idempotencyCache.set(scope, entry);

  const originalJson = res.json.bind(res);
  let finalized = false;
  res.json = ((body: unknown) => {
    if (!finalized) {
      finalized = true;
      if (res.statusCode >= 200 && res.statusCode < 300) {
        entry.status = res.statusCode;
        entry.body = clonePlain(body);
        entry.expiresAt = Date.now() + IDEMPOTENCY_TTL_MS;
      } else if (idempotencyCache.get(scope) === entry) {
        idempotencyCache.delete(scope);
      }
      entry.settle();
    }
    return originalJson(body);
  }) as Response['json'];
  res.on('close', () => {
    if (!finalized) {
      finalized = true;
      if (idempotencyCache.get(scope) === entry) idempotencyCache.delete(scope);
      entry.settle();
    }
  });
  return false;
}

async function ensureMinimumElapsed(startedAtMs: number, minMs = 200): Promise<void> {
  const elapsed = Date.now() - startedAtMs;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}

async function persistOrFail<T>(
  res: Response,
  mutator: () => T,
): Promise<{ ok: true; value: T } | { ok: false }> {
  const result = await commitMutation(mutator);
  if (!result.ok) {
    res.status(503).json({
      detail: 'Database persistence unavailable. Changes were rolled back; please retry.',
    });
    return { ok: false };
  }
  return result;
}

function attachClientAbort(res: Response): AbortController {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  return controller;
}

// ---------------------------------------------------------------------------
// Refresh-session families (per-device logout + reuse detection)
// ---------------------------------------------------------------------------
type ExtUser = UserRecord & UserSecurityFields;

function extUser(user: UserRecord): ExtUser {
  return user as ExtUser;
}

/** Record a freshly issued refresh token as the live session of its family. Call inside a mutation. */
function registerRefreshSession(user: UserRecord, issued: IssuedRefreshToken): void {
  const ext = extUser(user);
  ensureUserSecurityDefaults(ext);
  const nowMs = Date.now();
  ext.refresh_sessions = [
    ...getRefreshSessions(ext).filter(
      (sess) => sess.family !== issued.family && new Date(sess.absolute_expires_at).getTime() > nowMs,
    ),
    {
      jti_hash: hashTokenId(issued.jti),
      family: issued.family,
      rm: issued.rm,
      created_at: issued.created_at,
      absolute_expires_at: issued.absolute_expires_at,
    },
  ].slice(-20); // cap concurrent device families per account
  ext.refresh_used_jtis = getUsedRefreshJtis(ext)
    .filter((u) => new Date(u.expires_at).getTime() > nowMs)
    .slice(-100);
}

/** Revoke every refresh family & active Auto-Track token. Call inside a mutation. */
function revokeAllRefreshSessions(user: UserRecord): void {
  const ext = extUser(user);
  ensureUserSecurityDefaults(ext);
  ext.refresh_sessions = [];
  ext.active_autotrack_jti = null;
  ext.active_autotrack_jtis = [];
  // Keep used-jti tombstones so replaying an old token is still recognised.
}

const REFRESH_CONCURRENCY_GRACE_MS = 10_000;
const refreshGraceCache = new Map<string, { issued: IssuedRefreshToken; expiresAtMs: number }>();

function pruneRefreshGraceCache(nowMs = Date.now()): void {
  for (const [k, v] of refreshGraceCache.entries()) {
    if (nowMs >= v.expiresAtMs) refreshGraceCache.delete(k);
  }
  if (refreshGraceCache.size > 1000) {
    for (const k of refreshGraceCache.keys()) {
      if (refreshGraceCache.size <= 1000) break;
      refreshGraceCache.delete(k);
    }
  }
}

const PENDING_CONTACT_TTL_MS = 15 * 60 * 1000;

function hasActivePendingEmail(user: UserRecord, nowMs = Date.now()): boolean {
  if (!user.pending_email) return false;
  if (user.pending_email_expires_at) {
    const expMs = new Date(user.pending_email_expires_at).getTime();
    return Number.isFinite(expMs) && expMs > nowMs;
  }
  // Legacy rows without pending_email_expires_at stay active only while an unexpired OTP exists.
  const pendingLower = user.pending_email.trim().toLowerCase();
  return store.emailVerificationOtps.some(
    (o) =>
      o.user_id === user.user_id &&
      !o.used &&
      o.email.trim().toLowerCase() === pendingLower &&
      new Date(o.expires_at).getTime() > nowMs,
  );
}

function hasActivePendingPhone(user: UserRecord, nowMs = Date.now()): boolean {
  if (!user.pending_phone) return false;
  if (user.pending_phone_expires_at) {
    const expMs = new Date(user.pending_phone_expires_at).getTime();
    return Number.isFinite(expMs) && expMs > nowMs;
  }
  return false;
}

/** Lazily clear expired pending email/phone claims so stale pending requests never squat addresses. Call inside a mutation. */
function pruneExpiredPendingContacts(nowMs = Date.now()): void {
  for (const u of store.users) {
    if (u.pending_email && !hasActivePendingEmail(u, nowMs)) {
      u.pending_email = null;
      u.pending_email_expires_at = null;
    }
    if (u.pending_phone && !hasActivePendingPhone(u, nowMs)) {
      u.pending_phone = null;
      u.pending_phone_expires_at = null;
    }
  }
}


const UNVERIFIED_CLAIM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** An unverified, empty account older than 30 days does not permanently squat an email/phone. */
function isReclaimableSquatter(user: UserRecord, nowMs = Date.now()): boolean {
  if (user.email_verified !== false) return false;
  const createdMs = new Date(user.created_at).getTime();
  if (!Number.isFinite(createdMs) || nowMs - createdMs < UNVERIFIED_CLAIM_TTL_MS) return false;
  const uid = user.user_id;
  return !store.incomes.some((r) => r.user_id === uid)
    && !store.expenses.some((r) => r.user_id === uid)
    && !store.notifications.some((r) => r.user_id === uid)
    && !store.budgets.some((r) => r.user_id === uid)
    && !store.holdings.some((r) => r.user_id === uid)
    && !store.watchlist.some((r) => r.user_id === uid);
}

function reclaimSquatters(email: string, phone: string | null, nowMs = Date.now()): void {
  const victims = store.users.filter((u) =>
    isReclaimableSquatter(u, nowMs) && (u.email === email || (phone !== null && phoneEquals(u.phone, phone))));
  for (const victim of victims) deleteUserRecords(victim.user_id);
}

const OTP_WRITE_BLOCK_DETAIL =
  'Sensitive OTP, PIN, or verification-code text cannot be saved in ledger or profile fields.';

function rejectIfOtpLeak(res: Response, ...values: Array<string | null | undefined>): boolean {
  for (const val of values) {
    if (val && hasOtpLeak(val)) {
      res.status(422).json({ detail: OTP_WRITE_BLOCK_DETAIL, code: 'otp_content_blocked' });
      return true;
    }
  }
  return false;
}

/**
 * Manual/import free text: keyword OTP/PIN text is blocked (422 above), and
 * an embedded bare code ("lunch 482913", "lunch 482.913") is stripped the
 * same way legacy cleanup strips it, instead of being stored verbatim.
 * Short amounts ("rent 5000") and protected numerics survive.
 */
function cleanManualText(value: string): string {
  // Keyword OTP/PIN text stays intact so rejectIfOtpLeak returns 422;
  // only bare embedded codes are stripped.
  if (hasOtpKeywordText(value)) return value;
  const stripped = stripEmbeddedBareCodes(value);
  // A field that is only a bare code ("123 456") stays intact for the 422
  // block; a code embedded in real text ("lunch 482913") is stripped.
  if (!stripped && hasEmbeddedBareCode(value)) return value;
  return stripped;
}

/** Export-safe free text for legacy rows: never emit a stored code verbatim. */
function exportSafeText(value: string | null | undefined, fallback: string): string {
  const text = String(value ?? '');
  if (!text) return fallback;
  if (hasOtpLeak(text)) return sanitizeStoredOtpText(text, fallback);
  return stripEmbeddedBareCodes(text) || fallback;
}

/** Denylist an access or Auto-Track token (per-device logout). Call inside a mutation. */
function revokeAccessJti(user: UserRecord, jti: string | null | undefined, expiresAtMs?: number): void {
  if (!jti) return;
  const ext = extUser(user);
  ensureUserSecurityDefaults(ext);
  const nowMs = Date.now();
  const maxKeepMs = nowMs + 31 * 24 * 60 * 60 * 1000;
  const expiryMs =
    typeof expiresAtMs === 'number' && Number.isFinite(expiresAtMs) && expiresAtMs > nowMs
      ? Math.min(expiresAtMs, maxKeepMs)
      : nowMs + 2 * 60 * 60 * 1000;
  ext.revoked_access_jtis = [
    ...getRevokedAccessJtis(ext).filter((r) => new Date(r.expires_at).getTime() > nowMs),
    { jti_hash: hashTokenId(jti), expires_at: new Date(expiryMs).toISOString() },
  ].slice(-200);
}

/**
 * Issue access+refresh for a user and persist the refresh session.
 * Must be called with the user row inside a commitMutation mutator, OR use
 * issueSession() below which wraps the mutation itself.
 */
function mintTokens(user: UserRecord, rememberMe: boolean): { accessToken: string; issued: IssuedRefreshToken } {
  const accessToken = createAccessToken({
    sub: user.user_id,
    email: user.email,
    phone: user.phone,
    tv: user.token_version ?? 1,
    rm: rememberMe,
  });
  const issued = createRefreshToken({
    sub: user.user_id,
    tv: user.token_version ?? 1,
    rm: rememberMe,
  });
  registerRefreshSession(user, issued);
  return { accessToken, issued };
}

function setIssuedRefreshCookie(req: Request, res: Response, issued: IssuedRefreshToken): void {
  const remainingSec = Math.ceil((new Date(issued.absolute_expires_at).getTime() - Date.now()) / 1000);
  setRefreshCookie(req, res, issued.token, issued.rm, remainingSec);
}

// ---------------------------------------------------------------------------
// Per-account OTP budgets (anti-spam even across IPs/devices)
// ---------------------------------------------------------------------------
const OTP_DAILY_CAPS = { reset: 5, verify: 6 } as const;
const OTP_COOLDOWN_MS = 45_000;

function otpBudgetForToday(user: UserRecord): NonNullable<UserSecurityFields['otp_budget']> {
  const ext = extUser(user);
  const today = istTodayYmd();
  if (!ext.otp_budget || ext.otp_budget.day !== today) {
    return { day: today, reset_sent: 0, verify_sent: 0, last_reset_sent_at: null, last_verify_sent_at: null };
  }
  return { ...ext.otp_budget };
}

/**
 * Try to spend one OTP send from the account budget. Call inside a mutation;
 * returns wait seconds when on cooldown, 'budget' when the daily cap is hit,
 * or null after recording the spend.
 */
function spendOtpBudget(
  user: UserRecord,
  kind: 'reset' | 'verify',
  nowMs = Date.now(),
): { waitSec: number } | { budgetExhausted: true } | null {
  const ext = extUser(user);
  ensureUserSecurityDefaults(ext);
  const budget = otpBudgetForToday(user);
  const lastSentRaw = kind === 'reset' ? budget.last_reset_sent_at : budget.last_verify_sent_at;
  if (lastSentRaw) {
    const elapsed = nowMs - new Date(lastSentRaw).getTime();
    if (elapsed < OTP_COOLDOWN_MS) {
      ext.otp_budget = budget;
      return { waitSec: Math.max(1, Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000)) };
    }
  }
  const sent = kind === 'reset' ? budget.reset_sent : budget.verify_sent;
  if (sent >= OTP_DAILY_CAPS[kind]) {
    ext.otp_budget = budget;
    return { budgetExhausted: true };
  }
  if (kind === 'reset') {
    budget.reset_sent += 1;
    budget.last_reset_sent_at = new Date(nowMs).toISOString();
  } else {
    budget.verify_sent += 1;
    budget.last_verify_sent_at = new Date(nowMs).toISOString();
  }
  ext.otp_budget = budget;
  return null;
}

// ---------------------------------------------------------------------------
// Record quotas + category/symbol normalisation
// ---------------------------------------------------------------------------
const RECORD_QUOTAS = {
  incomes: 20_000,
  expenses: 20_000,
} as const;

function countUserRecords(kind: keyof typeof RECORD_QUOTAS, userId: string): number {
  return store[kind].filter((r) => r.user_id === userId).length;
}

const STANDARD_EXPENSE_CATEGORIES = new Set([
  'food', 'bills', 'travel', 'shopping', 'entertainment', 'health', 'education', 'other',
]);

/** Canonical expense category: standard names lowercased, custom/Unicode preserved (control chars stripped). */
function canonicalExpenseCategory(raw: string): string {
  const cleaned = stripControlChars(raw).trim().replace(/\s+/g, ' ').slice(0, 100);
  const lower = cleaned.toLowerCase();
  return STANDARD_EXPENSE_CATEGORIES.has(lower) ? lower : cleaned;
}

function categoryKey(raw: string): string {
  return stripControlChars(raw).trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanBudgetCategoryName(raw: unknown): string | null {
  const cleaned = stripControlChars(raw)
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!cleaned) return null;
  if (cleaned.length > 40) return null;
  if (cleaned === '__proto__' || cleaned === 'constructor' || cleaned === 'prototype') return null;
  // Unicode letters (incl. Hindi/Devanagari), digits, spaces and & _ - /
  if (!/^(?:[\p{L}\p{N}])(?:[\p{L}\p{M}\p{N} &_/.-]|\u200c|\u200d)*$/u.test(cleaned)) return null;
  return cleaned;
}

/** Register a custom category in the user's budget record so it syncs across devices. Inside a mutation. */
function ensureCustomCategorySynced(userId: string, category: string): void {
  const key = cleanBudgetCategoryName(category);
  if (!key || STANDARD_EXPENSE_CATEGORIES.has(key)) return;
  let budget = store.budgets.find((b) => b.user_id === userId);
  if (!budget) {
    budget = {
      id: store.nextId('budget'),
      user_id: userId,
      overall_limit: null,
      category_limits: {},
      custom_categories: [key],
      updated_at: new Date().toISOString(),
    };
    store.budgets.push(budget);
    return;
  }
  if (!budget.custom_categories.some((c) => categoryKey(c) === key) && budget.custom_categories.length < 30) {
    budget.custom_categories = [...budget.custom_categories, key];
    budget.updated_at = new Date().toISOString();
  }
}

/**
 * Sensitive-action gate: export/delete require a verified email when the
 * account has one. Legacy rows (email_verified undefined, created before
 * verification existed) are grandfathered; explicitly-unverified accounts
 * must verify first. If Brevo is misconfigured the gate stays closed in
 * production (fail-closed); fixing Brevo is an operator action, and opening
 * export/delete for unverified accounts would be a security hole.
 */
function emailVerificationBlocksSensitive(user: UserRecord): boolean {
  if (!user.email) return false;
  if (user.email_verified === undefined) return false; // legacy grandfather
  if (user.email_verified) return false;
  return true;
}

/** Shared route guard for sensitive exports and permanent account deletion. */
function requireVerifiedEmail(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
  if (!user) {
    res.status(404).json({ detail: 'Account not found' });
    return;
  }
  if (emailVerificationBlocksSensitive(user)) {
    res.status(403).json({
      detail: 'Verify your email address before exporting or deleting account data.',
      code: 'email_unverified',
    });
    return;
  }
  next();
}

function hideBalancesRequested(req: Request): boolean {
  const header = String(req.header('X-Kuberix-Hide-Balances') || '').trim().toLowerCase();
  if (header === '1' || header === 'true') return true;
  const q = req.query.hide_balances;
  return q === '1' || q === 'true';
}

/** Mask currency amounts embedded in free text (descriptions/notes) when hidden. */
export function maskFreeTextAmounts(text: string | null | undefined): string {
  return String(text || '')
    .replace(/(?:₹|rs\.?|inr|\$)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi, '[hidden]')
    .replace(/\b[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*(?:₹|rs\.?|inr|rupees?)\b/gi, '[hidden]')
    // Bare amounts ("paid 5000 rent", "rent 5,000", "499.00") — 3+ digit,
    // comma-grouped or decimal numbers. Small counts ("2 tickets") stay.
    .replace(/\b\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?\b/g, '[hidden]')
    .replace(/\b\d+\.\d{2}\b/g, '[hidden]')
    .replace(/\b\d{3,}(?:\.\d{1,2})?\b/g, '[hidden]');
}

function rejectHiddenExport(req: Request, res: Response): boolean {
  if (!hideBalancesRequested(req)) return false;
  res.setHeader('Cache-Control', 'no-store');
  res.status(409).json({
    detail: 'Show balances before exporting. A hidden-balances export would have blank amounts and is not a usable backup.',
    code: 'balances_hidden',
  });
  return true;
}



/** Re-link an Auto-Track notification to a transaction restored via Undo. Inside a mutation. */
function restoreNotificationLink(userId: string, rawId: unknown, txId: number | string, txType: 'income' | 'expense'): void {
  if (rawId === null || rawId === undefined || rawId === '') return;
  const note = store.notifications.find((n) => String(n.id) === String(rawId) && n.user_id === userId);
  if (!note || note.status !== 'created' || note.tx_type !== txType) return;
  const linkedExists = note.linked_tx_id !== null && note.linked_tx_id !== undefined && (
    store.incomes.some((i) => String(i.id) === String(note.linked_tx_id) && i.user_id === userId) ||
    store.expenses.some((e) => String(e.id) === String(note.linked_tx_id) && e.user_id === userId));
  if (linkedExists) return;
  note.linked_tx_id = txId;
}

export function createApiRouter(): Router {
  const router = Router();
  const forgotCooldownMap = new Map<string, number>();
  // Server-side Undo: DELETE stashes the exact record behind a single-use
  // token so restore works in hide-balances mode (client amount is null)
  // and preserves id/date/notification linkage exactly.
  type UndoEntry = {
    userId: string;
    type: 'income' | 'expense';
    record: Record<string, unknown>;
    expiresAt: number;
  };
  const undoTokens = new Map<string, UndoEntry>();
  const issueUndoToken = (userId: string, type: 'income' | 'expense', record: object): string => {
    const nowMs = Date.now();
    for (const [k, v] of undoTokens.entries()) {
      if (v.expiresAt <= nowMs) undoTokens.delete(k);
    }
    if (undoTokens.size > 5000) undoTokens.clear();
    const token = crypto.randomBytes(24).toString('base64url');
    undoTokens.set(token, {
      userId,
      type,
      record: { ...(record as Record<string, unknown>) },
      expiresAt: nowMs + 10 * 60 * 1000,
    });
    return token;
  };

  // Ensure every DELETE response disables caching (sensitive mutations / revocations).
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'DELETE') {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  // =========================================================
  // HEALTH (minimal payload — no backend or commit SHA leakage)
  // =========================================================
  const healthHandler = async (_req: Request, res: Response) => {
    const status = await probeStoreHealth();
    const isProdDegraded = process.env.NODE_ENV === 'production' && (status.backend !== 'tidb' || status.degraded);
    res.status(isProdDegraded ? 503 : 200).json({
      status: isProdDegraded ? 'degraded' : 'healthy',
    });
  };
  router.get('/health', healthHandler);
  router.head('/health', healthHandler);

  // =========================================================
  // AUTH ROUTES
  // =========================================================
  router.post('/auth/register', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = req.body || {};
    const name = cleanManualText(stripControlChars(body.name).trim());
    const emailRaw = String(body.email || '').trim().toLowerCase();
    const phoneRaw = String(body.phone || '');
    const password = String(body.password || '');
    const rememberMe = parseStrictBoolean(body.remember_me);

    if (!name || name.length > 100) {
      res.status(400).json({ detail: 'Name is required' });
      return;
    }
    if (rejectIfOtpLeak(res, name)) return;
    if (!isValidEmail(emailRaw)) {
      res.status(400).json({ detail: 'Please enter a valid email address (max 150 chars)' });
      return;
    }
    const phoneNorm = normalizePhone(phoneRaw);
    if (phoneNorm.error || !phoneNorm.value) {
      res.status(400).json({ detail: phoneNorm.error || 'Phone number is required' });
      return;
    }
    const pwErr = validatePasswordComplexity(password);
    if (pwErr) {
      res.status(422).json({ detail: pwErr });
      return;
    }

    // Always hash password before uniqueness checks to prevent timing enumeration
    const passwordHash = await hashPassword(password);
    const createdAt = new Date().toISOString();
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const emailConfigured = isEmailServiceConfigured();

    const saved = await persistOrFail(res, () => {
      const nowMs = Date.now();
      pruneExpiredPendingContacts(nowMs);
      reclaimSquatters(emailRaw, phoneNorm.value, nowMs);
      if (
        store.users.some(
          (u) =>
            u.email === emailRaw ||
            (hasActivePendingEmail(u, nowMs) && u.pending_email === emailRaw),
        ) ||
        store.users.some(
          (u) =>
            phoneEquals(u.phone, phoneNorm.value) ||
            (hasActivePendingPhone(u, nowMs) && phoneEquals(u.pending_phone, phoneNorm.value)),
        )
      ) {
        return { conflict: true as const };
      }
      let userId = generateUserId();
      while (store.users.some((u) => u.user_id === userId)) {
        userId = generateUserId();
      }
      const created: UserRecord = {
        id: store.nextId('user'),
        user_id: userId,
        name,
        email: emailRaw,
        phone: phoneNorm.value,
        email_verified: false,
        pending_email: null,
        pending_email_expires_at: null,
        phone_verified: false,
        pending_phone: null,
        pending_phone_expires_at: null,
        password_hash: passwordHash,
        profile_photo: null,
        token_version: 1,
        created_at: createdAt,
      };
      store.users.push(created);
      ensureUserSecurityDefaults(extUser(created));
      let otpId: number | string | null = null;
      if (emailConfigured) {
        spendOtpBudget(created, 'verify', nowMs);
        if (extUser(created).otp_budget) extUser(created).otp_budget!.last_verify_sent_at = null;
        otpId = store.nextId('emailOtp');
        store.emailVerificationOtps.push({
          id: otpId,
          user_id: userId,
          email: emailRaw,
          otp_hash: hashOtpForTarget(userId, emailRaw, otpCode),
          attempts: 0,
          used: false,
          expires_at: new Date(nowMs + PENDING_CONTACT_TTL_MS).toISOString(),
          created_at: createdAt,
        });
      }
      const tokens = mintTokens(created, rememberMe);
      return { user: created, otpId, ...tokens };
    });
    if (!saved.ok) return;
    if ('conflict' in saved.value) {
      // Generic conflict + uniform timing: never reveal whether the email or
      // the phone is the one already registered.
      await ensureMinimumElapsed(startedAt, 300);
      res.status(409).json({
        detail: 'Unable to create account with the provided details. Try signing in or resetting your password.',
      });
      return;
    }
    const newUser = saved.value.user;
    setIssuedRefreshCookie(req, res, saved.value.issued);

    // Await Brevo delivery so verification_email_sent is always truthful (never fail-open).
    let verificationEmailSent = false;
    let verificationEmailError: string | undefined;
    if (emailConfigured) {
      try {
        await sendContactVerificationEmail(emailRaw, name, otpCode);
        verificationEmailSent = true;
      } catch (err) {
        console.error(
          '[auth] Registration verification email failed:',
          err instanceof Error ? err.message : err,
        );
        verificationEmailSent = false;
        verificationEmailError = 'Verification email could not be delivered right now. Please resend from Profile.';
        const failedOtpId = saved.value.otpId;
        await commitMutation(() => {
          if (failedOtpId !== null) {
            const row = store.emailVerificationOtps.find((o) => String(o.id) === String(failedOtpId));
            if (row) row.used = true;
          }
          const target = store.users.find((u) => u.user_id === newUser.user_id);
          if (target) {
            const budget = otpBudgetForToday(target);
            budget.verify_sent = Math.max(0, budget.verify_sent - 1);
            budget.last_verify_sent_at = null;
            extUser(target).otp_budget = budget;
          }
        }).catch(() => {});
      }
    }
    await ensureMinimumElapsed(startedAt, 300);
    res.status(201).json({
      access_token: saved.value.accessToken,
      token_type: 'bearer',
      user: toPublicUser(newUser),
      email_verification_required: true,
      verification_email_sent: verificationEmailSent,
      ...(verificationEmailError ? { verification_email_error: verificationEmailError } : {}),
    });
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    const body = req.body || {};
    const password = String(body.password || '');
    const rememberMe = parseStrictBoolean(body.remember_me);

    let user: UserRecord | null = null;
    if (body.email) {
      const normalized = String(body.email).trim().toLowerCase();
      user = store.users.find((u) => u.email === normalized) || null;
    } else if (body.phone) {
      const norm = normalizePhone(String(body.phone));
      if (norm.error) {
        res.status(400).json({ detail: norm.error });
        return;
      }
      user = store.users.find((u) => phoneEquals(u.phone, norm.value)) || null;
    } else if (body.identifier) {
      const found = findUserByIdentifier(String(body.identifier));
      if (found.error) {
        res.status(400).json({ detail: found.error });
        return;
      }
      user = found.user;
    } else {
      res.status(400).json({ detail: 'Please enter your email address or phone number' });
      return;
    }

    const validPassword = await verifyPassword(password, user ? user.password_hash : DUMMY_PASSWORD_HASH);
    if (!user || !validPassword) {
      res.status(401).json({ detail: 'Invalid credentials' });
      return;
    }
    const userId = user.user_id;
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === userId);
      if (!target) return null;
      return { user: target, ...mintTokens(target, rememberMe) };
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(401).json({ detail: 'Invalid credentials' });
      return;
    }
    setIssuedRefreshCookie(req, res, saved.value.issued);
    res.json({
      access_token: saved.value.accessToken,
      token_type: 'bearer',
      user: toPublicUser(saved.value.user),
    });
  });

  router.post('/auth/refresh', async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      res.status(200).json({ authenticated: false, access_token: null });
      return;
    }
    const verified = verifyRefreshToken(rawRefresh);
    if (!verified || !verified.jti) {
      clearRefreshCookie(req, res);
      res.status(401).json({ detail: 'Session expired. Please sign in again.' });
      return;
    }
    const jtiHash = hashTokenId(verified.jti);
    type RefreshOutcome =
      | { kind: 'rotated'; user: UserRecord; accessToken: string; issued: IssuedRefreshToken }
      | { kind: 'grace'; user: UserRecord; accessToken: string; issued: IssuedRefreshToken | null }
      | { kind: 'reuse' }
      | { kind: 'invalid' };
    const saved = await persistOrFail(res, (): RefreshOutcome => {
      const user = store.users.find((u) => u.user_id === verified.user_id);
      if (!user || (user.token_version ?? 1) !== verified.token_version) return { kind: 'invalid' };
      const ext = extUser(user);
      ensureUserSecurityDefaults(ext);
      const nowMs = Date.now();
      pruneRefreshGraceCache(nowMs);
      const sessions = getRefreshSessions(ext);
      const session = sessions.find((sess) => sess.jti_hash === jtiHash);
      const usedEntry = getUsedRefreshJtis(ext).find((u) => u.jti_hash === jtiHash);

      if (!session && usedEntry) {
        // Short multi-tab concurrent refresh grace window: if two tabs send the same
        // just-rotated token within 10s AND the immediate successor is still the live
        // head of the family (no subsequent rotation occurred), serve a fresh access
        // token without logging out all tabs. Any replay outside this window or of an
        // older ancestor is treated as theft and revokes the entire family.
        const rotatedAtMs = usedEntry.rotated_at ? new Date(usedEntry.rotated_at).getTime() : NaN;
        const withinGrace =
          Number.isFinite(rotatedAtMs) &&
          nowMs - rotatedAtMs >= 0 &&
          nowMs - rotatedAtMs <= REFRESH_CONCURRENCY_GRACE_MS;
        const liveHead = usedEntry.replaced_by_jti_hash
          ? sessions.find(
              (sess) =>
                sess.family === usedEntry.family &&
                sess.jti_hash === usedEntry.replaced_by_jti_hash &&
                new Date(sess.absolute_expires_at).getTime() > nowMs,
            )
          : undefined;
        if (withinGrace && liveHead) {
          const cached = refreshGraceCache.get(`${user.user_id}:${jtiHash}`);
          const accessToken = createAccessToken({
            sub: user.user_id,
            email: user.email,
            phone: user.phone,
            tv: user.token_version ?? 1,
            rm: liveHead.rm,
          });
          return {
            kind: 'grace',
            user,
            accessToken,
            issued: cached && cached.expiresAtMs > nowMs ? cached.issued : null,
          };
        }
        // REUSE of a rotated-out token outside grace: treat as theft, revoke the whole family.
        ext.refresh_sessions = sessions.filter((sess) => sess.family !== usedEntry.family);
        return { kind: 'reuse' };
      }
      if (!session) {
        // No live session for this jti: never enrol a family-less legacy
        // token (or an unknown family token) into a fresh family — that
        // would resurrect revoked/logged-out sessions. Re-login required.
        if (verified.family) {
          const familyLive = sessions.some((sess) => sess.family === verified.family);
          if (familyLive) {
            // Unknown jti inside a live family: only someone who held a family
            // token could know the family id, so revoke the family.
            ext.refresh_sessions = sessions.filter((sess) => sess.family !== verified.family);
            return { kind: 'reuse' };
          }
        }
        return { kind: 'invalid' };
      }
      if (verified.family && verified.family !== session.family) {
        ext.refresh_sessions = sessions.filter((sess) => sess.family !== session.family);
        return { kind: 'reuse' };
      }

      const absoluteMs = session
        ? new Date(session.absolute_expires_at).getTime()
        : verified.absolute_expires_at
          ? new Date(verified.absolute_expires_at).getTime()
          : nowMs + (verified.rm ? 30 : 1) * 24 * 60 * 60 * 1000;
      if (absoluteMs <= nowMs) {
        if (session) {
          ext.refresh_sessions = sessions.filter((sess) => sess.family !== session.family);
        }
        return { kind: 'invalid' };
      }

      // Rotate: tombstone the presented jti, mint the next in the same family.
      const family = session.family;
      const tombstoneExpiry = verified.expires_at || new Date(absoluteMs).toISOString();
      const accessToken = createAccessToken({
        sub: user.user_id,
        email: user.email,
        phone: user.phone,
        tv: user.token_version ?? 1,
        rm: verified.rm,
      });
      const issued = createRefreshToken({
        sub: user.user_id,
        tv: user.token_version ?? 1,
        rm: verified.rm,
        family,
        absoluteExpiresAtMs: absoluteMs,
      });
      const nextJtiHash = hashTokenId(issued.jti);
      ext.refresh_used_jtis = [
        ...getUsedRefreshJtis(ext).filter((u) => new Date(u.expires_at).getTime() > nowMs),
        {
          jti_hash: jtiHash,
          family,
          expires_at: tombstoneExpiry,
          rotated_at: new Date(nowMs).toISOString(),
          replaced_by_jti_hash: nextJtiHash,
        },
      ].slice(-100);
      registerRefreshSession(user, issued);
      refreshGraceCache.set(`${user.user_id}:${jtiHash}`, {
        issued,
        expiresAtMs: nowMs + REFRESH_CONCURRENCY_GRACE_MS,
      });
      return { kind: 'rotated', user, accessToken, issued };
    });
    if (!saved.ok) return;
    if (saved.value.kind === 'reuse') {
      clearRefreshCookie(req, res);
      res.status(401).json({
        detail: 'Session reuse detected. This device session has been revoked; please sign in again.',
      });
      return;
    }
    if (saved.value.kind !== 'rotated' && saved.value.kind !== 'grace') {
      clearRefreshCookie(req, res);
      res.status(401).json({ detail: 'Session expired or revoked. Please sign in again.' });
      return;
    }
    if (saved.value.issued) {
      setIssuedRefreshCookie(req, res, saved.value.issued);
    }
    res.json({
      access_token: saved.value.accessToken,
      token_type: 'bearer',
      user: toPublicUser(saved.value.user),
    });
  });

  // Per-device logout: revokes only this device's refresh family, presented access
  // token, and this device's Auto-Track token (leaving other devices active).
  router.post('/auth/logout', async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    const verifiedRefresh = rawRefresh ? verifyRefreshToken(rawRefresh) : null;
    const authHeader = String(req.headers.authorization || '');
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const verifiedAccess = bearerMatch ? verifyBearerToken(bearerMatch[1].trim()) : null;
    const rawAutoTrack =
      typeof req.body?.autotrack_token === 'string'
        ? req.body.autotrack_token.trim()
        : typeof req.headers['x-kuberix-autotrack-token'] === 'string'
          ? req.headers['x-kuberix-autotrack-token'].trim()
          : '';
    const verifiedAutoTrack = rawAutoTrack ? verifyAutoTrackToken(rawAutoTrack) : null;

    const userId = verifiedRefresh?.user_id || verifiedAccess?.user_id || verifiedAutoTrack?.user_id || null;
    if (userId) {
      const saved = await persistOrFail(res, () => {
        const target = store.users.find((u) => u.user_id === userId);
        if (!target) return;
        const ext = extUser(target);
        ensureUserSecurityDefaults(ext);
        let logoutFamily: string | null = null;
        if (verifiedRefresh?.jti) {
          const jtiHash = hashTokenId(verifiedRefresh.jti);
          const session = getRefreshSessions(ext).find((sess) => sess.jti_hash === jtiHash);
          logoutFamily = session?.family || verifiedRefresh.family || null;
          if (logoutFamily) {
            ext.refresh_sessions = getRefreshSessions(ext).filter((sess) => sess.family !== logoutFamily);
          }
        }
        let logoutAccessHash: string | null = null;
        if (verifiedAccess && verifiedAccess.user_id === userId) {
          if (verifiedAccess.jti) {
            logoutAccessHash = hashTokenId(verifiedAccess.jti);
            revokeAccessJti(target, verifiedAccess.jti, verifiedAccess.exp);
          } else {
            // Legacy access token without a jti cannot be denylisted alone.
            target.token_version = (target.token_version ?? 1) + 1;
            revokeAllRefreshSessions(target);
          }
        }
        const nowMs = Date.now();
        let activeAt = getActiveAutoTrackJtis(ext).filter(
          (rec) => new Date(rec.expires_at).getTime() > nowMs,
        );
        if (verifiedAutoTrack && verifiedAutoTrack.user_id === userId && verifiedAutoTrack.jti) {
          const atHash = hashTokenId(verifiedAutoTrack.jti);
          revokeAccessJti(target, verifiedAutoTrack.jti, verifiedAutoTrack.exp);
          activeAt = activeAt.filter((rec) => rec.jti_hash !== atHash);
        }
        if (logoutFamily || logoutAccessHash) {
          activeAt = activeAt.filter((rec) => {
            if (logoutFamily && rec.family === logoutFamily) return false;
            if (logoutAccessHash && rec.access_jti_hash === logoutAccessHash) return false;
            return true;
          });
        }
        ext.active_autotrack_jtis = activeAt;
        ext.active_autotrack_jti = null;
      });
      if (!saved.ok) return;
    }
    clearRefreshCookie(req, res);
    res.json({ message: 'Signed out cleanly' });
  });

  router.post('/auth/autotrack-token', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const rememberMe = req.currentUser?.rm === true;
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    const verifiedRefresh = rawRefresh ? verifyRefreshToken(rawRefresh) : null;
    const deviceFamily =
      verifiedRefresh && verifiedRefresh.user_id === userId ? verifiedRefresh.family : null;
    const accessJtiHash = req.currentUser?.jti ? hashTokenId(req.currentUser.jti) : null;

    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === userId);
      if (!target) return null;
      const ext = extUser(target);
      ensureUserSecurityDefaults(ext);
      const nowMs = Date.now();
      const issued = createAutoTrackToken({
        sub: target.user_id,
        tv: target.token_version ?? 1,
        rm: rememberMe,
      });
      // Multi-device support: keep other devices' Auto-Track tokens active.
      // Replace only a previous token from this same refresh family (same device re-syncing).
      const kept = getActiveAutoTrackJtis(ext).filter((rec) => {
        if (new Date(rec.expires_at).getTime() <= nowMs) return false;
        if (deviceFamily && rec.family === deviceFamily) return false;
        return true;
      });
      ext.active_autotrack_jtis = [
        ...kept,
        {
          jti_hash: hashTokenId(issued.jti),
          expires_at: issued.expires_at,
          family: deviceFamily,
          access_jti_hash: accessJtiHash,
        },
      ].slice(-10);
      ext.active_autotrack_jti = null;
      return issued;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    res.json({
      autotrack_token: saved.value.token,
      token_type: 'bearer',
      expires_at: saved.value.expires_at,
      scoped_to: ['/api/notifications/ingest'],
    });
  });

  router.delete('/auth/autotrack-token', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const rawAutoTrack =
      typeof req.body?.autotrack_token === 'string'
        ? req.body.autotrack_token.trim()
        : typeof req.headers['x-kuberix-autotrack-token'] === 'string'
          ? req.headers['x-kuberix-autotrack-token'].trim()
          : '';
    const verified = rawAutoTrack ? verifyAutoTrackToken(rawAutoTrack) : null;
    const revokeAll = req.query.all === '1' || req.query.all === 'true' || req.body?.all === true;
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    const verifiedRefresh = rawRefresh ? verifyRefreshToken(rawRefresh) : null;
    const deviceFamily =
      verifiedRefresh && verifiedRefresh.user_id === userId ? verifiedRefresh.family : null;
    const accessJtiHash = req.currentUser?.jti ? hashTokenId(req.currentUser.jti) : null;

    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === userId);
      if (!target) return;
      const ext = extUser(target);
      ensureUserSecurityDefaults(ext);
      const nowMs = Date.now();
      let activeAt = getActiveAutoTrackJtis(ext).filter(
        (rec) => new Date(rec.expires_at).getTime() > nowMs,
      );
      if (revokeAll) {
        activeAt = [];
      } else if (verified && verified.user_id === userId && verified.jti) {
        const atHash = hashTokenId(verified.jti);
        revokeAccessJti(target, verified.jti, verified.exp);
        activeAt = activeAt.filter((rec) => rec.jti_hash !== atHash);
      } else if (deviceFamily || accessJtiHash) {
        // Scope revocation to this device/session so other devices remain unaffected.
        activeAt = activeAt.filter((rec) => {
          if (deviceFamily && rec.family === deviceFamily) return false;
          if (accessJtiHash && rec.access_jti_hash === accessJtiHash) return false;
          return true;
        });
      } else {
        activeAt = [];
      }
      ext.active_autotrack_jtis = activeAt;
      ext.active_autotrack_jti = null;
    });
    if (!saved.ok) return;
    res.json({ message: 'Auto-Track background token revoked' });
  });

  const logoutAllHandler = async (req: AuthenticatedRequest, res: Response) => {
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return false;
      target.token_version = (target.token_version ?? 1) + 1;
      revokeAllRefreshSessions(target);
      return true;
    });
    if (!saved.ok) return;
    clearRefreshCookie(req, res);
    res.json({ message: 'All active sessions have been signed out' });
  };
  router.post('/auth/logout-all', requireAuth, logoutAllHandler);
  router.post('/auth/revoke-sessions', requireAuth, logoutAllHandler);

  router.get('/auth/export', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res: Response) => {
    if (rejectHiddenExport(req, res)) return;
    const userId = req.currentUser!.user_id;
    const user = store.users.find((u) => u.user_id === userId)!;
    res.setHeader('Cache-Control', 'no-store');
    const includePhoto = req.query.include_photo === '1' || req.query.include_photo === 'true';
    const includeNotifications =
      req.query.include_notifications === undefined ||
      req.query.include_notifications === '1' ||
      req.query.include_notifications === 'true';
    const hideBalances = hideBalancesRequested(req);
    const budget = store.budgets.find((b) => b.user_id === userId) || null;
    const payload = {
      exported_at: new Date().toISOString(),
      export_options: {
        include_photo: includePhoto,
        include_notifications: includeNotifications,
        balances_hidden: hideBalances,
      },
      // Legacy free-text fields are re-sanitized on export so a stored
      // embedded code ("lunch 482913") never leaves in a backup file.
      user: { ...toPublicUser(user, { includePhoto }), name: exportSafeText(user.name, 'User') },
      incomes: store.incomes
        .filter((i) => i.user_id === userId)
        .map((i) => ({
          ...i,
          amount: hideBalances ? null : i.amount,
          source: exportSafeText(i.source, 'Other'),
          note: i.note ? exportSafeText(i.note, '') || null : i.note,
        })),
      expenses: store.expenses
        .filter((e) => e.user_id === userId)
        .map((e) => ({
          ...e,
          amount: hideBalances ? null : e.amount,
          category: exportSafeText(e.category, 'other'),
          description: e.description ? exportSafeText(e.description, '') || null : e.description,
        })),
      holdings: store.holdings
        .filter((h) => h.user_id === userId)
        .map((h) => ({
          ...h,
          quantity: hideBalances ? null : h.quantity,
          average_buy_price: hideBalances ? null : h.average_buy_price,
          asset_name: exportSafeText(h.asset_name, 'Asset'),
          asset_symbol: exportSafeText(h.asset_symbol, 'ASSET'),
        })),
      watchlist: store.watchlist
        .filter((w) => w.user_id === userId)
        .map((w) => ({
          ...w,
          asset_name: exportSafeText(w.asset_name, 'Asset'),
          asset_symbol: w.asset_symbol ? exportSafeText(w.asset_symbol, '') || null : w.asset_symbol,
        })),
      budgets: budget
        ? {
            overall_limit: hideBalances ? null : budget.overall_limit,
            category_limits: Object.fromEntries(
              Object.entries(budget.category_limits || {}).map(([k, v]) => [
                exportSafeText(k, 'other'),
                hideBalances ? null : v,
              ]),
            ),
            custom_categories: (budget.custom_categories || [])
              .map((c) => exportSafeText(c, ''))
              .filter(Boolean),
            updated_at: budget.updated_at,
          }
        : null,
      // Auto-track captures are exported redacted (legacy rows re-redacted on
      // read); raw bank SMS text is never exported verbatim.
      notifications: includeNotifications
        ? store.notifications
            .filter((n) => n.user_id === userId)
            .map((n) => ({
              id: n.id,
              package_name: canonicalAutoTrackPackage(n.package_name),
              app_name: canonicalAutoTrackApp(n.package_name, n.source_kind),
              source_kind: n.source_kind,
              title: null,
              raw_text: hideBalances ? '[hidden]' : AUTO_TRACK_RAW_PLACEHOLDER,
              utr_ref: maskUtrForDisplay(n.utr_ref),
              tx_type: n.tx_type,
              amount: hideBalances ? null : n.amount,
              category: n.category ? exportSafeText(n.category, n.tx_type === 'income' ? 'Other' : 'other') : n.category,
              counterparty: n.counterparty ? sanitizeStoredOtpText(n.counterparty, canonicalAutoTrackApp(n.package_name, n.source_kind)) : n.counterparty,
              status: n.status,
              dedup_reason: sanitizeDedupReason(n.dedup_reason),
              linked_tx_id: n.linked_tx_id,
              received_at: n.received_at,
            }))
        : undefined,
    };
    res.setHeader('Content-Disposition', 'attachment; filename="kuberix-account-export.json"');
    res.json(payload);
  });

  router.delete('/auth/me', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id)!;
    const currentPassword = String(req.body?.current_password || '');
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      res.status(403).json({ detail: 'Current password is required to delete your account' });
      return;
    }
    const saved = await persistOrFail(res, () => {
      deleteUserRecords(user.user_id);
    });
    if (!saved.ok) return;
    clearRefreshCookie(req, res);
    res.json({ message: 'Account and all associated ledger data deleted' });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(401).json({ detail: 'Account not found' });
      return;
    }
    res.json(toPublicUser(user));
  });

  router.get('/auth/profile-photo', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({ profile_photo: user.profile_photo });
  });

  router.post('/auth/verify-contact/request', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user || (!user.email && !user.pending_email)) {
      res.status(400).json({ detail: 'No email address associated with this account' });
      return;
    }
    const nowMs = Date.now();
    const activePendingEmail = hasActivePendingEmail(user, nowMs) ? user.pending_email : null;
    const activePendingPhone = hasActivePendingPhone(user, nowMs) ? user.pending_phone : null;
    if (user.email_verified && !activePendingEmail && !activePendingPhone) {
      res.json({ message: 'Your contact details are already verified.', already_verified: true });
      return;
    }

    // Fail closed whenever Brevo email delivery is not configured (never claim 200 sent).
    if (!isEmailServiceConfigured()) {
      res.status(503).json({
        detail: 'Email verification service is temporarily unavailable.',
        verification_email_sent: false,
      });
      return;
    }

    // The code is always sent to (and bound to) the address being verified:
    // the pending new address when an email change is in flight.
    const targetEmail = (activePendingEmail || user.email)!;
    const otpCode = String(crypto.randomInt(100000, 1000000));

    type ReserveOutcome =
      | { kind: 'reserved'; otpId: number | string; pendingEmail: string | null; pendingPhone: string | null }
      | { kind: 'wait'; waitSec: number }
      | { kind: 'budget' };
    const reserved = await persistOrFail(res, (): ReserveOutcome => {
      pruneExpiredPendingContacts(nowMs);
      const target = store.users.find((u) => u.user_id === user.user_id);
      if (!target) return { kind: 'budget' };
      const spend = spendOtpBudget(target, 'verify', nowMs);
      if (spend && 'waitSec' in spend) return { kind: 'wait', waitSec: spend.waitSec };
      if (spend && 'budgetExhausted' in spend) return { kind: 'budget' };
      const nextExpIso = new Date(nowMs + PENDING_CONTACT_TTL_MS).toISOString();
      if (target.pending_email) target.pending_email_expires_at = nextExpIso;
      if (target.pending_phone) target.pending_phone_expires_at = nextExpIso;
      store.emailVerificationOtps
        .filter((o) => o.user_id === user.user_id && !o.used)
        .forEach((o) => {
          o.used = true;
        });
      const otpId = store.nextId('emailOtp');
      store.emailVerificationOtps.push({
        id: otpId,
        user_id: user.user_id,
        email: targetEmail,
        otp_hash: hashOtpForTarget(user.user_id, targetEmail, otpCode),
        attempts: 0,
        used: false,
        expires_at: nextExpIso,
        created_at: new Date(nowMs).toISOString(),
      });
      return {
        kind: 'reserved',
        otpId,
        pendingEmail: target.pending_email ?? null,
        pendingPhone: target.pending_phone ?? null,
      };
    });
    if (!reserved.ok) return;
    if (reserved.value.kind === 'wait') {
      res.status(429).json({
        detail: `Please wait ${reserved.value.waitSec}s before requesting another verification code.`,
      });
      return;
    }
    if (reserved.value.kind === 'budget') {
      res.status(429).json({
        detail: 'Daily verification-code limit reached for this account. Please try again tomorrow.',
      });
      return;
    }
    const otpId = reserved.value.otpId;
    const refundAndInvalidate = async () => {
      await persistOrFail(res, () => {
        const row = store.emailVerificationOtps.find((o) => String(o.id) === String(otpId));
        if (row) row.used = true;
        const target = store.users.find((u) => u.user_id === user.user_id);
        if (target) {
          const budget = otpBudgetForToday(target);
          budget.verify_sent = Math.max(0, budget.verify_sent - 1);
          budget.last_verify_sent_at = null;
          extUser(target).otp_budget = budget;
        }
      });
    };

    try {
      await sendContactVerificationEmail(targetEmail, user.name, otpCode);
    } catch {
      await refundAndInvalidate();
      if (!res.headersSent) {
        res.status(502).json({
          detail: 'Could not deliver verification email. Please try again shortly.',
          verification_email_sent: false,
        });
      }
      return;
    }
    res.json({
      message: 'Verification code sent to your email address.',
      expires_in_minutes: 15,
      pending_email: reserved.value.pendingEmail,
      pending_phone: reserved.value.pendingPhone,
      verification_email_sent: true,
    });
  });

  router.post('/auth/verify-contact/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const otp = String(req.body?.otp || '').trim();
    if (!/^\d{6}$/.test(otp)) {
      res.status(422).json({ detail: 'Verification code must be a 6-digit number' });
      return;
    }
    const rememberMe = req.currentUser?.rm === true;
    type ConfirmOutcome =
      | { kind: 'error'; error: string; status: 400 | 404 | 409 }
      | { kind: 'verified'; user: UserRecord; accessToken?: string; issued?: IssuedRefreshToken };
    const saved = await persistOrFail(res, (): ConfirmOutcome => {
      const nowMs = Date.now();
      pruneExpiredPendingContacts(nowMs);
      const target = store.users.find((u) => u.user_id === userId);
      if (!target) return { kind: 'error', error: 'Account not found', status: 404 };
      const expectedTarget = target.pending_email || target.email;
      const row = store.emailVerificationOtps
        .filter((o) => o.user_id === userId && !o.used)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || String(b.id).localeCompare(String(a.id)))[0];
      if (!row || !expectedTarget || nowMs > new Date(row.expires_at).getTime() || row.attempts >= 5) {
        if (row) row.used = true;
        return { kind: 'error', error: 'Invalid or expired verification code.', status: 400 };
      }
      // Wrong-address guard: a code issued for a different address (e.g. the
      // old email before a contact change) can never verify the current target.
      if (row.email.trim().toLowerCase() !== expectedTarget.trim().toLowerCase()) {
        row.used = true;
        return { kind: 'error', error: 'Invalid or expired verification code.', status: 400 };
      }
      const boundHash = hashOtpForTarget(userId, expectedTarget, otp);
      const legacyHash = hashResetOtp(userId, otp);
      const match =
        timingSafeEqualHex(boundHash, row.otp_hash) || timingSafeEqualHex(legacyHash, row.otp_hash);
      if (!match) {
        row.attempts += 1;
        if (row.attempts >= 5) row.used = true;
        return { kind: 'error', error: 'Invalid or expired verification code.', status: 400 };
      }

      const applyingPendingEmail = Boolean(
        target.pending_email && target.pending_email.trim().toLowerCase() === row.email.trim().toLowerCase(),
      );
      const applyingPendingPhone = Boolean(target.pending_phone);

      // Check uniqueness conflicts BEFORE marking row.used = true so a conflict
      // never silently burns a valid OTP into a spurious 400 on retry.
      if (
        applyingPendingEmail &&
        store.users.some((u) => u.email === target.pending_email && u.user_id !== target.user_id)
      ) {
        return { kind: 'error', error: 'Unable to verify this email address.', status: 409 };
      }
      if (
        applyingPendingPhone &&
        store.users.some((u) => phoneEquals(u.phone, target.pending_phone) && u.user_id !== target.user_id)
      ) {
        return { kind: 'error', error: 'Unable to verify this phone number.', status: 409 };
      }

      row.used = true;
      if (applyingPendingEmail && target.pending_email) {
        target.email = target.pending_email;
        target.pending_email = null;
        target.pending_email_expires_at = null;
        target.email_verified = true;
      } else {
        target.email_verified = true;
      }
      if (applyingPendingPhone && target.pending_phone) {
        target.phone = target.pending_phone;
        target.pending_phone = null;
        target.pending_phone_expires_at = null;
        target.phone_verified = false; // Email OTP proves email ownership only; no SMS verification exists yet.
      }
      if (applyingPendingEmail || applyingPendingPhone) {
        // Apply contact changes only now that verification is proven. Revoke
        // other devices and hand this device fresh tokens.
        target.token_version = (target.token_version ?? 1) + 1;
        revokeAllRefreshSessions(target);
        const tokens = mintTokens(target, rememberMe);
        return { kind: 'verified', user: target, ...tokens };
      }
      return { kind: 'verified', user: target };
    });
    if (!saved.ok) return;
    if (saved.value.kind === 'error') {
      res.status(saved.value.status).json({ detail: saved.value.error });
      return;
    }
    if (saved.value.issued) setIssuedRefreshCookie(req, res, saved.value.issued);
    res.json({
      message: 'Contact details verified successfully.',
      user: toPublicUser(saved.value.user),
      ...(saved.value.accessToken ? { access_token: saved.value.accessToken } : {}),
    });
  });

  router.put('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    const body = req.body || {};
    const name = cleanManualText(stripControlChars(body.name).trim());
    const email = String(body.email || '').trim().toLowerCase();
    const phoneNorm = normalizePhone(String(body.phone || ''));

    if (!name || name.length > 100) {
      res.status(400).json({ detail: 'Name is required (max 100 chars)' });
      return;
    }
    if (rejectIfOtpLeak(res, name)) return;
    if (!isValidEmail(email)) {
      res.status(400).json({ detail: 'Please enter a valid email address (max 150 chars)' });
      return;
    }
    if (phoneNorm.error || !phoneNorm.value) {
      res.status(400).json({ detail: phoneNorm.error || 'Phone number is required' });
      return;
    }

    const nowMs = Date.now();
    const activePendingEmail = hasActivePendingEmail(user, nowMs) ? user.pending_email : null;
    const activePendingPhone = hasActivePendingPhone(user, nowMs) ? user.pending_phone : null;

    const emailChanging = user.email !== email && activePendingEmail !== email;
    const cancellingPendingEmail = body.cancel_pending_email === true && user.email === email && Boolean(user.pending_email);
    const phoneChanging = !phoneEquals(user.phone, phoneNorm.value) && !phoneEquals(activePendingPhone, phoneNorm.value);
    const cancellingPendingPhone = body.cancel_pending_phone === true && phoneEquals(user.phone, phoneNorm.value) && Boolean(user.pending_phone);
    const contactChanging =
      emailChanging || cancellingPendingEmail || phoneChanging || cancellingPendingPhone;
    if (contactChanging) {
      const currentPassword = String(body.current_password || '');
      if (!currentPassword) {
        res.status(400).json({
          detail: 'Enter your current password to update email or phone number',
        });
        return;
      }
      if (!(await verifyPassword(currentPassword, user.password_hash))) {
        res.status(403).json({ detail: 'Current password is incorrect' });
        return;
      }
    }

    const needsVerification = emailChanging || phoneChanging;
    if (needsVerification && !isEmailServiceConfigured()) {
      res.status(503).json({
        detail: 'Email verification service is temporarily unavailable. Contact changes require verification.',
        verification_email_sent: false,
      });
      return;
    }

    const rememberMe = req.currentUser?.rm === true;
    const otpCode = String(crypto.randomInt(100000, 1000000));
    type ProfileOutcome =
      | { kind: 'notFound' }
      | { kind: 'conflict' }
      | { kind: 'rateLimited'; detail: string }
      | {
          kind: 'ok';
          user: UserRecord;
          accessToken?: string;
          issued?: IssuedRefreshToken;
          verifyTargetEmail: string | null;
          otpId: number | string | null;
          prevName: string;
          prevPendingEmail: string | null;
          prevPendingEmailExp: string | null;
          prevPendingPhone: string | null;
          prevPendingPhoneExp: string | null;
        };
    const saved = await persistOrFail(res, (): ProfileOutcome => {
      const mutNowMs = Date.now();
      pruneExpiredPendingContacts(mutNowMs);
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return { kind: 'notFound' };
      if (
        store.users.some(
          (u) =>
            u.user_id !== target.user_id &&
            (u.email === email || (hasActivePendingEmail(u, mutNowMs) && u.pending_email === email)),
        )
      ) {
        return { kind: 'conflict' };
      }
      if (
        store.users.some(
          (u) =>
            u.user_id !== target.user_id &&
            (phoneEquals(u.phone, phoneNorm.value) ||
              (hasActivePendingPhone(u, mutNowMs) && phoneEquals(u.pending_phone, phoneNorm.value))),
        )
      ) {
        return { kind: 'conflict' };
      }

      const prevName = target.name;
      const prevPendingEmail = target.pending_email ?? null;
      const prevPendingEmailExp = target.pending_email_expires_at ?? null;
      const prevPendingPhone = target.pending_phone ?? null;
      const prevPendingPhoneExp = target.pending_phone_expires_at ?? null;

      let verifyTargetEmail: string | null = null;
      let otpId: number | string | null = null;
      const nextExpIso = new Date(mutNowMs + PENDING_CONTACT_TTL_MS).toISOString();

      if (needsVerification) {
        const spend = spendOtpBudget(target, 'verify', mutNowMs);
        if (spend && 'waitSec' in spend) {
          return {
            kind: 'rateLimited',
            detail: `Please wait ${spend.waitSec}s before requesting another verification code.`,
          };
        }
        if (spend && 'budgetExhausted' in spend) {
          return {
            kind: 'rateLimited',
            detail: 'Daily verification-code limit reached for this account. Please try again tomorrow.',
          };
        }
        if (extUser(target).otp_budget) extUser(target).otp_budget!.last_verify_sent_at = null;
      }

      target.name = name;

      if (emailChanging) {
        // Park the new email as pending (with 15m TTL) until ownership is proven via OTP.
        target.pending_email = email;
        target.pending_email_expires_at = nextExpIso;
      } else if (cancellingPendingEmail) {
        target.pending_email = null;
        target.pending_email_expires_at = null;
      }

      if (phoneChanging) {
        // Park the new phone as pending (with 15m TTL) until verified via OTP — never apply unverified!
        target.pending_phone = phoneNorm.value;
        target.pending_phone_expires_at = nextExpIso;
      } else if (cancellingPendingPhone) {
        target.pending_phone = null;
        target.pending_phone_expires_at = null;
      }

      if (needsVerification) {
        verifyTargetEmail = (target.pending_email || target.email)!;
        store.emailVerificationOtps
          .filter((o) => o.user_id === target.user_id && !o.used)
          .forEach((o) => {
            o.used = true;
          });
        otpId = store.nextId('emailOtp');
        store.emailVerificationOtps.push({
          id: otpId,
          user_id: target.user_id,
          email: verifyTargetEmail,
          otp_hash: hashOtpForTarget(target.user_id, verifyTargetEmail, otpCode),
          attempts: 0,
          used: false,
          expires_at: nextExpIso,
          created_at: new Date(mutNowMs).toISOString(),
        });
      } else if (cancellingPendingEmail || cancellingPendingPhone) {
        if (!target.pending_email && !target.pending_phone) {
          store.emailVerificationOtps
            .filter((o) => o.user_id === target.user_id && !o.used)
            .forEach((o) => {
              o.used = true;
            });
        }
      }

      if (!contactChanging) {
        return {
          kind: 'ok',
          user: target,
          verifyTargetEmail,
          otpId,
          prevName,
          prevPendingEmail,
          prevPendingEmailExp,
          prevPendingPhone,
          prevPendingPhoneExp,
        };
      }
      // Contact change revokes other devices; this device gets fresh tokens
      // with its original remember-me preference (never silently escalated).
      target.token_version = (target.token_version ?? 1) + 1;
      revokeAllRefreshSessions(target);
      const tokens = mintTokens(target, rememberMe);
      return {
        kind: 'ok',
        user: target,
        ...tokens,
        verifyTargetEmail,
        otpId,
        prevName,
        prevPendingEmail,
        prevPendingEmailExp,
        prevPendingPhone,
        prevPendingPhoneExp,
      };
    });
    if (!saved.ok) return;
    if (saved.value.kind === 'notFound') {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    if (saved.value.kind === 'conflict') {
      res.status(409).json({ detail: 'Unable to update contact details with those values.' });
      return;
    }
    if (saved.value.kind === 'rateLimited') {
      res.status(429).json({ detail: saved.value.detail });
      return;
    }

    const updatedUser = saved.value.user;
    let verificationEmailSent = false;
    if (saved.value.verifyTargetEmail) {
      try {
        await sendContactVerificationEmail(saved.value.verifyTargetEmail, updatedUser.name, otpCode);
        verificationEmailSent = true;
      } catch (err) {
        console.error(
          '[auth] Contact-change verification email failed:',
          err instanceof Error ? err.message : err,
        );
        const failedOtpId = saved.value.otpId;
        const { prevName, prevPendingEmail, prevPendingEmailExp, prevPendingPhone, prevPendingPhoneExp } = saved.value;
        await commitMutation(() => {
          if (failedOtpId !== null) {
            const row = store.emailVerificationOtps.find((o) => String(o.id) === String(failedOtpId));
            if (row) row.used = true;
          }
          const target = store.users.find((u) => u.user_id === updatedUser.user_id);
          if (target) {
            target.name = prevName;
            target.pending_email = prevPendingEmail;
            target.pending_email_expires_at = prevPendingEmailExp;
            target.pending_phone = prevPendingPhone;
            target.pending_phone_expires_at = prevPendingPhoneExp;
            const budget = otpBudgetForToday(target);
            budget.verify_sent = Math.max(0, budget.verify_sent - 1);
            budget.last_verify_sent_at = null;
            extUser(target).otp_budget = budget;
          }
        }).catch(() => {});
        if (saved.value.issued && saved.value.accessToken) {
          setIssuedRefreshCookie(req, res, saved.value.issued);
        }
        res.status(502).json({
          detail: 'Could not deliver verification email. Contact change was not applied; please try again shortly.',
          verification_email_sent: false,
          ...(saved.value.accessToken ? { access_token: saved.value.accessToken } : {}),
        });
        return;
      }
    }

    if (saved.value.issued && saved.value.accessToken) {
      setIssuedRefreshCookie(req, res, saved.value.issued);
      res.json({
        ...toPublicUser(updatedUser),
        access_token: saved.value.accessToken,
        pending_verification: Boolean(updatedUser.pending_email || updatedUser.pending_phone),
        verification_email_sent: verificationEmailSent,
      });
      return;
    }
    res.json(toPublicUser(updatedUser));
  });

  router.put('/auth/password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      res.status(400).json({ detail: 'Current password is incorrect' });
      return;
    }
    const pwErr = validatePasswordComplexity(newPassword);
    if (pwErr) {
      res.status(422).json({ detail: pwErr });
      return;
    }
    const nextHash = await hashPassword(newPassword);
    const rememberMe = req.currentUser?.rm === true;
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return null;
      target.password_hash = nextHash;
      target.token_version = (target.token_version ?? 1) + 1;
      revokeAllRefreshSessions(target);
      const tokens = mintTokens(target, rememberMe);
      return { user: target, ...tokens };
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    setIssuedRefreshCookie(req, res, saved.value.issued);
    res.json({ message: 'Password updated successfully', access_token: saved.value.accessToken });
  });

  router.put('/auth/profile-photo', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    const raw = req.body?.profile_photo;
    let nextPhoto: string | null = null;
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      const cleaned = String(raw).trim();
      if (
        cleaned.length > 1_500_000 ||
        !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(cleaned)
      ) {
        res.status(422).json({ detail: 'Profile photo must be a valid base64 image' });
        return;
      }
      nextPhoto = cleaned;
    }
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return null;
      target.profile_photo = nextPhoto;
      return target;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    res.json(toPublicUser(saved.value, { includePhoto: true }));
  });

  router.delete('/auth/profile-photo', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return null;
      target.profile_photo = null;
      return target;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    res.json(toPublicUser(saved.value));
  });

  router.post('/auth/forgot-password', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    if (!isEmailServiceConfigured()) {
      res.status(503).json({
        detail: 'Password reset email service is temporarily unavailable.',
      });
      return;
    }
    const rawIdent = String(req.body?.identifier || '').trim();
    const found = findUserByIdentifier(rawIdent);
    if (found.error) {
      res.status(400).json({ detail: found.error });
      return;
    }

    // Uniform identifier-hash cooldown regardless of whether the account exists
    const identHash = hashIdentifierForRateLimit(rawIdent);
    const nowMs = Date.now();
    const lastSentMs = forgotCooldownMap.get(identHash) || 0;
    if (nowMs - lastSentMs < 45_000) {
      const waitSec = Math.max(1, Math.ceil((45_000 - (nowMs - lastSentMs)) / 1000));
      await ensureMinimumElapsed(startedAt, 200);
      res.status(429).json({
        detail: `Please wait ${waitSec}s before requesting another reset code`,
      });
      return;
    }
    if (forgotCooldownMap.size > 5000) {
      for (const [k, ts] of forgotCooldownMap.entries()) {
        if (nowMs - ts > 60_000) forgotCooldownMap.delete(k);
      }
    }
    forgotCooldownMap.set(identHash, nowMs);

    const uniformSuccess = {
      message: 'If an account matches that email or phone, a 6-digit reset code was sent.',
      masked_email: 'your registered email',
      expires_in_minutes: 10,
    };

    const user = found.user;
    if (!user || !user.email) {
      await ensureMinimumElapsed(startedAt, 250);
      res.json(uniformSuccess);
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const targetEmail = user.email;
    const reserved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === user.user_id);
      if (!target) return { sent: false as const };
      // Per-account budget + cooldown: exceeding either silently sends
      // nothing while the response stays uniform (no enumeration oracle,
      // no OTP spam / Brevo burn across rotating IPs).
      const spend = spendOtpBudget(target, 'reset', nowMs);
      if (spend) return { sent: false as const };
      store.passwordResetOtps
        .filter((o) => o.user_id === user.user_id && !o.used)
        .forEach((o) => {
          o.used = true;
        });
      const otpId = store.nextId('otp');
      store.passwordResetOtps.push({
        id: otpId,
        user_id: user.user_id,
        email: targetEmail,
        otp_hash: hashOtpForTarget(user.user_id, targetEmail, otpCode),
        attempts: 0,
        used: false,
        expires_at: new Date(nowMs + 10 * 60 * 1000).toISOString(),
        created_at: new Date(nowMs).toISOString(),
      });
      return { sent: true as const, otpId };
    });
    if (!reserved.ok) return;

    if (reserved.value.sent) {
      const otpId = reserved.value.otpId;
      try {
        await sendPasswordResetEmail(targetEmail, user.name, otpCode);
      } catch (err) {
        console.error(
          '[auth] Password reset email delivery failed:',
          err instanceof Error ? err.message : err,
        );
        forgotCooldownMap.delete(identHash);
        await commitMutation(() => {
          const row = store.passwordResetOtps.find((o) => String(o.id) === String(otpId));
          if (row) row.used = true;
          const target = store.users.find((u) => u.user_id === user.user_id);
          if (target) {
            const budget = otpBudgetForToday(target);
            budget.reset_sent = Math.max(0, budget.reset_sent - 1);
            budget.last_reset_sent_at = null;
            extUser(target).otp_budget = budget;
          }
        }).catch(() => {});
        // Uniform response even on delivery failure: a 502 here vs 200 for
        // unknown identifiers would be an account-enumeration oracle.
        await ensureMinimumElapsed(startedAt, 250);
        res.json(uniformSuccess);
        return;
      }
    }

    await ensureMinimumElapsed(startedAt, 250);
    res.json(uniformSuccess);
  });

  router.post('/auth/reset-password', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const found = findUserByIdentifier(String(req.body?.identifier || ''));
    if (found.error) {
      res.status(400).json({ detail: found.error });
      return;
    }
    const otp = String(req.body?.otp || '').trim();
    if (!/^\d{6}$/.test(otp)) {
      res.status(422).json({ detail: 'Reset code must be a 6-digit number' });
      return;
    }
    const newPassword = String(req.body?.new_password || '');
    const pwErr = validatePasswordComplexity(newPassword);
    if (pwErr) {
      res.status(422).json({ detail: pwErr });
      return;
    }

    const uniformInvalid = 'Invalid or expired reset code.';
    // Always compute the candidate bcrypt hash before OTP/user checks so
    // invalid vs valid OTP attempts do not leak via bcrypt timing.
    const nextHash = await hashPassword(newPassword);
    const user = found.user;
    if (!user) {
      // Dummy OTP hash check so unknown accounts match known-account flow.
      timingSafeEqualHex(hashOtpForTarget('unknown', 'unknown@example.com', otp), '0'.repeat(64));
      await ensureMinimumElapsed(startedAt, 250);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    const candidateRow = store.passwordResetOtps
      .filter((o) => o.user_id === user.user_id && !o.used)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || String(b.id).localeCompare(String(a.id)))[0];

    if (!candidateRow) {
      timingSafeEqualHex(hashOtpForTarget(user.user_id, user.email || '', otp), '0'.repeat(64));
      await ensureMinimumElapsed(startedAt, 250);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    const boundHash = hashOtpForTarget(user.user_id, candidateRow.email, otp);
    const legacyHash = hashResetOtp(user.user_id, otp);
    const isExpired = Date.now() > new Date(candidateRow.expires_at).getTime();
    const isExhausted = candidateRow.attempts >= 5;
    const isMatch =
      !isExpired &&
      !isExhausted &&
      (timingSafeEqualHex(boundHash, candidateRow.otp_hash) ||
        timingSafeEqualHex(legacyHash, candidateRow.otp_hash));

    if (!isMatch) {
      const saved = await persistOrFail(res, () => {
        const row = store.passwordResetOtps.find((o) => String(o.id) === String(candidateRow.id));
        if (!row || row.used) return;
        if (Date.now() > new Date(row.expires_at).getTime() || row.attempts >= 5) {
          row.used = true;
          return;
        }
        row.attempts += 1;
        if (row.attempts >= 5) row.used = true;
      });
      if (!saved.ok) return;
      await ensureMinimumElapsed(startedAt, 250);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    // Atomically re-verify unused OTP inside serialized commitMutation to prevent race reuse.
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === user.user_id);
      if (!target) return { ok: false as const };
      const row = store.passwordResetOtps.find((o) => String(o.id) === String(candidateRow.id));
      if (!row || row.used || row.attempts >= 5 || Date.now() > new Date(row.expires_at).getTime()) {
        return { ok: false as const };
      }
      const stillMatches =
        timingSafeEqualHex(boundHash, row.otp_hash) || timingSafeEqualHex(legacyHash, row.otp_hash);
      if (!stillMatches) return { ok: false as const };

      target.password_hash = nextHash;
      target.token_version = (target.token_version ?? 1) + 1;
      revokeAllRefreshSessions(target);
      store.passwordResetOtps
        .filter((o) => o.user_id === target.user_id && !o.used)
        .forEach((o) => {
          o.used = true;
        });
      return { ok: true as const };
    });
    if (!saved.ok) return;
    if (!saved.value.ok) {
      await ensureMinimumElapsed(startedAt, 250);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    res.json({ message: 'Password reset successfully. You can now sign in.' });
  });

  // =========================================================
  // BUDGETS & CUSTOM CATEGORIES (server-synced per user)
  // =========================================================
  router.get(['/budgets', '/budgets/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const existing = store.budgets.find((b) => b.user_id === userId);
    if (!existing) {
      res.json({
        overall_limit: null,
        category_limits: {},
        custom_categories: [],
        updated_at: null,
      });
      return;
    }
    const hideBalances = hideBalancesRequested(req);
    // Hidden mode must never hand back masked category names ("rent [hidden]"):
    // the picker would offer them and saving would create polluted categories
    // like "rent hidden". Categories whose name embeds an amount are omitted
    // while hidden; unmasked names pass through unchanged.
    const unmasked = (name: string) => maskFreeTextAmounts(name) === name;
    res.json({
      overall_limit: hideBalances ? null : existing.overall_limit,
      category_limits: hideBalances
        ? Object.fromEntries(
            Object.keys(existing.category_limits || {})
              .filter(unmasked)
              .map((k) => [k, null]),
          )
        : existing.category_limits,
      custom_categories: hideBalances
        ? (existing.custom_categories || []).filter(unmasked)
        : existing.custom_categories,
      updated_at: existing.updated_at,
    });
  });

  router.put(['/budgets', '/budgets/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    // Hide-balances returns null limits; saving that payload would blank the
    // real limits. Reject edits while hidden instead of destroying data.
    if (hideBalancesRequested(req) || parseStrictBoolean(req.body?.hide_balances)) {
      res.status(409).json({
        detail: 'Show balances before editing budget limits.',
        code: 'balances_hidden',
      });
      return;
    }
    const userId = req.currentUser!.user_id;
    const body = req.body || {};

    const overallParsed = safeNonNegativeBudget(body.overall_limit);
    if (!overallParsed.ok) {
      res.status(422).json({ detail: 'Overall budget limit must be 0 or greater' });
      return;
    }

    // Explicit limits: oversized payloads are rejected with 422 instead of
    // being silently truncated (which used to drop categories without a trace).
    const nextCategoryLimits: Record<string, number | null> = {};
    if (body.category_limits !== undefined && body.category_limits !== null) {
      if (typeof body.category_limits !== 'object' || Array.isArray(body.category_limits)) {
        res.status(422).json({ detail: 'category_limits must be an object' });
        return;
      }
      const entries = Object.entries(body.category_limits as Record<string, unknown>);
      if (entries.length > 60) {
        res.status(422).json({ detail: 'Too many category limits (max 60)' });
        return;
      }
      for (const [rawKey, rawVal] of entries) {
        if (rejectIfOtpLeak(res, String(rawKey))) return;
        const key = cleanBudgetCategoryName(cleanManualText(String(rawKey)));
        if (!key) {
          res.status(422).json({ detail: `Invalid budget category name: "${String(rawKey).slice(0, 40)}"` });
          return;
        }
        const parsed = safeNonNegativeBudget(rawVal);
        if (!parsed.ok) {
          res.status(422).json({ detail: `Budget limit for "${key}" must be 0 or greater` });
          return;
        }
        nextCategoryLimits[key] = parsed.value;
      }
    }

    const nextCustomCategories: string[] = [];
    if (body.custom_categories !== undefined && body.custom_categories !== null) {
      if (!Array.isArray(body.custom_categories)) {
        res.status(422).json({ detail: 'custom_categories must be an array' });
        return;
      }
      if (body.custom_categories.length > 30) {
        res.status(422).json({ detail: 'Too many custom categories (max 30)' });
        return;
      }
      const seen = new Set<string>();
      for (const item of body.custom_categories) {
        if (rejectIfOtpLeak(res, String(item))) return;
        const cleaned = cleanBudgetCategoryName(cleanManualText(String(item)));
        if (!cleaned) {
          res.status(422).json({ detail: `Invalid custom category name: "${String(item).slice(0, 40)}"` });
          return;
        }
        if (!seen.has(cleaned)) {
          seen.add(cleaned);
          nextCustomCategories.push(cleaned);
        }
      }
    }
    // Keep custom categories and category limits in sync: a non-standard
    // category with a limit is also a custom category (and vice versa the
    // client can rely on custom_categories listing every custom bucket).
    for (const key of Object.keys(nextCategoryLimits)) {
      if (!STANDARD_EXPENSE_CATEGORIES.has(key) && !nextCustomCategories.includes(key)) {
        if (nextCustomCategories.length >= 30) {
          res.status(422).json({ detail: 'Too many custom categories (max 30)' });
          return;
        }
        nextCustomCategories.push(key);
      }
    }

    const nowIso = new Date().toISOString();
    const saved = await persistOrFail(res, () => {
      let existing = store.budgets.find((b) => b.user_id === userId);
      if (!existing) {
        existing = {
          id: store.nextId('budget'),
          user_id: userId,
          overall_limit: overallParsed.value,
          category_limits: nextCategoryLimits,
          custom_categories: nextCustomCategories,
          updated_at: nowIso,
        } satisfies UserBudgetRecord;
        store.budgets.push(existing);
      } else {
        existing.overall_limit = overallParsed.value;
        existing.category_limits = nextCategoryLimits;
        existing.custom_categories = nextCustomCategories;
        existing.updated_at = nowIso;
      }
      return existing;
    });
    if (!saved.ok) return;

    res.json({
      overall_limit: saved.value.overall_limit,
      category_limits: saved.value.category_limits,
      custom_categories: saved.value.custom_categories,
      updated_at: saved.value.updated_at,
    });
  });

  // =========================================================
  // INCOME ROUTES
  // =========================================================
  router.post(['/income', '/income/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (await handleIdempotency(req, res, 'POST:/income')) return;

    const amount = safePositiveNumber(req.body?.amount);
    if (!amount) {
      res.status(422).json({ detail: 'Amount must be greater than 0 and within valid bounds' });
      return;
    }
    const parsedDate = parseTransactionDateInput(req.body?.date);
    if (!parsedDate.ok) {
      res.status(422).json({ detail: 'Invalid transaction date' });
      return;
    }

    const source = cleanManualText(stripControlChars(req.body?.source || 'Salary').trim()).slice(0, 100) || 'Salary';
    const rawNote = req.body?.note;
    const note = rawNote ? cleanManualText(stripControlChars(rawNote).trim()).slice(0, 255) || null : null;
    if (rejectIfOtpLeak(res, source, note)) return;
    const userId = req.currentUser!.user_id;
    const createdAt = parsedDate.iso || new Date().toISOString();

    if (countUserRecords('incomes', userId) >= RECORD_QUOTAS.incomes) {
      res.status(422).json({ detail: 'Income record limit reached for this account.' });
      return;
    }
    const saved = await persistOrFail(res, () => {
      if (countUserRecords('incomes', userId) >= RECORD_QUOTAS.incomes) {
        return { quotaExceeded: true as const };
      }
      const record = {
        id: store.nextId('income'),
        user_id: userId,
        amount: Math.round(amount * 100) / 100,
        source,
        note,
        created_at: createdAt,
      };
      store.incomes.push(record);
      restoreNotificationLink(userId, req.body?.restore_notification_id ?? req.body?.notification_id, record.id, 'income');
      return { record };
    });
    if (!saved.ok) return;
    if ('quotaExceeded' in saved.value) {
      res.status(422).json({ detail: 'Income record limit reached for this account.' });
      return;
    }
    res.json(saved.value.record);
  });

  router.put('/income/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id);
    let nextSource: string | undefined;
    if (req.body?.source !== undefined && req.body?.source !== null) {
      const cleaned = cleanManualText(stripControlChars(req.body.source).trim()).slice(0, 100);
      if (!cleaned) {
        res.status(400).json({ detail: 'Income source cannot be empty' });
        return;
      }
      nextSource = cleaned;
    }
    let nextAmount: number | undefined;
    if (req.body?.amount !== undefined && req.body?.amount !== null) {
      const amount = safePositiveNumber(req.body.amount);
      if (!amount) {
        res.status(422).json({ detail: 'Amount must be greater than 0 and within valid bounds' });
        return;
      }
      nextAmount = Math.round(amount * 100) / 100;
    }
    const parsedDate = parseTransactionDateInput(req.body?.date);
    if (!parsedDate.ok) {
      res.status(422).json({ detail: 'Invalid transaction date' });
      return;
    }
    const hasNote = req.body?.note !== undefined;
    const nextNote = hasNote
      ? req.body.note
        ? cleanManualText(stripControlChars(req.body.note).trim()).slice(0, 255) || null
        : null
      : undefined;
    if (rejectIfOtpLeak(res, nextSource, nextNote)) return;

    const saved = await persistOrFail(res, () => {
      const inc = store.incomes.find(
        (i) => String(i.id) === id && i.user_id === req.currentUser!.user_id,
      );
      if (!inc) return null;
      if (nextSource !== undefined) inc.source = nextSource;
      if (nextAmount !== undefined) inc.amount = nextAmount;
      if (hasNote) inc.note = nextNote ?? null;
      if (parsedDate.iso) inc.created_at = parsedDate.iso;
      return inc;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Income not found' });
      return;
    }
    res.json(saved.value);
  });

  router.get(['/income', '/income/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const hideBalances = hideBalancesRequested(req);
    const visible = (text: string | null | undefined) =>
      (hideBalances ? maskFreeTextAmounts(text || '') : text || '').toLowerCase();
    const items = store.incomes
      .filter((i) => i.user_id === req.currentUser!.user_id && isInDateRange(i.created_at, parsedMonth.range))
      .filter(
        (i) =>
          !q ||
          visible(i.source).includes(q) ||
          visible(i.note).includes(q) ||
          (!hideBalances && String(i.amount).includes(q)),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || String(b.id).localeCompare(String(a.id)));
    sendPaginatedList<unknown>(
      req,
      res,
      hideBalances
        ? items.map((i) => ({ ...i, amount: null, source: maskFreeTextAmounts(i.source), note: i.note ? maskFreeTextAmounts(i.note) : i.note }))
        : items,
    );
  });

  router.delete('/income/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.incomes.findIndex(
        (i) => String(i.id) === id && i.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return null;
      const [removed] = store.incomes.splice(idx, 1);
      return { ...removed };
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Income not found' });
      return;
    }
    res.json({
      message: 'Income deleted successfully',
      undo_token: issueUndoToken(req.currentUser!.user_id, 'income', saved.value),
    });
  });

  // =========================================================
  // EXPENSE ROUTES
  // =========================================================
  router.post(['/expenses', '/expenses/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (await handleIdempotency(req, res, 'POST:/expenses')) return;

    const amount = safePositiveNumber(req.body?.amount);
    if (!amount) {
      res.status(422).json({ detail: 'Amount must be greater than 0' });
      return;
    }
    const category = canonicalExpenseCategory(cleanManualText(String(req.body?.category || '')));
    if (!category) {
      res.status(400).json({ detail: 'Category is required' });
      return;
    }
    const parsedDate = parseTransactionDateInput(req.body?.date);
    if (!parsedDate.ok) {
      res.status(422).json({ detail: 'Invalid transaction date' });
      return;
    }
    const rawDesc = req.body?.description;
    const description = rawDesc ? cleanManualText(stripControlChars(rawDesc).trim()).slice(0, 255) || null : null;
    if (rejectIfOtpLeak(res, category, description)) return;
    const userId = req.currentUser!.user_id;
    const createdAt = parsedDate.iso || new Date().toISOString();

    if (countUserRecords('expenses', userId) >= RECORD_QUOTAS.expenses) {
      res.status(422).json({ detail: 'Expense record limit reached for this account.' });
      return;
    }
    const saved = await persistOrFail(res, () => {
      if (countUserRecords('expenses', userId) >= RECORD_QUOTAS.expenses) {
        return { quotaExceeded: true as const };
      }
      ensureCustomCategorySynced(userId, category);
      const record = {
        id: store.nextId('expense'),
        user_id: userId,
        amount: Math.round(amount * 100) / 100,
        category,
        description,
        created_at: createdAt,
      };
      store.expenses.push(record);
      restoreNotificationLink(userId, req.body?.restore_notification_id ?? req.body?.notification_id, record.id, 'expense');
      return { record };
    });
    if (!saved.ok) return;
    if ('quotaExceeded' in saved.value) {
      res.status(422).json({ detail: 'Expense record limit reached for this account.' });
      return;
    }
    res.json(saved.value.record);
  });

  router.get(['/expenses', '/expenses/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const hideBalances = hideBalancesRequested(req);
    const visible = (text: string | null | undefined) =>
      (hideBalances ? maskFreeTextAmounts(text || '') : text || '').toLowerCase();
    const items = store.expenses
      .filter((e) => e.user_id === req.currentUser!.user_id && isInDateRange(e.created_at, parsedMonth.range))
      .filter(
        (e) =>
          !q ||
          visible(e.category).includes(q) ||
          visible(e.description).includes(q) ||
          (!hideBalances && String(e.amount).includes(q)) ||
          istDateOf(e.created_at).includes(q),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || String(b.id).localeCompare(String(a.id)));
    sendPaginatedList<unknown>(
      req,
      res,
      hideBalances
        ? items.map((e) => ({ ...e, amount: null, category: maskFreeTextAmounts(e.category), description: e.description ? maskFreeTextAmounts(e.description) : e.description }))
        : items,
    );
  });

  router.put('/expenses/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id);
    let nextCategory: string | undefined;
    if (req.body?.category !== undefined && req.body?.category !== null) {
      const cleanedCat = canonicalExpenseCategory(cleanManualText(String(req.body.category)));
      if (!cleanedCat) {
        res.status(400).json({ detail: 'Category cannot be empty' });
        return;
      }
      nextCategory = cleanedCat;
    }
    let nextAmount: number | undefined;
    if (req.body?.amount !== undefined && req.body?.amount !== null) {
      const amount = safePositiveNumber(req.body.amount);
      if (!amount) {
        res.status(422).json({ detail: 'Amount must be greater than 0' });
        return;
      }
      nextAmount = Math.round(amount * 100) / 100;
    }
    const parsedDate = parseTransactionDateInput(req.body?.date);
    if (!parsedDate.ok) {
      res.status(422).json({ detail: 'Invalid transaction date' });
      return;
    }
    const hasDesc = req.body?.description !== undefined;
    const nextDesc = hasDesc
      ? req.body.description
        ? cleanManualText(stripControlChars(req.body.description).trim()).slice(0, 255) || null
        : null
      : undefined;
    if (rejectIfOtpLeak(res, nextCategory, nextDesc)) return;

    const saved = await persistOrFail(res, () => {
      const expense = store.expenses.find(
        (e) => String(e.id) === id && e.user_id === req.currentUser!.user_id,
      );
      if (!expense) return null;
      if (nextCategory !== undefined) {
        expense.category = nextCategory;
        ensureCustomCategorySynced(req.currentUser!.user_id, nextCategory);
      }
      if (nextAmount !== undefined) expense.amount = nextAmount;
      if (hasDesc) expense.description = nextDesc ?? null;
      if (parsedDate.iso) expense.created_at = parsedDate.iso;
      return expense;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Expense not found' });
      return;
    }
    res.json(saved.value);
  });

  router.delete('/expenses/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.expenses.findIndex(
        (e) => String(e.id) === id && e.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return null;
      const [removed] = store.expenses.splice(idx, 1);
      return { ...removed };
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Expense not found' });
      return;
    }
    res.json({
      message: 'Expense deleted successfully',
      undo_token: issueUndoToken(req.currentUser!.user_id, 'expense', saved.value),
    });
  });

  // Restore a just-deleted transaction exactly (same id/date/linkage).
  // Works while balances are hidden because the amount never round-trips
  // through the client.
  router.post('/transactions/undo', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (await handleIdempotency(req, res, 'POST:/transactions/undo')) return;
    const token = String(req.body?.undo_token || '');
    const entry = token ? undoTokens.get(token) : undefined;
    if (!entry || entry.userId !== req.currentUser!.user_id || entry.expiresAt <= Date.now()) {
      if (entry && entry.expiresAt <= Date.now()) undoTokens.delete(token);
      res.status(410).json({ detail: 'Undo window has expired.' });
      return;
    }
    const saved = await persistOrFail(res, () => {
      const list = entry.type === 'income' ? store.incomes : store.expenses;
      if (list.some((r) => String(r.id) === String(entry.record.id) && r.user_id === entry.userId)) {
        return { restored: entry.record, already: true as const };
      }
      const kind = entry.type === 'income' ? 'incomes' : 'expenses';
      if (countUserRecords(kind, entry.userId) >= RECORD_QUOTAS[kind]) {
        return { quotaExceeded: true as const };
      }
      const record = { ...entry.record };
      (list as unknown as Array<Record<string, unknown>>).push(record);
      if (entry.type === 'expense') {
        ensureCustomCategorySynced(entry.userId, String(record.category || 'other'));
      }
      return { restored: record, already: false as const };
    });
    if (!saved.ok) return;
    if ('quotaExceeded' in saved.value) {
      res.status(422).json({ detail: 'Record limit reached for this account.' });
      return;
    }
    undoTokens.delete(token);
    const restored = { ...saved.value.restored } as Record<string, unknown>;
    if (hideBalancesRequested(req)) {
      restored.amount = null;
      for (const field of ['category', 'description', 'source', 'note'] as const) {
        if (typeof restored[field] === 'string') {
          restored[field] = maskFreeTextAmounts(restored[field] as string);
        }
      }
    }
    res.json({ message: 'Transaction restored', transaction: restored, type: entry.type });
  });

  // =========================================================
  // TRANSACTIONS (UNIFIED LEDGER + FULL CSV EXPORT)
  // =========================================================
  router.get('/transactions/export.csv', requireAuth, requireVerifiedEmail, (req: AuthenticatedRequest, res: Response) => {
    if (rejectHiddenExport(req, res)) return;
    const userId = req.currentUser!.user_id;
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const month = parsedMonth.month;
    const range = parsedMonth.range;
    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const allRows = [
      ...incomes.map((inc) => ({
        date: istDateOf(inc.created_at),
        type: 'Income',
        category: hideBalancesRequested(req)
          ? maskFreeTextAmounts(exportSafeText(inc.source, 'Income'))
          : exportSafeText(inc.source, 'Income'),
        description: hideBalancesRequested(req)
          ? maskFreeTextAmounts(exportSafeText(inc.note, ''))
          : exportSafeText(inc.note, ''),
        amount: hideBalancesRequested(req) ? '' : inc.amount.toFixed(2),
        created_at: inc.created_at,
      })),
      ...expenses.map((exp) => ({
        date: istDateOf(exp.created_at),
        type: 'Expense',
        category: hideBalancesRequested(req)
          ? maskFreeTextAmounts(exportSafeText(exp.category, 'other'))
          : exportSafeText(exp.category, 'other'),
        description: hideBalancesRequested(req)
          ? maskFreeTextAmounts(exportSafeText(exp.description, ''))
          : exportSafeText(exp.description, ''),
        amount: hideBalancesRequested(req) ? '' : exp.amount.toFixed(2),
        created_at: exp.created_at,
      })),
    ].sort((a, b) => b.created_at.localeCompare(a.created_at));

    const lines = [
      'Date,Type,Category/Source,Description,Amount (INR)',
      ...allRows.map((r) =>
        [
          escapeCsvCell(r.date),
          escapeCsvCell(r.type),
          escapeCsvCell(r.category),
          escapeCsvCell(r.description),
          escapeCsvCell(r.amount),
        ].join(','),
      ),
    ];

    const safeMonth = month ? `-${month}` : '-all';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Total-Count', String(allRows.length));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kuberix-transactions${safeMonth}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  router.get(['/transactions', '/transactions/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const range = parsedMonth.range;
    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const hideBalances = hideBalancesRequested(req);
    const notificationByTxId = new Map<string, number | string>();
    for (const n of store.notifications) {
      if (n.user_id === userId && n.status === 'created' && n.linked_tx_id !== null && n.linked_tx_id !== undefined) {
        notificationByTxId.set(String(n.linked_tx_id), n.id);
      }
    }
    const transactions = [
      ...incomes.map((inc) => ({
        id: inc.id,
        type: 'income' as const,
        title: hideBalances ? maskFreeTextAmounts(inc.source || 'Income') : inc.source || 'Income',
        description: hideBalances ? maskFreeTextAmounts(inc.note || 'Income received') : inc.note || 'Income received',
        amount: hideBalances ? null : inc.amount,
        created_at: inc.created_at,
        source: hideBalances ? maskFreeTextAmounts(inc.source) : inc.source,
        note: hideBalances && inc.note ? maskFreeTextAmounts(inc.note) : inc.note,
        notification_id: notificationByTxId.get(String(inc.id)) ?? null,
      })),
      ...expenses.map((exp) => ({
        id: exp.id,
        type: 'expense' as const,
        title: hideBalances ? maskFreeTextAmounts(exp.category) : exp.category,
        description: hideBalances ? maskFreeTextAmounts(exp.description || 'No description') : exp.description || 'No description',
        amount: hideBalances ? null : exp.amount,
        created_at: exp.created_at,
        category: hideBalances ? maskFreeTextAmounts(exp.category) : exp.category,
        note: hideBalances && exp.description ? maskFreeTextAmounts(exp.description) : exp.description,
        notification_id: notificationByTxId.get(String(exp.id)) ?? null,
      })),
    ].sort(
      (a, b) =>
        (b.created_at || '').localeCompare(a.created_at || '') ||
        String(b.id).localeCompare(String(a.id)),
    );

    // Server-side Activity search across the whole ledger (not just the
    // page the client happened to load).
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const typeFilter = req.query.type === 'income' || req.query.type === 'expense' ? req.query.type : null;
    const filtered = transactions.filter((t) => {
      if (typeFilter && t.type !== typeFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (!hideBalances && t.amount !== null && String(t.amount).includes(q)) ||
        istDateOf(t.created_at).includes(q)
      );
    });

    const page = paginateItems(filtered, req, 250, 500);
    res.setHeader('X-Total-Count', String(page.total));
    res.setHeader('X-Limit', String(page.limit));
    res.setHeader('X-Offset', String(page.offset));
    res.setHeader('X-Has-More', String(page.hasMore));
    res.json({
      total: page.total,
      limit: page.limit,
      offset: page.offset,
      has_more: page.hasMore,
      transactions: page.slice,
    });
  });

  // =========================================================
  // DASHBOARD & ANALYTICS
  // =========================================================
  router.get(['/dashboard', '/dashboard/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const month = parsedMonth.month;
    const range = parsedMonth.range;

    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const totalIncome = incomes.reduce((s, i) => s + i.amount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const balance = totalIncome - totalExpenses;

    // Case-variant categories ("Food" vs "food") sum into one bucket (Map avoids __proto__/constructor collisions).
    const catMap = new Map<string, number>();
    expenses.forEach((e) => {
      const key = categoryKey(e.category);
      catMap.set(key, (catMap.get(key) || 0) + e.amount);
    });

    // Dedicated current-IST-month & all-time totals so Monthly Budgets remain
    // accurate even when ?month= is switched.
    const allUserIncomes = store.incomes.filter((i) => i.user_id === userId);
    const allUserExpenses = store.expenses.filter((e) => e.user_id === userId);
    const allTimeSavings =
      allUserIncomes.reduce((s, i) => s + i.amount, 0) -
      allUserExpenses.reduce((s, e) => s + e.amount, 0);

    const curMonthParsed = parseMonthQuery(istCurrentMonth());
    const curMonthRange = curMonthParsed.ok ? curMonthParsed.range : null;
    const curMonthExpenses = month === istCurrentMonth()
      ? expenses
      : allUserExpenses.filter((e) => isInDateRange(e.created_at, curMonthRange));
    const currentMonthExpensesTotal = curMonthExpenses.reduce((s, e) => s + e.amount, 0);
    const curCatMap = new Map<string, number>();
    curMonthExpenses.forEach((e) => {
      const key = categoryKey(e.category);
      curCatMap.set(key, (curCatMap.get(key) || 0) + e.amount);
    });

    const hideBalances = hideBalancesRequested(req);
    const maskNum = (n: number) => (hideBalances ? null : n);
    res.json({
      month,
      balances_hidden: hideBalances,
      total_income: maskNum(totalIncome),
      total_expenses: maskNum(totalExpenses),
      balance: maskNum(balance),
      savings: maskNum(balance),
      expense_categories: Array.from(catMap.entries()).map(([category, amount]) => ({ category: hideBalances ? maskFreeTextAmounts(category) : category, amount: maskNum(amount) })),
      all_time_savings: maskNum(allTimeSavings),
      current_month_expenses: maskNum(currentMonthExpensesTotal),
      current_month_categories: Array.from(curCatMap.entries()).map(([category, amount]) => ({ category: hideBalances ? maskFreeTextAmounts(category) : category, amount: maskNum(amount) })),
    });
  });

  router.get(['/analytics', '/analytics/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const month = parsedMonth.month;
    const range = parsedMonth.range;

    const allIncomes = store.incomes.filter((i) => i.user_id === userId);
    const allExpenses = store.expenses.filter((e) => e.user_id === userId);

    const incomes = allIncomes.filter((i) => isInDateRange(i.created_at, range));
    const expenses = allExpenses.filter((e) => isInDateRange(e.created_at, range));

    const totalIncome = incomes.reduce((s, i) => s + i.amount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);

    const catMap = new Map<string, number>();
    expenses.forEach((e) => {
      const key = categoryKey(e.category);
      catMap.set(key, (catMap.get(key) || 0) + e.amount);
    });
    const allCategories = Array.from(catMap.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
    const categories = allCategories.slice(0, 50);

    const monthlyIncMap = new Map<string, number>();
    allIncomes.forEach((i) => {
      const m = istMonthOf(i.created_at);
      monthlyIncMap.set(m, (monthlyIncMap.get(m) || 0) + i.amount);
    });
    const monthlyExpMap = new Map<string, number>();
    allExpenses.forEach((e) => {
      const m = istMonthOf(e.created_at);
      monthlyExpMap.set(m, (monthlyExpMap.get(m) || 0) + e.amount);
    });

    let previousMonth: string | null = null;
    let previousExpenses = 0;
    let difference = 0;
    let percentageChange: number | null = 0;

    if (month && range) {
      previousMonth = previousMonthOf(month);
      const prevRange = parseMonthQuery(previousMonth).ok
        ? (parseMonthQuery(previousMonth) as { range: { start: Date; end: Date } | null }).range
        : null;
      previousExpenses = allExpenses
        .filter((e) => isInDateRange(e.created_at, prevRange))
        .reduce((s, e) => s + e.amount, 0);
      difference = totalExpenses - previousExpenses;
      if (previousExpenses > 0) {
        percentageChange = Math.round((difference / previousExpenses) * 1000) / 10;
      } else if (totalExpenses > 0) {
        percentageChange = null;
      }
    }

    const hideBalances = hideBalancesRequested(req);
    const maskNum = (n: number) => (hideBalances ? null : n);
    res.json({
      month,
      balances_hidden: hideBalances,
      total_income: maskNum(totalIncome),
      total_expenses: maskNum(totalExpenses),
      savings: maskNum(totalIncome - totalExpenses),
      total_transactions: incomes.length + expenses.length,
      income_transactions: incomes.length,
      expense_transactions: expenses.length,
      highest_spending_category: categories[0] ? { category: hideBalances ? maskFreeTextAmounts(categories[0].category) : categories[0].category, amount: maskNum(categories[0].amount) } : null,
      expense_categories: categories.map((c) => ({ category: hideBalances ? maskFreeTextAmounts(c.category) : c.category, amount: maskNum(c.amount) })),
      categories_truncated: allCategories.length > categories.length,
      monthly_income: Array.from(monthlyIncMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-24)
        .map(([m, amount]) => ({ month: m, amount: maskNum(amount) })),
      monthly_expenses: Array.from(monthlyExpMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-24)
        .map(([m, amount]) => ({ month: m, amount: maskNum(amount) })),
      monthly_comparison: {
        current_month: month,
        previous_month: previousMonth,
        current_expenses: maskNum(totalExpenses),
        previous_expenses: maskNum(previousExpenses),
        difference: maskNum(difference),
        percentage_change: hideBalances ? null : percentageChange,
      },
    });
  });

  // =========================================================
  // INSIGHTS & AI ADVISOR
  // =========================================================
  router.get(['/insights', '/insights/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const parsedMonth = parseMonthQuery(req.query.month);
    if (!parsedMonth.ok) {
      sendInvalidMonth(res);
      return;
    }
    const month = parsedMonth.month || istCurrentMonth();
    const range = parsedMonth.month
      ? parsedMonth.range
      : (parseMonthQuery(month) as { range: { start: Date; end: Date } | null }).range;

    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const totalIncome = incomes.reduce((s, i) => s + i.amount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const netSavings = Math.max(0, totalIncome - totalExpenses);
    const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 1000) / 10 : 0;

    const insights: Array<{ icon: string; type: string; title: string; message: string }> = [];
    if (totalIncome > 0) {
      if (totalExpenses > totalIncome) {
        insights.push({
          icon: '!',
          type: 'danger',
          title: 'Cashflow Deficit Warning',
          message: `You have spent ₹${(totalExpenses - totalIncome).toLocaleString('en-IN')} more than your income in ${month}.`,
        });
      } else if (savingsRate >= 30) {
        insights.push({
          icon: '*',
          type: 'success',
          title: 'Excellent Savings Pace',
          message: `Your savings rate is ${savingsRate}% (₹${netSavings.toLocaleString('en-IN')} retained).`,
        });
      } else {
        insights.push({
          icon: '+',
          type: savingsRate >= 15 ? 'info' : 'warning',
          title: savingsRate >= 15 ? 'Healthy Savings Margin' : 'Low Savings Rate',
          message: `You are retaining ${savingsRate}% of your income in ${month}.`,
        });
      }
    }

    const hideBalances = hideBalancesRequested(req);
    res.json({
      month,
      balances_hidden: hideBalances,
      total_income: hideBalances ? null : totalIncome,
      total_expenses: hideBalances ? null : totalExpenses,
      net_savings: hideBalances ? null : netSavings,
      savings_rate: hideBalances ? null : savingsRate,
      insights: hideBalances
        ? insights.map((i) => ({ ...i, message: 'Balances are hidden. Show balances to view amounts.' }))
        : insights,
    });
  });

  const advisorHandler = async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    const userId = req.currentUser?.user_id || '';
    const isDemo = Boolean(req.currentUser?.is_demo);

    const clientCtx = body.client_financial_context || {};
    const clampMoney = (v: unknown): number => {
      const n = Number(v ?? 0);
      return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_MONEY_AMOUNT * 1000) : 0;
    };
    let totalIncome = clampMoney(clientCtx.total_income ?? body.total_income);
    let totalExpenses = clampMoney(clientCtx.total_expenses ?? body.total_expenses);
    let topCat = String(clientCtx.top_category || 'discretionary').slice(0, 60);
    let topCatAmount = clampMoney(clientCtx.top_category_amount);
    const userBudget = store.budgets.find((b) => b.user_id === userId);
    const requestedMonth = typeof body.month === 'string' ? body.month.trim() : '';
    let advisorRange: { start: Date; end: Date } | null = null;
    let isAllTimeScope = false;
    if (requestedMonth === 'all') {
      isAllTimeScope = true;
      advisorRange = null;
    } else if (requestedMonth) {
      const parsedMonth = parseMonthQuery(requestedMonth);
      if (!parsedMonth.ok) {
        sendInvalidMonth(res);
        return;
      }
      advisorRange = parsedMonth.range;
    } else {
      const currentMonth = istCurrentMonth();
      advisorRange = (parseMonthQuery(currentMonth) as { range: { start: Date; end: Date } | null }).range;
    }

    const overallLimit = isAllTimeScope
      ? 0
      : userBudget && userBudget.overall_limit !== null
        ? userBudget.overall_limit
        : clampMoney(clientCtx.overall_budget_limit);
    let categoriesBreakdown: Record<string, number> =
      clientCtx.categories_breakdown && typeof clientCtx.categories_breakdown === 'object'
        ? Object.fromEntries(
            Object.entries(clientCtx.categories_breakdown as Record<string, unknown>)
              .slice(0, 20)
              .map(([k, v]) => [String(k).slice(0, 40), clampMoney(v)]),
          )
        : {};

    if (!isDemo && userId) {
      const dbExpenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, advisorRange));
      const dbIncomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, advisorRange));
      totalIncome = dbIncomes.reduce((s, i) => s + i.amount, 0);
      totalExpenses = dbExpenses.reduce((s, e) => s + e.amount, 0);
      const catMap = new Map<string, number>();
      dbExpenses.forEach((e) => {
        const cat = categoryKey(e.category || 'other');
        catMap.set(cat, (catMap.get(cat) || 0) + e.amount);
      });
      const safeBreakdown: Record<string, number> = Object.create(null);
      for (const [k, v] of catMap.entries()) {
        if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') safeBreakdown[k] = v;
      }
      categoriesBreakdown = safeBreakdown;
      const entries = Array.from(catMap.entries());
      if (entries.length > 0) {
        entries.sort((a, b) => b[1] - a[1]);
        topCat = entries[0][0];
        topCatAmount = entries[0][1];
      } else {
        topCat = 'discretionary';
        topCatAmount = 0;
      }
    }

    const history = Array.isArray(body.history)
      ? body.history.slice(-6).map((m: { role?: string; content?: string }) => ({
          role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
          content: String(m.content || '').slice(0, 1000),
        }))
      : [];
    const queryText =
      String(body.message || body.question || '').trim().slice(0, 2000) ||
      'How can I improve my financial health?';

    const abort = attachClientAbort(res);
    const consumeAiQuota =
      typeof (res.locals as { consumeAiQuota?: unknown }).consumeAiQuota === 'function'
        ? (res.locals as { consumeAiQuota: () => Promise<boolean> }).consumeAiQuota
        : undefined;
    try {
      const result = await queryGeminiAdvisor(
        queryText,
        history,
        {
          total_income: totalIncome,
          total_expenses: totalExpenses,
          top_category: topCat,
          top_category_amount: topCatAmount,
          overall_budget_limit: overallLimit,
          categories_breakdown: categoriesBreakdown,
        },
        abort.signal,
        consumeAiQuota,
        { hideBalances: hideBalancesRequested(req) || parseStrictBoolean(body.hide_balances) },
      );
      if (abort.signal.aborted || res.writableEnded) return;
      res.json(result);
    } catch (err) {
      if (abort.signal.aborted || res.writableEnded) return;
      if (err instanceof Error && err.message === 'AI_QUOTA_EXCEEDED') {
        res.status(429).json({
          detail: 'Daily AI assistant & scanning limit reached for your account. Resets at midnight IST.',
        });
        return;
      }
      throw err;
    }
  };

  router.post('/insights/advisor/chat', requireAuth, advisorHandler);
  router.post('/insights/advisor', requireAuth, advisorHandler);

  // =========================================================
  // IMPORTS (RECEIPT OCR & BANK STATEMENTS)
  // =========================================================
  router.post('/imports/scan-receipt', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const imageData = String(req.body?.image_data || '');
    if (imageData.length < 32 || imageData.length > 8_000_000) {
      res.status(400).json({ detail: 'Invalid receipt image payload' });
      return;
    }
    const abort = attachClientAbort(res);
    const consumeAiQuota =
      typeof (res.locals as { consumeAiQuota?: unknown }).consumeAiQuota === 'function'
        ? (res.locals as { consumeAiQuota: () => Promise<boolean> }).consumeAiQuota
        : undefined;
    try {
      const result = await extractUpiOrReceipt(imageData, abort.signal, consumeAiQuota);
      if (abort.signal.aborted || res.writableEnded) return;
      // Hide-balances masking is display-only (frontend masks category/
      // description and uses password inputs). Never mutate parsed fields
      // here: the client commits these exact values, so masking them would
      // permanently destroy the original text and break import dedup.
      res.json(result);
    } catch (err) {
      if (abort.signal.aborted || res.writableEnded) return;
      const msg = err instanceof Error ? err.message : 'Receipt scan failed';
      const statusCode = msg.includes('Daily AI') ? 429 : msg.includes('Invalid') || msg.includes('must be an image') ? 400 : 502;
      res.status(statusCode).json({ detail: statusCode === 502 ? `AI scanner unavailable: ${msg}` : msg });
    }
  });

  router.post('/imports/parse-statement', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const fileName = String(req.body?.file_name || '').trim();
    const fileData = String(req.body?.file_data || '');
    if (!fileName || fileData.length < 20 || fileData.length > 14_000_000) {
      res.status(400).json({ detail: 'Invalid statement file payload' });
      return;
    }
    const abort = attachClientAbort(res);
    const consumeAiQuota =
      typeof (res.locals as { consumeAiQuota?: unknown }).consumeAiQuota === 'function'
        ? (res.locals as { consumeAiQuota: () => Promise<boolean> }).consumeAiQuota
        : undefined;
    try {
      const result = await parseBankStatement(fileName, fileData, abort.signal, consumeAiQuota);
      if (abort.signal.aborted || res.writableEnded) return;
      // Display-only masking happens in the frontend; parsed rows keep their
      // original category/description so commit + dedup use real values.
      if (result.transactions.length === 0) {
        res.status(422).json({
          detail: 'No transactions could be extracted from this statement. Check the file format and try again.',
        });
        return;
      }
      res.json(result);
    } catch (err) {
      if (abort.signal.aborted || res.writableEnded) return;
      const msg = err instanceof Error ? err.message : 'Statement parse failed';
      const statusCode = msg.includes('Daily AI') ? 429 : msg.includes('Unsupported') || msg.includes('Invalid') ? 400 : 502;
      res.status(statusCode).json({ detail: statusCode === 502 ? `Statement parser failed: ${msg}` : msg });
    }
  });

  router.post('/imports/commit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (await handleIdempotency(req, res, 'POST:/imports/commit')) return;

    const items = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
    if (items.length === 0 || items.length > 200) {
      res.status(400).json({ detail: 'Provide between 1 and 200 transactions to import' });
      return;
    }

    // Write-side OTP block: reject any batch containing OTP/verification-code strings verbatim.
    for (const item of items) {
      const rawCat = item?.category ? stripControlChars(item.category).trim() : '';
      const rawDesc = item?.description ? stripControlChars(item.description).trim() : '';
      if (rejectIfOtpLeak(res, rawCat, rawDesc)) return;
    }

    const userId = req.currentUser!.user_id;
    const saved = await persistOrFail(res, () => {
      let incomeCount = 0;
      let expenseCount = 0;
      let skippedDuplicates = 0;
      let skippedInvalid = 0;
      let skippedQuota = 0;
      let incomeTotal = countUserRecords('incomes', userId);
      let expenseTotal = countUserRecords('expenses', userId);

      const existingKeys = new Set<string>();
      for (const inc of store.incomes) {
        if (inc.user_id !== userId) continue;
        existingKeys.add(
          `income|${istDateOf(inc.created_at)}|${Math.round(inc.amount * 100)}|${categoryKey(inc.source)}|${(inc.note || '').trim().toLowerCase()}`,
        );
      }
      for (const exp of store.expenses) {
        if (exp.user_id !== userId) continue;
        existingKeys.add(
          `expense|${istDateOf(exp.created_at)}|${Math.round(exp.amount * 100)}|${categoryKey(exp.category)}|${(exp.description || '').trim().toLowerCase()}`,
        );
      }

      for (const item of items) {
        const amount = safePositiveNumber(item?.amount);
        const txType = item?.type === 'income' ? 'income' : item?.type === 'expense' ? 'expense' : null;
        if (!amount || !txType) {
          skippedInvalid += 1;
          continue;
        }
        const rawDate = typeof item.date === 'string' && item.date.trim() ? item.date.trim() : null;
        const normDate = rawDate ? normalizeDateStr(rawDate) : null;
        if (rawDate && !normDate) {
          skippedInvalid += 1;
          continue;
        }

        const createdAt = normDate ? new Date(`${normDate}T12:00:00.000Z`).toISOString() : new Date().toISOString();
        const dateKey = istDateOf(createdAt);
        const roundedAmt = Math.round(amount * 100) / 100;
        const amtCents = Math.round(roundedAmt * 100);
        const cleanDesc = item.description
          ? cleanManualText(stripControlChars(item.description).trim()).slice(0, 255) || null
          : null;
        const cleanCat = normalizeCategory(
          cleanManualText(stripControlChars(item.category || cleanDesc || '')),
          txType,
        );

        const key = `${txType}|${dateKey}|${amtCents}|${categoryKey(cleanCat)}|${(cleanDesc || '').trim().toLowerCase()}`;

        if (existingKeys.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        if (txType === 'income' && incomeTotal >= RECORD_QUOTAS.incomes) {
          skippedQuota += 1;
          continue;
        }
        if (txType === 'expense' && expenseTotal >= RECORD_QUOTAS.expenses) {
          skippedQuota += 1;
          continue;
        }
        existingKeys.add(key);

        if (txType === 'income') {
          incomeTotal += 1;
          store.incomes.push({
            id: store.nextId('income'),
            user_id: userId,
            amount: roundedAmt,
            source: cleanCat,
            note: cleanDesc,
            created_at: createdAt,
          });
          incomeCount += 1;
        } else {
          expenseTotal += 1;
          ensureCustomCategorySynced(userId, cleanCat);
          store.expenses.push({
            id: store.nextId('expense'),
            user_id: userId,
            amount: roundedAmt,
            category: cleanCat,
            description: cleanDesc,
            created_at: createdAt,
          });
          expenseCount += 1;
        }
      }
      return { incomeCount, expenseCount, skippedDuplicates, skippedInvalid, skippedQuota };
    });
    if (!saved.ok) return;

    const payload = {
      imported_count: saved.value.incomeCount + saved.value.expenseCount,
      income_count: saved.value.incomeCount,
      expense_count: saved.value.expenseCount,
      skipped_duplicates: saved.value.skippedDuplicates,
      skipped_invalid: saved.value.skippedInvalid,
      skipped_quota: saved.value.skippedQuota,
      message: `Imported ${saved.value.incomeCount + saved.value.expenseCount} transactions${
        saved.value.skippedDuplicates ? ` (${saved.value.skippedDuplicates} duplicates skipped)` : ' successfully'
      }`,
    };
    res.json(payload);
  });

  // =========================================================
  // AUTO-TRACK NOTIFICATIONS
  // =========================================================
  router.post('/notifications/ingest', requireAutoTrackAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (await handleIdempotency(req, res, 'POST:/notifications/ingest')) return;
    const text = String(req.body?.text || '').trim();
    if (text.length < 3 || text.length > 2500) {
      res.status(422).json({ detail: 'Notification text must be between 3 and 2500 characters' });
      return;
    }
    const rawTs = Number(req.body?.timestamp_ms);
    const dryRun = parseStrictBoolean(req.body?.dry_run);
    const pkg = String(req.body?.package_name || 'unknown').slice(0, 150);
    const appName = String(req.body?.app_name || '').slice(0, 100);
    const title = String(req.body?.title || '').slice(0, 255);
    const eventTs = Number.isFinite(rawTs) ? rawTs : Date.now();

    const suppressAmounts = hideBalancesRequested(req) || parseStrictBoolean(req.body?.hide_balances);
    const shapeIngestResult = <T extends { notification_body?: string | null; transaction?: unknown }>(result: T): T => {
      if (!suppressAmounts) return result;
      return {
        ...result,
        notification_body: 'Auto-track update recorded (amount hidden).',
        transaction:
          result.transaction && typeof result.transaction === 'object'
            ? { ...(result.transaction as Record<string, unknown>), amount: null }
            : result.transaction,
      };
    };

    if (dryRun) {
      const preview = processAndIngestNotification(
        store,
        req.currentUser!.user_id,
        pkg,
        appName,
        title,
        text,
        eventTs,
        { dryRun: true },
      );
      res.json(shapeIngestResult(preview));
      return;
    }

    const saved = await persistOrFail(res, () =>
      processAndIngestNotification(store, req.currentUser!.user_id, pkg, appName, title, text, eventTs),
    );
    if (!saved.ok) return;
    res.json(shapeIngestResult(saved.value));
  });

  router.get('/notifications/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const hideBalances = hideBalancesRequested(req);
    // Always return redacted snippets (never raw OTPs/PINs/cards, even with include_raw=1).

    const userRows = store.notifications
      .filter((n) => n.user_id === userId)
      .sort(
        (a, b) =>
          b.received_at.localeCompare(a.received_at) || String(b.id).localeCompare(String(a.id)),
      );
    const createdRows = userRows.filter((n) => n.status === 'created');
    const createdCount = createdRows.length;
    const dedupCount = userRows.filter((n) => n.status === 'deduplicated').length;
    const ignoredCount = userRows.filter((n) => n.status === 'ignored').length;

    const incomeIds = new Set(store.incomes.filter((i) => i.user_id === userId).map((i) => String(i.id)));
    const expenseIds = new Set(store.expenses.filter((e) => e.user_id === userId).map((e) => String(e.id)));
    const linkedExists = (row: (typeof userRows)[number]): boolean | null => {
      if (row.status !== 'created' || row.linked_tx_id === null) return null;
      if (row.tx_type === 'income') return incomeIds.has(String(row.linked_tx_id));
      if (row.tx_type === 'expense') return expenseIds.has(String(row.linked_tx_id));
      return null;
    };
    const orphanedCount = createdRows.filter((row) => linkedExists(row) === false).length;
    const sumCreated = (txType: string): number =>
      Math.round(
        createdRows
          .filter((row) => row.tx_type === txType && linkedExists(row) === true)
          .reduce((sum, row) => sum + (row.amount || 0), 0) * 100,
      ) / 100;

    const page = paginateItems(userRows, req, 30, 100);
    res.setHeader('X-Total-Count', String(page.total));
    res.setHeader('X-Limit', String(page.limit));
    res.setHeader('X-Offset', String(page.offset));
    res.setHeader('X-Has-More', String(page.hasMore));

    const logs = page.slice.map((row) => {
      const exists = linkedExists(row);
      return {
        id: row.id,
        package_name: canonicalAutoTrackPackage(row.package_name),
        app_name: canonicalAutoTrackApp(row.package_name, row.source_kind),
        source_kind: row.source_kind,
        title: null,
        raw_text: hideBalances ? '[hidden]' : AUTO_TRACK_RAW_PLACEHOLDER,
        utr_ref: maskUtrForDisplay(row.utr_ref),
        tx_type: row.tx_type,
        amount: hideBalances ? null : row.amount,
        category: row.category
          ? hideBalances
            ? maskFreeTextAmounts(exportSafeText(row.category, row.tx_type === 'income' ? 'Other' : 'other'))
            : exportSafeText(row.category, row.tx_type === 'income' ? 'Other' : 'other')
          : null,
        counterparty: row.counterparty
          ? hideBalances
            ? maskFreeTextAmounts(sanitizeStoredOtpText(row.counterparty, row.app_name))
            : sanitizeStoredOtpText(row.counterparty, row.app_name)
          : null,
        status: row.status,
        dedup_reason: sanitizeDedupReason(row.dedup_reason),
        linked_tx_id: row.linked_tx_id,
        linked_tx_exists: exists,
        reconciled: row.status !== 'created' ? null : exists === true,
        received_at: row.received_at,
      };
    });

    res.json({
      created_count: createdCount,
      deduplicated_count: dedupCount,
      ignored_count: ignoredCount,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
      has_more: page.hasMore,
      // Reconciliation: what Auto-Track actually added to the ledger vs what
      // it merely captured, so the UI can explain any mismatch with totals.
      reconciliation: {
        created_income_total: hideBalances ? null : sumCreated('income'),
        created_expense_total: hideBalances ? null : sumCreated('expense'),
        orphaned_created_count: orphanedCount,
        balances_hidden: hideBalances,
      },
      logs,
    });
  });

  router.delete('/notifications/logs/:captureId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const captureId = String(req.params.captureId);
    const saved = await persistOrFail(res, () => {
      const idx = store.notifications.findIndex((n) => String(n.id) === captureId && n.user_id === userId);
      if (idx < 0) return { notFound: true as const };

      const row = store.notifications[idx];
      let deletedTx = false;
      if (row.status === 'created' && row.linked_tx_id !== null) {
        if (row.tx_type === 'income') {
          const incIdx = store.incomes.findIndex((i) => String(i.id) === String(row.linked_tx_id) && i.user_id === userId);
          if (incIdx >= 0) {
            store.incomes.splice(incIdx, 1);
            deletedTx = true;
          }
        } else if (row.tx_type === 'expense') {
          const expIdx = store.expenses.findIndex((e) => String(e.id) === String(row.linked_tx_id) && e.user_id === userId);
          if (expIdx >= 0) {
            store.expenses.splice(expIdx, 1);
            deletedTx = true;
          }
        }
        store.notifications = store.notifications.filter(
          (n) => !(n.user_id === userId && String(n.linked_capture_id) === String(row.id)),
        );
      }

      store.notifications = store.notifications.filter((n) => !(String(n.id) === captureId && n.user_id === userId));
      return { deletedTx };
    });
    if (!saved.ok) return;
    if ('notFound' in saved.value) {
      res.status(404).json({ detail: 'Notification capture log not found' });
      return;
    }
    res.json({
      message: saved.value.deletedTx
        ? 'Captured notification and linked transaction removed'
        : 'Capture log removed',
      deleted_transaction: saved.value.deletedTx,
    });
  });

  // =========================================================
  // INVESTMENTS / PORTFOLIO & MARKET (CURRENTLY COMING SOON)
  // =========================================================
  const investDisabledHandler = (_req: AuthenticatedRequest, res: Response) => {
    res.status(410).json({ detail: 'Investments feature is coming soon and currently disabled.' });
  };
  router.use(['/holdings', '/watchlist', '/market'], requireAuth, investDisabledHandler);

  return router;
}

export default createApiRouter;
