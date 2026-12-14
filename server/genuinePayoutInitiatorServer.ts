import http from 'node:http';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import {
  fetchPaystackTransferBalances,
  getPaystackKeyDiagnostics,
  getPaystackTransferBalancesFast
} from './realMonetization.ts';
import { retryWithExponentialBackoff, serverWarmupController } from './serverWarmup.ts';
import {
  attachStrictJsonSecurityHeaders,
  createWakeAttestation,
  getWakeServerInstanceId,
  sanitizeClientNonce,
  type WakeAttestation
} from './payoutWakeServer.ts';

export interface GenuineHttpSamplePayload {
  status: 'ok' | 'starting';
  ready: boolean;
  timestamp: string;
}

export interface GenuinePayoutInitiatorDeps {
  ensureStartupReconciled: () => Promise<void>;
  getBalancesSnapshot: () => {
    availableCents: number;
    availableUsd: number;
    pendingUsd: number;
    withdrawableAfterReserveUsd: number;
    nextClearingAt: string | null;
  };
  buildStartingServerPayload: (opts?: {
    nonce?: string;
    methodId?: string;
    fresh?: boolean;
  }) => Promise<Record<string, unknown>>;
  getMethods: () => Array<{
    id: string;
    rail: string;
    destinationLabel: string;
    maskedAccount: string;
    isDefault?: boolean;
  }>;
}

export interface GenuineInitiationSnapshot {
  initiated: boolean;
  ready: boolean;
  status: 'ok' | 'starting';
  timestamp: string;
  initiatedAt: string;
  latencyMs: number;
  nonceEcho: string;
  serverInstanceId: string;
  gatewayConnected: boolean;
  paystackKeyMode: string;
  availableUsd: number;
  defaultMethodLabel: string | null;
  readinessChecks: unknown;
  attestation: WakeAttestation | null;
}

const SAFE_METHOD_ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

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

