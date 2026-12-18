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
  return (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body')
  );
}

export async function purgeApiServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (
      'serviceWorker' in navigator &&
      /^(?:ais-dev-|ais-pre-|localhost$|127\.0\.0\.1$)/i.test(window.location.hostname)
    ) {
      const registrations = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    }
    if (!('caches' in window)) return;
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
    // Cache Storage / Service Worker may be unavailable in restricted contexts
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

const STARTING_SERVER_PATTERNS: RegExp[] = [
  /starting\s+server/i,
  /server\s+is\s+starting/i,
  /server\s+starting/i,
  /splash[-_\s]?screen/i,
  /app\s+is\s+starting/i,
  /initializing\s+container/i,
  /container\s+(?:is\s+)?(?:starting|initializing|warming\s*up|booting)/i,
  /waking\s+up\s+(?:the\s+)?server/i,
  /loading\s+(?:dev(?:elopment)?\s+)?(?:server|preview|app|workspace)/i,
  /waiting\s+for\s+(?:the\s+)?(?:server|port|backend)/i,
  /please\s+wait[^<]{0,120}(?:server|starting|booting|ready)/i,
  /service\s+unavailable/i,
  /bad\s+gateway/i
];

const AUTH_INTERSTITIAL_PATTERNS: RegExp[] = [
  /accounts\.google\.com/i,
  /sign\s*in\s*[-–—|]\s*google/i,
  /choose\s+an\s+account/i,
  /\boauth2?\b/i,
  /\bsingle\s+sign[- ]on\b/i,
  /access\s+denied/i,
  /unauthorized\s+access/i
];

const NON_JSON_API_PATH_RE =
  /^\/api\/(?:notifications\/stream|compliance\/tax\/documents\/[^/]+\/download|ussd\/|.*?\.(?:xml|csv|txt|png|jpg|jpeg|svg|pdf|apk))$/i;

function isStartingServerInterstitial(titleHint: string | null, rawSample?: string): boolean {
  const combined = `${titleHint ?? ''}\n${(rawSample ?? '').slice(0, 16_384)}`;
  return STARTING_SERVER_PATTERNS.some((re) => re.test(combined));
}

function isRealAuthInterstitial(titleHint: string | null, rawSample?: string): boolean {
  const combined = `${titleHint ?? ''}\n${(rawSample ?? '').slice(0, 16_384)}`;
  return AUTH_INTERSTITIAL_PATTERNS.some((re) => re.test(combined));
}

async function inspectHtmlResponse(
  res: Response,
  expectJsonApi = true
): Promise<{
  isHtml: boolean;
  isNonJsonFake200: boolean;
  titleHint: string | null;
  isStartingServer: boolean;
  isRealAuth: boolean;
}> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const isVerifiedExpressJson =
    res.headers.get('x-nh24-valid-json') === 'true' &&
    (ct.includes('application/json') || ct.includes('+json'));
  if (isVerifiedExpressJson && res.status >= 200 && res.status < 500) {
    return {
      isHtml: false,
      isNonJsonFake200: false,
      titleHint: null,
      isStartingServer: false,
      isRealAuth: false
    };
  }
  const extractTitle = (html: string): string | null => {
    const match = html.match(/<title[^>]*>([\s\S]{1,120}?)<\/title>/i);
    if (!match) return null;
    const text = match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return text || null;
  };
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    try {
      const sample = await res.clone().text();
      const titleHint = extractTitle(sample);
      const isRealAuth = isRealAuthInterstitial(titleHint, sample);
      const isStartingServer = !isRealAuth && isStartingServerInterstitial(titleHint, sample);
      return {
        isHtml: true,
        isNonJsonFake200: true,
        titleHint,
        isStartingServer,
        isRealAuth
      };
    } catch {
      return {
        isHtml: true,
        isNonJsonFake200: true,
        titleHint: null,
        isStartingServer: false,
        isRealAuth: false
      };
    }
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
    if (res.ok && (ct.includes('application/json') || ct.includes('+json'))) {
      return {
        isHtml: false,
        isNonJsonFake200: false,
        titleHint: null,
        isStartingServer: false,
        isRealAuth: false
      };
    }
    try {
      const sample = await res.clone().text();
      if (isLikelyHtmlDocument(sample, '')) {
        const titleHint = extractTitle(sample);
        const isRealAuth = isRealAuthInterstitial(titleHint, sample);
        return {
          isHtml: true,
          isNonJsonFake200: true,
          titleHint,
          isStartingServer: !isRealAuth && isStartingServerInterstitial(titleHint, sample),
          isRealAuth
        };
      }
      if (
        (ct.includes('application/json') || ct.includes('+json')) &&
        isStartingServerInterstitial(null, sample)
      ) {
        const clean = sanitizeJsonPayloadText(sample);
        try {
          JSON.parse(clean);
        } catch {
          return {
            isHtml: false,
            isNonJsonFake200: true,
            titleHint: 'Starting Server...',
            isStartingServer: true,
            isRealAuth: false
          };
        }
      }
    } catch {
      return {
        isHtml: false,
        isNonJsonFake200: false,
        titleHint: null,
        isStartingServer: false,
        isRealAuth: false
      };
    }
    return {
      isHtml: false,
      isNonJsonFake200: false,
      titleHint: null,
      isStartingServer: false,
      isRealAuth: false
    };
  }
  try {
    const sample = await res.clone().text();
    const isHtml = isLikelyHtmlDocument(sample, ct);
    const titleHint = isHtml ? extractTitle(sample) : null;
    const isRealAuth = isRealAuthInterstitial(titleHint, sample);
    const matchesBootText = !isRealAuth && isStartingServerInterstitial(titleHint, sample);
    let isNonJsonFake200 = isHtml || matchesBootText;
    if (!isNonJsonFake200 && expectJsonApi && res.status >= 200 && res.status < 300) {
      const clean = sanitizeJsonPayloadText(sample);
      if (!clean) {
        isNonJsonFake200 = true;
      } else {
        try {
          JSON.parse(clean);
        } catch {
          isNonJsonFake200 = true;
        }
      }
    }
    return {
      isHtml,
      isNonJsonFake200,
      titleHint: titleHint ?? (matchesBootText ? 'Starting Server...' : null),
      isStartingServer: matchesBootText || (!isRealAuth && isNonJsonFake200 && (res.status === 200 || res.status >= 502)),
      isRealAuth
    };
  } catch {
    return {
      isHtml: false,
      isNonJsonFake200: false,
      titleHint: null,
      isStartingServer: false,
      isRealAuth: false
    };
  }
}

