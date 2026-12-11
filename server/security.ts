import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { store } from './store.ts';

const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getJwtSecret(): string {
  const configured = (process.env.SECRET_KEY || '').trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SECRET_KEY is not set. Set SECRET_KEY in production (Render generates one via render.yaml).',
    );
  }
  return FALLBACK_SECRET;
}

export const ACCESS_TOKEN_EXPIRE_MINUTES = (() => {
  const parsed = Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || '60');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
})();

export const REFRESH_COOKIE_NAME = 'kuberix_rt';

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
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: mins * 60,
    },
  );
}

export function createRefreshToken(
  payload: { sub: string; tv?: number; rm?: boolean },
  expiresMinutes?: number,
): string {
  const remember = payload.rm === true;
  const mins = expiresMinutes && expiresMinutes > 0 ? expiresMinutes : remember ? 60 * 24 * 30 : 60 * 12;
  return jwt.sign(
    {
      sub: payload.sub,
      tv: typeof payload.tv === 'number' ? payload.tv : 1,
      rm: remember,
      purpose: 'refresh',
      jti: crypto.randomBytes(12).toString('hex'),
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: mins * 60,
    },
  );
}

export function verifyBearerToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (decoded.purpose === 'refresh') {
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
    };
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): { user_id: string; token_version: number; rm: boolean } | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (decoded.purpose !== 'refresh') return null;
    const sub = decoded.sub;
    if (typeof sub !== 'string' || !sub.trim()) return null;
    const tv = typeof decoded.tv === 'number' && Number.isFinite(decoded.tv) ? decoded.tv : 1;
    return {
      user_id: sub,
      token_version: tv,
      rm: decoded.rm === true,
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
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.includes('https') || process.env.NODE_ENV === 'production';
}

export function setRefreshCookie(req: Request, res: Response, token: string, rememberMe: boolean): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/api/auth',
  ];
  if (rememberMe) {
    parts.push(`Max-Age=${60 * 60 * 24 * 30}`);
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

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ detail: 'Not authenticated' });
    return;
  }
  const user = verifyBearerToken(token);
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
  req.authUser = user;
  req.currentUser = user;
  next();
}

export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, next);
}