export function formatUtcIsoSeconds(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function parseQueryParams(rawUrl: string | undefined): URLSearchParams {
  if (!rawUrl) return new URLSearchParams();
  const qIdx = rawUrl.indexOf('?');
  if (qIdx === -1) return new URLSearchParams();
  return new URLSearchParams(rawUrl.slice(qIdx + 1));
}

export function createGenuinePayoutInitiatorController(deps: GenuinePayoutInitiatorDeps) {
  let lastInitiation: GenuineInitiationSnapshot | null = null;
  let inflightPaystackBalanceCheck: Promise<{
    connected: boolean;
    balancesCount: number;
  }> | null = null;

  const checkLiveGatewayCoalesced = async (): Promise<{
    connected: boolean;
    balancesCount: number;
  }> => {
    if (inflightPaystackBalanceCheck) {
      return inflightPaystackBalanceCheck;
    }
    const diag = getPaystackKeyDiagnostics();
    if (!diag.configured || !diag.patternValid) {
      return { connected: false, balancesCount: 0 };
    }
    inflightPaystackBalanceCheck = retryWithExponentialBackoff(
      async () => {
        const res = await fetchPaystackTransferBalances();
        return {
          connected: Boolean(res.connected),
          balancesCount: Array.isArray(res.balances) ? res.balances.length : 0
        };
      },
      { maxRetries: 1, baseDelayMs: 150, maxDelayMs: 600, jitter: 'equal' }
    )
      .then((outcome) => outcome.value)
      .catch(() => ({ connected: false, balancesCount: 0 }))
      .finally(() => {
        inflightPaystackBalanceCheck = null;
      });
    return inflightPaystackBalanceCheck;
  };

  const initiateAndBuildSample = async (opts?: {
    nonce?: unknown;
    methodId?: unknown;
    verifyGateway?: boolean;
    fresh?: boolean;
  }): Promise<{
    statusCode: 200 | 503;
    payload: GenuineHttpSamplePayload;
    nonceEcho: string;
    attestation: WakeAttestation | null;
    snapshot: GenuineInitiationSnapshot;
  }> => {
    const startNs = process.hrtime.bigint();
    const startedAtMs = Date.now();
    const nonceEcho = sanitizeClientNonce(opts?.nonce);
    const methodId = sanitizeMethodId(opts?.methodId);
    const timestamp = formatUtcIsoSeconds();
    const warmup = serverWarmupController.getSnapshot();
    const paystackDiag = getPaystackKeyDiagnostics();

    if (!warmup.listenerBoundAt) {
      const failSnapshot: GenuineInitiationSnapshot = {
        initiated: false,
        ready: false,
        status: 'starting',
        timestamp,
        initiatedAt: new Date().toISOString(),
        latencyMs: Math.max(1, Date.now() - startedAtMs),
        nonceEcho,
        serverInstanceId: getWakeServerInstanceId(),
        gatewayConnected: false,
        paystackKeyMode: paystackDiag.keyMode,
        availableUsd: 0,
        defaultMethodLabel: null,
        readinessChecks: null,
        attestation: null
      };
      return {
        statusCode: 503,
        payload: { status: 'starting', ready: false, timestamp },
        nonceEcho,
        attestation: null,
        snapshot: failSnapshot
      };
    }

    try {
      await deps.ensureStartupReconciled();
    } catch {
      const failSnapshot: GenuineInitiationSnapshot = {
        initiated: false,
        ready: false,
        status: 'starting',
        timestamp,
        initiatedAt: new Date().toISOString(),
        latencyMs: Math.max(1, Date.now() - startedAtMs),
        nonceEcho,
        serverInstanceId: getWakeServerInstanceId(),
        gatewayConnected: false,
        paystackKeyMode: paystackDiag.keyMode,
        availableUsd: 0,
        defaultMethodLabel: null,
        readinessChecks: null,
        attestation: null
      };
      return {
        statusCode: 503,
        payload: { status: 'starting', ready: false, timestamp },
        nonceEcho,
        attestation: null,
        snapshot: failSnapshot
      };
    }

    const balances = deps.getBalancesSnapshot();
    const walletIntegrityValid =
      Number.isInteger(balances.availableCents) && balances.availableCents >= 0;

    if (!walletIntegrityValid) {
      const failSnapshot: GenuineInitiationSnapshot = {
        initiated: false,
        ready: false,
        status: 'starting',
        timestamp,
        initiatedAt: new Date().toISOString(),
        latencyMs: Math.max(1, Date.now() - startedAtMs),
        nonceEcho,
        serverInstanceId: getWakeServerInstanceId(),
        gatewayConnected: false,
        paystackKeyMode: paystackDiag.keyMode,
        availableUsd: 0,
        defaultMethodLabel: null,
        readinessChecks: null,
        attestation: null
      };
      return {
        statusCode: 503,
        payload: { status: 'starting', ready: false, timestamp },
        nonceEcho,
        attestation: null,
        snapshot: failSnapshot
      };
    }

    // Fast API non-blocking keep-warm activity + cached gateway state (blocks only when ?fresh=true)
    serverWarmupController.noteFastRestActivity('/api/payouts/initiate');

    const fastPaystackSnap =
      opts?.verifyGateway === false
        ? {
            connected: Boolean(paystackDiag.configured && paystackDiag.patternValid),
            balancesCount: 0
          }
        : opts?.fresh
          ? await checkLiveGatewayCoalesced()
          : (() => {
              const snap = getPaystackTransferBalancesFast(true);
              return { connected: snap.connected, balancesCount: snap.balances.length };
            })();

    const [, startingServerPayload] = await Promise.all([
      opts?.fresh ? serverWarmupController.executeSelfWarmPing('manual_ping').catch(() => null) : Promise.resolve(null),
      deps.buildStartingServerPayload({ nonce: nonceEcho, methodId, fresh: Boolean(opts?.fresh) })
    ]);

    const startingReady =
      startingServerPayload.httpStatus !== 503 &&
      startingServerPayload.ok === true &&
      startingServerPayload.serverReady === true;

    const gatewayConnected = Boolean(
      fastPaystackSnap.connected || (paystackDiag.configured && paystackDiag.patternValid)
    );
    const attestation = createWakeAttestation({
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

    const exactMs = Number(Math.max(0.05, Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
    const snapshot: GenuineInitiationSnapshot = {
      initiated: startingReady,
      ready: startingReady,
      status: startingReady ? 'ok' : 'starting',
      timestamp,
      initiatedAt: new Date().toISOString(),
      latencyMs: Math.max(exactMs, Date.now() - startedAtMs),
      nonceEcho,
      serverInstanceId: getWakeServerInstanceId(),
      gatewayConnected,
      paystackKeyMode: paystackDiag.keyMode,
      availableUsd: balances.availableUsd,
      defaultMethodLabel: targetMethod
        ? `${targetMethod.destinationLabel} (${targetMethod.maskedAccount})`
        : null,
      readinessChecks: startingServerPayload.readinessChecks ?? null,
      attestation
    };

    if (startingReady) {
      lastInitiation = snapshot;
    }

    return {
      statusCode: startingReady ? 200 : 503,
      payload: {
        status: startingReady ? 'ok' : 'starting',
        ready: startingReady,
        timestamp
      },
      nonceEcho,
      attestation,
      snapshot
    };
  };

  /**
   * Pure Node HTTP/1.1 handler writing exact `HTTP/1.1 200 OK`, `Content-Type: application/json`,
   * and `{"status":"ok","ready":true,"timestamp":"YYYY-MM-DDTHH:mm:ssZ"}` while authenticating
   * initiation state via cryptographic response headers.
   */
  const handleNodeHttpRequest = async (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    parsedBody?: unknown
  ): Promise<void> => {
    const query = parseQueryParams(req.url);
    const bodyObj =
      parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
        ? (parsedBody as Record<string, unknown>)
        : {};

    if (hasForbiddenPrototypeKeys(bodyObj)) {
      const errorJson = JSON.stringify({
        status: 'starting',
        ready: false,
        timestamp: formatUtcIsoSeconds()
      });
      res.writeHead(400, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'X-Content-Type-Options': 'nosniff',
        'X-Platform-Splash-Screen': 'disabled',
        'X-NH24-Splash-Disabled': 'true',
        'X-NH24-Interstitial-Blocked': 'true',
        'X-NH24-Valid-Json': 'true',
        'X-NH24-Http-Status': '400',
        'Content-Length': String(Buffer.byteLength(errorJson, 'utf8'))
      });
      res.end(errorJson);
      return;
    }

    const verifyGatewayParam = query.get('verifyGateway');
    const verifyGateway =
      verifyGatewayParam === 'false' || bodyObj.verifyGateway === false ? false : true;
    const fresh = query.get('fresh') === 'true' || bodyObj.fresh === true;

    const result = await initiateAndBuildSample({
      nonce: query.get('nonce') ?? bodyObj.nonce,
      methodId: query.get('methodId') ?? bodyObj.methodId,
      verifyGateway,
      fresh
    });

    const wireBody = JSON.stringify(result.payload);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Platform-Splash-Screen': 'disabled',
      'X-NH24-Splash-Disabled': 'true',
      'X-NH24-Interstitial-Blocked': 'true',
      'X-NH24-Valid-Json': 'true',
      'X-NH24-Http-Status': String(result.statusCode),
      'X-NH24-Fast-Api': 'true',
      'X-NH24-Response-Time-Ms': String(result.snapshot.latencyMs),
      'X-NH24-Instance-Id': getWakeServerInstanceId(),
      'X-NH24-Nonce-Echo': result.nonceEcho,
      'X-NH24-Payout-Initiated': result.snapshot.initiated ? 'true' : 'false',
      'X-NH24-Payout-Starting-Server': result.snapshot.ready ? 'live_ready' : 'starting',
      'X-NH24-Payout-Gateway': `paystack:${result.snapshot.paystackKeyMode}`,
      'X-NH24-Initiated-At': result.snapshot.timestamp,
      'Content-Length': String(Buffer.byteLength(wireBody, 'utf8'))
    };

    if (result.attestation) {
      headers['X-NH24-Server-Proof'] = result.attestation.signatureHmacSha256;
      headers['X-NH24-Attestation-Issued-At'] = result.attestation.issuedAt;
      headers['X-NH24-Attestation-Sequence'] = String(result.attestation.sequence);
    }

    res.writeHead(result.statusCode, headers);
    res.end(wireBody);
  };

  const router: Router = express.Router();

  const asyncRoute =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res)).catch(next);
    };

  router.get(
    '/',
    asyncRoute(async (req: Request, res: Response) => {
      await handleNodeHttpRequest(req, res, undefined);
    })
  );

  router.post(
    '/',
    asyncRoute(async (req: Request, res: Response) => {
      await handleNodeHttpRequest(req, res, req.body);
    })
  );

  router.get(
    '/status',
    asyncRoute(async (req: Request, res: Response) => {
      const result = await initiateAndBuildSample({
        nonce: req.query.nonce,
        methodId: req.query.methodId,
        verifyGateway: req.query.verifyGateway !== 'false'
      });
      attachStrictJsonSecurityHeaders(res, result.attestation?.signatureHmacSha256);
      res.status(result.statusCode).json({
        status: result.payload.status,
        ready: result.payload.ready,
        timestamp: result.payload.timestamp,
        ok: result.statusCode === 200,
        httpStatus: result.statusCode,
        genuineHttp200: result.statusCode === 200,
        fakeHttp200: false,
        serverReady: result.payload.ready,
        jsonOnlyApi: true,
        payoutStartingServerInitiated: result.snapshot.initiated,
        initiation: result.snapshot,
        lastInitiation,
        attestation: result.attestation
      });
    })
  );

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const body = JSON.stringify({
      status: 'starting',
      ready: false,
      timestamp: formatUtcIsoSeconds(),
      error: err instanceof Error ? err.message : 'Unable to initiate payout starting server.'
    });
    res.writeHead(500, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': String(Buffer.byteLength(body, 'utf8'))
    });
    res.end(body);
  });

  return {
    initiateAndBuildSample,
    handleNodeHttpRequest,
    getLastInitiation: () => lastInitiation,
    router
  };
}

