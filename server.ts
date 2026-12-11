import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { createApiRouter } from './server/routes.ts';
import { requireAuth, normalizePhone, phoneEquals } from './server/security.ts';
import { closeStore, getStoreStatus, initStorePersistence, store } from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, 'frontend-react');
const DIST_PATH = path.resolve(FRONTEND_ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

export async function createConfiguredApp(options: { skipFrontend?: boolean } = {}): Promise<express.Express> {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && !(process.env.SECRET_KEY || '').trim()) {
    throw new Error(
      'SECRET_KEY is not set. Set SECRET_KEY in production (Render generates one via render.yaml). Refusing to start without a JWT secret.',
    );
  }

  await initStorePersistence();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const envAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const envAllowedSuffixes = (process.env.ALLOWED_ORIGIN_SUFFIXES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const devOrigins = isProd
    ? []
    : [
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
      ];

  const allowedOrigins = new Set<string>([
    ...envAllowedOrigins,
    ...devOrigins,
    'capacitor://localhost',
    'ionic://localhost',
    'http://localhost',
    'https://localhost',
    'https://smartbudget-ai-c8sf.onrender.com',
  ]);
  const allowedSuffixes = envAllowedSuffixes;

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
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD');
    res.header(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, x-kuberix-client-id',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).send();
      return;
    }
    next();
  });

  const smallJsonParser = express.json({ limit: '100kb' });
  const largeJsonParser = express.json({ limit: '16mb' });
  const photoJsonParser = express.json({ limit: '2mb' });
  const smallUrlParser = express.urlencoded({ extended: true, limit: '100kb' });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/imports/scan-receipt' || req.path === '/api/imports/parse-statement') {
      largeJsonParser(req, res, next);
      return;
    }
    if (req.path === '/api/auth/profile-photo') {
      photoJsonParser(req, res, next);
      return;
    }
    smallJsonParser(req, res, next);
  });
  app.use(smallUrlParser);

  const userOrIpKey = (req: Request): string => {
    const uid = (req as { currentUser?: { user_id?: string } }).currentUser?.user_id;
    return uid ? `user:${uid}` : ipKeyGenerator(req.ip || 'unknown');
  };

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many failed sign-in attempts. Please try again in 15 minutes.' },
  });
  const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many accounts created from this address. Please try again in 15 minutes.' },
  });
  const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset-code requests. Please try again in 15 minutes.' },
  });
  const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset attempts. Please try again in 15 minutes.' },
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many requests. Please try again in a few minutes.' },
  });
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'AI & OCR quota temporarily reached. Please wait a few minutes before retrying.' },
  });
  const marketLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 60,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Market lookup rate limit reached. Please wait a moment.' },
  });
  const writeLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 120,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many write requests. Please slow down and try again shortly.' },
  });

  function findUserIdByIdentifier(identifier: string): string | null {
    const ident = (identifier || '').trim();
    if (!ident) return null;
    if (ident.includes('@')) {
      return store.users.find((u) => u.email === ident.toLowerCase())?.user_id || null;
    }
    const norm = normalizePhone(ident);
    if (norm.error || !norm.value) return null;
    return store.users.find((u) => phoneEquals(u.phone, norm.value))?.user_id || null;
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

  app.use('/api/insights/advisor', requireAuth, aiLimiter);
  app.use('/api/imports/scan-receipt', requireAuth, aiLimiter);
  app.use('/api/imports/parse-statement', requireAuth, aiLimiter);
  app.use('/api/market', requireAuth, marketLimiter);
  app.use('/api/income', requireAuth, writeLimiter);
  app.use('/api/expenses', requireAuth, writeLimiter);
  app.use('/api/holdings', requireAuth, writeLimiter);
  app.use('/api/watchlist', requireAuth, writeLimiter);
  app.use('/api/imports/commit', requireAuth, writeLimiter);
  app.use('/api/notifications/ingest', requireAuth, writeLimiter);

  app.use('/api', createApiRouter());
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ detail: 'API endpoint not found' });
  });

  const viteEntryPath = path.resolve(FRONTEND_ROOT, 'node_modules/vite/dist/node/index.js');
  if (!options.skipFrontend) {
    if (!isProd && fs.existsSync(viteEntryPath)) {
      const { createServer: createViteServer } = await import(pathToFileURL(viteEntryPath).href);
      const vite = await createViteServer({
        root: FRONTEND_ROOT,
        configFile: path.resolve(FRONTEND_ROOT, 'vite.config.ts'),
        server: {
          middlewareMode: true,
          hmr: false,
          allowedHosts: true,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else if (fs.existsSync(DIST_PATH)) {
      app.use(
        '/assets',
        express.static(path.join(DIST_PATH, 'assets'), { maxAge: '1y', immutable: true, index: false }),
      );
      app.use(
        express.static(DIST_PATH, {
          maxAge: 0,
          index: false,
          setHeaders: (res) => {
            res.setHeader('Cache-Control', 'no-cache');
          },
        }),
      );
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(DIST_PATH, 'index.html'), (err) => {
          if (err) next(err);
        });
      });
    } else {
      app.use((_req: Request, res: Response) => {
        res.status(503).send('Frontend build not found. Run npm run build first.');
      });
    }
  }

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const statusErr = err as { status?: number; type?: string } | null;
    if (statusErr?.type === 'entity.too.large' || statusErr?.status === 413) {
      res.status(413).json({ detail: 'Request payload is too large' });
      return;
    }
    if (statusErr instanceof SyntaxError || statusErr?.type === 'entity.parse.failed') {
      res.status(400).json({ detail: 'Invalid JSON request body' });
      return;
    }
    next(err);
  });

  return app;
}

async function main(): Promise<void> {
  const app = await createConfiguredApp();

  const server = app.listen(PORT, HOST, () => {
    console.log(`Kuberix server listening on http://${HOST}:${PORT}`);
    const status = getStoreStatus();
    if (status.backend === 'tidb') {
      console.log(`Kuberix store: ${status.reason} — ${status.users} users, ${status.transactions} transactions loaded`);
    } else if (status.backend === 'file') {
      console.log(`Kuberix store: file-backed (${status.target}) — ${status.users} users, ${status.transactions} transactions loaded`);
    } else {
      console.log(`Kuberix store: in-memory only (${status.reason})`);
    }
  });

  const shutdown = async () => {
    server.close();
    await closeStore();
    process.exit(0);
  };

  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('Failed to start Kuberix server:', err);
    process.exit(1);
  });
}
