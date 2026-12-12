/**
 * In-memory authentication session & authenticated fetch wrapper.
 * - Keeps short-lived access JWT in module memory ONLY (never in localStorage).
 * - Relies on the HttpOnly `kuberix_rt` refresh cookie (`credentials: 'include'`)
 *   to restore sessions across reloads and rotate tokens safely.
 * - Every request gets a timeout COMBINED with any caller signal, so a caller
 *   AbortSignal can no longer disable the timeout and hang forever.
 * - Write POSTs carry an Idempotency-Key; callers pass a stable
 *   `idempotencyKey` per logical submit intent so retries reuse it.
 */

const IDEMPOTENT_POST_PATHS = [
  '/api/income',
  '/api/expenses',
  '/api/imports/commit',
];

let accessToken: string | null = null;
let autoTrackToken: string | null = null;
let autoTrackTokenExpiresAtMs: number | null = null;
const HEAVY_UPLOAD_PATHS = ['/api/imports/scan-receipt', '/api/imports/parse-statement'];
const DEFAULT_TIMEOUT_MS = 20_000;
const HEAVY_TIMEOUT_MS = 60_000; // server import worst case ~50s (2 models x 25s)
const ADVISOR_TIMEOUT_MS = 30_000; // server advisor worst case ~24s (2 models x 12s)

let refreshInFlight: Promise<RefreshOutcome> | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function notifyTokenListeners(): void {
  for (const fn of tokenListeners) {
    try { fn(accessToken); } catch { /* never break auth flow */ }
  }
}

/** Subscribe to access-token changes (login, rotation, logout). */
export function onAccessTokenChange(fn: (token: string | null) => void): () => void {
  tokenListeners.add(fn);
  return () => { tokenListeners.delete(fn); };
}
let unauthorizedHandler: ((wipeNative?: boolean) => void) | null = null;

export function clearLegacyAuthStorage(): void {
  if (typeof window === 'undefined') return;
  const legacyKeys = [
    'kuberix_token',
    'kuberix_user',
    'smartbudget_token',
    'smartbudget_user',
    'smartbudget_transactions',
    'kuberix_focus_goal',
    'token',
  ];
  for (const key of legacyKeys) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
}

export function setUnauthorizedHandler(fn: ((wipeNative?: boolean) => void) | null): void {
  unauthorizedHandler = fn;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getAutoTrackToken(): string | null {
  return autoTrackToken;
}

export function getAutoTrackTokenExpiresAtMs(): number | null {
  return autoTrackTokenExpiresAtMs;
}

function setAutoTrackToken(token: string | null, expiresAt?: string | number | null): void {
  const next = token && token.trim() ? token.trim() : null;
  autoTrackToken = next;
  if (!next) {
    autoTrackTokenExpiresAtMs = null;
    return;
  }
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > 0) {
    autoTrackTokenExpiresAtMs = expiresAt;
  } else if (typeof expiresAt === 'string' && expiresAt) {
    const parsed = Date.parse(expiresAt);
    autoTrackTokenExpiresAtMs = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } else {
    autoTrackTokenExpiresAtMs = null;
  }
}

export function clearAutoTrackToken(): void {
  autoTrackToken = null;
  autoTrackTokenExpiresAtMs = null;
}

export function setAccessToken(token: string | null): void {
  const next = token && token.trim() ? token.trim() : null;
  if (next === accessToken) return;
  accessToken = next;
  if (!next) {
    autoTrackToken = null;
    autoTrackTokenExpiresAtMs = null;
  }
  notifyTokenListeners();
}

export function clearAccessToken(): void {
  autoTrackToken = null;
  autoTrackTokenExpiresAtMs = null;
  setAccessToken(null);
}

/**
 * Request a long-lived Auto-Track ingestion token (matching the user's session cap,
 * up to 30 days) scoped strictly to `/api/notifications/ingest`.
 */