async function isHtmlResponse(res: Response): Promise<boolean> {
  return (await inspectHtmlResponse(res, false)).isHtml;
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

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => {
      controller.abort();
    }, ms);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    return controller.signal;
  }
  return undefined;
}

export interface ServerReadyResult {
  ready: boolean;
  status?: number;
  sessionExpired?: boolean;
  stillStarting?: boolean;
  htmlPageTitle?: string | null;
}

export interface ServerWakeState {
  booting: boolean;
  attempt: number;
  delayMs: number | null;
  status?: number;
  reason?: string;
}

let currentWakeState: ServerWakeState = {
  booting: false,
  attempt: 0,
  delayMs: null
};
const wakeListeners = new Set<(state: ServerWakeState) => void>();

function emitServerWakeState(next: ServerWakeState): void {
  currentWakeState = next;
  for (const listener of wakeListeners) {
    try {
      listener(next);
    } catch {
      // Ignore UI subscriber errors
    }
  }
}

export function getServerWakeState(): ServerWakeState {
  return currentWakeState;
}

export function subscribeServerWakeState(
  listener: (state: ServerWakeState) => void
): () => void {
  wakeListeners.add(listener);
  return () => {
    wakeListeners.delete(listener);
  };
}

export interface RetryBackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  factor?: number;
  jitter?: 'equal' | 'full' | 'none';
  signal?: AbortSignal;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  onRetry?: (event: {
    attempt: number;
    maxRetries: number;
    delayMs: number;
    reason: string;
  }) => void;
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.round(asSeconds * 1000);
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    return Math.max(0, asDate - Date.now());
  }
  return null;
}

export function computeExponentialBackoffMs(
  attempt: number,
  options?: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    factor?: number;
    jitter?: 'equal' | 'full' | 'none';
    retryAfterHeader?: string | null;
  }
): number {
  const baseDelayMs = Math.max(50, options?.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 8_000);
  const factor = Math.max(1.2, options?.factor ?? 2);

  const retryAfterMs = parseRetryAfterMs(options?.retryAfterHeader ?? null);
  if (retryAfterMs !== null && retryAfterMs > 0) {
    return Math.min(maxDelayMs, Math.max(baseDelayMs, retryAfterMs));
  }

  const exp = Math.min(maxDelayMs, Math.round(baseDelayMs * Math.pow(factor, Math.max(0, attempt - 1))));
  const jitterMode = options?.jitter ?? 'equal';
  if (jitterMode === 'none') return exp;
  if (jitterMode === 'full') return Math.max(50, Math.round(Math.random() * exp));
  const half = Math.floor(exp / 2);
  return Math.max(50, half + Math.round(Math.random() * half));
}

export async function retryWithExponentialBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryBackoffOptions = {}
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(8, options.maxRetries ?? 4));
  for (let attempt = 1; ; attempt += 1) {
    if (options.signal?.aborted) {
      throw new DOMException('Retry aborted', 'AbortError');
    }
    try {
      return await operation(attempt);
    } catch (err: unknown) {
      const retryable =
        attempt <= maxRetries &&
        !options.signal?.aborted &&
        (options.shouldRetry ? options.shouldRetry(err, attempt) : true);
      if (!retryable) {
        throw err;
      }
      const delayMs = computeExponentialBackoffMs(attempt, options);
      options.onRetry?.({
        attempt,
        maxRetries,
        delayMs,
        reason: err instanceof Error ? err.message : 'Transient error'
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, delayMs));
    }
  }
}

let activeWarmupPromise: Promise<ServerReadyResult> | null = null;
let lastVerifiedApiActivityAtMs = 0;

function resolveApiBaseOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    const envBase = (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL?.trim();
    if (envBase && /^https?:\/\//i.test(envBase)) {
      return envBase.replace(/\/+$/, '');
    }
  } catch {
    // Fallback to window.location.origin
  }
  return window.location.origin;
}

