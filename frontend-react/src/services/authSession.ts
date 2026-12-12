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
  '/api/holdings',
  '/api/watchlist',
  '/api/imports/commit',
];

let accessToken: string | null = null;
let autoTrackToken: string | null = null;
let autoTrackTokenExpiresAtMs: number | null = null;
const HEAVY_UPLOAD_PATHS = ['/api/imports/scan-receipt', '/api/imports/parse-statement'];
export const DEFAULT_TIMEOUT_MS = 20_000;
export const HEAVY_TIMEOUT_MS = 35_000;

let refreshInFlight: Promise<RefreshResult | null> | null = null;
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
let unauthorizedHandler: (() => void) | null = null;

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

export function setUnauthorizedHandler(fn: (() => void) | null): void {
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

export function setAutoTrackToken(token: string | null, expiresAt?: string | number | null): void {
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
    if (!res) return null;
    if (res.status === 404) {
      // Backwards compatibility with older servers lacking scoped tokens.
      return accessToken;
    }
    if (!res.ok) return null;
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
  return HEAVY_UPLOAD_PATHS.some((p) => cleanUrl.startsWith(p)) ? HEAVY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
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

export async function refreshSession(): Promise<RefreshResult | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async (): Promise<RefreshResult | null> => {
    const { signal, cleanup } = combineWithTimeout(null, DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal,
      });
      if (!res.ok) {
        // Only definitive auth rejection clears the token; 5xx must not log out.
        if (res.status === 401 || res.status === 403) clearAccessToken();
        return null;
      }
      const data = (await res.json().catch(() => null)) as
        | (Partial<RefreshResult> & { authenticated?: boolean })
        | null;
      if (data && typeof data.access_token === 'string' && data.access_token.trim()) {
        setAccessToken(data.access_token);
        return { access_token: data.access_token.trim(), user: data.user };
      }
      // 200 without a token (e.g. {authenticated:false}) is NOT a session.
      clearAccessToken();
      return null;
    } catch {
      return null;
    } finally {
      cleanup();
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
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
    const refreshed = await refreshSession();
    token = refreshed?.access_token ?? null;
  }
  if (!token) {
    unauthorizedHandler?.();
    return null;
  }
  const res = await doFetch(token);
  if (res.status !== 401) return res;

  const refreshed = await refreshSession();
  if (!refreshed?.access_token) {
    clearAccessToken();
    unauthorizedHandler?.();
    return null;
  }
  const retryRes = await doFetch(refreshed.access_token);
  if (retryRes.status === 401) {
    clearAccessToken();
    unauthorizedHandler?.();
    return null;
  }
  return retryRes;
}

/**
 * Fetch every page of a paginated list endpoint (envelope=1 shape, bare-array
 * fallback with X-Has-More). `complete:false` means a partial list — callers
 * must not present it as the full list.
 */
export async function fetchAllPages<T>(
  basePath: string,
  pageSize = 200,
  maxPages = 50,
): Promise<{ items: T[]; total: number; complete: boolean; ok: boolean }> {
  const items: T[] = [];
  let total = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const sep = basePath.includes('?') ? '&' : '?';
    const res = await authFetch(`${basePath}${sep}envelope=1&limit=${pageSize}&offset=${items.length}`);
    if (!res || !res.ok) return { items, total: total || items.length, complete: false, ok: page > 0 };
    const body = (await res.json().catch(() => null)) as
      | T[]
      | { items?: T[]; total?: number; has_more?: boolean }
      | null;
    let chunk: T[] = [];
    let hasMore = false;
    if (Array.isArray(body)) {
      chunk = body;
      total = Number(res.headers.get('X-Total-Count') || items.length + chunk.length);
      hasMore = res.headers.get('X-Has-More') === 'true';
    } else if (body && Array.isArray(body.items)) {
      chunk = body.items;
      total = Number(body.total ?? items.length + chunk.length);
      hasMore = Boolean(body.has_more);
    } else {
      return { items, total: total || items.length, complete: false, ok: page > 0 };
    }
    items.push(...chunk);
    if (!hasMore || chunk.length === 0) {
      return { items, total: Math.max(total, items.length), complete: true, ok: true };
    }
  }
  return { items, total: Math.max(total, items.length), complete: false, ok: true };
}
