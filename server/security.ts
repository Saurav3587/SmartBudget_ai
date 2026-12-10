import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';

const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getJwtSecret(): string {
  const configured = (process.env.SECRET_KEY || '').trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    // Fail fast: a random per-boot secret would silently log every user out
    // on restart and break multi-instance deployments. Render sets SECRET_KEY
    // via render.yaml (generateValue), so this only fires on misconfiguration.
    throw new Error(
      'SECRET_KEY is not set. Set SECRET_KEY in production (Render generates one via render.yaml).',
    );
  }
  return FALLBACK_SECRET;
}

export const ACCESS_TOKEN_EXPIRE_MINUTES = Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 60) || 60;

export interface AuthUser {
  user_id: string;
  email: string | null;
  phone: string | null;
  // Demo mode was removed (audit fix #3): there is no demo identity anymore.
  // Kept for backwards compatibility with route guards; always false.
  is_demo: boolean;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) return false;
  return bcrypt.compare(password, hash);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8 || password.length > 12) {
    return 'Password must be 8-12 characters long';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include a letter, a digit, and a special character';
  }
  return null;
}

export function normalizePhone(rawPhone: string): { value: string | null; error?: string } {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return { value: null, error: 'Phone number is required' };
  let digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length !== 10 || !/^[6-9]/.test(digits)) {
    return { value: null, error: 'Enter a valid 10-digit Indian mobile number' };
  }
  return { value: digits };
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function generateUserId(): string {
  return `KB${crypto.randomBytes(8).toString('hex').toUpperCase().slice(0, 8)}`;
}

export function hashResetOtp(otp: string): string {
  return crypto.createHmac('sha256', getJwtSecret()).update(otp).digest('hex');
}

export function createAccessToken(user: {
  user_id: string;
  email: string | null;
  phone: string | null;
}): string {
  return jwt.sign(
    {
      sub: user.user_id,
      email: user.email,
      phone: user.phone,
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: `${ACCESS_TOKEN_EXPIRE_MINUTES}m`,
    },
  );
}

export function verifyBearerToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as jwt.JwtPayload;
    const sub = decoded.sub;
    if (typeof sub !== 'string' || !sub.trim()) {
      return null;
    }
    return {
      user_id: sub,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      phone: typeof decoded.phone === 'string' ? decoded.phone : null,
      is_demo: false,
    };
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const rawHeader = req.headers.authorization;
  if (!rawHeader || typeof rawHeader !== 'string') return null;
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);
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
    res.status(401).json({ detail: 'Invalid or expired token' });
    return;
  }
  req.authUser = user;
  next();
}

export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  // Demo mode was removed (audit fix #3). optionalAuth now fails closed,
  // exactly like requireAuth: a missing or invalid token is a 401, never a
  // silent demo identity. Kept as an export so existing imports keep working.
  requireAuth(req, res, next);
}
