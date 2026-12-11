import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  commitMutation,
  deleteUserRecords,
  getIdempotentResponse,
  getStoreStatus,
  isInDateRange,
  parseMonthRange,
  saveIdempotentResponse,
  store,
  toPublicUser,
  type HoldingRecord,
  type UserBudgetRecord,
  type UserRecord,
  type WatchlistRecord,
} from './store.ts';
import {
  DUMMY_PASSWORD_HASH,
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  createAccessToken,
  createRefreshToken,
  generateUserId,
  hashIdentifierForRateLimit,
  hashPassword,
  hashResetOtp,
  isValidEmail,
  normalizePhone,
  optionalAuth,
  parseCookies,
  parseStrictBoolean,
  phoneEquals,
  requireAuth,
  setRefreshCookie,
  validatePasswordComplexity,
  verifyPassword,
  verifyRefreshToken,
  type AuthenticatedRequest,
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
import { maskUtrForDisplay, processAndIngestNotification } from './notifications.ts';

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

function normalizeCurrencyCode(raw: unknown): string {
  const cleaned = String(raw || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : 'INR';
}

function parseTransactionDateInput(raw: unknown): { ok: true; iso: string | null } | { ok: false } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, iso: null };
  }
  const norm = normalizeDateStr(String(raw));
  if (!norm) return { ok: false };
  const today = new Date().toISOString().slice(0, 10);
  if (norm === today) {
    return { ok: true, iso: new Date().toISOString() };
  }
  return { ok: true, iso: new Date(`${norm}T12:00:00.000Z`).toISOString() };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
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