function isNonMutatingPayoutPreflight(
  pathname: string,
  method: string,
  body: RequestInit['body'] | undefined
): boolean {
  if (method !== 'POST') return false;
  const lowerPath = pathname.toLowerCase();
  if (lowerPath === '/api/owner/withdraw/preflight') {
    return true;
  }
  if (lowerPath === '/api/payouts/live' && typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as { mode?: unknown; amountUsd?: unknown; amount?: unknown; methodId?: unknown };
      const m = typeof parsed.mode === 'string' ? parsed.mode.trim().toLowerCase() : '';
      if (m === 'status' || m === 'preflight' || m === 'validate') {
        return true;
      }
      if (!m && parsed.amountUsd === undefined && parsed.amount === undefined && parsed.methodId === undefined) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

async function isColdStartGatewayResponse(res: Response): Promise<boolean> {
  if (res.status !== 502 && res.status !== 503 && res.status !== 504) {
    return false;
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json') && !ct.includes('+json')) {
    return true;
  }
  try {
    const text = await res.clone().text();
    const clean = sanitizeJsonPayloadText(text);
    if (!clean) return true;
    const parsed = JSON.parse(clean) as { serverReady?: boolean; serverStartingInterstitial?: boolean };
    if (parsed.serverStartingInterstitial) return true;
    // Express business/gateway error JSON has serverReady or ok=false from our route; do NOT treat explicit route errors as cold-start
    return parsed.serverReady !== true && !('error' in parsed);
  } catch {
    return true;
  }
}

/**
 * Waits for the backend Express server to exit any Cloud Run / preview "[Starting Server...]" Fake HTTP 200
 * or cold-start 502/503 boot phase and return live HTTP 200 JSON from `/api/health`.
 * Coalesces concurrent callers into a single polling loop and fails fast ONLY on real OAuth/login HTML.
 */
export async function waitForLiveServerJsonReady(
  maxWaitMs = 30_000
): Promise<ServerReadyResult> {
  if (!nativeWindowFetch) {
    return { ready: false };
  }
  if (activeWarmupPromise) {
    return activeWarmupPromise;
  }

  const baseOrigin = resolveApiBaseOrigin();
  const healthBaseUrl =
    typeof window !== 'undefined' && baseOrigin !== window.location.origin
      ? `${baseOrigin}/api/health`
      : '/api/health';

  const runLoop = async (): Promise<ServerReadyResult> => {
    const deadline = Date.now() + Math.max(1_000, maxWaitMs);
    let attempt = 0;
    let lastHtmlTitle: string | null = null;
    let lastWasStarting = false;
    let lastStatus: number | undefined;
    let lastReason: string | undefined;

    let retryAfterHeader: string | null = null;
    while (Date.now() <= deadline) {
      attempt += 1;
      retryAfterHeader = null;
      try {
        const pollNonce = createWakeNonce();
        const healthRes = await nativeWindowFetch(
          `${healthBaseUrl}?nonce=${encodeURIComponent(pollNonce)}&_nh_wake=${Date.now()}`,
          {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              'Cache-Control': 'no-cache',
              Pragma: 'no-cache'
            },
            signal: createTimeoutSignal(3_500)
          }
        );
        lastStatus = healthRes.status;
        retryAfterHeader = healthRes.headers.get('retry-after');

        const inspection = await inspectHtmlResponse(healthRes, true);
        if (!inspection.isHtml && !inspection.isNonJsonFake200) {
          const raw = await healthRes.text().catch(() => '');
          const clean = sanitizeJsonPayloadText(raw);
          if (clean) {
            try {
              const parsed = JSON.parse(clean) as {
                ok?: boolean;
                genuineHttp200?: boolean;
                serverReady?: boolean;
                jsonOnlyApi?: boolean;
                fakeHttp200?: boolean;
                attestation?: {
                  genuineBackend?: boolean;
                  fakeHttp200?: boolean;
                  nonceEcho?: string;
                  signatureHmacSha256?: string;
                };
              };
              const att = parsed?.attestation;
              const hasValidAttestation = Boolean(
                att &&
                  att.genuineBackend === true &&
                  att.fakeHttp200 !== true &&
                  att.nonceEcho === pollNonce &&
                  typeof att.signatureHmacSha256 === 'string' &&
                  /^[a-f0-9]{64}$/i.test(att.signatureHmacSha256)
              );
              const isGenuineBackendReady =
                healthRes.status === 200 &&
                parsed?.ok === true &&
                parsed?.genuineHttp200 === true &&
                parsed?.serverReady === true &&
                parsed?.jsonOnlyApi === true &&
                parsed?.fakeHttp200 !== true &&
                hasValidAttestation;
              if (isGenuineBackendReady) {
                emitServerWakeState({ booting: false, attempt: 0, delayMs: null });
                return { ready: true, status: healthRes.status };
              }
              if (healthRes.status === 200) {
                lastWasStarting = true;
                lastReason = 'Rejected unverified HTTP 200 without live cryptographic backend proof';
              }
            } catch {
              lastWasStarting = true;
              lastReason = `Non-JSON response (HTTP ${healthRes.status})`;
            }
          } else if (healthRes.ok) {
            lastWasStarting = true;
            lastReason = 'Empty HTTP 200 response during boot';
          }
          if (healthRes.status === 502 || healthRes.status === 503 || healthRes.status === 504 || healthRes.status === 429) {
            lastWasStarting = true;
            lastReason = `HTTP ${healthRes.status}`;
          }
        } else {
          lastHtmlTitle = inspection.titleHint;
          lastWasStarting = inspection.isStartingServer || !inspection.isRealAuth;
          lastReason = inspection.titleHint || `Fake HTTP ${healthRes.status} (HTML/Text during boot)`;
          // Only abort immediately when an external OAuth / Sign-In page intercepted the request
          if (inspection.isRealAuth && healthRes.status !== 502 && healthRes.status !== 503 && healthRes.status !== 504) {
            emitServerWakeState({ booting: false, attempt: 0, delayMs: null });
            return {
              ready: false,
              status: healthRes.status,
              sessionExpired: true,
              stillStarting: false,
              htmlPageTitle: inspection.titleHint
            };
          }
        }
      } catch (err: unknown) {
        lastWasStarting = true;
        lastReason = err instanceof Error ? err.message : 'Connection initializing';
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const delayMs = Math.min(
        remaining,
        computeExponentialBackoffMs(attempt, {
          baseDelayMs: 300,
          maxDelayMs: 5_000,
          factor: 2,
          jitter: 'equal',
          retryAfterHeader
        })
      );
      emitServerWakeState({
        booting: true,
        attempt,
        delayMs,
        status: lastStatus,
        reason: lastReason
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, delayMs));
    }

    emitServerWakeState({ booting: false, attempt: 0, delayMs: null });
    return {
      ready: false,
      status: lastStatus,
      stillStarting: lastWasStarting,
      htmlPageTitle: lastHtmlTitle
    };
  };

  activeWarmupPromise = runLoop().finally(() => {
    activeWarmupPromise = null;
  });
  return activeWarmupPromise;
}

let apiFetchGuardInstalled = false;

export interface ApiFetchOptions extends RequestInit {
  /** Disables automatic retry when an HTML document is returned (always used on financial mutations). */
  noHtmlRetry?: boolean;
}

/**
 * Core API-safe fetch wrapper:
 * - Sends `Accept: application/json`, `X-Requested-With: XMLHttpRequest`, `credentials: 'include'`, and `cache: 'no-store'` on `/api/*` requests.
 * - Detects Fake HTTP 200 responses (`<!DOCTYPE html>`, `[Starting Server...]`, `text/plain` boot banners, or empty HTTP 200) BEFORE JSON parsing.
 * - Coalesces cold-start warm-up polling on `/api/health` and retries cleanly with exponential backoff.
 * - Never retries mutating POST/PUT/PATCH/DELETE calls when `noHtmlRetry` is set or non-boot errors occur; returns structured JSON errors instead.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: ApiFetchOptions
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

  const baseOrigin = resolveApiBaseOrigin();
  let resolvedUrl: URL | null = null;
  try {
    const normalizedInput = rawUrl.startsWith('//api')
      ? rawUrl.replace(/^\/{2,}/, '/')
      : rawUrl;
    resolvedUrl = new URL(normalizedInput, baseOrigin);
  } catch {
    resolvedUrl = null;
  }

  const isTargetBackendApi =
    resolvedUrl !== null &&
    (resolvedUrl.origin === window.location.origin || resolvedUrl.origin === baseOrigin) &&
    /^\/+api(?:\/|$)/i.test(resolvedUrl.pathname);

  if (!isTargetBackendApi || !resolvedUrl) {
    return nativeWindowFetch(input, init);
  }

  resolvedUrl.pathname = resolvedUrl.pathname.replace(/^\/{2,}/, '/');

  if (resolvedUrl.pathname.toLowerCase() === '/api/notifications/stream') {
    return nativeWindowFetch(input, init);
  }

  const expectJsonApi = !NON_JSON_API_PATH_RE.test(resolvedUrl.pathname);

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

  const { noHtmlRetry, ...restInit } = init ?? {};
  const isExternalBackendOrigin = resolvedUrl.origin !== window.location.origin;
  const normalizedPathAndQuery = isExternalBackendOrigin
    ? resolvedUrl.toString()
    : `${resolvedUrl.pathname}${resolvedUrl.search}${resolvedUrl.hash}`;
  const defaultSignal = !restInit.signal ? createTimeoutSignal(25_000) : restInit.signal;

  const requestInit: RequestInit = {
    ...restInit,
    headers,
    signal: defaultSignal,
    credentials:
      restInit.credentials ??
      (input instanceof Request ? input.credentials : 'include'),
    cache: restInit.cache ?? 'no-store'
  };

  const requestTarget: RequestInfo | URL =
    input instanceof Request ? new Request(normalizedPathAndQuery, input) : normalizedPathAndQuery;

  const isIdempotentRead = method === 'GET' || method === 'HEAD';
  const isNonMutatingPreflight = isNonMutatingPayoutPreflight(
    resolvedUrl.pathname,
    method,
    restInit.body
  );

  let firstResponse: Response;
  try {
    firstResponse = await nativeWindowFetch(requestTarget, requestInit);
  } catch (networkErr: unknown) {
    if (((isIdempotentRead && !noHtmlRetry) || isNonMutatingPreflight) && !restInit.signal?.aborted && !(input instanceof Request)) {
      const wake = await waitForLiveServerJsonReady(30_000);
      if (wake.ready) {
        return nativeWindowFetch(appendCacheBuster(resolvedUrl), requestInit);
      }
    }
    throw networkErr;
  }

  const firstInspection = await inspectHtmlResponse(firstResponse, expectJsonApi);
  const looksLikeAuthPage = firstInspection.isRealAuth;
  const coldStartGateway = !looksLikeAuthPage && (await isColdStartGatewayResponse(firstResponse));
  const isFake200OrInterstitial =
    (firstInspection.isHtml || firstInspection.isNonJsonFake200) && !looksLikeAuthPage;

  if (!firstInspection.isHtml && !firstInspection.isNonJsonFake200 && !coldStartGateway) {
    lastVerifiedApiActivityAtMs = Date.now();
    return firstResponse;
  }

  if (firstInspection.isHtml) {
    // Purge stale SW caches whenever an HTML shell is returned for an /api/* route
    await purgeApiServiceWorkerCaches();
  }

  const canRecoverColdStart =
    (isIdempotentRead && !noHtmlRetry) ||
    isNonMutatingPreflight ||
    (firstInspection.isStartingServer && !noHtmlRetry);

  // If Cloud Run / AI Studio preview returned Fake HTTP 200 "[Starting Server...]" HTML/text or 502/503/504 cold-start response,
  // wait on the single-flight /api/health warm-up loop until Express serves real JSON and retry cleanly.
  if ((isFake200OrInterstitial || coldStartGateway) && canRecoverColdStart && !(input instanceof Request)) {
    const wake = await waitForLiveServerJsonReady(30_000);
    if (wake.ready) {
      const wakeHeaders = new Headers(headers);
      wakeHeaders.set('Accept', 'application/json');
      wakeHeaders.set('Cache-Control', 'no-cache');
      wakeHeaders.set('Pragma', 'no-cache');
      wakeHeaders.set('X-Requested-With', 'XMLHttpRequest');

      const retryAfterWake = await nativeWindowFetch(appendCacheBuster(resolvedUrl), {
        ...requestInit,
        headers: wakeHeaders,
        credentials: 'include',
        cache: 'no-store'
      });
      const retryInspection = await inspectHtmlResponse(retryAfterWake, expectJsonApi);
      if (
        !retryInspection.isHtml &&
        !retryInspection.isNonJsonFake200 &&
        !(await isColdStartGatewayResponse(retryAfterWake))
      ) {
        return retryAfterWake;
      }
    }
  }

  if (coldStartGateway) {
    return buildSyntheticJsonErrorResponse(
      firstResponse.status,
      `Backend server is waking up from cold start (HTTP ${firstResponse.status}). Please retry in a few seconds.`,
      {
        serverStartingInterstitial: true,
        httpStatusObserved: firstResponse.status,
        path: resolvedUrl.pathname
      }
    );
  }

  if (isIdempotentRead && !noHtmlRetry && !looksLikeAuthPage && !(input instanceof Request)) {
    const retryHeaders = new Headers(headers);
    retryHeaders.set('Accept', 'application/json');
    retryHeaders.set('Cache-Control', 'no-cache');
    retryHeaders.set('Pragma', 'no-cache');
    retryHeaders.set('X-Requested-With', 'XMLHttpRequest');

    const retryResponse = await nativeWindowFetch(appendCacheBuster(resolvedUrl), {
      ...requestInit,
      headers: retryHeaders,
      credentials: 'include',
      cache: 'no-store'
    });
    const rInspect = await inspectHtmlResponse(retryResponse, expectJsonApi);
    if (!rInspect.isHtml && !rInspect.isNonJsonFake200) {
      return retryResponse;
    }

    await new Promise((resolve) => globalThis.setTimeout(resolve, 400));
    const finalRetryResponse = await nativeWindowFetch(appendCacheBuster(resolvedUrl), {
      ...requestInit,
      mode: 'same-origin',
      headers: retryHeaders,
      credentials: 'include',
      cache: 'no-store'
    });
    const fInspect = await inspectHtmlResponse(finalRetryResponse, expectJsonApi);
    if (!fInspect.isHtml && !fInspect.isNonJsonFake200) {
      return finalRetryResponse;
    }
  }

  // Probe /api/health to distinguish Starting Server warm-up, session/IAP expiry, vs endpoint HTML
  let previewSessionExpired = looksLikeAuthPage;
  let stillStartingServer = firstInspection.isStartingServer || isFake200OrInterstitial;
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
      signal: createTimeoutSignal(2_500)
    });
    const probeInspection = await inspectHtmlResponse(healthProbe, true);
    if (probeInspection.isRealAuth) {
      previewSessionExpired = true;
      stillStartingServer = false;
    } else if (probeInspection.isHtml || probeInspection.isNonJsonFake200) {
      stillStartingServer = true;
    }
  } catch {
    // Fall through to HTML-blocked JSON error
  }

  const titleDetail = firstInspection.titleHint ? ` [${firstInspection.titleHint}]` : '';
  if (stillStartingServer && !previewSessionExpired) {
    // Never fabricate a client-side HTTP 200; always return 503 so retry loops wake the real backend
    return buildSyntheticJsonErrorResponse(
      503,
      `Server is still starting up${titleDetail} (upstream HTTP ${firstResponse.status}). Waiting for genuine HTTP 200 JSON readiness.`,
      {
        serverStartingInterstitial: true,
        htmlResponseBlocked: firstInspection.isHtml,
        genuineHttp200: false,
        httpStatusObserved: firstResponse.status,
        path: resolvedUrl.pathname,
        htmlPageTitle: firstInspection.titleHint ?? 'Starting Server...'
      }
    );
  }

  if (previewSessionExpired) {
    return buildSyntheticJsonErrorResponse(
      401,
      `Session or endpoint returned an HTML page${titleDetail} instead of JSON (HTTP ${firstResponse.status}). Reload the page and try again.`,
      {
        sessionExpired: true,
        htmlResponseBlocked: true,
        httpStatusObserved: firstResponse.status,
        htmlPageTitle: firstInspection.titleHint
      }
    );
  }

  return buildSyntheticJsonErrorResponse(
    502,
    `Session or endpoint returned a non-JSON payload${titleDetail} instead of JSON (HTTP ${firstResponse.status}). Reload the page and try again.`,
    {
      htmlResponseBlocked: firstInspection.isHtml,
      fakeHttp200Blocked: firstResponse.status === 200,
      httpStatusObserved: firstResponse.status,
      path: resolvedUrl.pathname,
      htmlPageTitle: firstInspection.titleHint
    }
  );
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 502, 503, 504]);

export interface FetchRetryBackoffOptions extends RetryBackoffOptions {
  /** Only set true for idempotent mutations (e.g. requests carrying an idempotencyKey). */
  retryMutations?: boolean;
}

/**
 * Wraps `apiFetch` with exponential backoff + equal jitter on transient network failures
 * or retryable HTTP status codes (408, 429, 502, 503, 504 — including scrubbed Fake HTTP 200s). Honors `Retry-After` headers.
 */
export async function fetchWithRetryBackoff(
  input: RequestInfo | URL,
  init?: ApiFetchOptions,
  options: FetchRetryBackoffOptions = {}
): Promise<Response> {
  const method = (
    init?.method ||
    (input instanceof Request ? input.method : 'GET')
  ).toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  const maxRetries = isSafeMethod || options.retryMutations ? (options.maxRetries ?? 4) : 0;

  let lastResponse: Response | null = null;
  let lastRetryAfter: string | null = null;

  for (let attempt = 1; ; attempt += 1) {
    if (init?.signal?.aborted || options.signal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }
    try {
      const res = await apiFetch(input, init);
      lastResponse = res;
      lastRetryAfter = res.headers.get('retry-after');
      if (!RETRYABLE_HTTP_STATUSES.has(res.status) || attempt > maxRetries) {
        return res;
      }
      const delayMs = computeExponentialBackoffMs(attempt, {
        ...options,
        retryAfterHeader: lastRetryAfter
      });
      options.onRetry?.({
        attempt,
        maxRetries,
        delayMs,
        reason: `HTTP ${res.status}`
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, delayMs));
    } catch (err: unknown) {
      if (attempt > maxRetries || init?.signal?.aborted || options.signal?.aborted) {
        if (lastResponse) return lastResponse;
        throw err;
      }
      const delayMs = computeExponentialBackoffMs(attempt, options);
      options.onRetry?.({
        attempt,
        maxRetries,
        delayMs,
        reason: err instanceof Error ? err.message : 'Network error'
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, delayMs));
    }
  }
}

/**
 * End-to-end Fake-200-safe JSON fetch helper: retries cold boots / 502-504 with exponential backoff
 * and parses JSON only after validating content type & body structure.
 */
export async function fetchJsonWithRetry<T = Record<string, any>>(
  input: RequestInfo | URL,
  init?: ApiFetchOptions,
  options: FetchRetryBackoffOptions = {}
): Promise<{ response: Response; data: T }> {
  const response = await fetchWithRetryBackoff(input, init, options);
  const data = await safeReadJson<T>(response);
  return { response, data };
}

/**
 * Generates a URL-safe client nonce for cryptographic HTTP 200 wake-server attestation.
 */
export function createWakeNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return `wk-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  return `wk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface AttestedHttp200Payload {
  ok?: boolean;
  httpStatus?: number;
  genuineHttp200?: boolean;
  fakeHttp200?: boolean;
  serverReady?: boolean;
  jsonOnlyApi?: boolean;
  attestation?: {
    genuineBackend?: boolean;
    fakeHttp200?: boolean;
    nonceEcho?: string;
    signatureHmacSha256?: string;
  };
  error?: string;
}

function assertGenuineAttestedHttp200<T extends AttestedHttp200Payload>(
  response: Response,
  data: T,
  expectedNonce: string,
  label: string
): void {
  const att = data.attestation;
  const headerProof = response.headers.get('x-nh24-server-proof');
  const sigValid =
    typeof att?.signatureHmacSha256 === 'string' &&
    /^[a-f0-9]{64}$/i.test(att.signatureHmacSha256) &&
    (!headerProof || headerProof === att.signatureHmacSha256);

  if (
    response.status !== 200 ||
    data.ok !== true ||
    data.genuineHttp200 !== true ||
    data.fakeHttp200 === true ||
    data.serverReady !== true ||
    !att ||
    att.genuineBackend !== true ||
    att.fakeHttp200 === true ||
    att.nonceEcho !== expectedNonce ||
    !sigValid
  ) {
    throw new Error(
      data.error ||
        `${label} verification failed (HTTP ${response.status}). Rejected unverified or fake HTTP 200 response.`
    );
  }
}

/**
 * Fetches `/api/health` with a fresh cryptographic nonce and validates genuine HTTP 200 attestation.
 */
export async function fetchGenuineHealthProbe<T = Record<string, any>>(): Promise<{
  response: Response;
  data: T;
}> {
  const nonce = createWakeNonce();
  const { response, data } = await fetchJsonWithRetry<T & AttestedHttp200Payload>(
    `/api/health?nonce=${encodeURIComponent(nonce)}`,
    { method: 'GET', cache: 'no-store' },
    { maxRetries: 4, baseDelayMs: 300, maxDelayMs: 5_000, jitter: 'equal' }
  );
  assertGenuineAttestedHttp200(response, data, nonce, 'Health Probe');
  return { response, data };
}

/**
 * Fetches `/api/payouts/readiness` with a fresh nonce and validates genuine HTTP 200 JSON readiness
 * (rejects HTTP 503 or unverified/fake HTTP 200 responses).
 */
export async function fetchGenuinePayoutReadiness<T = Record<string, any>>(
  methodId?: string
): Promise<{ response: Response; data: T }> {
  const nonce = createWakeNonce();
  const params = new URLSearchParams({ nonce });
  if (methodId && methodId.trim()) {
    params.set('methodId', methodId.trim());
  }
  const { response, data } = await fetchJsonWithRetry<T & AttestedHttp200Payload>(
    `/api/payouts/readiness?${params.toString()}`,
    { method: 'GET', cache: 'no-store' },
    { maxRetries: 4, baseDelayMs: 300, maxDelayMs: 5_000, jitter: 'equal' }
  );
  assertGenuineAttestedHttp200(response, data, nonce, 'Payout Readiness');
  return { response, data };
}

/**
 * Fetches `/api/starting-server` with a fresh nonce and validates genuine HTTP 200 attestation
 * and live payout server state.
 */
export async function fetchGenuineStartingServer<T = Record<string, any>>(
  methodId?: string
): Promise<{ response: Response; data: T }> {
  const nonce = createWakeNonce();
  const params = new URLSearchParams({ nonce });
  if (methodId && methodId.trim()) {
    params.set('methodId', methodId.trim());
  }
  const { response, data } = await fetchJsonWithRetry<T & AttestedHttp200Payload>(
    `/api/starting-server?${params.toString()}`,
    { method: 'GET', cache: 'no-store' },
    { maxRetries: 4, baseDelayMs: 300, maxDelayMs: 5_000, jitter: 'equal' }
  );
  assertGenuineAttestedHttp200(response, data, nonce, 'Payout Starting Server');
  return { response, data };
}

export interface GenuineHttpInitiatorPayload {
  status: 'ok' | 'starting';
  ready: boolean;
  timestamp: string;
}

/**
 * Initiates the live starting server for payouts via `POST /api/payouts/initiate`,
 * verifying exact HTTP/1.1 200 OK + `Content-Type: application/json` +
 * `{"status":"ok","ready":true,"timestamp":"..."}` and cryptographic proof headers.
 */
export async function initiateGenuinePayoutHttpServer(methodId?: string): Promise<{
  response: Response;
  data: GenuineHttpInitiatorPayload;
  serverProof: string;
  instanceId: string;
}> {
  const nonce = createWakeNonce();
  const params = new URLSearchParams({ nonce });
  if (methodId && methodId.trim()) {
    params.set('methodId', methodId.trim());
  }
  const { response, data } = await fetchJsonWithRetry<GenuineHttpInitiatorPayload & { error?: string }>(
    `/api/payouts/initiate?${params.toString()}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        nonce,
        methodId: methodId?.trim() || undefined,
        verifyGateway: true
      })
    },
    {
      retryMutations: true,
      maxRetries: 4,
      baseDelayMs: 300,
      maxDelayMs: 5_000,
      jitter: 'equal'
    }
  );

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const serverProof = response.headers.get('x-nh24-server-proof') || '';
  const nonceEcho = response.headers.get('x-nh24-nonce-echo') || '';
  const initiated = response.headers.get('x-nh24-payout-initiated') || '';
  const instanceId = response.headers.get('x-nh24-instance-id') || '';

  if (
    response.status !== 200 ||
    !contentType.startsWith('application/json') ||
    data.status !== 'ok' ||
    data.ready !== true ||
    typeof data.timestamp !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(data.timestamp) ||
    !/^[a-f0-9]{64}$/i.test(serverProof) ||
    nonceEcho !== nonce ||
    initiated !== 'true'
  ) {
    throw new Error(
      data.error ||
        `Genuine HTTP payout initiator verification failed (HTTP ${response.status}). Rejected unverified response.`
    );
  }

  return { response, data, serverProof, instanceId };
}

export interface FastPayoutInitiationResult<T = Record<string, any>> {
  response: Response;
  data: T;
  responseTimeMs: number;
  serverProof: string;
}

/**
 * Calls the sub-5ms Fast API payout starting-server initiator (`POST /api/fast/initiate`)
 * with genuine HMAC-SHA256 attestation verification and automatic cold-start retry backoff.
 */
export async function fastInitiateStartingServerPayouts<T = Record<string, any>>(
  methodId?: string
): Promise<FastPayoutInitiationResult<T>> {
  const nonce = createWakeNonce();
  const params = new URLSearchParams({ nonce });
  if (methodId && methodId.trim()) {
    params.set('methodId', methodId.trim());
  }
  const { response, data } = await fetchJsonWithRetry<
    T &
      AttestedHttp200Payload & {
        status?: string;
        ready?: boolean;
        initiated?: boolean;
        fastApi?: boolean;
        responseTimeMs?: number;
      }
  >(
    `/api/fast/initiate?${params.toString()}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        nonce,
        methodId: methodId?.trim() || undefined
      })
    },
    {
      retryMutations: true,
      maxRetries: 4,
      baseDelayMs: 250,
      maxDelayMs: 4_000,
      jitter: 'equal'
    }
  );

  assertGenuineAttestedHttp200(response, data, nonce, 'Fast API Payout Initiator');
  if (data.ready !== true || data.initiated !== true || data.fastApi !== true) {
    throw new Error(
      data.error ||
        `Fast API payout initiation did not confirm live readiness (HTTP ${response.status}).`
    );
  }

  const headerLatency = Number(response.headers.get('x-nh24-response-time-ms'));
  const responseTimeMs = Number.isFinite(headerLatency)
    ? headerLatency
    : typeof data.responseTimeMs === 'number'
      ? data.responseTimeMs
      : 1;
  const serverProof = response.headers.get('x-nh24-server-proof') || data.attestation?.signatureHmacSha256 || '';

  return { response, data, responseTimeMs, serverProof };
}

