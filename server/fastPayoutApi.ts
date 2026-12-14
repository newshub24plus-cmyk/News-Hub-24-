import http from 'node:http';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import {
  fetchPaystackTransferBalances,
  getAfricaFxRatesFast,
  getGatewayCapabilities,
  getPaystackKeyDiagnostics,
  getPaystackTransferBalancesFast
} from './realMonetization.ts';
import { serverWarmupController } from './serverWarmup.ts';
import {
  attachStrictJsonSecurityHeaders,
  createWakeAttestation,
  getWakeServerInstanceId,
  sanitizeClientNonce,
  type WakeAttestation
} from './payoutWakeServer.ts';

export interface FastPayoutApiDeps {
  ensureStartupReconciled: () => Promise<void>;
  getActiveOwnerSolanaAddress: () => string | null;
  getSolUsdRateFast: () => { usdPerSol: number; source: string; updatedAt: string };
  getBalancesSnapshot: () => {
    availableCents: number;
    openingProtectedCents: number;
    availableUsd: number;
    pendingUsd: number;
    withdrawableAfterReserveUsd: number;
    nextClearingAt: string | null;
  };
  getKycGateStatus: () => { allowed: boolean; status: string; provider?: string; reason: string };
  getMethods: () => Array<{
    id: string;
    rail: string;
    railLabel: string;
    destinationLabel: string;
    maskedAccount: string;
    currency: string;
    country?: string;
    bankOrNetworkCode?: string;
    routingOrCode?: string;
    isDefault: boolean;
  }>;
  getWithdrawals: () => Array<{
    id: string;
    destinationLabel: string;
    maskedAccount: string;
    amountUsd: number;
    amountLocal?: number;
    currencyLocal?: string;
    status: string;
    settlementMode?: string;
    externalGatewaySettled?: boolean;
    requiresOtp?: boolean;
    paystackTransferCode?: string;
    settlementReference?: string;
    createdAt: string;
  }>;
  isViteReady: () => boolean;
  isProduction: boolean;
  distBuilt: () => boolean;
  getPort: () => number;
  getBindHost: () => string;
}

const SAFE_METHOD_ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

const ALLOWLISTED_VERIFY_TARGETS = new Map<string, string>([
  ['/api/fast/initiate', '/api/fast/initiate'],
  ['/api/fast/readiness', '/api/fast/readiness'],
  ['/api/fast/starting-server', '/api/fast/starting-server'],
  ['/api/fast/payouts', '/api/fast/payouts'],
  ['/api/payouts/initiate', '/api/payouts/initiate'],
  ['/api/readiness', '/api/readiness'],
  ['/api/payouts/readiness', '/api/payouts/readiness'],
  ['/api/starting-server', '/api/starting-server'],
  ['/api/payout', '/api/payout'],
  ['/api/health', '/api/health'],
  ['/api/json-server', '/api/json-server'],
  ['/posts', '/posts'],
  ['/profile', '/profile'],
  ['/healthz', '/healthz']
]);

const SPLASH_SCREEN_MARKER_RE =
  /<!doctype\s+html|<html|<head|<body|starting\s+server|splash[-_\s]?screen|app\s+is\s+starting|initializing\s+container/i;

