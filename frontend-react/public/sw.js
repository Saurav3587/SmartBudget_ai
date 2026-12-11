// Kuberix Service Worker
const CACHE_NAME = 'kuberix-cache-v4';
const ASSETS_TO_CACHE = ['/', '/manifest.json', '/logo.svg', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve())))
    )
  );
  self.clients.claim();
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
            '<!doctype html><html><body style="font-family:sans-serif;background:#f7f4ee;color:#1f1b16;padding:32px;text-align:center;"><h2>You appear to be offline</h2><p>Reconnect to the internet and reload Kuberix.</p></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Stale-while-revalidate for static shell assets
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse.ok && url.pathname.startsWith('/assets/')) {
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
