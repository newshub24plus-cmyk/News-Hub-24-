function sanitizeJsonPayloadText(rawText: string): string {
  let clean = rawText.replace(/^\uFEFF/, '').trim();
  if (clean.startsWith(")]}'")) {
    clean = clean.slice(4).trimStart();
  }
  return clean;
}

function isLikelyHtmlDocument(text: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    return true;
  }
  const head = text.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<head') || head.startsWith('<body');
}

export async function purgeApiServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    await Promise.all(
      cacheNames.map(async (cacheName) => {
        const cache = await window.caches.open(cacheName);
        const requests = await cache.keys();
        await Promise.all(
          requests.map(async (req) => {
            try {
              const reqUrl = new URL(req.url);
              if (/^\/+api(?:\/|$)/i.test(reqUrl.pathname)) {
                await cache.delete(req);
              }
            } catch {
              // Ignore invalid cached request URLs
            }
          })
        );
      })
    );
  } catch {
    // Cache Storage may be unavailable in restricted contexts
  }
}

function buildSyntheticJsonErrorResponse(
  status: number,
  error: string,
  extra: Record<string, unknown> = {}
): Response {
  return new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function isHtmlResponse(res: Response): Promise<boolean> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    return true;
  }
  if (
    ct.includes('application/json') ||
    ct.includes('+json') ||
    ct.includes('text/event-stream') ||
    ct.includes('application/octet-stream') ||
    ct.includes('application/xml') ||
    ct.includes('text/xml') ||
    ct.includes('text/csv') ||
    ct.includes('application/vnd.android')
  ) {
    return false;
  }
  try {
    const sample = await res.clone().text();
    return isLikelyHtmlDocument(sample, ct);
  } catch {
    return false;
  }
}

function appendCacheBuster(urlObj: URL): string {
  const next = new URL(urlObj.toString());
  next.searchParams.set('_nh_rt', String(Date.now()));
  return `${next.pathname}${next.search}${next.hash}`;
}

const nativeWindowFetch: typeof window.fetch | null =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : null;

let apiFetchGuardInstalled = false;

/**
 * Core API-safe fetch wrapper:
 * - Sends `Accept: application/json` and `X-Requested-With: XMLHttpRequest` (signals Cloud Run/IAP proxies never to redirect AJAX calls to HTTP 200 HTML).
 * - Enforces `cache: 'no-store'` and `credentials: 'same-origin'` on same-origin `/api/*` requests.
 * - Purges Service Worker `/api/*` caches and automatically retries once if an HTML interstitial is received.
 * - Diagnoses IAP/session expiry cleanly via `/api/health` and always returns structured JSON on HTML blocks.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (!nativeWindowFetch) {
    throw new Error('Fetch API is unavailable in this environment.');
  }

  let rawUrl: string;
  if (typeof input === 'string') {
    rawUrl = input;
  } else if (input instanceof URL) {
    rawUrl = input.toString();
  } else {
    rawUrl = input.url;
  }

  // Only intercept same-origin /api/* calls (and normalize accidental //api/... double slashes)
  let resolvedUrl: URL | null = null;
  try {
    const normalizedInput = rawUrl.startsWith('//api')
      ? rawUrl.replace(/^\/{2,}/, '/')
      : rawUrl;
    resolvedUrl = new URL(normalizedInput, window.location.origin);
  } catch {
    resolvedUrl = null;
  }

  const isSameOriginApi =
    resolvedUrl !== null &&
    resolvedUrl.origin === window.location.origin &&
    /^\/+api(?:\/|$)/i.test(resolvedUrl.pathname);

  if (!isSameOriginApi || !resolvedUrl) {
    return nativeWindowFetch(input, init);
  }

  resolvedUrl.pathname = resolvedUrl.pathname.replace(/^\/{2,}/, '/');

  // Leave SSE event streams untouched
  if (resolvedUrl.pathname.toLowerCase() === '/api/notifications/stream') {
    return nativeWindowFetch(input, init);
  }

  const method = (
    init?.method ||
    (input instanceof Request ? input.method : 'GET')
  ).toUpperCase();

  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  if (!headers.has('accept')) {
    headers.set('Accept', 'application/json, text/plain;q=0.9');
  }
  if (!headers.has('x-requested-with')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  const normalizedPathAndQuery = `${resolvedUrl.pathname}${resolvedUrl.search}${resolvedUrl.hash}`;
  const requestInit: RequestInit = {
    ...init,
    headers,
    credentials: init?.credentials ?? (input instanceof Request ? input.credentials : 'same-origin'),
    cache: init?.cache ?? 'no-store'
  };

  const requestTarget: RequestInfo | URL =
    input instanceof Request ? new Request(normalizedPathAndQuery, input) : normalizedPathAndQuery;

  const firstResponse = await nativeWindowFetch(requestTarget, requestInit);
  const firstWasHtml = await isHtmlResponse(firstResponse);

  if (!firstWasHtml) {
    return firstResponse;
  }

  // An HTML page was returned (meaning a proxy, SW cache, or IAP interstitial intercepted the call—Express handler never returned JSON).
  await purgeApiServiceWorkerCaches();

  const canRetryBodySafely =
    !(input instanceof Request) &&
    (method === 'GET' ||
      method === 'HEAD' ||
      typeof init?.body === 'undefined' ||
      typeof init?.body === 'string');

  if (canRetryBodySafely) {
    const retryHeaders = new Headers(headers);
    retryHeaders.set('Cache-Control', 'no-cache');
    retryHeaders.set('Pragma', 'no-cache');
    retryHeaders.set('X-Requested-With', 'XMLHttpRequest');
    const retryUrl =
      method === 'GET' || method === 'HEAD'
        ? appendCacheBuster(resolvedUrl)
        : normalizedPathAndQuery;

    const retryResponse = await nativeWindowFetch(retryUrl, {
      ...requestInit,
      headers: retryHeaders,
      credentials: 'include',
      cache: 'no-store'
    });
    if (!(await isHtmlResponse(retryResponse))) {
      return retryResponse;
    }
  }

  // Probe /api/health to distinguish session/IAP expiration vs endpoint-specific HTML response
  let previewSessionExpired = false;
  try {
    const healthProbe = await nativeWindowFetch(`/api/health?_nh_rt=${Date.now()}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Cache-Control': 'no-cache'
      },
      signal: AbortSignal.timeout(2500)
    });
    if (await isHtmlResponse(healthProbe)) {
      previewSessionExpired = true;
    }
  } catch {
    // Network probe failed; fall through to clean JSON error
  }

  if (previewSessionExpired) {
    return buildSyntheticJsonErrorResponse(
      401,
      'Preview session expired and the gateway returned an HTML page instead of JSON. Reload the page to refresh your session.',
      { sessionExpired: true, httpStatusObserved: firstResponse.status }
    );
  }

  return buildSyntheticJsonErrorResponse(
    502,
    `Session or endpoint returned an HTML page instead of JSON (HTTP ${firstResponse.status}). Reload the page and try again.`,
    { htmlResponseBlocked: true, httpStatusObserved: firstResponse.status, path: resolvedUrl.pathname }
  );
}

/**
 * Installs `apiFetch` globally as `window.fetch` using descriptor-safe `Object.defineProperty`
 * across both `window` and `Window.prototype`, never throwing even when `fetch` is frozen.
 */