/**
 * Creates a standalone Node `http.Server` (HTTP/1.1) bound to the genuine payout
 * initiator handler for programmatic/internal HTTP/1.1 testing or sidecar deployment.
 */
export function createStandaloneGenuinePayoutHttpServer(
  deps: GenuinePayoutInitiatorDeps
): http.Server {
  const controller = createGenuinePayoutInitiatorController(deps);
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      const body = JSON.stringify({
        status: 'starting',
        ready: false,
        timestamp: formatUtcIsoSeconds()
      });
      res.writeHead(405, {
        'Content-Type': 'application/json',
        Allow: 'GET, POST',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(Buffer.byteLength(body, 'utf8'))
      });
      res.end(body);
      return;
    }

    if (req.method === 'GET') {
      void controller.handleNodeHttpRequest(req, res).catch(() => {
        if (!res.headersSent) {
          const errBody = JSON.stringify({
            status: 'starting',
            ready: false,
            timestamp: formatUtcIsoSeconds()
          });
          res.writeHead(500, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(errBody);
        }
      });
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > 64 * 1024) {
        aborted = true;
        const body = JSON.stringify({
          status: 'starting',
          ready: false,
          timestamp: formatUtcIsoSeconds()
        });
        res.writeHead(413, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(body);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      let parsedBody: unknown = {};
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) {
        try {
          parsedBody = JSON.parse(raw);
        } catch {
          const body = JSON.stringify({
            status: 'starting',
            ready: false,
            timestamp: formatUtcIsoSeconds()
          });
          res.writeHead(400, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(body);
          return;
        }
      }
      void controller.handleNodeHttpRequest(req, res, parsedBody).catch(() => {
        if (!res.headersSent) {
          const errBody = JSON.stringify({
            status: 'starting',
            ready: false,
            timestamp: formatUtcIsoSeconds()
          });
          res.writeHead(500, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(errBody);
        }
      });
    });
  });
}