export interface CurlContractAuditResult {
  ok: boolean;
  target: string;
  statusCode: number;
  statusText: string;
  responseTimeMs: number;
  responseHeaders: Record<string, string>;
  checks: {
    http200: boolean;
    jsonContentType: boolean;
    validJson: boolean;
    splashScreenDisabled: boolean;
    interstitialBlocked: boolean;
    noCacheHeaders: boolean;
    nosniffHeader: boolean;
    noHtmlSplashInBody: boolean;
  };
  parsedBody: unknown;
  curlCommands: {
    verifySelf: string;
    localGet: string;
    localPostInitiate: string;
    publicGet: string;
  };
  timestamp: string;
}

/**
 * Verifies status code (HTTP 200), strict response headers, valid JSON body, and disabled
 * platform splash screens via `/api/curl-verify` for an allowlisted REST/payout endpoint.
 */
export async function verifyCurlEndpointContract(
  targetPath = '/api/fast/initiate'
): Promise<{ response: Response; data: CurlContractAuditResult }> {
  const nonce = createWakeNonce();
  const params = new URLSearchParams({
    target: targetPath,
    nonce
  });
  const { response, data } = await fetchJsonWithRetry<CurlContractAuditResult & { error?: string }>(
    `/api/curl-verify?${params.toString()}`,
    { method: 'GET', cache: 'no-store' },
    { maxRetries: 4, baseDelayMs: 250, maxDelayMs: 4_000, jitter: 'equal' }
  );
  if (
    response.status !== 200 ||
    data.ok !== true ||
    data.checks?.validJson !== true ||
    data.checks?.splashScreenDisabled !== true
  ) {
    throw new Error(
      data.error ||
        `cURL contract audit failed (HTTP ${response.status}). Check headers, valid JSON, or splash status.`
    );
  }
  return { response, data };
}

