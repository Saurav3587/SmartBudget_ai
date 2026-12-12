import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { store } from './store.ts';

// Production must have a stable SECRET_KEY. An ephemeral fallback is only for
// explicit local development/test so a misconfigured deploy fails closed
// instead of silently invalidating every session/OTP hash on restart.
let ephemeralSecret: string | null = null;

export function getJwtSecret(): string {
  const configured = (process.env.SECRET_KEY || '').trim();
  if (configured) {
    if (configured.length < 16) {
      throw new Error('SECRET_KEY is too short. Use at least 16 characters (32+ recommended).');
    }
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SECRET_KEY must be configured in production (at least 32 characters recommended).');
  }
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
    if (process.env.NODE_ENV !== 'test') {
      console.warn(
        '[security] SECRET_KEY is not set; using an ephemeral in-memory signing key. Configure SECRET_KEY in Settings -> Secrets for persistent sessions.',
      );
    }
  }
  return ephemeralSecret;
}

export function assertJwtSecretConfigured(): void {
  getJwtSecret();
}

export const ACCESS_TOKEN_EXPIRE_MINUTES = (() => {
  const parsed = Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || '60');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
})();

export const REFRESH_COOKIE_NAME = 'kuberix_rt';

/** Issuer/audience stamped on every newly minted token. */
export const JWT_ISSUER = 'kuberix';
export const JWT_AUDIENCE = 'kuberix-api';

/**
 * Verify signature + expiry, and iss/aud when present. Tokens minted before
 * iss/aud existed carry neither claim and keep working until they expire
 * (access <=60m, refresh/autotrack <=30d); a token carrying a *wrong*
 * iss/aud is always rejected. Purpose checks stay strict per token type.
 */
