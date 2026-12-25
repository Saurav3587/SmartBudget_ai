import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { createApiRouter } from './server/routes.ts';
import {
  assertJwtSecretConfigured,
  hashIdentifierForRateLimit,
  requireAuth,
  requireAutoTrackAuth,
  type UserSecurityFields,
} from './server/security.ts';
import { closeStore, commitMutation, getStoreStatus, initStorePersistence, refreshStoreFromDb, store } from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, 'frontend-react');
const DIST_PATH = path.resolve(FRONTEND_ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

export function isAllowedOriginBySuffix(origin: string, suffixes: string[]): boolean {
  if (!origin || suffixes.length === 0) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return suffixes.some((rawSuffix) => {
      const cleaned = rawSuffix.trim().toLowerCase().replace(/^https?:\/\//, '');
      if (!cleaned) return false;
      const dotSuffix = cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
      return host.length > dotSuffix.length && host.endsWith(dotSuffix);
    });
  } catch {
    return false;
  }
}

export async function createConfiguredApp(options: { skipFrontend?: boolean } = {}): Promise<express.Express> {
  const isProd = process.env.NODE_ENV === 'production';
  // No silent dev fallback secret: refuse to boot without SECRET_KEY in every
  // environment except an explicit NODE_ENV=test.
  assertJwtSecretConfigured();

  await initStorePersistence();

  const app = express();
  app.disable('x-powered-by');
  // Render terminates TLS at a single proxy hop that appends to
  // X-Forwarded-For, so trusting exactly 1 hop makes req.ip the real client
  // without letting clients spoof extra hops. TRUST_PROXY may override with a
  // hop count (0-3) for other deployments; anything else is ignored.
  const trustProxyRaw = (process.env.TRUST_PROXY || '').trim();
  const trustProxyHops = /^\d+$/.test(trustProxyRaw)
    ? Math.min(3, Number(trustProxyRaw))
    : 1;
  app.set('trust proxy', trustProxyHops);

  // Legacy API version path compatibility (/api/v1/* -> /api/*)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url === '/api/v1' || req.url.startsWith('/api/v1/')) {
      req.url = req.url.replace(/^\/api\/v1\b/, '/api');
    }
    next();
  });

  const cspHeader = [
    "default-src 'self'",
    isProd ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    isProd
      ? "connect-src 'self'"
      : "connect-src 'self' ws://localhost:* wss://localhost:* ws://127.0.0.1:* wss://127.0.0.1:*",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy', cspHeader);
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const envAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((origin) => {
      if (!origin || origin === '*') return false;
      try {
        const parsed = new URL(origin);
        const ok =
          (parsed.protocol === 'https:' || (!isProd && parsed.protocol === 'http:')) &&
          parsed.origin === origin;
        if (!ok) console.warn(`[cors] Ignoring invalid ALLOWED_ORIGINS entry: ${origin}`);
        return ok;
      } catch {
        console.warn(`[cors] Ignoring invalid ALLOWED_ORIGINS entry: ${origin}`);
        return false;
      }
    });
  // Suffix allowlisting is dangerous with shared/public suffixes (any tenant
  // would be trusted with credentials), so validate and drop those.
  const PUBLIC_SUFFIX_DENYLIST = new Set([
    'com', 'net', 'org', 'io', 'co', 'app', 'dev', 'in', 'co.in', 'com.in',
    'onrender.com', 'vercel.app', 'netlify.app', 'github.io', 'herokuapp.com',
    'firebaseapp.com', 'web.app', 'pages.dev', 'workers.dev', 'ngrok.io',
    'ngrok-free.app', 'trycloudflare.com', 'loca.lt', 'amazonaws.com',
    'azurewebsites.net', 'cloudfront.net', 'googleapis.com',
  ]);
  const envAllowedSuffixes = (process.env.ALLOWED_ORIGIN_SUFFIXES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^\./, ''))
    .filter(Boolean)
    .filter((suffix) => {
      const labels = suffix.split('.');
      const validShape =
        labels.length >= 2 &&
        labels.every((l) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l)) &&
        !PUBLIC_SUFFIX_DENYLIST.has(suffix) &&
        !PUBLIC_SUFFIX_DENYLIST.has(labels.slice(-2).join('.'));
      if (!validShape) {
        console.warn(`[cors] Ignoring unsafe ALLOWED_ORIGIN_SUFFIXES entry: ${suffix}`);
      }
      return validShape;
    })
    .map((suffix) => `.${suffix}`);

  const devOrigins = isProd
    ? []
    : [
        'http://localhost',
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

  const vercelOrigins = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]
    .map((raw) => (raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
    .filter((host) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host))
    .map((host) => `https://${host}`);

  const allowedOrigins = new Set<string>([
    ...envAllowedOrigins,
    ...vercelOrigins,
    ...devOrigins,
    'capacitor://localhost',
    'ionic://localhost',
    'https://localhost',
  ]);
  const allowedSuffixes = envAllowedSuffixes;

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    let allowOrigin: string | undefined;
    if (typeof origin === 'string' && origin.trim()) {
      const originTrimmed = origin.trim();
      const host = req.get('host');
      const selfOrigin = host ? `${req.protocol}://${host}` : '';
      if (originTrimmed === selfOrigin || allowedOrigins.has(originTrimmed)) {
        allowOrigin = originTrimmed;
      } else if (isAllowedOriginBySuffix(originTrimmed, allowedSuffixes)) {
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
      'Content-Type, Authorization, X-Requested-With, Idempotency-Key, x-kuberix-client-id, X-Kuberix-Hide-Balances',
    );
    res.header('Access-Control-Expose-Headers', 'X-Total-Count, X-Limit, X-Offset, X-Has-More, X-Idempotent-Replay');
    if (req.method === 'OPTIONS') {
      res.status(204).send();
      return;
    }
    if (
      req.path.startsWith('/api') &&
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      typeof origin === 'string' &&
      origin.trim() &&
      !allowOrigin
    ) {
      res.status(403).json({ detail: 'Cross-origin request rejected' });
      return;
    }
    next();
  });

  const smallJsonParser = express.json({ limit: '100kb' });
  const commitJsonParser = express.json({ limit: '512kb' });
  const largeJsonParser = express.json({ limit: '16mb' });
  const photoJsonParser = express.json({ limit: '2mb' });
  const smallUrlParser = express.urlencoded({ extended: true, limit: '100kb' });

  const userOrIpKey = (req: Request): string => {
    const uid = (req as { currentUser?: { user_id?: string } }).currentUser?.user_id;
    return uid ? `user:${uid}` : ipKeyGenerator(req.ip || 'unknown');
  };

  const ipAndIdentKey = (req: Request, field: 'identifier' | 'email'): string => {
    const ip = ipKeyGenerator(req.ip || 'unknown');
    const body = (req.body || {}) as Record<string, unknown>;
    const raw = String(body[field] || body.identifier || body.email || body.phone || '').trim();
    if (!raw) return ip;
    return `${ip}:${hashIdentifierForRateLimit(raw)}`;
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
  const registerIdentLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 6,
    keyGenerator: (req) => ipAndIdentKey(req, 'email'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many registration attempts. Please try again later.' },
  });
  const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset-code requests. Please try again in 15 minutes.' },
  });
  const forgotIdentLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: 8,
    keyGenerator: (req) => ipAndIdentKey(req, 'identifier'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset-code requests from this device today. Please try again tomorrow.' },
  });
  const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset attempts. Please try again in 15 minutes.' },
  });
  const resetIdentLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => ipAndIdentKey(req, 'identifier'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many reset attempts from this device. Please try again later.' },
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many failed auth requests. Please try again in a few minutes.' },
  });
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'AI & OCR quota temporarily reached. Please wait a few minutes before retrying.' },
  });
  const verifyRequestLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many verification-code requests. Please try again later.' },
  });
  const verifyConfirmLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many failed verification attempts. Please try again in 15 minutes.' },
  });
  const refreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many failed session refresh attempts. Please sign in again.' },
  });
  const writeLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 120,
    skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
    keyGenerator: userOrIpKey,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { detail: 'Too many write requests. Please slow down and try again shortly.' },
  });

  // Daily AI budget cap: per-user counter persisted on the user record
  // (survives restarts via the store snapshot; IST calendar day), plus a
  // global in-memory ceiling as a cost backstop.
  const parseNonNegativeCap = (raw: string | undefined, fallback: number): number => {
    if (raw === undefined || raw.trim() === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  };
  const dailyUserCap = parseNonNegativeCap(process.env.AI_DAILY_USER_LIMIT, 40);
  const dailyGlobalCap = parseNonNegativeCap(process.env.AI_DAILY_GLOBAL_LIMIT, 500);
  const istDay = (): string =>
    new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let aiBudgetDay = istDay();
  let aiGlobalCount = 0;
  const pendingUserAiSlots = new Map<string, number>();

  const dailyAiBudget: RequestHandler = (req, res, next) => {
    const today = istDay();
    if (today !== aiBudgetDay) {
      aiBudgetDay = today;
      aiGlobalCount = 0;
      pendingUserAiSlots.clear();
    }
    if (aiGlobalCount >= dailyGlobalCap) {
      res.status(429).json({
        detail: 'Daily AI service capacity reached. Please try again tomorrow.',
      });
      return;
    }
    const uid = (req as { currentUser?: { user_id?: string } }).currentUser?.user_id;
    const user = uid ? store.users.find((u) => u.user_id === uid) : undefined;
    if (user && uid) {
      const fields = user as UserSecurityFields;
      const persistedCount = fields.ai_usage && fields.ai_usage.day === today ? fields.ai_usage.count : 0;
      const pendingCount = pendingUserAiSlots.get(uid) || 0;
      if (persistedCount + pendingCount >= dailyUserCap) {
        res.status(429).json({
          detail: 'Daily AI assistant & scanning limit reached for your account. Resets at midnight IST.',
        });
        return;
      }
      aiGlobalCount += 1;
      pendingUserAiSlots.set(uid, pendingCount + 1);
      let slotSettled = false;
      const releasePendingSlot = (refundGlobal: boolean) => {
        if (slotSettled) return;
        slotSettled = true;
        const cur = pendingUserAiSlots.get(uid) || 0;
        if (cur <= 1) pendingUserAiSlots.delete(uid);
        else pendingUserAiSlots.set(uid, cur - 1);
        if (refundGlobal && aiGlobalCount > 0) aiGlobalCount -= 1;
      };
      res.once('finish', () => releasePendingSlot(true));
      res.once('close', () => releasePendingSlot(true));
      res.locals.consumeAiQuota = async (): Promise<boolean> => {
        const resOutcome = await commitMutation(() => {
          const target = store.users.find((u) => u.user_id === uid) as (typeof user & UserSecurityFields) | undefined;
          if (!target) return false;
          const curDay = istDay();
          const curCount = target.ai_usage && target.ai_usage.day === curDay ? target.ai_usage.count : 0;
          if (curCount >= dailyUserCap) return false;
          target.ai_usage = { day: curDay, count: curCount + 1 };
          return true;
        });
        releasePendingSlot(!(resOutcome.ok && resOutcome.value));
        return resOutcome.ok && resOutcome.value;
      };
      next();
      return;
    }
    aiGlobalCount += 1;
    let slotSettled = false;
    const releaseGuestSlot = (refundGlobal: boolean) => {
      if (slotSettled) return;
      slotSettled = true;
      if (refundGlobal && aiGlobalCount > 0) aiGlobalCount -= 1;
    };
    res.once('finish', () => releaseGuestSlot(true));
    res.once('close', () => releaseGuestSlot(true));
    res.locals.consumeAiQuota = async (): Promise<boolean> => {
      releaseGuestSlot(false);
      return true;
    };
    next();
  };

  // Row-level multi-instance freshness: replay other instances' committed
  // row changes (throttled, one indexed change-log query when idle) before
  // serving API reads/writes. Mutations additionally force-refresh under
  // the cross-instance advisory lock inside commitMutation.
  app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
    await refreshStoreFromDb();
    next();
  });

  // Authenticate + rate-limit BEFORE parsing large bodies, so an
  // unauthenticated flood cannot force 16 MB JSON parsing.
  app.use('/api/imports/scan-receipt', requireAuth, aiLimiter, dailyAiBudget);
  app.use('/api/imports/parse-statement', requireAuth, aiLimiter, dailyAiBudget);
  app.use('/api/imports/commit', requireAuth, writeLimiter);
  app.use('/api/auth/profile-photo', requireAuth, writeLimiter);

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/imports/scan-receipt' || req.path === '/api/imports/parse-statement') {
      largeJsonParser(req, res, next);
      return;
    }
    if (req.path === '/api/imports/commit') {
      commitJsonParser(req, res, next);
      return;
    }
    if (req.path === '/api/auth/profile-photo') {
      photoJsonParser(req, res, next);
      return;
    }
    smallJsonParser(req, res, next);
  });
  app.use(smallUrlParser);

  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth/refresh', refreshLimiter);
  app.use('/api/auth/verify-contact/request', requireAuth, verifyRequestLimiter);
  app.use('/api/auth/verify-contact/confirm', requireAuth, verifyConfirmLimiter);
  app.use('/api/auth/register', registerLimiter, registerIdentLimiter);
  app.use('/api/auth/forgot-password', forgotPasswordLimiter, forgotIdentLimiter);
  app.use('/api/auth/reset-password', resetPasswordLimiter, resetIdentLimiter);
  app.use('/api/auth', authLimiter);

  app.use('/api/insights/advisor', requireAuth, aiLimiter, dailyAiBudget);
  app.use('/api/income', requireAuth, writeLimiter);
  app.use('/api/expenses', requireAuth, writeLimiter);
  app.use('/api/budgets', requireAuth, writeLimiter);
  app.use('/api/notifications/ingest', requireAutoTrackAuth, writeLimiter);
  app.use('/api/notifications/logs', requireAuth, writeLimiter);
  app.use('/api/auth/autotrack-token', requireAuth, writeLimiter);
  app.use('/api/auth/profile', requireAuth, writeLimiter);
  app.use('/api/auth/password', requireAuth, writeLimiter);
  app.use('/api/auth/me', requireAuth, writeLimiter);
  app.use('/api/auth/export', requireAuth, writeLimiter);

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
    console.error('[server] Unhandled error:', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ detail: 'Internal server error' });
    } else {
      next(err);
    }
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

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 4000);
      t.unref?.();
      server.close(() => {
        clearTimeout(t);
        resolve();
      });
      if (typeof (server as { closeIdleConnections?: () => void }).closeIdleConnections === 'function') {
        (server as { closeIdleConnections: () => void }).closeIdleConnections();
      }
    });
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

if (process.argv[1] && path.resolve(process.argv[1]) === __filename && !process.env.VERCEL) {
  main().catch((err) => {
    console.error('Failed to start Kuberix server:', err);
    process.exit(1);
  });
}
