const CACHE_NAME = 'nh24-standalone-2026.5';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png'
];

// Read-only public news endpoints safe for offline reading cache (strictly JSON only)
const OFFLINE_NEWS_API_ALLOWLIST = [
  '/api/articles',
  '/api/analytics',
  '/api/monetization/ads-live',
  '/api/frontpage-updates',
  '/api/continental-network'
];

function isPreviewHost() {
  const host = (self.location && self.location.hostname ? self.location.hostname : '').toLowerCase();
  return (
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

function isViteDevAsset(pathname) {
  return (
    pathname.startsWith('/@vite') ||
    pathname.startsWith('/@react-refresh') ||
    pathname.startsWith('/@id/') ||
    pathname.startsWith('/@fs/') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  );
}

function isJsonResponse(response) {
  if (!response) return false;
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
}

async function purgeNonJsonApiEntriesFromCache() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const requests = await cache.keys();
    await Promise.all(
      requests.map(async (req) => {
        try {
          const reqUrl = new URL(req.url);
          if (/^\/+api(?:\/|$)/i.test(reqUrl.pathname)) {
            const match = await cache.match(req);
            if (!match || match.redirected || !isJsonResponse(match)) {
              await cache.delete(req);
            }
          }
        } catch {
          // Ignore malformed cache keys
        }
      })
    );
  } catch {
    // Non-fatal cache maintenance
  }
}

self.addEventListener('install', (event) => {
  if (!isPreviewHost()) {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined)
    );
  }
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve())))
      )
      .then(() => purgeNonJsonApiEntriesFromCache())
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const normalizedPath = url.pathname.replace(/^\/{2,}/, '/').toLowerCase();
  const isApiPath = normalizedPath === '/api' || normalizedPath.startsWith('/api/');
  const acceptHeader = (request.headers.get('accept') || '').toLowerCase();
  const isAjaxJson =
    request.headers.get('x-requested-with') === 'XMLHttpRequest' ||
    acceptHeader.includes('application/json');

  // Never intercept or cache Vite dev modules, Cloud Run / AI Studio preview hosts, or explicit live JSON API calls
  if (isPreviewHost() || isViteDevAsset(url.pathname) || (isApiPath && isAjaxJson)) {
    return;
  }

  // Never intercept authenticated developer v1 API, payouts, admin, notifications SSE, or binary APK downloads
  if (
    normalizedPath.startsWith('/api/v1/') ||
    normalizedPath.startsWith('/api/developer/') ||
    normalizedPath.startsWith('/api/owner/') ||
    normalizedPath.startsWith('/api/monetization/paystack') ||
    normalizedPath.startsWith('/api/notifications/') ||
    normalizedPath.startsWith('/downloads/')
  ) {
    return;
  }

  // Network-first with strict JSON-only offline cache fallback for public read-only news feeds
  if (OFFLINE_NEWS_API_ALLOWLIST.some((prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`))) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (
            response &&
            response.status === 200 &&
            !response.redirected &&
            (response.type === 'basic' || response.type === 'cors') &&
            isJsonResponse(response)
          ) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached && isJsonResponse(cached) && !cached.redirected) {
              return cached;
            }
            return new Response(
              JSON.stringify({ error: 'Offline: network unavailable for live news feed.' }),
              {
                status: 503,
                headers: { 'Content-Type': 'application/json; charset=utf-8' }
              }
            );
          })
        )
    );
    return;
  }

  // Never cache or fall back to HTML for any API route or XML sitemap
  if (
    normalizedPath === '/api' ||
    normalizedPath.startsWith('/api/') ||
    normalizedPath.startsWith('/rss/') ||
    normalizedPath.endsWith('.xml')
  ) {
    return;
  }

  // Network-first for HTML page navigations only (never API requests)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && !response.redirected) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/')).then((res) => res || Response.error())
        )
    );
    return;
  }

  // Stale-while-revalidate for static assets & icons (never API, never HTML)
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (
            response &&
            response.status === 200 &&
            !response.redirected &&
            !(response.headers.get('content-type') || '').toLowerCase().includes('text/html')
          ) {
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
