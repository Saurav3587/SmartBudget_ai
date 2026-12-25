// Kuberix Service Worker
const CACHE_NAME = 'kuberix-cache-v11';
const ASSETS_TO_CACHE = [
  '/',
  '/manifest.json',
  '/logo.svg',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/kuberix-mark.png',
  '/fonts/bricolage-grotesque-latin.woff2',
  '/fonts/manrope-latin.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  // Claim clients only after old caches are gone, so a page never mixes
  // shell assets from two builds (update race).
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve())))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Network-first for HTML navigation & manifest so new builds and icons apply immediately
  if (event.request.mode === 'navigate' || url.pathname === '/manifest.json') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok && event.request.mode === 'navigate') {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(event.request.mode === 'navigate' ? '/' : event.request);
          if (cached) return cached;
          return new Response(
            '<!doctype html><html><body style="font-family:sans-serif;background:#FFF6EE;color:#2E1C13;padding:32px;text-align:center;"><h2>You appear to be offline</h2><p>Reconnect to the internet and reload Kuberix.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Hashed build assets are immutable: cache-first. Other static files:
  // stale-while-revalidate. Never cache error responses.
  const isHashedAsset = url.pathname.startsWith('/assets/');
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (isHashedAsset && cachedResponse) return cachedResponse;
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (
            networkResponse.ok &&
            (isHashedAsset ||
              url.pathname.endsWith('.png') ||
              url.pathname.endsWith('.svg') ||
              url.pathname.endsWith('.woff2'))
          ) {
            const copy = networkResponse.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse || new Response('Offline', { status: 503 }));
      return cachedResponse || fetchPromise;
    })
  );
});
