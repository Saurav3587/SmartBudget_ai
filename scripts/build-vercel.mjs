import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const FRONTEND_DIST = path.join(ROOT, 'frontend-react', 'dist');
const VERCEL_OUT = path.join(ROOT, '.vercel', 'output');
const STATIC_OUT = path.join(VERCEL_OUT, 'static');
const FUNC_OUT = path.join(VERCEL_OUT, 'functions', 'api.func');

if (!fs.existsSync(FRONTEND_DIST)) {
  throw new Error('frontend-react/dist not found. Run "npm run build" before build-vercel.');
}

fs.rmSync(VERCEL_OUT, { recursive: true, force: true });
fs.mkdirSync(STATIC_OUT, { recursive: true });
fs.mkdirSync(FUNC_OUT, { recursive: true });

// 1. Static frontend assets served directly by Vercel Edge CDN
fs.cpSync(FRONTEND_DIST, STATIC_OUT, { recursive: true });

// 2. Self-contained ESM bundle for the Express API (zero .ts import issues, fast cold boot)
const outFile = path.join(FUNC_OUT, 'index.mjs');
const banner =
  "import { createRequire as __kbCreateRequire } from 'node:module'; const require = __kbCreateRequire(import.meta.url);";

await build({
  entryPoints: [path.join(ROOT, 'server', 'vercel-entry.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minifySyntax: true,
  banner: { js: banner },
  outfile: outFile,
});

fs.writeFileSync(path.join(FUNC_OUT, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`);

fs.writeFileSync(
  path.join(FUNC_OUT, '.vc-config.json'),
  `${JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 60,
    },
    null,
    2,
  )}\n`,
);

// 3. Vercel Build Output API v3 routing + matching Kuberix security headers
const cspHeader = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config = {
  version: 3,
  routes: [
    {
      src: '^/(.*)$',
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'Content-Security-Policy': cspHeader,
      },
      continue: true,
    },
    {
      src: '^/assets/(.*)$',
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
      continue: true,
    },
    {
      src: '^/(sw\\.js|manifest\\.json)$',
      headers: { 'Cache-Control': 'no-cache' },
      continue: true,
    },
    {
      src: '^/api(/.*)?$',
      dest: '/api',
    },
    { handle: 'filesystem' },
    {
      src: '^/((?!api(?:/|$)).*)$',
      dest: '/index.html',
      headers: { 'Cache-Control': 'no-cache' },
    },
  ],
};

fs.writeFileSync(path.join(VERCEL_OUT, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
console.log('[build-vercel] Ready at .vercel/output');