function verifyJwt(token: string): jwt.JwtPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (decoded.iss !== undefined && decoded.iss !== JWT_ISSUER) return null;
    if (decoded.aud !== undefined) {
      const auds = Array.isArray(decoded.aud) ? decoded.aud : [decoded.aud];
      if (!auds.includes(JWT_AUDIENCE)) return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function parseStrictBoolean(value: unknown): boolean {
  return value === true;
}

export interface AuthUser {
  user_id: string;
  email: string | null;
  phone: string | null;
  is_demo: boolean;
  token_version?: number;
  rm?: boolean;
  /** Access or Auto-Track token id (jti claim), used for per-device logout denylisting. */
  jti?: string | null;
  /** Token expiration timestamp in milliseconds since epoch, if present. */
  exp?: number;
  /** Scoped purpose: standard interactive 'access' or background-only 'autotrack'. */
  scope?: 'access' | 'autotrack';
}

/**
 * Extra per-user security fields persisted on the user record via the store
 * snapshot. They are optional so pre-existing user rows (created before these
 * fields existed) keep working; always read them through the getters below
 * and always assign fresh arrays/objects inside mutations (never mutate in
 * place) so store rollback snapshots stay valid.
 */
export interface RefreshSessionRecord {
  /** SHA-256 hash of the refresh-token jti (raw jti is never stored). */
  jti_hash: string;
  /** Token family: one login chain on one device. Reuse revokes the family. */
  family: string;
  rm: boolean;
  created_at: string;
  /** Absolute session cap; rotation never extends past this instant. */
  absolute_expires_at: string;
}

export interface UsedRefreshRecord {
  jti_hash: string;
  family: string;
  /** When the rotated-out token would have expired; tombstone kept until then. */
  expires_at: string;
  /** ISO timestamp when this token was rotated out (used for short multi-tab grace window). */
  rotated_at?: string;
  /** jti_hash of the immediate successor token minted in the same family. */
  replaced_by_jti_hash?: string;
}

export interface RevokedAccessRecord {
  jti_hash: string;
  expires_at: string;
}

export interface ActiveAutoTrackRecord {
  jti_hash: string;
  expires_at: string;
  /** Optional refresh family of the device that minted this token. */
  family?: string | null;
  /** Optional hash of the access-token jti that minted this token (for bearer-only logout). */
  access_jti_hash?: string | null;
}

export interface OtpBudgetRecord {
  /** IST calendar day the counters belong to (YYYY-MM-DD). */
  day: string;
  reset_sent: number;
  verify_sent: number;
  last_reset_sent_at?: string | null;
  last_verify_sent_at?: string | null;
}

export interface AiUsageRecord {
  /** IST calendar day the counter belongs to (YYYY-MM-DD). */
  day: string;
  count: number;
}

export interface UserSecurityFields {
  refresh_sessions?: RefreshSessionRecord[];
  refresh_used_jtis?: UsedRefreshRecord[];
  revoked_access_jtis?: RevokedAccessRecord[];
  /** Legacy single-device record kept for backwards compatibility on restore. */
  active_autotrack_jti?: ActiveAutoTrackRecord | null;
  /** Multi-device active Auto-Track tokens so a second device does not revoke the first. */
  active_autotrack_jtis?: ActiveAutoTrackRecord[];
  otp_budget?: OtpBudgetRecord | null;
  ai_usage?: AiUsageRecord | null;
}

export function getRefreshSessions(user: UserSecurityFields): RefreshSessionRecord[] {
  return Array.isArray(user.refresh_sessions) ? user.refresh_sessions : [];
}

export function getUsedRefreshJtis(user: UserSecurityFields): UsedRefreshRecord[] {
  return Array.isArray(user.refresh_used_jtis) ? user.refresh_used_jtis : [];
}

export function getRevokedAccessJtis(user: UserSecurityFields): RevokedAccessRecord[] {
  return Array.isArray(user.revoked_access_jtis) ? user.revoked_access_jtis : [];
}

export function getActiveAutoTrackJtis(user: UserSecurityFields): ActiveAutoTrackRecord[] {
  const list: ActiveAutoTrackRecord[] = [];
  const seen = new Set<string>();
  if (Array.isArray(user.active_autotrack_jtis)) {
    for (const item of user.active_autotrack_jtis) {
      if (item && typeof item.jti_hash === 'string' && item.jti_hash && !seen.has(item.jti_hash)) {
        seen.add(item.jti_hash);
        list.push(item);
      }
    }
  }
  if (
    user.active_autotrack_jti &&
    typeof user.active_autotrack_jti === 'object' &&
    typeof user.active_autotrack_jti.jti_hash === 'string' &&
    user.active_autotrack_jti.jti_hash &&
    !seen.has(user.active_autotrack_jti.jti_hash)
  ) {
    list.push(user.active_autotrack_jti);
  }
  return list;
}

/** Fill defaults for legacy user rows. Call inside a store mutation only. */
export function ensureUserSecurityDefaults(user: UserSecurityFields): void {
  if (!Array.isArray(user.refresh_sessions)) user.refresh_sessions = [];
  if (!Array.isArray(user.refresh_used_jtis)) user.refresh_used_jtis = [];
  if (!Array.isArray(user.revoked_access_jtis)) user.revoked_access_jtis = [];
  if (!Array.isArray(user.active_autotrack_jtis)) {
    user.active_autotrack_jtis =
      user.active_autotrack_jti &&
      typeof user.active_autotrack_jti === 'object' &&
      typeof user.active_autotrack_jti.jti_hash === 'string'
        ? [user.active_autotrack_jti]
        : [];
  }
  if (!user.active_autotrack_jti || typeof user.active_autotrack_jti !== 'object') {
    user.active_autotrack_jti = null;
  }
  if (!user.otp_budget || typeof user.otp_budget !== 'object') user.otp_budget = null;
  if (!user.ai_usage || typeof user.ai_usage !== 'object') user.ai_usage = null;
}

export function hashTokenId(jti: string): string {
  return crypto.createHash('sha256').update(`jti:${jti}`).digest('hex');
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      currentUser?: AuthUser;
    }
  }
}

export type AuthenticatedRequest = Request;

export const DUMMY_PASSWORD_HASH = bcrypt.hashSync('Kuberix-Constant-Time-Dummy!', 10);

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password.slice(0, 72), salt);
}