/**
 * Calls the cryptographically attested HTTP 200 Wake Server (`POST /api/payouts/wake`)
 * to wake and verify the Live Payout Starting Server, rejecting any unverified/fake HTTP 200.
 */
export async function wakePayoutStartingServer<T = Record<string, any>>(opts?: {
  methodId?: string;
  wakeReason?: string;
  verifyGateway?: boolean;
  activateRecipient?: boolean;
  forceRefresh?: boolean;
}): Promise<{ response: Response; data: T }> {
  const nonce = createWakeNonce();
  const { response, data } = await fetchJsonWithRetry<T & AttestedHttp200Payload>(
    '/api/payouts/wake',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        nonce,
        wakeReason: opts?.wakeReason ?? 'live_payout_wake',
        methodId: opts?.methodId,
        verifyGateway: opts?.verifyGateway ?? true,
        activateRecipient: Boolean(opts?.activateRecipient),
        forceRefresh: Boolean(opts?.forceRefresh)
      })
    },
    {
      retryMutations: true,
      maxRetries: 4,
      baseDelayMs: 300,
      maxDelayMs: 5_000,
      jitter: 'equal'
    }
  );

  assertGenuineAttestedHttp200(response, data, nonce, 'Live Payout Wake Server');

  return { response, data };
}