export async function fetchScopedAutoTrackToken(): Promise<string | null> {
  if (!accessToken) {
    const refreshed = await refreshSession();
    if (!refreshed?.access_token) return null;
  }
  try {
    const res = await authFetch('/api/auth/autotrack-token', { method: 'POST' });
    if (!res || !res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      autotrack_token?: string;
      expires_at?: string;
    } | null;
    const scoped = data?.autotrack_token?.trim() || null;
    if (scoped) setAutoTrackToken(scoped, data?.expires_at);
    return scoped;
  } catch {
    return null;
  }
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function needsIdempotencyKey(url: string, method: string): boolean {
  if (method.toUpperCase() !== 'POST') return false;
  const cleanUrl = url.split('?')[0].replace(/\/+$/, '');
  return IDEMPOTENT_POST_PATHS.some((p) => cleanUrl === p);
}

export function timeoutForUrl(url: string): number {
  const cleanUrl = url.split('?')[0];
  if (cleanUrl.startsWith('/api/insights/advisor')) return ADVISOR_TIMEOUT_MS;
  return HEAVY_UPLOAD_PATHS.some((p) => cleanUrl.startsWith(p)) ? HEAVY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

export function hideBalancesHeader(): Record<string, string> {
  try {
    return window.localStorage.getItem('kuberix_hide_balance') === 'true'
      ? { 'X-Kuberix-Hide-Balances': '1' }
      : {};
  } catch {
    return {};
  }
}

/** Combine caller signal with a timeout (AbortSignal.any/timeout, manual fallback). */
export function combineWithTimeout(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const anyFn = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  const timeoutFn = (AbortSignal as unknown as { timeout?: (ms: number) => AbortSignal }).timeout;
  if (typeof anyFn === 'function' && typeof timeoutFn === 'function') {
    const timeoutSignal = timeoutFn(timeoutMs);
    return { signal: callerSignal ? anyFn([callerSignal, timeoutSignal]) : timeoutSignal, cleanup: () => {} };
  }
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason);
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort(typeof DOMException !== 'undefined'
      ? new DOMException('Request timed out', 'TimeoutError')
      : new Error('Request timed out'));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => { clearTimeout(timer); callerSignal?.removeEventListener('abort', onCallerAbort); },
  };
}

export interface RefreshResult {
  access_token: string;
  user?: Record<string, unknown>;
}

export type RefreshOutcome =
  | { kind: 'ok'; access_token: string; user?: Record<string, unknown> }
  | { kind: 'unauthenticated' }
  | { kind: 'transient_error' };

export async function refreshSessionStatus(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async (): Promise<RefreshOutcome> => {
    const { signal, cleanup } = combineWithTimeout(null, DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal,
      });
      if (!res.ok) {
        // Only definitive auth rejection clears the token; 5xx must not log out or wipe 30d native Auto-Track.
        if (res.status === 401 || res.status === 403) {
          clearAccessToken();
          return { kind: 'unauthenticated' };
        }
        return { kind: 'transient_error' };
      }
      const data = (await res.json().catch(() => null)) as
        | (Partial<RefreshResult> & { authenticated?: boolean })
        | null;
      if (data && typeof data.access_token === 'string' && data.access_token.trim()) {
        setAccessToken(data.access_token);
        return { kind: 'ok', access_token: data.access_token.trim(), user: data.user };
      }
      clearAccessToken();
      return { kind: 'unauthenticated' };
    } catch {
      return { kind: 'transient_error' };
    } finally {
      cleanup();
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function refreshSession(): Promise<RefreshResult | null> {
  const outcome = await refreshSessionStatus();
  return outcome.kind === 'ok' ? { access_token: outcome.access_token, user: outcome.user } : null;
}

export interface AuthFetchInit extends RequestInit {
  /** Stable key for one logical submit intent; reused across its retries. */
  idempotencyKey?: string;
  timeoutMs?: number;
}

export async function authFetch(url: string, init: AuthFetchInit = {}): Promise<Response | null> {
  const { idempotencyKey, timeoutMs, signal: callerSignal, ...rest } = init;
  const method = (rest.method || 'GET').toUpperCase();
  const resolvedKey = needsIdempotencyKey(url, method)
    ? idempotencyKey || createIdempotencyKey()
    : null;

  const doFetch = async (token: string): Promise<Response> => {
    const headers = new Headers(rest.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(hideBalancesHeader())) headers.set(k, v);
    if (resolvedKey && !headers.has('Idempotency-Key')) {
      headers.set('Idempotency-Key', resolvedKey);
    }
    const { signal, cleanup } = combineWithTimeout(callerSignal, timeoutMs ?? timeoutForUrl(url));
    try {
      return await fetch(url, { ...rest, credentials: 'include', headers, signal });
    } finally {
      cleanup();
    }
  };

  let token = accessToken;
  if (!token) {
    const refreshed = await refreshSessionStatus();
    if (refreshed.kind !== 'ok') {
      if (refreshed.kind === 'unauthenticated') unauthorizedHandler?.(true);
      return null;
    }
    token = refreshed.access_token;
  }
  const res = await doFetch(token);
  if (res.status !== 401) return res;

  const refreshed = await refreshSessionStatus();
  if (refreshed.kind !== 'ok') {
    const shouldWipe = refreshed.kind === 'unauthenticated';
    if (shouldWipe) clearAccessToken();
    unauthorizedHandler?.(shouldWipe);
    return null;
  }
  const retryRes = await doFetch(refreshed.access_token);
  if (retryRes.status === 401) {
    clearAccessToken();
    unauthorizedHandler?.(true);
    return null;
  }
  return retryRes;
}
