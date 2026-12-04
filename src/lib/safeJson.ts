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

let apiFetchGuardInstalled = false;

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

/**
 * Normalizes same-origin `/api/*` fetch requests to send `Accept: application/json`,
 * bypass browser/SW HTML cache poisoning, retry idempotent GETs if an HTML page
 * is returned, and surface clean JSON errors instead of raw HTML HTTP 200 payloads.
 */
export function installGlobalApiFetchGuard(): void {
  if (apiFetchGuardInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  apiFetchGuardInstalled = true;

  const nativeFetch = window.fetch.bind(window);

  window.fetch = async function guardedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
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
      return nativeFetch(input, init);
    }

    // Normalize path if accidental leading double slashes were passed
    resolvedUrl.pathname = resolvedUrl.pathname.replace(/^\/{2,}/, '/');

    // Leave SSE event streams untouched
    if (resolvedUrl.pathname.toLowerCase() === '/api/notifications/stream') {
      return nativeFetch(input, init);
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

    const normalizedPathAndQuery = `${resolvedUrl.pathname}${resolvedUrl.search}${resolvedUrl.hash}`;
    const requestInit: RequestInit = {
      ...init,
      headers,
      credentials: init?.credentials ?? (input instanceof Request ? input.credentials : 'same-origin'),
      cache: init?.cache ?? 'no-store'
    };

    const requestTarget: RequestInfo | URL =
      input instanceof Request ? new Request(normalizedPathAndQuery, input) : normalizedPathAndQuery;

    const firstResponse = await nativeFetch(requestTarget, requestInit);
    if (!(await isHtmlResponse(firstResponse))) {
      return firstResponse;
    }

    // Purge any stale /api/* entries from Service Worker / Cache Storage
    await purgeApiServiceWorkerCaches();

    // Retry idempotent GET/HEAD requests once with explicit cache bypass
    if ((method === 'GET' || method === 'HEAD') && !(input instanceof Request)) {
      const retryHeaders = new Headers(headers);
      retryHeaders.set('Cache-Control', 'no-cache');
      retryHeaders.set('Pragma', 'no-cache');
      const retryResponse = await nativeFetch(appendCacheBuster(resolvedUrl), {
        ...requestInit,
        headers: retryHeaders,
        cache: 'no-store'
      });
      if (!(await isHtmlResponse(retryResponse))) {
        return retryResponse;
      }
    }

    // Diagnose whether the preview/proxy session itself expired by probing /api/health
    let previewSessionExpired = false;
    try {
      const healthProbe = await nativeFetch(`/api/health?_nh_rt=${Date.now()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache'
        },
        signal: AbortSignal.timeout(2500)
      });
      if (await isHtmlResponse(healthProbe)) {
        previewSessionExpired = true;
      }
    } catch {
      // Network probe failed; keep generic HTML-instead-of-JSON diagnosis
    }

    if (previewSessionExpired) {
      return buildSyntheticJsonErrorResponse(
        401,
        'Preview session expired and returned an HTML page instead of JSON. Reload the page to refresh your session.',
        { sessionExpired: true, httpStatusObserved: firstResponse.status }
      );
    }

    return buildSyntheticJsonErrorResponse(
      502,
      `Session or endpoint returned an HTML page instead of JSON (HTTP ${firstResponse.status}). Reload the page and try again.`,
      { htmlResponseBlocked: true, httpStatusObserved: firstResponse.status }
    );
  };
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