/**
 * Keeps the active server container and Live Payout Starting Server warm to prevent idle sleep.
 * Runs an immediate non-blocking attested wake ping on mount, schedules tight heartbeats (default 45s),
 * and refreshes immediately on tab visibility/focus/reconnect.
 */
export function startClientKeepWarmHeartbeat(intervalMs = 60_000): () => void {
  if (typeof window === 'undefined' || !nativeWindowFetch) {
    return () => {};
  }
  let stopped = false;
  let lastPingAtMs = 0;
  let inFlight = false;
  const effectiveIntervalMs = Math.max(20_000, intervalMs);

  const ping = async () => {
    if (stopped || inFlight) return;
    if (Date.now() - lastVerifiedApiActivityAtMs < Math.min(35_000, effectiveIntervalMs * 0.75)) {
      lastPingAtMs = lastVerifiedApiActivityAtMs;
      return;
    }
    inFlight = true;
    lastPingAtMs = Date.now();
    try {
      const nonce = createWakeNonce();
      await fetchWithRetryBackoff(
        `/api/fast/initiate?nonce=${encodeURIComponent(nonce)}`,
        { method: 'GET', cache: 'no-store', keepalive: true },
        { maxRetries: 2, baseDelayMs: 300, maxDelayMs: 3_000, jitter: 'equal' }
      );
    } catch {
      // Non-fatal keep-warm ping error
    } finally {
      inFlight = false;
    }
  };

  // Delay initial keep-warm check so it never competes with critical startup fetches
  const initialTimer = globalThis.setTimeout(() => {
    void ping();
  }, 4_000);

  const timer = globalThis.setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      if (Date.now() - Math.max(lastPingAtMs, lastVerifiedApiActivityAtMs) < 120_000) return;
    }
    void ping();
  }, effectiveIntervalMs);

  const wakeIfStale = () => {
    if (Date.now() - Math.max(lastPingAtMs, lastVerifiedApiActivityAtMs) >= Math.min(45_000, effectiveIntervalMs)) {
      void ping();
    }
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      wakeIfStale();
    }
  };

  const onOnline = () => {
    void ping();
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  window.addEventListener('focus', wakeIfStale);
  window.addEventListener('online', onOnline);

  return () => {
    stopped = true;
    globalThis.clearTimeout(initialTimer);
    globalThis.clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    window.removeEventListener('focus', wakeIfStale);
    window.removeEventListener('online', onOnline);
  };
}