export async function verifyPassword(plainPassword: string, hashedPassword: string): Promise<boolean> {
  if (!plainPassword || !hashedPassword) return false;
  try {
    return await bcrypt.compare(plainPassword.slice(0, 72), hashedPassword);
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8 || password.length > 64) {
    return 'Password must be between 8 and 64 characters';
  }
  if (!/[A-Za-z]/.test(password)) {
    return 'Password must include at least one alphabet letter';
  }
  if (!/\d/.test(password)) {
    return 'Password must include at least one number';
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return 'Password must include at least one special character';
  }
  return null;
}

export const validatePasswordComplexity = validatePasswordStrength;

export function normalizePhone(raw?: string | null): { value: string | null; error?: string } {
  if (raw === undefined || raw === null) return { value: null };
  const cleaned = String(raw).trim().replace(/[\s\-()]+/g, '');
  if (!cleaned) return { value: null };
  if (/^\d{10}$/.test(cleaned)) {
    return { value: `+91${cleaned}` };
  }
  if (/^0\d{10}$/.test(cleaned)) {
    return { value: `+91${cleaned.slice(1)}` };
  }
  if (/^\+[1-9]\d{9,14}$/.test(cleaned)) {
    return { value: cleaned };
  }
  if (/^[1-9]\d{10,14}$/.test(cleaned)) {
    return { value: `+${cleaned}` };
  }
  return { value: null, error: 'Enter a valid phone number (10 to 15 digits with country code)' };
}

export function phoneEquals(a?: string | null, b?: string | null): boolean {
  const normA = normalizePhone(a).value;
  const normB = normalizePhone(b).value;
  return Boolean(normA && normB && normA === normB);
}

export function isValidEmail(raw: string): boolean {
  const email = (raw || '').trim();
  return email.length > 0 && email.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function generateUserId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `SB${suffix}`;
}

export function hashResetOtp(userId: string, otp: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${userId}:${otp.trim()}`)
    .digest('hex');
}

/**
 * OTP hash bound to the exact destination address, so a code issued for one
 * email can never verify a different (e.g. newly pending) address.
 */
export function hashOtpForTarget(userId: string, targetEmail: string, otp: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${userId}:${targetEmail.trim().toLowerCase()}:${otp.trim()}`)
    .digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

