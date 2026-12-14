import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps } from 'firebase/app';
import { collection, getDocs, getFirestore, limit, query } from 'firebase/firestore';

export type OutageServiceStatus = 'operational' | 'degraded' | 'outage';

export interface ServiceOutageCheckItem {
  id: string;
  name: string;
  category: 'backend' | 'cloud' | 'database' | 'payments' | 'blockchain';
  status: OutageServiceStatus;
  latencyMs: number;
  summary: string;
  activeIncidents: Array<{
    id: string;
    title: string;
    impact: string;
    status: string;
    startedAt: string | null;
  }>;
  checkedAt: string;
}

export interface ServiceOutageReport {
  ok: boolean;
  httpStatus: number;
  overallStatus: OutageServiceStatus;
  accountMode: 'live_production';
  operationalCount: number;
  degradedCount: number;
  outageCount: number;
  services: ServiceOutageCheckItem[];
  checkedAt: string;
}

async function probeJsonWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; latencyMs: number; data: unknown; error?: string }> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - started,
      data: parsed
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      data: null,
      error: err instanceof Error ? err.message : 'Request failed'
    };
  }
}

async function checkFirestoreConnectivity(): Promise<ServiceOutageCheckItem> {
  const started = Date.now();
  const nowIso = new Date().toISOString();
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) {
      return {
        id: 'firestore',
        name: 'Cloud Firestore Database',
        category: 'database',
        status: 'degraded',
        latencyMs: Date.now() - started,
        summary: 'firebase-applet-config.json not found on server.',
        activeIncidents: [],
        checkedAt: nowIso
      };
    }
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId: string;
      firestoreDatabaseId?: string;
    };
    const app =
      getApps().find((a) => a.name === 'nh24-outage-probe') ||
      initializeApp(cfg, 'nh24-outage-probe');
    const db = getFirestore(
      app,
      cfg.firestoreDatabaseId || 'ai-studio-newshub24-f8ecd2be-d75e-466e-be66-a39d6d6b3f28'
    );
    const snap = await getDocs(query(collection(db, 'frontpage_updates'), limit(1)));
    return {
      id: 'firestore',
      name: 'Cloud Firestore Database',
      category: 'database',
      status: 'operational',
      latencyMs: Date.now() - started,
      summary: `Firestore reachable (${snap.size} sampled doc in frontpage_updates).`,
      activeIncidents: [],
      checkedAt: nowIso
    };
  } catch (err: unknown) {
    return {
      id: 'firestore',
      name: 'Cloud Firestore Database',
      category: 'database',
      status: 'outage',
      latencyMs: Date.now() - started,
      summary: err instanceof Error ? err.message : 'Firestore connectivity check failed.',
      activeIncidents: [],
      checkedAt: nowIso
    };
  }
}