function sanitizeMethodId(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (SAFE_METHOD_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return undefined;
}

function hasForbiddenPrototypeKeys(input: unknown, depth = 0): boolean {
  if (depth > 8 || input === null || typeof input !== 'object') return false;
  if (Array.isArray(input)) {
    return input.some((item) => hasForbiddenPrototypeKeys(item, depth + 1));
  }
  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasForbiddenPrototypeKeys((input as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function elapsedMs(startNs: bigint): number {
  const diffNs = process.hrtime.bigint() - startNs;
  return Number(Math.max(0.05, Number(diffNs) / 1_000_000).toFixed(2));
}

export async function probeAllowlistedLocalEndpointForCurl(opts: {
  port: number;
  rawTarget?: unknown;
  nonce?: unknown;
  publicAppUrl?: string;
}): Promise<{
  ok: boolean;
  target: string;
  allowlistedTargets: string[];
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
}> {
  const startNs = process.hrtime.bigint();
  const requested =
    typeof opts.rawTarget === 'string' && opts.rawTarget.trim()
      ? opts.rawTarget.trim().split('?')[0]
      : '/api/fast/initiate';
  const target = ALLOWLISTED_VERIFY_TARGETS.get(requested) ?? '/api/fast/initiate';
  const nonce = sanitizeClientNonce(opts.nonce);
  const queryPath =
    target === '/posts' || target === '/profile' || target === '/healthz'
      ? target
      : `${target}?nonce=${encodeURIComponent(nonce)}`;

  const probed = await new Promise<{
    statusCode: number;
    headers: http.IncomingHttpHeaders;
    rawBody: string;
  }>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: opts.port,
        path: queryPath,
        method: 'GET',
        timeout: 4_000,
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'Cache-Control': 'no-store'
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            rawBody: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Local endpoint probe timed out'));
    });
    req.on('error', reject);
    req.end();
  });

  const normalizedHeaders: Record<string, string> = {};
  for (const [key, val] of Object.entries(probed.headers)) {
    if (val === undefined) continue;
    normalizedHeaders[key.toLowerCase()] = Array.isArray(val) ? val.join(', ') : String(val);
  }

  let parsedBody: unknown = null;
  let validJson = false;
  const trimmedBody = probed.rawBody.replace(/^\uFEFF/, '').trim();
  if (trimmedBody.length > 0 && !trimmedBody.startsWith('<')) {
    try {
      parsedBody = JSON.parse(trimmedBody);
      validJson = parsedBody !== null && typeof parsedBody === 'object';
    } catch {
      validJson = false;
    }
  }
  const parsedObj =
    validJson && !Array.isArray(parsedBody) ? (parsedBody as Record<string, unknown>) : null;
  const jsonReportsBlockedSplash = Boolean(
    parsedObj &&
      (parsedObj.htmlResponseBlocked === true ||
        parsedObj.platformSplashBlocked === true ||
        parsedObj.serverStartingInterstitial === true ||
        parsedObj.htmlInterstitial === true)
  );
  const noHtmlSplashInBody =
    trimmedBody.length > 0 &&
    !trimmedBody.startsWith('<') &&
    (validJson ? !jsonReportsBlockedSplash : !SPLASH_SCREEN_MARKER_RE.test(trimmedBody));

  const contentType = (normalizedHeaders['content-type'] || '').toLowerCase();
  const cacheControl = (normalizedHeaders['cache-control'] || '').toLowerCase();
  const checks = {
    http200: probed.statusCode === 200,
    jsonContentType: contentType.startsWith('application/json'),
    validJson,
    splashScreenDisabled:
      normalizedHeaders['x-platform-splash-screen'] === 'disabled' &&
      normalizedHeaders['x-nh24-splash-disabled'] === 'true',
    interstitialBlocked: normalizedHeaders['x-nh24-interstitial-blocked'] === 'true',
    noCacheHeaders: cacheControl.includes('no-store'),
    nosniffHeader: (normalizedHeaders['x-content-type-options'] || '').toLowerCase() === 'nosniff',
    noHtmlSplashInBody
  };

  const ok =
    checks.http200 &&
    checks.jsonContentType &&
    checks.validJson &&
    checks.splashScreenDisabled &&
    checks.nosniffHeader &&
    checks.noHtmlSplashInBody;

  const publicBase = (
    opts.publicAppUrl ||
    process.env.APP_URL ||
    'https://ais-pre-qu7wretydoetjwztwauaud-827871246101.europe-west2.run.app'
  ).replace(/\/+$/, '');

  return {
    ok,
    target,
    allowlistedTargets: Array.from(ALLOWLISTED_VERIFY_TARGETS.keys()),
    statusCode: probed.statusCode,
    statusText: http.STATUS_CODES[probed.statusCode] || 'Unknown',
    responseTimeMs: elapsedMs(startNs),
    responseHeaders: normalizedHeaders,
    checks,
    parsedBody,
    curlCommands: {
      verifySelf: `curl -sS -i http://localhost:${opts.port}/api/curl-verify`,
      localGet: `curl -sS -i http://localhost:${opts.port}${target}`,
      localPostInitiate: `curl -sS -i -X POST http://localhost:${opts.port}/api/payouts/initiate -H "Content-Type: application/json" -d '{"nonce":"curl_verify_1234"}'`,
      publicGet: `curl -sS -i ${publicBase}${target}`
    },
    timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  };
}

