/**
 * In-memory authentication session & authenticated fetch wrapper.
 * - Keeps short-lived access JWT in module memory ONLY (never in localStorage).
 * - Relies on the HttpOnly `kuberix_rt` refresh cookie (`credentials: 'include'`)
 *   to restore sessions across reloads and rotate tokens safely.
 * - Automatically attaches an `Idempotency-Key` header to write POST endpoints.
 */

const IDEMPOTENT_POST_PATHS = [
  '/api/income',
  '/api/expenses',
  '/api/holdings',
  '/api/watchlist',
  '/api/imports/commit',
];

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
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

export function setAccessToken(token: string | null): void {
  accessToken = token && token.trim() ? token.trim() : null;
}

export function clearAccessToken(): void {
  accessToken = null;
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

export interface RefreshResult {
  access_token: string;
  user?: Record<string, unknown>;
}

export async function refreshSession(): Promise<RefreshResult | null> {
  if (refreshInFlight) {
    const token = await refreshInFlight;
    return token ? { access_token: token } : null;
  }

  let capturedResult: RefreshResult | null = null;
  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = (await res.json()) as Partial<RefreshResult>;
      if (typeof data.access_token === 'string' && data.access_token.trim()) {
        accessToken = data.access_token.trim();
        capturedResult = { access_token: accessToken, user: data.user };
        return accessToken;
      }
      accessToken = null;
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  const token = await refreshInFlight;
  if (!token) return null;
  return capturedResult ?? { access_token: token };
}

export async function authFetch(url: string, init: RequestInit = {}): Promise<Response | null> {
  const method = (init.method || 'GET').toUpperCase();
  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(init.headers || {});
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (needsIdempotencyKey(url, method) && !headers.has('Idempotency-Key')) {
      headers.set('Idempotency-Key', createIdempotencyKey());
    }
    return headers;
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

  // Generate idempotency key once so any retry after 401 refresh reuses the same key
  const headers = buildHeaders(token);
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (res.status !== 401) {
    return res;
  }

  // Attempt one silent refresh on 401 (e.g. short-lived access token expired)
  const refreshed = await refreshSession();
  if (!refreshed?.access_token) {
    accessToken = null;
    unauthorizedHandler?.();
    return null;
  }

  headers.set('Authorization', `Bearer ${refreshed.access_token}`);
  const retryRes = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (retryRes.status === 401) {
    accessToken = null;
    unauthorizedHandler?.();
    return null;
  }

  return retryRes;
}