export async function runLiveServiceOutageCheck(): Promise<ServiceOutageReport> {
  const nowIso = new Date().toISOString();

  const [fbRes, gcpRes, flwRes, paystackRes, solRpcRes, solStatusRes, firestoreCheck] =
    await Promise.all([
      probeJsonWithTimeout('https://status.firebase.google.com/incidents.json'),
      probeJsonWithTimeout('https://status.cloud.google.com/incidents.json'),
      probeJsonWithTimeout('https://status.flutterwave.com/api/v2/summary.json'),
      probeJsonWithTimeout('https://api.paystack.co/bank?country=ghana'),
      probeJsonWithTimeout('https://api.mainnet-beta.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' })
      }),
      probeJsonWithTimeout('https://status.solana.com/api/v2/status.json'),
      checkFirestoreConnectivity()
    ]);

  const expressCheck: ServiceOutageCheckItem = {
    id: 'express_api',
    name: 'News Hub 24+ API Server',
    category: 'backend',
    status: 'operational',
    latencyMs: 1,
    summary: `Express API responding normally (uptime ${Math.round(process.uptime())}s).`,
    activeIncidents: [],
    checkedAt: nowIso
  };

  // Firebase Platform Status
  const fbList = Array.isArray(fbRes.data)
    ? (fbRes.data as Array<{
        id?: string;
        service_name?: string;
        external_desc?: string;
        begin?: string;
        end?: string | null;
        severity?: string;
      }>)
    : [];
  const fbActive = fbList.filter((i) => !i.end);
  const firebaseCheck: ServiceOutageCheckItem = {
    id: 'firebase_status',
    name: 'Firebase Cloud Status',
    category: 'cloud',
    status: !fbRes.ok ? 'degraded' : fbActive.length > 0 ? 'degraded' : 'operational',
    latencyMs: fbRes.latencyMs,
    summary: !fbRes.ok
      ? `Unable to reach Firebase Status feed (${fbRes.error || `HTTP ${fbRes.status}`}).`
      : fbActive.length === 0
        ? 'All Firebase services operational (0 active incidents).'
        : `${fbActive.length} active Firebase incident(s) reported.`,
    activeIncidents: fbActive.map((i) => ({
      id: String(i.id || 'fb'),
      title: `${i.service_name || 'Firebase'}: ${i.external_desc || 'Incident'}`,
      impact: String(i.severity || 'minor'),
      status: 'active',
      startedAt: i.begin || null
    })),
    checkedAt: nowIso
  };

  // Google Cloud Status
  const gcpList = Array.isArray(gcpRes.data)
    ? (gcpRes.data as Array<{
        id?: string;
        service_name?: string;
        external_desc?: string;
        begin?: string;
        end?: string | null;
        severity?: string;
      }>)
    : [];
  const gcpActive = gcpList.filter((i) => !i.end);
  const gcpCheck: ServiceOutageCheckItem = {
    id: 'gcp_status',
    name: 'Google Cloud & Cloud Run (europe-west2)',
    category: 'cloud',
    status: !gcpRes.ok ? 'degraded' : gcpActive.length > 0 ? 'degraded' : 'operational',
    latencyMs: gcpRes.latencyMs,
    summary: !gcpRes.ok
      ? `Unable to reach Google Cloud Status feed (${gcpRes.error || `HTTP ${gcpRes.status}`}).`
      : gcpActive.length === 0
        ? 'Google Cloud & europe-west2 Cloud Run operational (0 active incidents).'
        : `${gcpActive.length} active Google Cloud incident(s) reported.`,
    activeIncidents: gcpActive.map((i) => ({
      id: String(i.id || 'gcp'),
      title: `${i.service_name || 'Google Cloud'}: ${i.external_desc || 'Incident'}`,
      impact: String(i.severity || 'minor'),
      status: 'active',
      startedAt: i.begin || null
    })),
    checkedAt: nowIso
  };

  // Paystack Live API
  const paystackPayload = paystackRes.data as { status?: boolean; data?: unknown[] } | null;
  const paystackOk = paystackRes.ok && paystackPayload?.status === true;
  const paystackCheck: ServiceOutageCheckItem = {
    id: 'paystack',
    name: 'Paystack Live Gateway API',
    category: 'payments',
    status: paystackOk ? 'operational' : paystackRes.status >= 500 || paystackRes.status === 0 ? 'outage' : 'degraded',
    latencyMs: paystackRes.latencyMs,
    summary: paystackOk
      ? `Paystack API operational (${Array.isArray(paystackPayload?.data) ? paystackPayload.data.length : 0} Ghana clearing banks returned).`
      : `Paystack API returned HTTP ${paystackRes.status || 'ERR'}${paystackRes.error ? ` (${paystackRes.error})` : ''}.`,
    activeIncidents: [],
    checkedAt: nowIso
  };

  // Flutterwave Live Status
  const flwData = flwRes.data as {
    status?: { indicator?: string; description?: string };
    incidents?: Array<{
      id?: string;
      name?: string;
      impact?: string;
      status?: string;
      started_at?: string;
      resolved_at?: string | null;
    }>;
    components?: Array<{ name?: string; status?: string }>;
  } | null;
  const flwOpenIncidents = Array.isArray(flwData?.incidents)
    ? flwData.incidents.filter((i) => !i.resolved_at)
    : [];
  const flwIndicator = flwData?.status?.indicator || 'unknown';
  const flwDegradedComponents = Array.isArray(flwData?.components)
    ? flwData.components.filter((c) => c.status && c.status !== 'operational')
    : [];
  const flwServiceStatus: OutageServiceStatus = !flwRes.ok
    ? 'degraded'
    : flwIndicator === 'critical' || flwIndicator === 'major'
      ? 'outage'
      : flwIndicator === 'minor' || flwOpenIncidents.length > 0 || flwDegradedComponents.length > 0
        ? 'degraded'
        : 'operational';
  const flutterwaveCheck: ServiceOutageCheckItem = {
    id: 'flutterwave',
    name: 'Flutterwave Payouts & Collections',
    category: 'payments',
    status: flwServiceStatus,
    latencyMs: flwRes.latencyMs,
    summary: !flwRes.ok
      ? `Unable to reach Flutterwave Status API (${flwRes.error || `HTTP ${flwRes.status}`}).`
      : flwServiceStatus === 'operational'
        ? 'All Flutterwave payout and collection systems operational.'
        : `${flwData?.status?.description || 'Partial Service Disruption'} (${flwOpenIncidents.length} open incident(s), ${flwDegradedComponents.length} degraded component(s)).`,
    activeIncidents: flwOpenIncidents.map((inc) => ({
      id: String(inc.id || 'flw'),
      title: String(inc.name || 'Flutterwave Incident'),
      impact: String(inc.impact || 'minor'),
      status: String(inc.status || 'investigating'),
      startedAt: inc.started_at || null
    })),
    checkedAt: nowIso
  };

  // Solana Mainnet RPC
  const solRpcJson = solRpcRes.data as { result?: string; error?: { message?: string } } | null;
  const solStatusJson = solStatusRes.data as {
    status?: { indicator?: string; description?: string };
  } | null;
  const solOk =
    solRpcRes.ok &&
    solRpcJson?.result === 'ok' &&
    (!solStatusJson?.status?.indicator || solStatusJson.status.indicator === 'none');
  const solanaCheck: ServiceOutageCheckItem = {
    id: 'solana_mainnet',
    name: 'Solana Mainnet RPC',
    category: 'blockchain',
    status: solOk ? 'operational' : solRpcRes.ok ? 'degraded' : 'outage',
    latencyMs: solRpcRes.latencyMs,
    summary: solOk
      ? 'Solana Mainnet RPC healthy (getHealth: ok).'
      : `Solana RPC status: ${solStatusJson?.status?.description || solRpcJson?.error?.message || solRpcRes.error || 'Degraded'}.`,
    activeIncidents: [],
    checkedAt: nowIso
  };

  const services: ServiceOutageCheckItem[] = [
    expressCheck,
    firestoreCheck,
    firebaseCheck,
    gcpCheck,
    paystackCheck,
    flutterwaveCheck,
    solanaCheck
  ];

  const operationalCount = services.filter((s) => s.status === 'operational').length;
  const degradedCount = services.filter((s) => s.status === 'degraded').length;
  const outageCount = services.filter((s) => s.status === 'outage').length;
  const overallStatus: OutageServiceStatus =
    outageCount > 0 ? 'outage' : degradedCount > 0 ? 'degraded' : 'operational';

  return {
    ok: true,
    httpStatus: 200,
    overallStatus,
    accountMode: 'live_production',
    operationalCount,
    degradedCount,
    outageCount,
    services,
    checkedAt: nowIso
  };
}