function getIdempotencyScope(req: AuthenticatedRequest, routeTag: string): string | null {
  const raw = req.header('Idempotency-Key') || req.header('X-Idempotency-Key') || '';
  const cleaned = raw.trim();
  if (cleaned.length < 8 || cleaned.length > 128) return null;
  const userId = req.currentUser?.user_id || 'anon';
  return `${userId}:${routeTag}:${cleaned}`;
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

export function createApiRouter(): Router {
  const router = Router();
  const forgotCooldownMap = new Map<string, number>();

  // =========================================================
  // HEALTH (minimal payload — no backend or commit SHA leakage)
  // =========================================================
  const healthHandler = (_req: Request, res: Response) => {
    const status = getStoreStatus();
    const isProdDegraded = process.env.NODE_ENV === 'production' && status.backend === 'memory';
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
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const emailRaw = String(body.email || '').trim().toLowerCase();
    const phoneRaw = String(body.phone || '');
    const password = String(body.password || '');

    if (!name || name.length > 100) {
      res.status(400).json({ detail: 'Name is required' });
      return;
    }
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

    const saved = await persistOrFail(res, () => {
      if (
        store.users.some((u) => u.email === emailRaw) ||
        store.users.some((u) => phoneEquals(u.phone, phoneNorm.value))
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
        password_hash: passwordHash,
        profile_photo: null,
        token_version: 1,
        created_at: createdAt,
      };
      store.users.push(created);
      return { user: created };
    });
    if (!saved.ok) return;
    if ('conflict' in saved.value) {
      res.status(409).json({
        detail: 'Unable to create account with the provided details. Try signing in or resetting your password.',
      });
      return;
    }
    const newUser = saved.value.user;

    const rememberMe = parseStrictBoolean(body.remember_me);
    const accessToken = createAccessToken({
      sub: newUser.user_id,
      email: newUser.email,
      phone: newUser.phone,
      tv: newUser.token_version ?? 1,
      rm: rememberMe,
    });
    const refreshToken = createRefreshToken({
      sub: newUser.user_id,
      tv: newUser.token_version ?? 1,
      rm: rememberMe,
    });
    setRefreshCookie(req, res, refreshToken, rememberMe);

    res.status(201).json({
      access_token: accessToken,
      token_type: 'bearer',
      user: toPublicUser(newUser),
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

    const accessToken = createAccessToken({
      sub: user.user_id,
      email: user.email,
      phone: user.phone,
      tv: user.token_version ?? 1,
      rm: rememberMe,
    });
    const refreshToken = createRefreshToken({
      sub: user.user_id,
      tv: user.token_version ?? 1,
      rm: rememberMe,
    });
    setRefreshCookie(req, res, refreshToken, rememberMe);

    res.json({
      access_token: accessToken,
      token_type: 'bearer',
      user: toPublicUser(user),
    });
  });

  router.post('/auth/refresh', (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const rawRefresh = cookies[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      res.status(200).json({ authenticated: false, access_token: null });
      return;
    }
    const verified = verifyRefreshToken(rawRefresh);
    if (!verified) {
      clearRefreshCookie(req, res);
      res.status(401).json({ detail: 'Session expired. Please sign in again.' });
      return;
    }
    const user = store.users.find((u) => u.user_id === verified.user_id);
    if (!user || (user.token_version ?? 1) !== verified.token_version) {
      clearRefreshCookie(req, res);
      res.status(401).json({ detail: 'Session revoked. Please sign in again.' });
      return;
    }

    const nextAccess = createAccessToken({
      sub: user.user_id,
      email: user.email,
      phone: user.phone,
      tv: user.token_version ?? 1,
      rm: verified.rm,
    });
    const nextRefresh = createRefreshToken({
      sub: user.user_id,
      tv: user.token_version ?? 1,
      rm: verified.rm,
    });
    setRefreshCookie(req, res, nextRefresh, verified.rm);

    res.json({
      access_token: nextAccess,
      token_type: 'bearer',
      user: toPublicUser(user),
    });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return false;
      target.token_version = (target.token_version ?? 1) + 1;
      return true;
    });
    if (!saved.ok) return;
    clearRefreshCookie(req, res);
    res.json({ message: 'Signed out cleanly' });
  });

  router.post('/auth/revoke-sessions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return false;
      target.token_version = (target.token_version ?? 1) + 1;
      return true;
    });
    if (!saved.ok) return;
    clearRefreshCookie(req, res);
    res.json({ message: 'All active sessions have been signed out' });
  });

  router.get('/auth/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const user = store.users.find((u) => u.user_id === userId);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    const budget = store.budgets.find((b) => b.user_id === userId) || null;
    const payload = {
      exported_at: new Date().toISOString(),
      user: toPublicUser(user),
      incomes: store.incomes.filter((i) => i.user_id === userId),
      expenses: store.expenses.filter((e) => e.user_id === userId),
      holdings: store.holdings.filter((h) => h.user_id === userId),
      watchlist: store.watchlist.filter((w) => w.user_id === userId),
      budgets: budget
        ? {
            overall_limit: budget.overall_limit,
            category_limits: budget.category_limits,
            custom_categories: budget.custom_categories,
            updated_at: budget.updated_at,
          }
        : null,
    };
    res.setHeader('Content-Disposition', 'attachment; filename="kuberix-account-export.json"');
    res.json(payload);
  });

  router.delete('/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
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
    if (!user || !user.email) {
      res.status(400).json({ detail: 'No email address associated with this account' });
      return;
    }
    if (user.email_verified && !user.pending_email) {
      res.json({ message: 'Your email address is already verified.', already_verified: true });
      return;
    }

    const targetEmail = user.pending_email || user.email;
    const nowMs = Date.now();
    const otpCode = String(crypto.randomInt(100000, 1000000));

    const reserved = await persistOrFail(res, () => {
      const latest = store.emailVerificationOtps
        .filter((o) => o.user_id === user.user_id && !o.used)
        .sort((a, b) => b.id - a.id)[0];
      if (latest) {
        const elapsedSec = (nowMs - new Date(latest.created_at).getTime()) / 1000;
        if (elapsedSec < 45) {
          return { waitSec: Math.max(1, Math.floor(45 - elapsedSec)) };
        }
      }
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
        otp_hash: hashResetOtp(user.user_id, otpCode),
        attempts: 0,
        used: false,
        expires_at: new Date(nowMs + 15 * 60 * 1000).toISOString(),
        created_at: new Date(nowMs).toISOString(),
      });
      return { otpId };
    });
    if (!reserved.ok) return;
    if ('waitSec' in reserved.value) {
      res.status(429).json({
        detail: `Please wait ${reserved.value.waitSec}s before requesting another verification code.`,
      });
      return;
    }

    if (isEmailServiceConfigured()) {
      try {
        await sendContactVerificationEmail(targetEmail, user.name, otpCode);
      } catch {
        await persistOrFail(res, () => {
          const row = store.emailVerificationOtps.find((o) => o.id === (reserved.value as { otpId: number }).otpId);
          if (row) row.used = true;
        });
        if (!res.headersSent) {
          res.status(502).json({ detail: 'Could not deliver verification email. Please try again shortly.' });
        }
        return;
      }
      res.json({ message: 'Verification code sent to your email address.', expires_in_minutes: 15 });
      return;
    }

    if (process.env.NODE_ENV === 'production') {
      await persistOrFail(res, () => {
        const row = store.emailVerificationOtps.find((o) => o.id === (reserved.value as { otpId: number }).otpId);
        if (row) row.used = true;
      });
      if (!res.headersSent) {
        res.status(503).json({ detail: 'Email verification service is temporarily unavailable.' });
      }
      return;
    }

    res.json({
      message: 'Verification code generated (email delivery is not configured in local dev).',
      expires_in_minutes: 15,
    });
  });

  router.post('/auth/verify-contact/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const otp = String(req.body?.otp || '').trim();
    if (!/^\d{6}$/.test(otp)) {
      res.status(422).json({ detail: 'Verification code must be a 6-digit number' });
      return;
    }
    const expectedHash = hashResetOtp(userId, otp);
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === userId);
      if (!target) return { error: 'Account not found', status: 404 as const };
      const row = store.emailVerificationOtps
        .filter((o) => o.user_id === userId && !o.used)
        .sort((a, b) => b.id - a.id)[0];
      if (!row || Date.now() > new Date(row.expires_at).getTime() || row.attempts >= 5) {
        if (row) row.used = true;
        return { error: 'Invalid or expired verification code.', status: 400 as const };
      }
      const match =
        expectedHash.length === row.otp_hash.length &&
        crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(row.otp_hash));
      if (!match) {
        row.attempts += 1;
        if (row.attempts >= 5) row.used = true;
        return { error: 'Invalid or expired verification code.', status: 400 as const };
      }
      if (target.pending_email && target.pending_email === row.email) {
        if (store.users.some((u) => u.email === target.pending_email && u.user_id !== target.user_id)) {
          return { error: 'Unable to verify this email address.', status: 409 as const };
        }
        target.email = target.pending_email;
        target.pending_email = null;
      }
      target.email_verified = true;
      row.used = true;
      return { user: target };
    });
    if (!saved.ok) return;
    if ('error' in saved.value) {
      res.status(saved.value.status).json({ detail: saved.value.error });
      return;
    }
    res.json({
      message: 'Email verified successfully.',
      user: toPublicUser(saved.value.user),
    });
  });

  router.put('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = store.users.find((u) => u.user_id === req.currentUser?.user_id);
    if (!user) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phoneNorm = normalizePhone(String(body.phone || ''));

    if (!name || name.length > 100) {
      res.status(400).json({ detail: 'Name is required (max 100 chars)' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ detail: 'Please enter a valid email address (max 150 chars)' });
      return;
    }
    if (phoneNorm.error || !phoneNorm.value) {
      res.status(400).json({ detail: phoneNorm.error || 'Phone number is required' });
      return;
    }

    const emailChanging = user.email !== email;
    const phoneChanging = !phoneEquals(user.phone, phoneNorm.value);
    const contactChanging = emailChanging || phoneChanging;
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

    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return { notFound: true as const };
      if (store.users.some((u) => u.email === email && u.user_id !== target.user_id)) {
        return { conflict: 'Unable to update contact details with those values.' as const };
      }
      if (store.users.some((u) => phoneEquals(u.phone, phoneNorm.value) && u.user_id !== target.user_id)) {
        return { conflict: 'Unable to update contact details with those values.' as const };
      }
      target.name = name;
      target.email = email;
      target.phone = phoneNorm.value;
      if (emailChanging) {
        target.email_verified = false;
        target.pending_email = null;
      }
      if (contactChanging) {
        target.token_version = (target.token_version ?? 1) + 1;
      }
      return { user: target };
    });
    if (!saved.ok) return;
    if ('notFound' in saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    if ('conflict' in saved.value) {
      res.status(409).json({ detail: saved.value.conflict });
      return;
    }

    const updatedUser = saved.value.user;
    if (contactChanging) {
      // Preserve caller's original remember-me preference; never silently escalate to 30d
      const rememberMe = req.currentUser?.rm === true;
      const freshToken = createAccessToken({
        sub: updatedUser.user_id,
        email: updatedUser.email,
        phone: updatedUser.phone,
        tv: updatedUser.token_version ?? 1,
        rm: rememberMe,
      });
      const freshRefresh = createRefreshToken({
        sub: updatedUser.user_id,
        tv: updatedUser.token_version ?? 1,
        rm: rememberMe,
      });
      setRefreshCookie(req, res, freshRefresh, rememberMe);
      res.json({ ...toPublicUser(updatedUser), access_token: freshToken });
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
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === req.currentUser?.user_id);
      if (!target) return null;
      target.password_hash = nextHash;
      target.token_version = (target.token_version ?? 1) + 1;
      return target;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Account not found' });
      return;
    }
    // Preserve caller's existing remember-me preference; never silently escalate to 30d
    const rememberMe = req.currentUser?.rm === true;
    const freshToken = createAccessToken({
      sub: saved.value.user_id,
      email: saved.value.email,
      phone: saved.value.phone,
      tv: saved.value.token_version,
      rm: rememberMe,
    });
    const freshRefresh = createRefreshToken({
      sub: saved.value.user_id,
      tv: saved.value.token_version,
      rm: rememberMe,
    });
    setRefreshCookie(req, res, freshRefresh, rememberMe);
    res.json({ message: 'Password updated successfully', access_token: freshToken });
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
      await ensureMinimumElapsed(startedAt, 200);
      res.json(uniformSuccess);
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const reserved = await persistOrFail(res, () => {
      store.passwordResetOtps
        .filter((o) => o.user_id === user.user_id && !o.used)
        .forEach((o) => {
          o.used = true;
        });
      const otpId = store.nextId('otp');
      store.passwordResetOtps.push({
        id: otpId,
        user_id: user.user_id,
        email: user.email!,
        otp_hash: hashResetOtp(user.user_id, otpCode),
        attempts: 0,
        used: false,
        expires_at: new Date(nowMs + 10 * 60 * 1000).toISOString(),
        created_at: new Date(nowMs).toISOString(),
      });
      return { otpId };
    });
    if (!reserved.ok) return;

    try {
      await sendPasswordResetEmail(user.email, user.name, otpCode);
    } catch (err) {
      // Suppress provider failure details to avoid account existence enumeration
      console.error('[auth] Password reset email delivery failed:', err instanceof Error ? err.message : err);
      await commitMutation(() => {
        const row = store.passwordResetOtps.find((o) => o.id === reserved.value.otpId);
        if (row) row.used = true;
      }).catch(() => {});
    }

    await ensureMinimumElapsed(startedAt, 200);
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
    const user = found.user;
    if (!user) {
      await ensureMinimumElapsed(startedAt, 180);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    const candidateRow = store.passwordResetOtps
      .filter((o) => o.user_id === user.user_id && !o.used)
      .sort((a, b) => b.id - a.id)[0];

    if (!candidateRow) {
      await ensureMinimumElapsed(startedAt, 180);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    const expectedHash = hashResetOtp(user.user_id, otp);
    const isExpired = Date.now() > new Date(candidateRow.expires_at).getTime();
    const isExhausted = candidateRow.attempts >= 5;
    const isMatch =
      !isExpired &&
      !isExhausted &&
      expectedHash.length === candidateRow.otp_hash.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(candidateRow.otp_hash));

    if (!isMatch) {
      const saved = await persistOrFail(res, () => {
        const row = store.passwordResetOtps.find((o) => o.id === candidateRow.id);
        if (!row || row.used) return;
        if (Date.now() > new Date(row.expires_at).getTime() || row.attempts >= 5) {
          row.used = true;
          return;
        }
        row.attempts += 1;
        if (row.attempts >= 5) row.used = true;
      });
      if (!saved.ok) return;
      await ensureMinimumElapsed(startedAt, 180);
      res.status(400).json({ detail: uniformInvalid });
      return;
    }

    // Hash password outside mutex, then atomically re-verify unused OTP inside serialized commitMutation
    // to eliminate parallel OTP reuse race conditions.
    const nextHash = await hashPassword(newPassword);
    const saved = await persistOrFail(res, () => {
      const target = store.users.find((u) => u.user_id === user.user_id);
      if (!target) return { ok: false as const };
      const row = store.passwordResetOtps.find((o) => o.id === candidateRow.id);
      if (!row || row.used || row.attempts >= 5 || Date.now() > new Date(row.expires_at).getTime()) {
        return { ok: false as const };
      }
      const stillMatches =
        expectedHash.length === row.otp_hash.length &&
        crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(row.otp_hash));
      if (!stillMatches) return { ok: false as const };

      target.password_hash = nextHash;
      target.token_version = (target.token_version ?? 1) + 1;
      store.passwordResetOtps
        .filter((o) => o.user_id === target.user_id && !o.used)
        .forEach((o) => {
          o.used = true;
        });
      return { ok: true as const };
    });
    if (!saved.ok) return;
    if (!saved.value.ok) {
      await ensureMinimumElapsed(startedAt, 180);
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
    res.json({
      overall_limit: existing.overall_limit,
      category_limits: existing.category_limits,
      custom_categories: existing.custom_categories,
      updated_at: existing.updated_at,
    });
  });

  router.put(['/budgets', '/budgets/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const body = req.body || {};

    const overallParsed = safeNonNegativeBudget(body.overall_limit);
    if (!overallParsed.ok) {
      res.status(422).json({ detail: 'Overall budget limit must be 0 or greater' });
      return;
    }

    const nextCategoryLimits: Record<string, number | null> = {};
    if (body.category_limits && typeof body.category_limits === 'object' && !Array.isArray(body.category_limits)) {
      const entries = Object.entries(body.category_limits as Record<string, unknown>).slice(0, 60);
      for (const [rawKey, rawVal] of entries) {
        const key = String(rawKey || '').trim().toLowerCase().slice(0, 40);
        if (!key) continue;
        const parsed = safeNonNegativeBudget(rawVal);
        if (!parsed.ok) {
          res.status(422).json({ detail: `Budget limit for "${key}" must be 0 or greater` });
          return;
        }
        nextCategoryLimits[key] = parsed.value;
      }
    }

    const nextCustomCategories: string[] = [];
    if (Array.isArray(body.custom_categories)) {
      const seen = new Set<string>();
      for (const item of body.custom_categories.slice(0, 30)) {
        const cleaned = String(item || '').trim().toLowerCase().replace(/[^a-z0-9 &_-]/g, '').slice(0, 40);
        if (cleaned && !seen.has(cleaned)) {
          seen.add(cleaned);
          nextCustomCategories.push(cleaned);
        }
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
    const idemScope = getIdempotencyScope(req, 'POST:/income');
    if (idemScope) {
      const cached = getIdempotentResponse(idemScope);
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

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

    const source = String(req.body?.source || 'Salary').trim().slice(0, 100) || 'Salary';
    const rawNote = req.body?.note;
    const note = rawNote ? String(rawNote).trim().slice(0, 255) || null : null;
    const userId = req.currentUser!.user_id;
    const createdAt = parsedDate.iso || new Date().toISOString();

    const saved = await persistOrFail(res, () => {
      const record = {
        id: store.nextId('income'),
        user_id: userId,
        amount: Math.round(amount * 100) / 100,
        source,
        note,
        created_at: createdAt,
      };
      store.incomes.push(record);
      return record;
    });
    if (!saved.ok) return;
    if (idemScope) saveIdempotentResponse(idemScope, 200, saved.value);
    res.json(saved.value);
  });

  router.put('/income/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    let nextSource: string | undefined;
    if (req.body?.source !== undefined && req.body?.source !== null) {
      const cleaned = String(req.body.source).trim().slice(0, 100);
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
    const nextNote = hasNote ? (req.body.note ? String(req.body.note).trim().slice(0, 255) || null : null) : undefined;

    const saved = await persistOrFail(res, () => {
      const inc = store.incomes.find(
        (i) => i.id === id && i.user_id === req.currentUser!.user_id,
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
    const range = parseMonthRange(typeof req.query.month === 'string' ? req.query.month : null);
    const items = store.incomes
      .filter((i) => i.user_id === req.currentUser!.user_id && isInDateRange(i.created_at, range))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    sendPaginatedList(req, res, items);
  });

  router.delete('/income/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.incomes.findIndex(
        (i) => i.id === id && i.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return false;
      store.incomes.splice(idx, 1);
      return true;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Income not found' });
      return;
    }
    res.json({ message: 'Income deleted successfully' });
  });

  // =========================================================
  // EXPENSE ROUTES
  // =========================================================
  router.post(['/expenses', '/expenses/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const idemScope = getIdempotencyScope(req, 'POST:/expenses');
    if (idemScope) {
      const cached = getIdempotentResponse(idemScope);
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

    const amount = safePositiveNumber(req.body?.amount);
    if (!amount) {
      res.status(422).json({ detail: 'Amount must be greater than 0' });
      return;
    }
    const category = String(req.body?.category || '').trim().slice(0, 100);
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
    const description = rawDesc ? String(rawDesc).trim().slice(0, 255) || null : null;
    const userId = req.currentUser!.user_id;
    const createdAt = parsedDate.iso || new Date().toISOString();

    const saved = await persistOrFail(res, () => {
      const record = {
        id: store.nextId('expense'),
        user_id: userId,
        amount: Math.round(amount * 100) / 100,
        category,
        description,
        created_at: createdAt,
      };
      store.expenses.push(record);
      return record;
    });
    if (!saved.ok) return;
    if (idemScope) saveIdempotentResponse(idemScope, 200, saved.value);
    res.json(saved.value);
  });

  router.get(['/expenses', '/expenses/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const range = parseMonthRange(typeof req.query.month === 'string' ? req.query.month : null);
    const items = store.expenses
      .filter((e) => e.user_id === req.currentUser!.user_id && isInDateRange(e.created_at, range))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    sendPaginatedList(req, res, items);
  });

  router.put('/expenses/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    let nextCategory: string | undefined;
    if (req.body?.category !== undefined && req.body?.category !== null) {
      const cleanedCat = String(req.body.category).trim().slice(0, 100);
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
      ? (req.body.description ? String(req.body.description).trim().slice(0, 255) || null : null)
      : undefined;

    const saved = await persistOrFail(res, () => {
      const expense = store.expenses.find(
        (e) => e.id === id && e.user_id === req.currentUser!.user_id,
      );
      if (!expense) return null;
      if (nextCategory !== undefined) expense.category = nextCategory;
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
    const id = Number(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.expenses.findIndex(
        (e) => e.id === id && e.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return false;
      store.expenses.splice(idx, 1);
      return true;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Expense not found' });
      return;
    }
    res.json({ message: 'Expense deleted successfully' });
  });

  // =========================================================
  // TRANSACTIONS (UNIFIED LEDGER + FULL CSV EXPORT)
  // =========================================================
  router.get('/transactions/export.csv', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const month = typeof req.query.month === 'string' ? req.query.month : null;
    const range = parseMonthRange(month);
    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const allRows = [
      ...incomes.map((inc) => ({
        date: inc.created_at.slice(0, 10),
        type: 'Income',
        category: inc.source || 'Income',
        description: inc.note || '',
        amount: inc.amount.toFixed(2),
        created_at: inc.created_at,
      })),
      ...expenses.map((exp) => ({
        date: exp.created_at.slice(0, 10),
        type: 'Expense',
        category: exp.category,
        description: exp.description || '',
        amount: exp.amount.toFixed(2),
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

    const safeMonth = month && /^\d{4}-\d{2}$/.test(month) ? `-${month}` : '-all';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kuberix-transactions${safeMonth}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  router.get(['/transactions', '/transactions/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const range = parseMonthRange(typeof req.query.month === 'string' ? req.query.month : null);
    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const transactions = [
      ...incomes.map((inc) => ({
        id: inc.id,
        type: 'income' as const,
        title: inc.source || 'Income',
        description: inc.note || 'Income received',
        amount: inc.amount,
        created_at: inc.created_at,
      })),
      ...expenses.map((exp) => ({
        id: exp.id,
        type: 'expense' as const,
        title: exp.category,
        description: exp.description || 'No description',
        amount: exp.amount,
        created_at: exp.created_at,
      })),
    ].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

    const page = paginateItems(transactions, req, 250, 500);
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
    const month = typeof req.query.month === 'string' ? req.query.month : null;
    const range = parseMonthRange(month);

    const incomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, range));
    const expenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, range));

    const totalIncome = incomes.reduce((s, i) => s + i.amount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const balance = totalIncome - totalExpenses;

    const catMap: Record<string, number> = {};
    expenses.forEach((e) => {
      catMap[e.category] = (catMap[e.category] || 0) + e.amount;
    });

    res.json({
      month,
      total_income: totalIncome,
      total_expenses: totalExpenses,
      balance,
      savings: balance,
      expense_categories: Object.entries(catMap).map(([category, amount]) => ({ category, amount })),
    });
  });

  router.get(['/analytics', '/analytics/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const month = typeof req.query.month === 'string' ? req.query.month : null;
    const range = parseMonthRange(month);

    const allIncomes = store.incomes.filter((i) => i.user_id === userId);
    const allExpenses = store.expenses.filter((e) => e.user_id === userId);

    const incomes = allIncomes.filter((i) => isInDateRange(i.created_at, range));
    const expenses = allExpenses.filter((e) => isInDateRange(e.created_at, range));

    const totalIncome = incomes.reduce((s, i) => s + i.amount, 0);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);

    const catMap: Record<string, number> = {};
    expenses.forEach((e) => {
      catMap[e.category] = (catMap[e.category] || 0) + e.amount;
    });
    const categories = Object.entries(catMap)
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);

    const monthlyIncMap: Record<string, number> = {};
    allIncomes.forEach((i) => {
      const m = i.created_at.slice(0, 7);
      monthlyIncMap[m] = (monthlyIncMap[m] || 0) + i.amount;
    });
    const monthlyExpMap: Record<string, number> = {};
    allExpenses.forEach((e) => {
      const m = e.created_at.slice(0, 7);
      monthlyExpMap[m] = (monthlyExpMap[m] || 0) + e.amount;
    });

    let previousMonth: string | null = null;
    let previousExpenses = 0;
    let difference = 0;
    let percentageChange: number | null = 0;

    if (month && range) {
      const prevDate = new Date(Date.UTC(range.start.getUTCFullYear(), range.start.getUTCMonth() - 1, 1));
      previousMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
      const prevRange = parseMonthRange(previousMonth);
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

    res.json({
      month,
      total_income: totalIncome,
      total_expenses: totalExpenses,
      savings: totalIncome - totalExpenses,
      total_transactions: incomes.length + expenses.length,
      income_transactions: incomes.length,
      expense_transactions: expenses.length,
      highest_spending_category: categories[0] || null,
      expense_categories: categories,
      monthly_income: Object.entries(monthlyIncMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([m, amount]) => ({ month: m, amount })),
      monthly_expenses: Object.entries(monthlyExpMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([m, amount]) => ({ month: m, amount })),
      monthly_comparison: {
        current_month: month,
        previous_month: previousMonth,
        current_expenses: totalExpenses,
        previous_expenses: previousExpenses,
        difference,
        percentage_change: percentageChange,
      },
    });
  });

  // =========================================================
  // INSIGHTS & AI ADVISOR
  // =========================================================
  router.get(['/insights', '/insights/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const now = new Date();
    const defaultMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : defaultMonth;
    const range = parseMonthRange(month);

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

    res.json({
      month,
      total_income: totalIncome,
      total_expenses: totalExpenses,
      net_savings: netSavings,
      savings_rate: savingsRate,
      insights,
    });
  });

  const advisorHandler = async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    const userId = req.currentUser?.user_id || '';
    const isDemo = Boolean(req.currentUser?.is_demo);

    const clientCtx = body.client_financial_context || {};
    let totalIncome = Number(clientCtx.total_income ?? body.total_income ?? 0);
    let totalExpenses = Number(clientCtx.total_expenses ?? body.total_expenses ?? 0);
    let topCat = String(clientCtx.top_category || 'discretionary');
    let topCatAmount = Number(clientCtx.top_category_amount || 0);
    const userBudget = store.budgets.find((b) => b.user_id === userId);
    const overallLimit =
      userBudget && userBudget.overall_limit !== null
        ? userBudget.overall_limit
        : Number(clientCtx.overall_budget_limit ?? 0);
    let categoriesBreakdown: Record<string, number> = clientCtx.categories_breakdown || {};

    if (!isDemo && userId) {
      const now = new Date();
      const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      const monthRange = parseMonthRange(currentMonth);
      const dbExpenses = store.expenses.filter((e) => e.user_id === userId && isInDateRange(e.created_at, monthRange));
      const dbIncomes = store.incomes.filter((i) => i.user_id === userId && isInDateRange(i.created_at, monthRange));
      totalIncome = dbIncomes.reduce((s, i) => s + i.amount, 0);
      totalExpenses = dbExpenses.reduce((s, e) => s + e.amount, 0);
      const catMap: Record<string, number> = {};
      dbExpenses.forEach((e) => {
        const cat = e.category || 'other';
        catMap[cat] = (catMap[cat] || 0) + e.amount;
      });
      categoriesBreakdown = catMap;
      const entries = Object.entries(catMap);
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
      ? body.history.map((m: { role?: string; content?: string }) => ({
          role: String(m.role || 'user'),
          content: String(m.content || ''),
        }))
      : [];
    const queryText = String(body.message || body.question || '').trim() || 'How can I improve my financial health?';

    const abort = attachClientAbort(res);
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
    );
    if (abort.signal.aborted || res.writableEnded) return;
    res.json(result);
  };

  router.post('/insights/advisor/chat', optionalAuth, advisorHandler);
  router.post('/insights/advisor', optionalAuth, advisorHandler);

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
    try {
      const result = await extractUpiOrReceipt(imageData, abort.signal);
      if (abort.signal.aborted || res.writableEnded) return;
      res.json(result);
    } catch (err) {
      if (abort.signal.aborted || res.writableEnded) return;
      const msg = err instanceof Error ? err.message : 'Receipt scan failed';
      const statusCode = msg.includes('Invalid') || msg.includes('must be an image') ? 400 : 502;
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
    try {
      const result = await parseBankStatement(fileName, fileData, abort.signal);
      if (abort.signal.aborted || res.writableEnded) return;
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
      const statusCode = msg.includes('Unsupported') || msg.includes('Invalid') ? 400 : 502;
      res.status(statusCode).json({ detail: statusCode === 502 ? `Statement parser failed: ${msg}` : msg });
    }
  });

  router.post('/imports/commit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const idemScope = getIdempotencyScope(req, 'POST:/imports/commit');
    if (idemScope) {
      const cached = getIdempotentResponse(idemScope);
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

    const items = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
    if (items.length === 0 || items.length > 200) {
      res.status(400).json({ detail: 'Provide between 1 and 200 transactions to import' });
      return;
    }

    const userId = req.currentUser!.user_id;
    const saved = await persistOrFail(res, () => {
      let incomeCount = 0;
      let expenseCount = 0;
      let skippedDuplicates = 0;
      let skippedInvalid = 0;

      const existingKeys = new Set<string>();
      for (const inc of store.incomes) {
        if (inc.user_id !== userId) continue;
        existingKeys.add(
          `income|${inc.created_at.slice(0, 10)}|${Math.round(inc.amount * 100)}|${inc.source.toLowerCase()}`,
        );
      }
      for (const exp of store.expenses) {
        if (exp.user_id !== userId) continue;
        existingKeys.add(
          `expense|${exp.created_at.slice(0, 10)}|${Math.round(exp.amount * 100)}|${exp.category.toLowerCase()}|${(exp.description || '').toLowerCase()}`,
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
        const dateKey = createdAt.slice(0, 10);
        const roundedAmt = Math.round(amount * 100) / 100;
        const amtCents = Math.round(roundedAmt * 100);
        const cleanCat = normalizeCategory(String(item.category || ''), txType);
        const cleanDesc = item.description ? String(item.description).trim().slice(0, 255) || null : null;

        const key =
          txType === 'income'
            ? `income|${dateKey}|${amtCents}|${cleanCat.toLowerCase()}`
            : `expense|${dateKey}|${amtCents}|${cleanCat.toLowerCase()}|${(cleanDesc || '').toLowerCase()}`;

        if (existingKeys.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        existingKeys.add(key);

        if (txType === 'income') {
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
      return { incomeCount, expenseCount, skippedDuplicates, skippedInvalid };
    });
    if (!saved.ok) return;

    const payload = {
      imported_count: saved.value.incomeCount + saved.value.expenseCount,
      income_count: saved.value.incomeCount,
      expense_count: saved.value.expenseCount,
      skipped_duplicates: saved.value.skippedDuplicates,
      skipped_invalid: saved.value.skippedInvalid,
      message: `Imported ${saved.value.incomeCount + saved.value.expenseCount} transactions${
        saved.value.skippedDuplicates ? ` (${saved.value.skippedDuplicates} duplicates skipped)` : ' successfully'
      }`,
    };
    if (idemScope) saveIdempotentResponse(idemScope, 200, payload);
    res.json(payload);
  });

  // =========================================================
  // AUTO-TRACK NOTIFICATIONS
  // =========================================================
  router.post('/notifications/ingest', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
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
      res.json(preview);
      return;
    }

    const saved = await persistOrFail(res, () =>
      processAndIngestNotification(store, req.currentUser!.user_id, pkg, appName, title, text, eventTs),
    );
    if (!saved.ok) return;
    res.json(saved.value);
  });

  router.get('/notifications/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const rawLimit = Number(req.query.limit || 30);
    const safeLimit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : 30, 100));

    const userRows = store.notifications.filter((n) => n.user_id === userId);
    const createdCount = userRows.filter((n) => n.status === 'created').length;
    const dedupCount = userRows.filter((n) => n.status === 'deduplicated').length;
    const logs = userRows
      .sort((a, b) => b.id - a.id)
      .slice(0, safeLimit)
      .map((row) => ({
        id: row.id,
        package_name: row.package_name,
        app_name: row.app_name,
        source_kind: row.source_kind,
        title: row.title,
        raw_text: row.raw_text,
        utr_ref: maskUtrForDisplay(row.utr_ref),
        tx_type: row.tx_type,
        amount: row.amount,
        category: row.category,
        counterparty: row.counterparty,
        status: row.status,
        dedup_reason: row.dedup_reason,
        linked_tx_id: row.linked_tx_id,
        received_at: row.received_at,
      }));

    res.json({
      created_count: createdCount,
      deduplicated_count: dedupCount,
      logs,
    });
  });

  router.delete('/notifications/logs/:captureId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.currentUser!.user_id;
    const captureId = Number(req.params.captureId);
    const saved = await persistOrFail(res, () => {
      const idx = store.notifications.findIndex((n) => n.id === captureId && n.user_id === userId);
      if (idx < 0) return { notFound: true as const };

      const row = store.notifications[idx];
      let deletedTx = false;
      if (row.status === 'created' && row.linked_tx_id !== null) {
        if (row.tx_type === 'income') {
          const incIdx = store.incomes.findIndex((i) => i.id === row.linked_tx_id && i.user_id === userId);
          if (incIdx >= 0) {
            store.incomes.splice(incIdx, 1);
            deletedTx = true;
          }
        } else if (row.tx_type === 'expense') {
          const expIdx = store.expenses.findIndex((e) => e.id === row.linked_tx_id && e.user_id === userId);
          if (expIdx >= 0) {
            store.expenses.splice(expIdx, 1);
            deletedTx = true;
          }
        }
        store.notifications = store.notifications.filter(
          (n) => !(n.user_id === userId && n.linked_capture_id === row.id),
        );
      }

      store.notifications = store.notifications.filter((n) => !(n.id === captureId && n.user_id === userId));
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
  // HOLDINGS & WATCHLIST
  // =========================================================
  router.get(['/holdings', '/holdings/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const items = store.holdings
      .filter((h) => h.user_id === req.currentUser!.user_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    sendPaginatedList(req, res, items);
  });

  router.post(['/holdings', '/holdings/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const idemScope = getIdempotencyScope(req, 'POST:/holdings');
    if (idemScope) {
      const cached = getIdempotentResponse(idemScope);
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

    const userId = req.currentUser!.user_id;
    const symbol = String(req.body?.asset_symbol || '').trim().toUpperCase().slice(0, 50);
    const name = String(req.body?.asset_name || '').trim().slice(0, 150);
    const assetType = String(req.body?.asset_type || 'Stock').trim().slice(0, 50) || 'Stock';
    const assetCurrency = normalizeCurrencyCode(req.body?.asset_currency);
    const quantity = safePositiveNumber(req.body?.quantity);
    const avgPrice = safePositiveNumber(req.body?.average_buy_price);
    if (!symbol) {
      res.status(400).json({ detail: 'Asset symbol is required' });
      return;
    }
    if (!name) {
      res.status(400).json({ detail: 'Asset name is required' });
      return;
    }
    if (!quantity || !avgPrice) {
      res.status(422).json({ detail: 'Quantity and average buy price must be greater than 0' });
      return;
    }

    const saved = await persistOrFail(res, (): { conflict: string } | { record: HoldingRecord } => {
      if (store.holdings.some((h) => h.user_id === userId && h.asset_symbol === symbol)) {
        return {
          conflict: 'This asset already exists in your holdings. Update the existing holding instead.',
        };
      }
      const record: HoldingRecord = {
        id: store.nextId('holding'),
        user_id: userId,
        asset_name: name,
        asset_symbol: symbol,
        asset_type: assetType,
        asset_currency: assetCurrency,
        quantity,
        average_buy_price: avgPrice,
        created_at: new Date().toISOString(),
      };
      store.holdings.push(record);
      return { record };
    });
    if (!saved.ok) return;
    if ('conflict' in saved.value) {
      res.status(409).json({ detail: saved.value.conflict });
      return;
    }
    if (idemScope) saveIdempotentResponse(idemScope, 201, saved.value.record);
    res.status(201).json(saved.value.record);
  });

  router.put('/holdings/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    let nextQ: number | undefined;
    if (req.body?.quantity !== undefined && req.body?.quantity !== null) {
      const q = safePositiveNumber(req.body.quantity);
      if (!q) {
        res.status(422).json({ detail: 'Quantity must be greater than 0' });
        return;
      }
      nextQ = q;
    }
    let nextP: number | undefined;
    if (req.body?.average_buy_price !== undefined && req.body?.average_buy_price !== null) {
      const p = safePositiveNumber(req.body.average_buy_price);
      if (!p) {
        res.status(422).json({ detail: 'Average buy price must be greater than 0' });
        return;
      }
      nextP = p;
    }
    const nextCurrency =
      req.body?.asset_currency !== undefined ? normalizeCurrencyCode(req.body.asset_currency) : undefined;

    const saved = await persistOrFail(res, () => {
      const existing = store.holdings.find(
        (h) => h.id === id && h.user_id === req.currentUser!.user_id,
      );
      if (!existing) return null;
      if (nextQ !== undefined) existing.quantity = nextQ;
      if (nextP !== undefined) existing.average_buy_price = nextP;
      if (nextCurrency !== undefined) existing.asset_currency = nextCurrency;
      return existing;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Holding not found' });
      return;
    }
    res.json(saved.value);
  });

  router.delete('/holdings/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.holdings.findIndex(
        (h) => h.id === id && h.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return false;
      store.holdings.splice(idx, 1);
      return true;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Holding not found' });
      return;
    }
    res.json({ message: 'Holding removed successfully' });
  });

  router.get(['/watchlist', '/watchlist/'], requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const items = store.watchlist
      .filter((w) => w.user_id === req.currentUser!.user_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    sendPaginatedList(req, res, items);
  });

  router.post(['/watchlist', '/watchlist/'], requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const idemScope = getIdempotencyScope(req, 'POST:/watchlist');
    if (idemScope) {
      const cached = getIdempotentResponse(idemScope);
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

    const userId = req.currentUser!.user_id;
    const assetName = String(req.body?.asset_name || '').trim().slice(0, 100);
    const assetType = String(req.body?.asset_type || '').trim().slice(0, 50);
    const assetSymbol = req.body?.asset_symbol
      ? String(req.body.asset_symbol).trim().toUpperCase().slice(0, 50) || null
      : null;
    if (!assetName) {
      res.status(400).json({ detail: 'Asset name is required' });
      return;
    }
    if (!assetType) {
      res.status(400).json({ detail: 'Asset type is required' });
      return;
    }
    const saved = await persistOrFail(res, (): { conflict: string } | { item: WatchlistRecord } => {
      if (store.watchlist.some((w) => w.user_id === userId && w.asset_name === assetName)) {
        return { conflict: 'Asset already exists in your watchlist' };
      }
      const item: WatchlistRecord = {
        id: store.nextId('watchlist'),
        user_id: userId,
        asset_name: assetName,
        asset_type: assetType,
        asset_symbol: assetSymbol,
        created_at: new Date().toISOString(),
      };
      store.watchlist.push(item);
      return { item };
    });
    if (!saved.ok) return;
    if ('conflict' in saved.value) {
      res.status(400).json({ detail: saved.value.conflict });
      return;
    }
    const payload = { message: 'Asset added to watchlist', item: saved.value.item };
    if (idemScope) saveIdempotentResponse(idemScope, 200, payload);
    res.json(payload);
  });

  router.delete('/watchlist/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const saved = await persistOrFail(res, () => {
      const idx = store.watchlist.findIndex(
        (w) => w.id === id && w.user_id === req.currentUser!.user_id,
      );
      if (idx < 0) return false;
      store.watchlist.splice(idx, 1);
      return true;
    });
    if (!saved.ok) return;
    if (!saved.value) {
      res.status(404).json({ detail: 'Watchlist item not found' });
      return;
    }
    res.json({ message: 'Asset removed from watchlist' });
  });

  // =========================================================
  // MARKET DATA (Yahoo Finance Public API)
  // =========================================================
  router.get('/market/search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      res.json([]);
      return;
    }
    const controller = attachClientAbort(res);
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=20&newsCount=0`;
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; Kuberix/1.0)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        if (!res.writableEnded) {
          res.status(502).json({ detail: `Live market search temporarily unavailable (HTTP ${resp.status})` });
        }
        return;
      }
      const data = (await resp.json()) as {
        quotes?: Array<{ symbol?: string; longname?: string; shortname?: string; quoteType?: string; exchange?: string }>;
      };
      const results = (data.quotes || [])
        .filter((item) => item.symbol)
        .map((item) => ({
          symbol: item.symbol!.trim().toUpperCase(),
          name: item.longname || item.shortname || item.symbol!,
          type: item.quoteType || '',
          exchange: item.exchange || '',
        }));
      const indian = results.filter(
        (r) =>
          r.symbol.endsWith('.NS') ||
          r.symbol.endsWith('.BO') ||
          ['NSI', 'NSE', 'BSE', 'BOM'].includes(r.exchange.toUpperCase()),
      );
      if (!res.writableEnded) {
        res.json((indian.length > 0 ? indian : results).slice(0, 10));
      }
    } catch (err) {
      if (res.writableEnded) return;
      const timedOut = err instanceof Error && err.name === 'AbortError';
      res.status(timedOut ? 504 : 502).json({
        detail: timedOut ? 'Market search timed out. Please try again.' : 'Unable to reach market search provider',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  router.get('/market/quote', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    if (!symbol || symbol.length > 30 || !/^[A-Z0-9._^-]+$/.test(symbol)) {
      res.status(400).json({ detail: 'Valid ticker symbol is required' });
      return;
    }
    const controller = attachClientAbort(res);
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
      const resp = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; Kuberix/1.0)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        if (!res.writableEnded) {
          if (resp.status === 404) {
            res.status(404).json({ detail: `Symbol "${symbol}" not found` });
          } else {
            res.status(502).json({
              detail: `Live market quote service temporarily unavailable (HTTP ${resp.status})`,
            });
          }
        }
        return;
      }
      const json = (await resp.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              symbol?: string;
              regularMarketPrice?: number;
              regularMarketTime?: number;
              chartPreviousClose?: number;
              regularMarketDayHigh?: number;
              regularMarketDayLow?: number;
              regularMarketOpen?: number;
              fiftyTwoWeekHigh?: number;
              fiftyTwoWeekLow?: number;
              currency?: string;
              exchangeName?: string;
              longName?: string;
              shortName?: string;
            };
          }>;
        };
      };
      const meta = json.chart?.result?.[0]?.meta;
      if (!meta || typeof meta.regularMarketPrice !== 'number') {
        if (!res.writableEnded) {
          res.status(404).json({ detail: `No quote returned for "${symbol}"` });
        }
        return;
      }
      const price = Math.round(meta.regularMarketPrice * 100) / 100;
      const prev = typeof meta.chartPreviousClose === 'number' ? Math.round(meta.chartPreviousClose * 100) / 100 : price;
      const change = Math.round((price - prev) * 100) / 100;
      const changePct = prev !== 0 ? Math.round((change / prev) * 10000) / 100 : 0;
      const marketTimeIso =
        typeof meta.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime) && meta.regularMarketTime > 0
          ? new Date(meta.regularMarketTime * 1000).toISOString()
          : null;

      if (!res.writableEnded) {
        res.json({
          symbol: (meta.symbol || symbol).trim().toUpperCase(),
          requested_symbol: symbol,
          name: meta.longName || meta.shortName || symbol,
          price,
          previous_close: prev,
          change,
          change_percent: changePct,
          open: meta.regularMarketOpen ?? null,
          high: meta.regularMarketDayHigh ?? null,
          low: meta.regularMarketDayLow ?? null,
          fifty_two_week_high: meta.fiftyTwoWeekHigh ?? null,
          fifty_two_week_low: meta.fiftyTwoWeekLow ?? null,
          market_cap: null,
          pe_ratio: null,
          sector: null,
          industry: null,
          website: null,
          business_summary: null,
          employees: null,
          country: null,
          city: null,
          currency: meta.currency || 'INR',
          exchange: meta.exchangeName || '',
          market_time: marketTimeIso,
          fetched_at: new Date().toISOString(),
        });
      }
    } catch (err) {
      if (res.writableEnded) return;
      const timedOut = err instanceof Error && err.name === 'AbortError';
      res.status(timedOut ? 504 : 502).json({
        detail: timedOut ? 'Live market provider timed out' : 'Unable to reach live market provider',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}

export default createApiRouter;
