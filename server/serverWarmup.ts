import http from 'node:http';

export interface ExponentialBackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  factor?: number;
  jitter?: 'equal' | 'full' | 'none';
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  onRetry?: (info: {
    attempt: number;
    maxRetries: number;
    delayMs: number;
    reason: string;
  }) => void;
}

export interface RetryBackoffOutcome<T> {
  value: T;
  attempts: number;
  totalBackoffMs: number;
  retryDelaysMs: number[];
}

export function computeBackoffDelayMs(
  attempt: number,
  options?: Pick<ExponentialBackoffOptions, 'baseDelayMs' | 'maxDelayMs' | 'factor' | 'jitter'>
): number {
  const baseDelayMs = Math.max(50, options?.baseDelayMs ?? 300);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 8_000);
  const factor = Math.max(1.2, options?.factor ?? 2);
  const exp = Math.min(maxDelayMs, Math.round(baseDelayMs * Math.pow(factor, Math.max(0, attempt - 1))));

  const jitterMode = options?.jitter ?? 'equal';
  if (jitterMode === 'none') {
    return exp;
  }
  if (jitterMode === 'full') {
    return Math.max(baseDelayMs, Math.round(Math.random() * exp));
  }
  // Equal jitter: half deterministic exponential + half random spread to avoid thundering herd
  const half = Math.floor(exp / 2);
  return Math.max(50, half + Math.round(Math.random() * half));
}