export function hashIdentifierForRateLimit(identifier: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`rl:${identifier.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export function createAccessToken(
  payload:
    | { sub: string; email?: string | null; phone?: string | null; tv?: number; rm?: boolean }
    | { user_id: string; email?: string | null; phone?: string | null; tv?: number; token_version?: number; rm?: boolean },
  expiresMinutes?: number,
): string {
  const sub = 'sub' in payload ? payload.sub : payload.user_id;
  const tv =
    'tv' in payload && typeof payload.tv === 'number'
      ? payload.tv
      : 'token_version' in payload && typeof payload.token_version === 'number'
        ? payload.token_version
        : 1;
  const mins = expiresMinutes && expiresMinutes > 0 ? expiresMinutes : ACCESS_TOKEN_EXPIRE_MINUTES;
  return jwt.sign(
    {
      sub,
      email: payload.email ?? null,
      phone: payload.phone ?? null,
      tv,
      rm: payload.rm === true,
      purpose: 'access',
      jti: crypto.randomBytes(12).toString('hex'),
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: mins * 60,
    },
  );
}

export const REFRESH_ABSOLUTE_MS = {
  remember: 60 * 24 * 30 * 60 * 1000, // 30 days absolute cap for remember-me
  session: 12 * 60 * 60 * 1000, // 12 hours absolute cap otherwise
} as const;

export interface IssuedRefreshToken {
  token: string;
  jti: string;
  family: string;
  rm: boolean;
  created_at: string;
  absolute_expires_at: string;
  expires_at: string;
}

/**
 * Issue a refresh token. Rotation keeps the same family and the family's
 * absolute expiry: the new token expires at min(now + window, absolute cap),
 * so refreshing can never slide a session past its absolute cap.
 */
export function createRefreshToken(payload: {
  sub: string;
  tv?: number;
  rm?: boolean;
  family?: string;
  absoluteExpiresAtMs?: number;
}): IssuedRefreshToken {
  const remember = payload.rm === true;
  const nowMs = Date.now();
  const windowMs = remember ? REFRESH_ABSOLUTE_MS.remember : REFRESH_ABSOLUTE_MS.session;
  const absoluteMs =
    typeof payload.absoluteExpiresAtMs === 'number' && Number.isFinite(payload.absoluteExpiresAtMs)
      ? payload.absoluteExpiresAtMs
      : nowMs + windowMs;
  const expiresMs = Math.min(nowMs + windowMs, absoluteMs);
  const jti = crypto.randomBytes(16).toString('hex');
  const family = payload.family && payload.family.trim() ? payload.family : crypto.randomBytes(12).toString('hex');
  const token = jwt.sign(
    {
      sub: payload.sub,
      tv: typeof payload.tv === 'number' ? payload.tv : 1,
      rm: remember,
      purpose: 'refresh',
      jti,
      fam: family,
      abs: Math.floor(absoluteMs / 1000),
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: Math.max(1, Math.floor((expiresMs - nowMs) / 1000)),
    },
  );
  return {
    token,
    jti,
    family,
    rm: remember,
    created_at: new Date(nowMs).toISOString(),
    absolute_expires_at: new Date(absoluteMs).toISOString(),
    expires_at: new Date(expiresMs).toISOString(),
  };
}

export function createAutoTrackToken(payload: {
  sub: string;
  tv?: number;
  rm?: boolean;
}): { token: string; jti: string; expires_at: string } {
  const remember = payload.rm === true;
  const nowMs = Date.now();
  const windowMs = remember ? REFRESH_ABSOLUTE_MS.remember : REFRESH_ABSOLUTE_MS.session;
  const expiresMs = nowMs + windowMs;
  const jti = crypto.randomBytes(16).toString('hex');
  const token = jwt.sign(
    {
      sub: payload.sub,
      tv: typeof payload.tv === 'number' ? payload.tv : 1,
      rm: remember,
      purpose: 'autotrack',
      jti,
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: Math.max(1, Math.floor(windowMs / 1000)),
    },
  );
  return {
    token,
    jti,
    expires_at: new Date(expiresMs).toISOString(),
  };
}

export function verifyBearerToken(token: string): AuthUser | null {
  try {
    const decoded = verifyJwt(token);
    if (!decoded) return null;
    // Strict purpose: only purpose==='access' is an access token. Missing or
    // unknown purposes (legacy/other token types) are never accepted here.
    if (decoded.purpose !== 'access') {
      return null;
    }
    const sub = decoded.sub;
    if (typeof sub !== 'string' || !sub.trim()) {
      return null;
    }
    const tv = typeof decoded.tv === 'number' && Number.isFinite(decoded.tv) ? decoded.tv : 1;
    return {
      user_id: sub,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      phone: typeof decoded.phone === 'string' ? decoded.phone : null,
      is_demo: false,
      token_version: tv,
      rm: decoded.rm === true,
      jti: typeof decoded.jti === 'string' ? decoded.jti : null,
      exp: typeof decoded.exp === 'number' && Number.isFinite(decoded.exp) ? decoded.exp * 1000 : undefined,
      scope: 'access',
    };
  } catch {
    return null;
  }
}

export function verifyAutoTrackToken(token: string): AuthUser | null {
  try {
    const decoded = verifyJwt(token);
    if (!decoded) return null;
    if (decoded.purpose !== 'autotrack') {
      return null;
    }
    const sub = decoded.sub;
    if (typeof sub !== 'string' || !sub.trim()) {
      return null;
    }
    const tv = typeof decoded.tv === 'number' && Number.isFinite(decoded.tv) ? decoded.tv : 1;
    return {
      user_id: sub,
      email: null,
      phone: null,
      is_demo: false,
      token_version: tv,
      rm: decoded.rm === true,
      jti: typeof decoded.jti === 'string' ? decoded.jti : null,
      exp: typeof decoded.exp === 'number' && Number.isFinite(decoded.exp) ? decoded.exp * 1000 : undefined,
      scope: 'autotrack',
    };
  } catch {
    return null;
  }
}

export interface VerifiedRefreshToken {
  user_id: string;
  token_version: number;
  rm: boolean;
  jti: string | null;
  /** Null for legacy tokens issued before families existed. */
  family: string | null;
  absolute_expires_at: string | null;
  expires_at: string | null;
}

export function verifyRefreshToken(token: string): VerifiedRefreshToken | null {
  try {
    const decoded = verifyJwt(token);
    if (!decoded) return null;
    if (decoded.purpose !== 'refresh') return null;
    const sub = decoded.sub;
    if (typeof sub !== 'string' || !sub.trim()) return null;
    const tv = typeof decoded.tv === 'number' && Number.isFinite(decoded.tv) ? decoded.tv : 1;
    return {
      user_id: sub,
      token_version: tv,
      rm: decoded.rm === true,
      jti: typeof decoded.jti === 'string' ? decoded.jti : null,
      family: typeof decoded.fam === 'string' && decoded.fam ? decoded.fam : null,
      absolute_expires_at:
        typeof decoded.abs === 'number' && Number.isFinite(decoded.abs)
          ? new Date(decoded.abs * 1000).toISOString()
          : null,
      expires_at:
        typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)
          ? new Date(decoded.exp * 1000).toISOString()
          : null,
    };
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  // req.secure honours X-Forwarded-Proto only when trust proxy is configured,
  // so a directly-connecting client cannot spoof it via a raw header.
  return req.secure || process.env.NODE_ENV === 'production';
}

export function setRefreshCookie(
  req: Request,
  res: Response,
  token: string,
  rememberMe: boolean,
  maxAgeSeconds?: number,
): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/api/auth',
  ];
  if (rememberMe) {
    const capped =
      typeof maxAgeSeconds === 'number' && Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0
        ? Math.min(Math.floor(maxAgeSeconds), 60 * 60 * 24 * 30)
        : 60 * 60 * 24 * 30;
    parts.push(`Max-Age=${capped}`);
  }
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearRefreshCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/api/auth',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function authenticateBearer(
  req: Request,
  res: Response,
  next: NextFunction,
  allowAutoTrack: boolean,
): void {
  const existing = (req as AuthenticatedRequest).currentUser;
  if (existing && (allowAutoTrack || existing.scope !== 'autotrack')) {
    next();
    return;
  }
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ detail: 'Not authenticated' });
    return;
  }
  const user = verifyBearerToken(token) ?? (allowAutoTrack ? verifyAutoTrackToken(token) : null);
  if (!user) {
    res.status(401).json({ detail: 'Invalid or expired authentication token' });
    return;
  }
  const storedUser = store.users.find((u) => u.user_id === user.user_id);
  if (!storedUser) {
    res.status(401).json({ detail: 'Account not found or session no longer valid.' });
    return;
  }
  if ((storedUser.token_version ?? 1) !== (user.token_version ?? 1)) {
    res.status(401).json({ detail: 'Session expired after security update. Please sign in again.' });
    return;
  }
  if (user.scope === 'autotrack') {
    const activeList = getActiveAutoTrackJtis(storedUser as UserSecurityFields);
    const nowMs = Date.now();
    const tokenHash = user.jti ? hashTokenId(user.jti) : '';
    const matched = tokenHash
      ? activeList.some(
          (entry) =>
            entry.jti_hash === tokenHash && new Date(entry.expires_at).getTime() > nowMs,
        )
      : false;
    if (!matched) {
      res.status(401).json({ detail: 'Auto-Track token revoked or replaced. Open Kuberix to re-sync.' });
      return;
    }
  }
  if (user.jti) {
    const jtiHash = hashTokenId(user.jti);
    const nowMs = Date.now();
    const revoked = getRevokedAccessJtis(storedUser as UserSecurityFields).some(
      (r) => r.jti_hash === jtiHash && new Date(r.expires_at).getTime() > nowMs,
    );
    if (revoked) {
      res.status(401).json({ detail: 'Session signed out. Please sign in again.' });
      return;
    }
  }
  req.authUser = user;
  req.currentUser = user;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  authenticateBearer(req, res, next, false);
}

/**
 * Auth guard exclusively for background Auto-Track ingestion: accepts standard
 * access JWTs as well as scoped long-lived `purpose: 'autotrack'` JWTs.
 */
export function requireAutoTrackAuth(req: Request, res: Response, next: NextFunction): void {
  authenticateBearer(req, res, next, true);
}
