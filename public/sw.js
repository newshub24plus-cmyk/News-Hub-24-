const CACHE_NAME = 'nh24-standalone-2026.5';
const STATIC_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png'
];

// Read-only public news endpoints safe for offline reading cache
const OFFLINE_NEWS_API_ALLOWLIST = [
  '/api/articles',
  '/api/analytics',
  '/api/monetization/ads-live',
  '/api/frontpage-updates',
  '/api/continental-network'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve()))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache authenticated developer v1 API, payouts, admin, or binary APK downloads
  if (
    url.pathname.startsWith('/api/v1/') ||
    url.pathname.startsWith('/api/developer/') ||
    url.pathname.startsWith('/api/owner/') ||
    url.pathname.startsWith('/api/monetization/paystack') ||
    url.pathname.startsWith('/downloads/')
  ) {
    return;
  }

  // Network-first with offline cache fallback for public read-only news feeds
  if (OFFLINE_NEWS_API_ALLOWLIST.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Never cache other private/dynamic API routes or XML sitemaps
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rss/') ||
    url.pathname.endsWith('.xml')
  ) {
    return;
  }

  // Network-first for HTML navigation & dynamic pages, cache fallback when offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Stale-while-revalidate for static assets & icons
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