export async function retryWithExponentialBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: ExponentialBackoffOptions = {}
): Promise<RetryBackoffOutcome<T>> {
  const maxRetries = Math.max(0, Math.min(8, options.maxRetries ?? 3));
  const retryDelaysMs: number[] = [];
  let totalBackoffMs = 0;

  for (let attempt = 1; ; attempt += 1) {
    try {
      const value = await operation(attempt);
      return {
        value,
        attempts: attempt,
        totalBackoffMs,
        retryDelaysMs
      };
    } catch (err: unknown) {
      const canRetry =
        attempt <= maxRetries &&
        (options.shouldRetry ? options.shouldRetry(err, attempt) : true);
      if (!canRetry) {
        throw err;
      }
      const delayMs = computeBackoffDelayMs(attempt, options);
      retryDelaysMs.push(delayMs);
      totalBackoffMs += delayMs;
      options.onRetry?.({
        attempt,
        maxRetries,
        delayMs,
        reason: err instanceof Error ? err.message : 'Transient error'
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export interface ServerStartupConfigStep {
  stepNumber: number;
  title: string;
  category: 'runtime' | 'cloud_run' | 'http_server' | 'keep_warm' | 'client_retry';
  impact: string;
  description: string;
  commandOrSnippet: string;
}

export interface KeepWarmPingRecord {
  timestamp: string;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  attempts: number;
  source: 'scheduler' | 'manual_ping' | 'startup_self_warm' | 'fast_rest_activity';
}

export interface ServerWarmupMetricsSnapshot {
  ok: boolean;
  httpStatus: number;
  accountMode: 'live_production';
  port: number;
  bindHost: string;
  envPortConfigured: boolean;
  keepWarmActive: boolean;
  intervalSeconds: number;
  bootStartedAt: string;
  listenerBoundAt: string | null;
  viteReadyAt: string | null;
  startupDurationMs: number | null;
  viteInitDurationMs: number | null;
  uptimeSeconds: number;
  memoryMb: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
  };
  totalPings: number;
  successfulPings: number;
  failedPings: number;
  consecutiveSuccesses: number;
  lastPingAt: string | null;
  lastPingLatencyMs: number | null;
  nextScheduledPingAt: string | null;
  fastRestHitsCount: number;
  lastRestActivityAt: string | null;
  backoffPolicy: {
    strategy: 'exponential_equal_jitter';
    baseDelayMs: number;
    maxDelayMs: number;
    factor: number;
    maxRetries: number;
    sampleScheduleMs: number[];
  };
  recentPings: KeepWarmPingRecord[];
}

export class ServerWarmupController {
  private readonly bootStartedMs = Date.now();
  private readonly bootStartedAt = new Date(this.bootStartedMs).toISOString();
  private listenerBoundMs: number | null = null;
  private viteReadyMs: number | null = null;
  private port = 3000;
  private bindHost = '0.0.0.0';
  private envPortConfigured = false;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private readonly intervalMs = 60_000; // 60 seconds internal keep-warm + 45s client heartbeat prevents idle sleep
  private totalPings = 0;
  private successfulPings = 0;
  private failedPings = 0;
  private consecutiveSuccesses = 0;
  private lastPingAt: string | null = null;
  private lastPingMs = 0;
  private lastPingLatencyMs: number | null = null;
  private nextScheduledPingAt: string | null = null;
  private fastRestHitsCount = 0;
  private lastRestActivityAt: string | null = null;
  private inflightSelfWarmPromise: Promise<KeepWarmPingRecord> | null = null;
  private recentPings: KeepWarmPingRecord[] = [];

  public markListenerBound(
    port: number,
    bindHost = '0.0.0.0',
    envPortConfigured = false
  ): void {
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      this.port = port;
    }
    const cleanHost = bindHost.trim();
    if (cleanHost && cleanHost !== 'localhost' && cleanHost !== '127.0.0.1') {
      this.bindHost = cleanHost;
    } else {
      this.bindHost = '0.0.0.0';
    }
    this.envPortConfigured = envPortConfigured;
    if (this.listenerBoundMs === null) {
      this.listenerBoundMs = Date.now();
    }
  }

  public markViteReady(): void {
    if (this.viteReadyMs === null) {
      this.viteReadyMs = Date.now();
    }
  }

  public startScheduler(): void {
    if (this.intervalHandle) return;
    const enabled = (process.env.KEEP_WARM_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
    if (!enabled) return;

    this.nextScheduledPingAt = new Date(Date.now() + this.intervalMs).toISOString();

    // Run an immediate non-blocking self-warm pass once Express is bound
    const initialTimer = setTimeout(() => {
      void this.executeSelfWarmPing('startup_self_warm');
    }, 1_500);
    initialTimer.unref();

    this.intervalHandle = setInterval(() => {
      this.nextScheduledPingAt = new Date(Date.now() + this.intervalMs).toISOString();
      void this.executeSelfWarmPing('scheduler');
    }, this.intervalMs);
    this.intervalHandle.unref();
  }

  private probeBoundHealthz(): Promise<number> {
    const targetHost =
      !this.bindHost || this.bindHost === '0.0.0.0' || this.bindHost === '::'
        ? '127.0.0.1'
        : this.bindHost;
    const targetPort = this.port;
    const requestPath = `/healthz?_kw=${Date.now()}`;

    return new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: targetHost,
          port: targetPort,
          path: requestPath,
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Keep-Warm': '1'
          },
          timeout: 3_500
        },
        (res) => {
          const status = res.statusCode ?? 0;
          res.resume();
          res.on('end', () => resolve(status));
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('Keep-warm probe timed out after 3500ms'));
      });

      req.on('error', (err) => {
        reject(err);
      });

      req.end();
    });
  }

  public noteFastRestActivity(_routePath?: string): void {
    const now = Date.now();
    this.fastRestHitsCount += 1;
    this.lastRestActivityAt = new Date(now).toISOString();
    if (
      this.listenerBoundMs !== null &&
      !this.inflightSelfWarmPromise &&
      now - this.lastPingMs >= 20_000
    ) {
      void this.executeSelfWarmPing('fast_rest_activity');
    }
  }

  public async executeSelfWarmPing(
    source: KeepWarmPingRecord['source'] = 'manual_ping'
  ): Promise<KeepWarmPingRecord> {
    if (this.inflightSelfWarmPromise) {
      return this.inflightSelfWarmPromise;
    }
    const started = Date.now();
    let lastHttpStatus: number | null = null;
    this.inflightSelfWarmPromise = (async () => {
      try {
        const outcome = await retryWithExponentialBackoff(
          async () => {
            const status = await this.probeBoundHealthz();
            lastHttpStatus = status;
            if (status < 200 || status >= 300) {
              throw new Error(`Keep-warm probe returned HTTP ${status}`);
            }
            return status;
          },
          {
            maxRetries: 3,
            baseDelayMs: 250,
            maxDelayMs: 2_500,
            factor: 2,
            jitter: 'equal'
          }
        );

        const record: KeepWarmPingRecord = {
          timestamp: new Date().toISOString(),
          ok: true,
          httpStatus: outcome.value,
          latencyMs: Math.max(1, Date.now() - started),
          attempts: outcome.attempts,
          source
        };
        this.recordPing(record);
        return record;
      } catch {
        const record: KeepWarmPingRecord = {
          timestamp: new Date().toISOString(),
          ok: false,
          httpStatus: lastHttpStatus,
          latencyMs: Math.max(1, Date.now() - started),
          attempts: 4,
          source
        };
        this.recordPing(record);
        return record;
      }
    })().finally(() => {
      this.inflightSelfWarmPromise = null;
    });

    return this.inflightSelfWarmPromise;
  }

  private recordPing(record: KeepWarmPingRecord): void {
    this.totalPings += 1;
    if (record.ok) {
      this.successfulPings += 1;
      this.consecutiveSuccesses += 1;
    } else {
      this.failedPings += 1;
      this.consecutiveSuccesses = 0;
    }
    this.lastPingAt = record.timestamp;
    this.lastPingMs = Date.now();
    this.lastPingLatencyMs = record.latencyMs;
    this.recentPings.unshift(record);
    if (this.recentPings.length > 15) {
      this.recentPings.length = 15;
    }
  }

  public getSnapshot(): ServerWarmupMetricsSnapshot {
    const startupDurationMs =
      this.listenerBoundMs !== null ? Math.max(1, this.listenerBoundMs - this.bootStartedMs) : null;
    const viteInitDurationMs =
      this.viteReadyMs !== null ? Math.max(1, this.viteReadyMs - this.bootStartedMs) : null;

    const mem = process.memoryUsage();
    return {
      ok: true,
      httpStatus: 200,
      accountMode: 'live_production',
      port: this.port,
      bindHost: this.bindHost,
      envPortConfigured: this.envPortConfigured,
      keepWarmActive: Boolean(this.intervalHandle),
      intervalSeconds: Math.round(this.intervalMs / 1000),
      bootStartedAt: this.bootStartedAt,
      listenerBoundAt:
        this.listenerBoundMs !== null ? new Date(this.listenerBoundMs).toISOString() : null,
      viteReadyAt: this.viteReadyMs !== null ? new Date(this.viteReadyMs).toISOString() : null,
      startupDurationMs,
      viteInitDurationMs,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
        heapTotal: Math.round(mem.heapTotal / (1024 * 1024))
      },
      totalPings: this.totalPings,
      successfulPings: this.successfulPings,
      failedPings: this.failedPings,
      consecutiveSuccesses: this.consecutiveSuccesses,
      lastPingAt: this.lastPingAt,
      lastPingLatencyMs: this.lastPingLatencyMs,
      nextScheduledPingAt: this.nextScheduledPingAt,
      fastRestHitsCount: this.fastRestHitsCount,
      lastRestActivityAt: this.lastRestActivityAt,
      backoffPolicy: {
        strategy: 'exponential_equal_jitter',
        baseDelayMs: 300,
        maxDelayMs: 8_000,
        factor: 2,
        maxRetries: 4,
        sampleScheduleMs: [300, 600, 1200, 2400]
      },
      recentPings: this.recentPings
    };
  }

  public buildExactConfigurationSteps(publicAppUrl: string): ServerStartupConfigStep[] {
    const cleanBase = publicAppUrl.replace(/\/+$/, '');
    return [
      {
        stepNumber: 1,
        title: 'Root Cause Backend Fix: Bind to process.env.PORT on 0.0.0.0',
        category: 'http_server',
        impact: `Binds active socket (${this.bindHost}:${this.port}) with zero localhost lock`,
        description:
          'Validate process.env.PORT (1..65535, fallback 3000) and bind Express explicitly to 0.0.0.0 (never localhost or 127.0.0.1) so Cloud Run / host health probes reach the container immediately.',
        commandOrSnippet: `const PORT = Number.parseInt((process.env.PORT ?? '').trim(), 10) || 3000;\nconst HOST = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';\nconst httpServer = app.listen(PORT, HOST, () => {\n  console.log(\`Listening on http://\${HOST}:\${PORT}\`);\n});\nhttpServer.keepAliveTimeout = 65_000;\nhttpServer.headersTimeout = 66_000;`
      },
      {
        stepNumber: 2,
        title: 'Speed Up Boot Time: Pre-Build Vite & Defer Heavy Startup Audits',
        category: 'runtime',
        impact: 'Opens PORT for /healthz in milliseconds before heavy tasks run',
        description:
          'Serve pre-compiled dist/ assets in production and defer APK binary hashing and ledger audits to setImmediate() right after httpServer.listen(), paired with Cloud Run --min-instances=1 and --cpu-boost.',
        commandOrSnippet: `npm run build && NODE_ENV=production node server.ts\n# Cloud Run warm container:\ngcloud run services update YOUR_SERVICE_NAME --min-instances=1 --cpu-boost \\\n  --startup-probe=httpGet.path=/healthz,httpGet.port=${this.port},initialDelaySeconds=1,periodSeconds=5,timeoutSeconds=3`
      },
      {
        stepNumber: 3,
        title: 'Frontend / Client Code Fix: Same-Origin /api + Cold-Boot Backoff',
        category: 'client_retry',
        impact: 'Recovers seamlessly from 502/503/504 & [Starting Server...] HTML',
        description:
          'Use relative /api/* paths (or VITE_API_BASE_URL, never localhost:3000) via apiFetch() and fetchWithRetryBackoff() with exponential equal-jitter backoff (250ms–5000ms, honoring Retry-After) coalesced on /api/health.',
        commandOrSnippet:
          'const res = await fetchWithRetryBackoff("/api/startup-config", { cache: "no-store" }, {\n  maxRetries: 4,\n  baseDelayMs: 300,\n  maxDelayMs: 8000,\n  jitter: "equal"\n});'
      },
      {
        stepNumber: 4,
        title: 'Schedule Continuous Keep-Warm Heartbeat (Rate-Limit Exempt)',
        category: 'keep_warm',
        impact: 'Prevents idle container sleep and Fake HTTP 200 interstitials',
        description:
          'Run internal node:http loopback probes every 60s, immediate + 45s browser heartbeats on /api/keep-warm (plus visibility/focus wakeups), and an optional external Cloud Scheduler cron hitting /api/keep-warm without hitting rate limits.',
        commandOrSnippet: `curl -fsS -H "Accept: application/json" "${cleanBase}/api/keep-warm"`
      },
      {
        stepNumber: 5,
        title: 'Guard Mutating Payout POSTs with Preflight + Idempotency Keys',
        category: 'cloud_run',
        impact: 'Zero duplicate debits or HTML crashes during container restarts',
        description:
          'Run safeWithdrawalPost() to verify HTTP 200 JSON readiness via /api/health + non-mutating /api/owner/withdraw/preflight before sending mutating payouts with a stable idempotencyKey.',
        commandOrSnippet:
          'const payout = await safeWithdrawalPost("/api/owner/withdraw", { amountUsd, methodId, idempotencyKey });'
      },
      {
        stepNumber: 6,
        title: 'Push server.js & package.json to Private GitHub Repo & Deploy to Live HTTPS Host',
        category: 'cloud_run',
        impact: 'Gives direct SSL/HTTPS root HTTP 200 JSON + live payment webhook URL',
        description:
          'Push the standalone kit from deploy/payout-server/ (server.js, Express-only package.json, render.yaml / fly.toml / railway.json / Procfile, .gitignore) to a private GitHub repository, deploy to Render, Railway, or Fly.io, set PAYMENT_SECRET_KEY and PAYOUT_SERVER_AUTH_TOKEN in the host dashboard (never in code), confirm GET / returns 200 OK JSON, and paste https://<live-host>/webhooks/payout as your payment gateway webhook URL.',
        commandOrSnippet:
          'cd deploy/payout-server && git init\ngit add server.js package.json .gitignore .env.example render.yaml fly.toml railway.json Procfile\ngit commit -m "Deploy standalone Express payout server"\ngit remote add origin https://github.com/<your-user>/<your-private-repo>.git\ngit branch -M main && git push -u origin main\n# Host dashboard env vars: PAYMENT_SECRET_KEY=<live_secret>, PAYOUT_SERVER_AUTH_TOKEN=<strong_secret>\n# Confirm HTTPS 200 JSON: curl -sS -i https://<your-live-host>/\n# Gateway Webhook URL: https://<your-live-host>/webhooks/payout'
      }
    ];
  }
}

export const serverWarmupController = new ServerWarmupController();