export function installGlobalApiFetchGuard(): void {
  if (apiFetchGuardInstalled || typeof window === 'undefined' || !nativeWindowFetch) {
    return;
  }

  const guardedFetch: typeof window.fetch = (input, init) => apiFetch(input, init);

  try {
    const proto = Object.getPrototypeOf(window);
    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    const protoDesc = proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : undefined;
    const desc = ownDesc ?? protoDesc;

    if (!desc || desc.writable) {
      window.fetch = guardedFetch;
      apiFetchGuardInstalled = true;
      return;
    }

    if (desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: guardedFetch,
        writable: true,
        configurable: true,
        enumerable: desc.enumerable ?? true
      });
      apiFetchGuardInstalled = true;
      return;
    }

    if (proto && protoDesc?.configurable) {
      Object.defineProperty(proto, 'fetch', {
        value: guardedFetch,
        writable: true,
        configurable: true,
        enumerable: protoDesc.enumerable ?? true
      });
      apiFetchGuardInstalled = true;
    }
  } catch {
    // Host browser/sandbox froze window.fetch; critical callers still use apiFetch() directly
  }
}

export async function safeReadJson<T = Record<string, any>>(res: Response): Promise<T> {
  const rawText = await res.text();
  const clean = sanitizeJsonPayloadText(rawText);
  if (!clean) {
    throw new Error(`Server returned an empty response (HTTP ${res.status}).`);
  }
  try {
    return JSON.parse(clean) as T;
  } catch {
    const contentType = res.headers.get('content-type') || '';
    if (isLikelyHtmlDocument(clean, contentType)) {
      throw new Error(
        `Session or endpoint returned an HTML page instead of JSON (HTTP ${res.status}). Reload the page and try again.`
      );
    }
    throw new Error(`Unexpected response format from server (HTTP ${res.status}).`);
  }
}

export async function safeReadJsonOrNull<T = Record<string, any>>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  const rawText = await res.text().catch(() => '');
  const clean = sanitizeJsonPayloadText(rawText);
  if (!clean) return null;
  try {
    return JSON.parse(clean) as T;
  } catch {
    return null;
  }
}