/**
 * Verifies the live Express JSON session BEFORE allowing any creator balance withdrawal request.
 * Automatically waits out `[Starting Server...]` container warm-up HTML via `waitForLiveServerJsonReady()`,
 * while hard-stopping immediately on auth/session HTML so the creator balance remains untouched.
 */
export async function verifyLiveJsonSessionForWithdrawal(
  preflightContext?: Record<string, unknown>
): Promise<void> {
  const wake = await waitForLiveServerJsonReady(15_000);
  if (!wake.ready) {
    const titleNote = wake.htmlPageTitle ? ` [${wake.htmlPageTitle}]` : '';
    if (wake.stillStarting) {
      throw new Error(
        `Withdrawal stopped: Live payout server is still starting up${titleNote} (HTTP ${wake.status ?? 200}). Your creator balance was not debited. Try again in a few seconds.`
      );
    }
    throw new Error(
      `Withdrawal stopped: Live API session check did not return valid JSON${titleNote} (HTTP ${wake.status ?? 200}). Your creator balance was not debited. Reload the page and try again.`
    );
  }

  const res = await apiFetch(`/api/health?_nh_wd_preflight=${Date.now()}`, {
    method: 'GET',
    noHtmlRetry: false
  });
  if (await isHtmlResponse(res)) {
    throw new Error(
      `Withdrawal stopped: Session or endpoint returned an HTML page instead of JSON (HTTP ${res.status}). Reload the page and try again.`
    );
  }
  const health = await safeReadJson<{
    ok?: boolean;
    error?: string;
    htmlResponseBlocked?: boolean;
    serverStartingInterstitial?: boolean;
    sessionExpired?: boolean;
    httpStatusObserved?: number;
    htmlPageTitle?: string | null;
  }>(res);
  if (health.htmlResponseBlocked || health.sessionExpired) {
    const titleNote = health.htmlPageTitle ? ` [${health.htmlPageTitle}]` : '';
    throw new Error(
      `Withdrawal stopped: Live API session check did not return valid JSON${titleNote} (HTTP ${health.httpStatusObserved ?? 200}). Your creator balance was not debited. Reload the page and try again.`
    );
  }
  if (!res.ok || health.ok !== true) {
    throw new Error(
      health.error ||
        `Withdrawal stopped: Live API health verification failed (HTTP ${res.status}). Your creator balance was not debited.`
    );
  }

  // Step 2: Zero-mutation POST preflight verifies POST JSON & payout characters without touching wallet balance
  const runPreflightPost = () =>
    apiFetch('/api/owner/withdraw/preflight', {
      method: 'POST',
      noHtmlRetry: false,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Withdrawal-Json-Guard': '1'
      },
      body: JSON.stringify(preflightContext ?? {})
    });

  let preRes = await runPreflightPost();
  if (await isHtmlResponse(preRes)) {
    throw new Error(
      `Withdrawal stopped: Live payout preflight returned HTML instead of JSON (HTTP ${preRes.status}). Your creator balance was not debited. Check payout characters or reload the page.`
    );
  }
  let prePayload = await safeReadJson<{
    ok?: boolean;
    error?: string;
    htmlResponseBlocked?: boolean;
    serverStartingInterstitial?: boolean;
    sessionExpired?: boolean;
    httpStatusObserved?: number;
    htmlPageTitle?: string | null;
  }>(preRes);

  if (prePayload.serverStartingInterstitial) {
    const retryWake = await waitForLiveServerJsonReady(12_000);
    if (retryWake.ready) {
      preRes = await runPreflightPost();
      if (!(await isHtmlResponse(preRes))) {
        prePayload = await safeReadJson(preRes);
      }
    }
  }

  if (prePayload.htmlResponseBlocked || prePayload.sessionExpired) {
    const titleNote = prePayload.htmlPageTitle ? ` [${prePayload.htmlPageTitle}]` : '';
    throw new Error(
      `Withdrawal stopped: Live payout preflight did not return valid JSON${titleNote} (HTTP ${prePayload.httpStatusObserved ?? preRes.status}). Your creator balance was not debited. Check payout characters or reload the page.`
    );
  }
  if (!preRes.ok || prePayload.ok !== true) {
    throw new Error(
      prePayload.error ||
        `Withdrawal stopped during payout validation (HTTP ${preRes.status}). Your creator balance was not debited.`
    );
  }
}

