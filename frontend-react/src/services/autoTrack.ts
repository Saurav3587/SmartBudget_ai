import { Capacitor, registerPlugin } from '@capacitor/core';
import { combineWithTimeout, hideBalancesHeader, timeoutForUrl } from './authSession';

export interface NativeAutoTrackStatus {
  isAndroid: boolean;
  enabled: boolean;
  hasToken: boolean;
  tokenExpiresAtMs?: number;
  apiBaseUrl: string;
  notificationAccessGranted: boolean;
  postNotificationsGranted: boolean;
}

export interface AutoTxEventPayload {
  title?: string;
  body?: string;
  amount?: number;
  type?: string;
}

interface KuberixAutoTrackPluginInterface {
  syncConfig(options: {
    enabled: boolean;
    token: string;
    apiBaseUrl: string;
    expiresAtMs?: number;
  }): Promise<NativeAutoTrackStatus>;
  clearConfig(): Promise<void>;
  getStatus(): Promise<NativeAutoTrackStatus>;
  openNotificationAccessSettings(): Promise<void>;
  requestPostNotifications(): Promise<{ granted: boolean }>;
  addListener(
    eventName: 'transactionAutoAdded',
    listenerFunc: (event: AutoTxEventPayload) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const KuberixAutoTrack = registerPlugin<KuberixAutoTrackPluginInterface>('KuberixAutoTrack');

const STORAGE_SERVER_URL = 'kuberix_server_url';
const STORAGE_AUTOTRACK_ENABLED = 'kuberix_autotrack_enabled';
const ENV_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_ANDROID_SERVER_URL = 'https://smartbudget-ai-c8sf.onrender.com';
const IS_DEV_BUILD = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);

// Trusted production origins allowed for custom Android server URL configuration.
// Matches AutoTrackPrefs.isTrustedApiBaseUrl on Android native.
const TRUSTED_HTTPS_EXACT_HOSTS = new Set<string>([
  'smartbudget-ai-c8sf.onrender.com',
]);
const TRUSTED_HTTPS_HOST_SUFFIXES: string[] = []; // kuberix.app removed until domain ownership is confirmed

let fetchInterceptorInstalled = false;

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function hasEnvApiBaseUrl(): boolean {
  return Boolean(ENV_API_BASE_URL) && isAllowedCustomServerUrl(ENV_API_BASE_URL);
}

export function isAllowedCustomServerUrl(raw: string): boolean {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (!host || host.endsWith('.')) return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.pathname && parsed.pathname !== '/') return false;
    if (parsed.search || parsed.hash) return false;
    // Origin only: an explicit non-default port is a different origin.
    // (Local http dev hosts may use a dev port; Java enforces the same rule.)
    if (parsed.protocol === 'https:' && parsed.port && parsed.port !== '443') return false;

    if (parsed.protocol === 'https:') {
      if (TRUSTED_HTTPS_EXACT_HOSTS.has(host)) return true;
      if (TRUSTED_HTTPS_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length)) {
        return true;
      }
      // Allow explicit build-time trusted host if configured via VITE_API_BASE_URL
      if (ENV_API_BASE_URL) {
        try {
          const env = new URL(ENV_API_BASE_URL);
          if (env.protocol === 'https:' && host === env.hostname.toLowerCase() && parsed.port === env.port) {
            return true;
          }
        } catch {
          // ignore malformed env URL
        }
      }
      return false;
    }

    if (parsed.protocol === 'http:') {
      return IS_DEV_BUILD && (host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2');
    }
    return false;
  } catch {
    return false;
  }
}

export function getSavedServerUrl(): string {
  if (typeof window === 'undefined') return hasEnvApiBaseUrl() ? ENV_API_BASE_URL : '';
  if (!isAndroidNative()) {
    try {
      localStorage.removeItem(STORAGE_SERVER_URL);
    } catch {
      // Ignore storage access errors
    }
    return '';
  }
  if (hasEnvApiBaseUrl()) return ENV_API_BASE_URL;
  try {
    const saved = (localStorage.getItem(STORAGE_SERVER_URL) || '').trim().replace(/\/+$/, '');
    if (isAllowedCustomServerUrl(saved)) return saved;
    if (saved) localStorage.removeItem(STORAGE_SERVER_URL);
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_ANDROID_SERVER_URL;
}

export function setSavedServerUrl(url: string): string {
  if (!isAndroidNative() || hasEnvApiBaseUrl()) {
    return getEffectiveApiOrigin();
  }
  const normalized = url.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    if (normalized && isAllowedCustomServerUrl(normalized)) {
      localStorage.setItem(STORAGE_SERVER_URL, normalized);
      return normalized;
    }
    localStorage.removeItem(STORAGE_SERVER_URL);
  }
  return DEFAULT_ANDROID_SERVER_URL;
}

export function clearSavedServerUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_SERVER_URL);
  } catch {
    // Ignore storage access errors
  }
}

