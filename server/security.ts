import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';

const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getJwtSecret(): string {
  const configured = (process.env.SECRET_KEY || '').trim();
  return configured || FALLBACK_SECRET;
}

export const ACCESS_TOKEN_EXPIRE_MINUTES = (() => {
  const parsed = Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || '60');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
})();

export interface AuthUser {
  user_id: string;
  email: string | null;
  phone: string | null;
  is_demo: boolean;
}

export interface AuthenticatedRequest extends Request {
  currentUser?: AuthUser;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password.slice(0, 72), 10);
}

export function verifyPassword(plainPassword: string, hashedPassword: string): boolean {
  try {
    return bcrypt.compareSync(plainPassword.slice(0, 72), hashedPassword);
  } catch {
    return false;
  }
}

export function validatePasswordComplexity(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8 || password.length > 12) {
    return 'Password must be between 8 and 12 characters';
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

export function normalizePhone(raw?: string | null): { value: string | null; error?: string } {
  if (raw === undefined || raw === null) return { value: null };
  const cleaned = String(raw).trim().replace(/[\s\-()]+/g, '');
  if (!cleaned) return { value: null };
  if (!/^\+?\d{10,15}$/.test(cleaned)) {
    return { value: null, error: 'Enter a valid phone number (10 to 15 digits)' };
  }
  return { value: cleaned };
}

export function isValidEmail(raw: string): boolean {
  const email = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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

export function createAccessToken(
  payload: { sub: string; email?: string | null; phone?: string | null },
  expiresMinutes?: number
): string {
  const mins = expiresMinutes && expiresMinutes > 0 ? expiresMinutes : ACCESS_TOKEN_EXPIRE_MINUTES;
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: mins * 60,
  });
}

function isDemoModeEnabled(): boolean {
  const raw = (process.env.ENABLE_DEMO_MODE || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function isDemoToken(token: string): boolean {
  if (!isDemoModeEnabled()) return false;
  return (
    token === 'demo_guest_token' ||
    token === 'demo-token' ||
    token === 'demo_live_token' ||
    token.startsWith('demo_')
  );
}

function demoIdentity(): AuthUser {
  return {
    user_id: 'demo_guest',
    email: 'demo@kuberix.ai',
    phone: null,
    is_demo: true,
  };
}

export function verifyBearerToken(token: string): AuthUser | null {
  if (isDemoToken(token)) {
    return demoIdentity();
  }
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
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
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
  req.currentUser = user;
  next();
}

export function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    if (isDemoModeEnabled()) {
      req.currentUser = demoIdentity();
      next();
      return;
    }
    res.status(401).json({ detail: 'Authentication required' });
    return;
  }
  const user = verifyBearerToken(token);
  if (!user) {
    if (isDemoModeEnabled()) {
      req.currentUser = demoIdentity();
      next();
      return;
    }
    res.status(401).json({ detail: 'Invalid or expired authentication token' });
    return;
  }
  req.currentUser = user;
  next();
}