/**
 * Withdrawal-hardened JSON POST helper:
 * 1. Runs `verifyLiveJsonSessionForWithdrawal()` (wakes any `[Starting Server...]` interstitial + GET /api/health + non-mutating POST /api/owner/withdraw/preflight).
 * 2. Sends the withdrawal POST with `noHtmlRetry: true` and `X-Withdrawal-Json-Guard: 1`.
 * 3. Rejects any non-boot HTML response or error status BEFORE any caller state/balance updates run (if Express hadn't booted yet and returned `[Starting Server...]`, waits for `/api/health` and retries once with the same `idempotencyKey`).
 */
export async function safeWithdrawalPost<T = Record<string, any>>(
  endpoint: string,
  body: Record<string, unknown>,
  fallbackError = 'Withdrawal could not be processed. Creator balance was not debited.'
): Promise<T> {
  await verifyLiveJsonSessionForWithdrawal({
    endpoint,
    methodId: body.methodId,
    momoPhone: body.momoPhone,
    routingOrCode: body.networkCode ?? body.routingOrCode,
    accountHolderName: body.accountHolderName,
    note: body.note,
    amountUsd: body.amountUsd
  });

  const dispatchPost = () =>
    apiFetch(endpoint, {
      method: 'POST',
      noHtmlRetry: true,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Withdrawal-Json-Guard': '1'
      },
      body: JSON.stringify(body)
    });

  let res = await dispatchPost();

  if (await isHtmlResponse(res)) {
    throw new Error(
      `Withdrawal stopped: Live payout endpoint did not return valid JSON (HTTP ${res.status}). Your creator balance was not debited. Reload the page and try again.`
    );
  }

  let payload = await safeReadJson<
    T & {
      error?: string;
      htmlResponseBlocked?: boolean;
      serverStartingInterstitial?: boolean;
      sessionExpired?: boolean;
      httpStatusObserved?: number;
      htmlPageTitle?: string | null;
    }
  >(res);

  // If container restarted between preflight and POST and returned "[Starting Server...]" (Express never received the POST),
  // wait for Express live JSON HTTP 200 readiness and retry once with the exact same idempotencyKey.
  if (payload.serverStartingInterstitial) {
    const wake = await waitForLiveServerJsonReady(12_000);
    if (wake.ready) {
      res = await dispatchPost();
      if (!(await isHtmlResponse(res))) {
        payload = await safeReadJson(res);
      }
    }
  }

  if (payload.htmlResponseBlocked || payload.sessionExpired) {
    const titleNote = payload.htmlPageTitle ? ` [${payload.htmlPageTitle}]` : '';
    throw new Error(
      `Withdrawal stopped: Live payout endpoint did not return valid JSON${titleNote} (HTTP ${payload.httpStatusObserved ?? res.status}). Your creator balance was not debited. Check your payout method/address characters or reload the page.`
    );
  }

  if (!res.ok) {
    throw new Error(payload.error || fallbackError);
  }

  return payload;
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
    // Host browser/sandbox froze window.fetch; critical callers invoke apiFetch/safeWithdrawalPost directly
  }
}

export async function safeReadJson<T = Record<string, any>>(res: Response): Promise<T> {
  const rawText = await res.text();
  const clean = sanitizeJsonPayloadText(rawText);
  if (!clean) {
    throw new Error(`Server returned an empty response (HTTP ${res.status}).`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (isLikelyHtmlDocument(clean, contentType)) {
    throw new Error(
      `Session or endpoint returned an HTML page instead of JSON (HTTP ${res.status}). Reload the page and try again.`
    );
  }
  try {
    return JSON.parse(clean) as T;
  } catch {
    throw new Error(`Unexpected response format from server (HTTP ${res.status}).`);
  }
}

export async function safeReadJsonOrNull<T = Record<string, any>>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  const rawText = await res.text().catch(() => '');
  const clean = sanitizeJsonPayloadText(rawText);
  if (!clean) return null;
  const contentType = res.headers.get('content-type') || '';
  if (isLikelyHtmlDocument(clean, contentType)) {
    return null;
  }
  try {
    return JSON.parse(clean) as T;
  } catch {
    return null;
  }
}