export function getEffectiveApiOrigin(override?: string): string {
  if (!isAndroidNative()) {
    if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
      return window.location.origin.replace(/\/+$/, '');
    }
    return '';
  }
  if (hasEnvApiBaseUrl()) return ENV_API_BASE_URL;
  const candidate = (override ?? getSavedServerUrl()).trim().replace(/\/+$/, '');
  return isAllowedCustomServerUrl(candidate) ? candidate : DEFAULT_ANDROID_SERVER_URL;
}

export function getAutoTrackEnabledPref(): boolean {
  if (typeof window === 'undefined') return true;
  const raw = localStorage.getItem(STORAGE_AUTOTRACK_ENABLED);
  return raw === null ? true : raw === 'true';
}

export function clearAutoTrackPrefs(): void {
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(STORAGE_AUTOTRACK_ENABLED); } catch { /* ignore */ }
}

export function setAutoTrackEnabledPref(enabled: boolean): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_AUTOTRACK_ENABLED, enabled ? 'true' : 'false');
  }
}

export function installApiBaseInterceptor(): void {
  if (typeof window === 'undefined' || fetchInterceptorInstalled) return;
  fetchInterceptorInstalled = true;

  const originalFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (!originalFetch) return;

  const wrappedFetch: typeof window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const base = isAndroidNative() ? getSavedServerUrl() : '';
    const urlString =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isApiCall = urlString.startsWith('/api/');
    const targetInput = base && isApiCall ? `${base}${urlString}` : input;
    if (!isApiCall) return originalFetch(targetInput, init);
    // ALWAYS combine caller signal with a timeout — previously any caller
    // signal disabled the timeout entirely and the request could hang.
    const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const { signal, cleanup } = combineWithTimeout(callerSignal, timeoutForUrl(urlString));
    const headers = new Headers(init?.headers || {});
    for (const [k, v] of Object.entries(hideBalancesHeader())) headers.set(k, v);
    return originalFetch(targetInput, { ...init, headers, signal }).finally(cleanup);
  };

  try {
    const descriptor =
      Object.getOwnPropertyDescriptor(window, 'fetch') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window), 'fetch');

    if (descriptor && !descriptor.writable && !descriptor.set) {
      return;
    }

    window.fetch = wrappedFetch;
  } catch {
    // Some embedded preview environments expose a read-only window.fetch getter;
    // relative /api/* calls already target the current origin directly.
  }
}

function isScopedAutoTrackJwt(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = JSON.parse(atob(padded)) as { purpose?: unknown };
    return decoded?.purpose === 'autotrack';
  } catch {
    return false;
  }
}

export async function syncNativeAutoTrack(
  enabled: boolean,
  token: string,
  serverUrlOverride?: string,
  expiresAtMs?: number,
): Promise<NativeAutoTrackStatus | null> {
  if (!isAndroidNative()) return null;
  const apiBaseUrl = getEffectiveApiOrigin(serverUrlOverride);
  if (!apiBaseUrl || !isAllowedCustomServerUrl(apiBaseUrl)) {
    // Never leave a token bound to an origin we no longer trust.
    await clearNativeAutoTrack();
    return null;
  }
  if (!token || !isScopedAutoTrackJwt(token)) {
    if (!enabled) {
      try {
        return await KuberixAutoTrack.syncConfig({
          enabled: false,
          token: '',
          apiBaseUrl,
          expiresAtMs: 0,
        });
      } catch {
        return null;
      }
    }
    // Never pass a full interactive access token or malformed token to native background prefs.
    await clearNativeAutoTrack();
    return null;
  }
  try {
    return await KuberixAutoTrack.syncConfig({
      enabled,
      token,
      apiBaseUrl,
      expiresAtMs: expiresAtMs ?? 0,
    });
  } catch {
    return null;
  }
}

export async function clearNativeAutoTrack(): Promise<void> {
  if (!isAndroidNative()) return;
  try {
    await KuberixAutoTrack.clearConfig();
  } catch {
    // Ignore outside Android runtime
  }
}

export async function fetchNativeAutoTrackStatus(): Promise<NativeAutoTrackStatus | null> {
  if (!isAndroidNative()) return null;
  try {
    return await KuberixAutoTrack.getStatus();
  } catch {
    return null;
  }
}

export async function openAndroidNotificationSettings(): Promise<boolean> {
  if (!isAndroidNative()) return false;
  try {
    await KuberixAutoTrack.openNotificationAccessSettings();
    return true;
  } catch {
    return false;
  }
}

export async function requestAlertNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (isAndroidNative()) {
    try {
      const res = await KuberixAutoTrack.requestPostNotifications();
      return res.granted ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  const perm = await Notification.requestPermission();
  return perm === 'granted' ? 'granted' : 'denied';
}

export function getWebNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function fireConfirmationNotification(title: string, body: string): void {
  if (isAndroidNative()) return;
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore Notification constructor failures in restricted contexts
    }
  }
}

export async function subscribeNativeAutoTrackEvents(
  handler: (payload: AutoTxEventPayload) => void
): Promise<() => void> {
  if (!isAndroidNative()) {
    return () => {};
  }
  try {
    const handle = await KuberixAutoTrack.addListener('transactionAutoAdded', handler);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}