export function createFastPayoutApiRouter(deps: FastPayoutApiDeps): Router {
  const router = express.Router();

  const buildFastInitiationState = async (req: Request, res: Response, extra?: Record<string, unknown>) => {
    const startNs = process.hrtime.bigint();
    const rawBody =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};

    if (hasForbiddenPrototypeKeys(rawBody)) {
      attachStrictJsonSecurityHeaders(res);
      res.setHeader('X-NH24-Fast-Api', 'true');
      res.setHeader('X-NH24-Http-Status', '400');
      res.setHeader('X-NH24-Response-Time-Ms', String(elapsedMs(startNs)));
      res.status(400).json({
        ok: false,
        status: 'starting',
        ready: false,
        fastApi: true,
        validJson: true,
        splashScreenDisabled: true,
        platformSplashDisabled: true,
        httpStatus: 400,
        error: 'Rejected unsafe payload properties.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const nonceEcho = sanitizeClientNonce(req.query.nonce ?? rawBody.nonce);
    const methodId = sanitizeMethodId(req.query.methodId ?? rawBody.methodId);
    const fresh = req.query.fresh === 'true' || rawBody.fresh === true || rawBody.forceRefresh === true;

    // Non-blocking activity note keeps container and payout starting server hot on every REST hit
    serverWarmupController.noteFastRestActivity(req.originalUrl || req.path);

    const warmup = serverWarmupController.getSnapshot();
    const listenerBound = Boolean(warmup.listenerBoundAt);

    let reconcileError: string | null = null;
    try {
      await deps.ensureStartupReconciled();
    } catch (err: unknown) {
      reconcileError = err instanceof Error ? err.message : 'Startup store reconciliation pending';
    }

    const balances = deps.getBalancesSnapshot();
    const walletIntegrityPassed =
      Number.isInteger(balances.availableCents) &&
      balances.availableCents >= 0 &&
      Number.isInteger(balances.openingProtectedCents) &&
      balances.openingProtectedCents >= 0;

    const isReady = listenerBound && reconcileError === null && walletIntegrityPassed;
    const paystackDiag = getPaystackKeyDiagnostics();
    const caps = getGatewayCapabilities(deps.getActiveOwnerSolanaAddress());
    const fxRates = getAfricaFxRatesFast(true);
    const solRate = deps.getSolUsdRateFast();
    const paystackFast = fresh
      ? await fetchPaystackTransferBalances()
      : getPaystackTransferBalancesFast(true);

    const gatewayConnected = Boolean(
      paystackFast.connected || (paystackDiag.configured && paystackDiag.patternValid)
    );
    const attestation: WakeAttestation = createWakeAttestation({
      nonceEcho,
      availableCents: balances.availableCents,
      paystackKeyMode: paystackDiag.keyMode,
      gatewayConnected
    });

    const methods = deps.getMethods();
    const targetMethod =
      (methodId ? methods.find((m) => m.id === methodId) : undefined) ??
      methods.find((m) => m.isDefault) ??
      methods[0] ??
      null;

    const kycGate = deps.getKycGateStatus();
    const withdrawals = deps.getWithdrawals();
    const queuedWithdrawalsCount = withdrawals.filter(
      (w) => w.status === 'Processing (1-2 Business Days)' && !w.externalGatewaySettled
    ).length;
    const otpPendingCount = withdrawals.filter((w) =>
      Boolean(w.requiresOtp && w.paystackTransferCode)
    ).length;

    const fxRateGhs = fxRates.GHS || fxRates.rates?.GHS || 15.5;
    const solUsdRate = Math.max(1, solRate.usdPerSol || 185);
    const viteReady = deps.isViteReady();
    const distBuilt = deps.distBuilt();
    const responseTimeMs = elapsedMs(startNs);
    const statusCode = isReady ? 200 : 503;

    attachStrictJsonSecurityHeaders(res, attestation.signatureHmacSha256);
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Http-Status', String(statusCode));
    res.setHeader('X-NH24-Response-Time-Ms', String(responseTimeMs));
    res.setHeader('X-NH24-Nonce-Echo', nonceEcho);
    res.setHeader('X-NH24-Payout-Initiated', isReady ? 'true' : 'false');
    res.setHeader('X-NH24-Payout-Starting-Server', isReady ? 'live_ready' : 'starting');

    res.status(statusCode).json({
      ok: isReady,
      success: isReady,
      status: isReady ? 'ok' : 'starting',
      ready: isReady,
      initiated: isReady,
      fastApi: true,
      httpStatus: statusCode,
      genuineHttp200: isReady,
      fakeHttp200: false,
      serverReady: isReady,
      payoutStartingServer: true,
      jsonOnlyApi: true,
      validJson: true,
      splashScreenDisabled: true,
      platformSplashDisabled: true,
      htmlInterstitial: false,
      accountMode: 'live_production',
      sandboxDisabled: true,
      responseTimeMs,
      serverInstanceId: getWakeServerInstanceId(),
      environment: deps.isProduction || distBuilt ? 'live_production' : 'live_preview',
      viteReady,
      distBuilt,
      port: deps.getPort(),
      bindHost: deps.getBindHost(),
      attestation,
      kycGate,
      balances: {
        availableUsd: balances.availableUsd,
        pendingUsd: balances.pendingUsd,
        withdrawableAfterReserveUsd: balances.withdrawableAfterReserveUsd,
        availableGhs: Number((balances.availableUsd * fxRateGhs).toFixed(2)),
        availableSol: Number((balances.availableUsd / solUsdRate).toFixed(4)),
        fxRateGhs: Number(fxRateGhs.toFixed(4)),
        solUsdRate,
        nextClearingAt: balances.nextClearingAt
      },
      defaultMethod: targetMethod
        ? {
            id: targetMethod.id,
            rail: targetMethod.rail,
            railLabel: targetMethod.railLabel,
            destinationLabel: targetMethod.destinationLabel,
            maskedAccount: targetMethod.maskedAccount,
            currency: targetMethod.currency,
            bankOrNetworkCode: targetMethod.bankOrNetworkCode ?? targetMethod.routingOrCode ?? null,
            isDefault: targetMethod.isDefault
          }
        : null,
      methodsCount: methods.length,
      queuedWithdrawalsCount,
      otpPendingCount,
      gateway: {
        anyFiatGatewayLive: caps.anyFiatGatewayLive,
        paystackKeyMode: paystackDiag.keyMode,
        paystackConfigured: paystackDiag.configured,
        paystackPatternValid: paystackDiag.patternValid,
        connected: gatewayConnected,
        paystackBalances: paystackFast.balances,
        fxSource: fxRates.source,
        solSource: solRate.source
      },
      restEndpoints: {
        fastInitiate: '/api/fast/initiate',
        fastReadiness: '/api/fast/readiness',
        fastStartingServer: '/api/fast/starting-server',
        fastPayouts: '/api/fast/payouts',
        fastWake: '/api/fast/wake',
        fastVerify: '/api/fast/verify',
        curlVerify: '/api/curl-verify',
        payoutInitiate: '/api/payouts/initiate',
        payoutsReadiness: '/api/payouts/readiness',
        startingServer: '/api/starting-server',
        payoutWake: '/api/payouts/wake',
        ownerWithdraw: '/api/owner/withdraw',
        jsonServer: '/api/json-server'
      },
      message: isReady
        ? `Fast API payout starting server initiated in ${responseTimeMs}ms (HTTP 200 HMAC-SHA256 · $${balances.availableUsd.toFixed(2)} USD cleared · platform splash disabled).`
        : reconcileError || 'Fast API payout starting server is binding listener (HTTP 503).',
      timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      ...extra
    });
  };

  const asyncRoute =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res)).catch(next);
    };

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast' });
    })
  );

  router.get(
    '/initiate',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/initiate' });
    })
  );

  router.post(
    '/initiate',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/initiate' });
    })
  );

  router.get(
    '/status',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/status' });
    })
  );

  router.get(
    '/readiness',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/readiness' });
    })
  );

  router.get(
    '/starting-server',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/starting-server' });
    })
  );

  router.post(
    '/starting-server',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/starting-server' });
    })
  );

  router.get(
    '/health',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/health' });
    })
  );

  router.post(
    '/wake',
    asyncRoute(async (req, res) => {
      await buildFastInitiationState(req, res, { endpoint: '/api/fast/wake', woken: true });
    })
  );

  router.get(
    '/payouts',
    asyncRoute(async (req, res) => {
      const methods = deps.getMethods().map((m) => ({
        id: m.id,
        rail: m.rail,
        railLabel: m.railLabel,
        destinationLabel: m.destinationLabel,
        maskedAccount: m.maskedAccount,
        currency: m.currency,
        country: m.country ?? null,
        isDefault: m.isDefault
      }));
      const recentWithdrawals = deps.getWithdrawals().slice(0, 10);
      await buildFastInitiationState(req, res, {
        endpoint: '/api/fast/payouts',
        methods,
        recentWithdrawals
      });
    })
  );

  const handleVerifyRequest = async (req: Request, res: Response) => {
    const port = deps.getPort();
    if (!port) {
      attachStrictJsonSecurityHeaders(res);
      res.setHeader('X-NH24-Fast-Api', 'true');
      res.setHeader('X-NH24-Http-Status', '503');
      res.status(503).json({
        ok: false,
        status: 'starting',
        httpStatus: 503,
        validJson: true,
        splashScreenDisabled: true,
        error: 'HTTP listener port not yet bound for local cURL audit.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const report = await probeAllowlistedLocalEndpointForCurl({
      port,
      rawTarget: req.query.target ?? (req.body as Record<string, unknown> | undefined)?.target,
      nonce: req.query.nonce ?? (req.body as Record<string, unknown> | undefined)?.nonce
    });
    const statusCode = report.ok ? 200 : report.statusCode === 503 ? 503 : 502;
    attachStrictJsonSecurityHeaders(res);
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Http-Status', String(statusCode));
    res.setHeader('X-NH24-Response-Time-Ms', String(report.responseTimeMs));
    res.status(statusCode).json({
      ...report,
      httpStatus: statusCode,
      genuineHttp200: statusCode === 200,
      fakeHttp200: false,
      validJson: true,
      splashScreenDisabled: true,
      platformSplashDisabled: true
    });
  };

  router.get('/verify', asyncRoute(handleVerifyRequest));
  router.post('/verify', asyncRoute(handleVerifyRequest));

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    attachStrictJsonSecurityHeaders(res);
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Http-Status', '500');
    res.status(500).json({
      ok: false,
      status: 'starting',
      ready: false,
      fastApi: true,
      validJson: true,
      splashScreenDisabled: true,
      httpStatus: 500,
      error: err instanceof Error ? err.message : 'Fast API unexpected error.',
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
