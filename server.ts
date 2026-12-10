import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response, RequestHandler } from 'express';
import path from 'node:path';
import rateLimit from 'express-rate-limit';
import routes from './server/routes.ts';
import { requireAuth, normalizePhone } from './server/security.ts';
import { store, getStoreStatus, saveStoreNow } from './server/store.ts';

const app = express();
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DIST_PATH = path.join(process.cwd(), 'frontend-react', 'dist');

function startServer(): void {
  // Fail fast on a missing JWT secret in production (audit fix #3): without
  // one, getJwtSecret() would throw on first use anyway, but failing at boot
  // makes the misconfiguration obvious in the deploy log instead of at the
  // first login attempt.
  if (IS_PROD && !(process.env.SECRET_KEY || '').trim()) {
    throw new Error(
      'SECRET_KEY is not set. Set SECRET_KEY in production (Render generates one via render.yaml). Refusing to start without a JWT secret.',
    );
  }

  app.set('trust proxy', 1);

  // Scoped CORS: allow local dev (Vite / Capacitor) and the deployed frontend.
  // Origins come from ALLOWED_ORIGINS when set; keep backwards-compatible
  // fallbacks when unset, and never return an error for missing origins.
  const envAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const envAllowedSuffixes = (process.env.ALLOWED_ORIGIN_SUFFIXES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set<string>([
    ...envAllowedOrigins,
    'http://localhost:5173',
    'http://localhost:4173',
    'http://localhost:8080',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:4173',
    'http://127.0.0.1:8080',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
    'http://localhost:19000',
    'http://localhost:19006',
    'http://127.0.0.1:19006',
    'capacitor://localhost',
    'ionic://localhost',
    'http://localhost',
    'https://localhost',
    'https://smartbudget-ai-9fjl.onrender.com',
  ]);
  const allowedSuffixes = [...envAllowedSuffixes, '.onrender.com', '.run.app'];
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    let allowOrigin: string | undefined;
    if (typeof origin === 'string' && origin.trim()) {
      const originTrimmed = origin.trim();
      if (allowedOrigins.has(originTrimmed)) {
        allowOrigin = originTrimmed;
      } else if (allowedSuffixes.some((suffix) => originTrimmed.endsWith(suffix))) {
        allowOrigin = originTrimmed;
      }
    }
    if (allowOrigin) {
      res.header('Access-Control-Allow-Origin', allowOrigin);
      res.header('Access-Control-Allow-Credentials', 'true');
    }
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, x-kuberix-demo, x-kuberix-client-id',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).send();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  // ---- Rate limiting (audit fix #3) ----
  // express-rate-limit, per IP. Render sits behind one proxy and
  // `trust proxy` is set to 1 above, so req.ip is the real client IP.
  // Limits:
  //   POST /api/auth/login:           5 attempts / 15 min per IP
  //   POST /api/auth/register:        5 / 15 min per IP
  //   POST /api/auth/forgot-password: 3 / 15 min per IP (+ 10 codes / account / day)
  //   POST /api/auth/reset-password:  5 / 15 min per IP (+ 10 failed OTP
  //                                   guesses / account / hour, across codes)
  //   All /api/auth/*:               30 / 15 min per IP
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many sign-in attempts. Please try again in 15 minutes.' },
  });
  const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many accounts created from this address. Please try again in 15 minutes.' },
  });
  const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset-code requests. Please try again in 15 minutes.' },
  });
  const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset attempts. Please try again in 15 minutes.' },
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many requests. Please try again in a few minutes.' },
  });

  // Per-account OTP budgeting: the per-code 5-attempt cap in routes.ts
  // resets when a new code is issued, so an attacker could keep requesting
  // fresh codes and guessing forever. Cap failed guesses per account across
  // code generations (10/hour) and code requests (10/day).
  function findUserIdByIdentifier(identifier: string): string | null {
    const ident = (identifier || '').trim();
    if (!ident) return null;
    if (ident.includes('@')) {
      return store.users.find((u) => u.email === ident.toLowerCase())?.user_id || null;
    }
    const norm = normalizePhone(ident);
    if (norm.error || !norm.value) return null;
    return store.users.find((u) => u.phone === norm.value)?.user_id || null;
  }

  const otpAttemptBudget: RequestHandler = (req, res, next) => {
    const userId = findUserIdByIdentifier(String((req.body as { identifier?: unknown })?.identifier || ''));
    if (!userId) {
      next();
      return;
    }
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    const failedLastHour = store.passwordResetOtps
      .filter((o) => o.user_id === userId && new Date(o.created_at).getTime() > oneHourAgo)
      .reduce((sum, o) => sum + o.attempts, 0);
    if (failedLastHour >= 10) {
      res.status(429).json({ detail: 'Too many incorrect reset attempts in the last hour. Please try again later.' });
      return;
    }
    next();
  };

  const otpRequestBudget: RequestHandler = (req, res, next) => {
    const userId = findUserIdByIdentifier(String((req.body as { identifier?: unknown })?.identifier || ''));
    if (!userId) {
      next();
      return;
    }
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const requestedLastDay = store.passwordResetOtps.filter(
      (o) => o.user_id === userId && new Date(o.created_at).getTime() > oneDayAgo,
    ).length;
    if (requestedLastDay >= 10) {
      res.status(429).json({ detail: 'Too many reset-code requests for this account today. Please try again tomorrow.' });
      return;
    }
    next();
  };

  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth/register', registerLimiter);
  app.use('/api/auth/forgot-password', forgotPasswordLimiter, otpRequestBudget);
  app.use('/api/auth/reset-password', resetPasswordLimiter, otpAttemptBudget);
  app.use('/api/auth', authLimiter);

  // Advisor routes previously used optionalAuth, which silently granted a
  // demo identity to unauthenticated callers (audit fix #3). They now
  // require a valid token before the router is reached.
  app.use('/api/insights/advisor', requireAuth);

  app.use('/api', routes);

  // Frontend: in production serve the built Vite app from frontend-react/dist.
  // In dev, serve Vite's dev HTML entry.
  if (IS_PROD) {
    app.use(express.static(DIST_PATH, { maxAge: '1h', index: false }));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.sendFile(path.join(DIST_PATH, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  } else {
    app.get('*', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const vite = await import('vite');
        const server = await vite.createServer({
          root: 'frontend-react',
          server: { middlewareMode: true, hmr: false },
        });
        app.use(server.middlewares);
        next();
      } catch (err) {
        res.status(500).json({ detail: 'Frontend dev server unavailable' });
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Kuberix server listening on http://${HOST}:${PORT}`);
    const status = getStoreStatus();
    if (status.enabled) {
      console.log(
        `Kuberix data store: file-backed (${status.file}) — ${status.users} users, ${status.transactions} transactions loaded`,
      );
      console.log(
        'WARNING: Render free-tier filesystem is ephemeral — data survives restarts but not redeploys without a persistent disk or Postgres. See README "Data persistence".',
      );
    } else {
      console.log(`Kuberix data store: in-memory only (${status.reason}) — all data will be lost on restart`);
    }
  });
}

// Graceful shutdown: flush the file-backed store before the process exits.
// Render sends SIGTERM on spin-down/redeploy; this is what lets data
// survive a graceful stop (audit fix #1).
process.once('SIGTERM', () => {
  saveStoreNow();
  process.exit(0);
});
process.once('SIGINT', () => {
  saveStoreNow();
  process.exit(0);
});

startServer();
