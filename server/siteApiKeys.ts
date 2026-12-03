import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from './realMonetization.ts';

export type SiteApiScope =
  | 'articles:read'
  | 'reels:read'
  | 'analytics:read'
  | 'articles:write';

export const ALL_SITE_API_SCOPES: Array<{
  id: SiteApiScope;
  label: string;
  description: string;
}> = [
  {
    id: 'articles:read',
    label: 'Read Articles (/api/v1/articles)',
    description: 'Fetch published global breaking stories, categories, and canonical links.'
  },
  {
    id: 'reels:read',
    label: 'Read Reels (/api/v1/reels)',
    description: 'Access <=2m video reels, syndication metadata, and duration filters.'
  },
  {
    id: 'analytics:read',
    label: 'Read Analytics (/api/v1/analytics)',
    description: 'Retrieve site-wide traffic, audience reach, and article view summaries.'
  },
  {
    id: 'articles:write',
    label: 'Publish Stories (/api/v1/articles)',
    description: 'Programmatically publish newsroom dispatches from trusted CMS pipelines.'
  }
];

export interface StoredSiteApiKey {
  id: string;
  label: string;
  keyPrefix: string;
  lastFour: string;
  keyHash: string;
  scopes: SiteApiScope[];
  rateLimitPerMinute: number;
  status: 'active' | 'revoked';
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface MaskedSiteApiKey {
  id: string;
  label: string;
  keyPrefix: string;
  lastFour: string;
  maskedKey: string;
  scopes: SiteApiScope[];
  rateLimitPerMinute: number;
  status: 'active' | 'revoked';
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface SiteApiKeysStoreState {
  adminPasscodeHash: string | null;
  keys: StoredSiteApiKey[];
  updatedAt: string;
}

const storePath = path.join(process.cwd(), 'server', 'site-api-keys.json');
const ADMIN_SESSION_SECRET = crypto.randomBytes(32);
const ADMIN_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

const rateWindowMap = new Map<string, number[]>();

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function loadSiteApiKeysState(): SiteApiKeysStoreState {
  try {
    if (fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<SiteApiKeysStoreState>;
      return {
        adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
        keys: Array.isArray(parsed.keys) ? (parsed.keys as StoredSiteApiKey[]) : [],
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString()
      };
    }
  } catch {
    // Fallback cleanly
  }
  return {
    adminPasscodeHash: null,
    keys: [],
    updatedAt: new Date().toISOString()
  };
}

export function saveSiteApiKeysState(state: SiteApiKeysStoreState): void {
  state.updatedAt = new Date().toISOString();
  writeJsonAtomic(storePath, state);
}

export function maskSiteApiKey(record: StoredSiteApiKey): MaskedSiteApiKey {
  return {
    id: record.id,
    label: record.label,
    keyPrefix: record.keyPrefix,
    lastFour: record.lastFour,
    maskedKey: `${record.keyPrefix}••••••••••••••••${record.lastFour}`,
    scopes: record.scopes,
    rateLimitPerMinute: record.rateLimitPerMinute,
    status: record.status,
    requestCount: record.requestCount,
    lastUsedAt: record.lastUsedAt,
    createdAt: record.createdAt,
    revokedAt: record.revokedAt
  };
}

export function hashAdminPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScryptPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedBuf = crypto.scryptSync(passcode, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return derivedBuf.length === expectedBuf.length && crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function getEnvDeveloperAdminPasscode(): string {
  return (process.env.NEWSHUB_DEVELOPER_ADMIN_KEY || '').trim();
}

export function verifyConfiguredAdminPasscode(
  state: SiteApiKeysStoreState,
  candidate: string
): boolean {
  const cleanCandidate = candidate.trim();
  if (!cleanCandidate) return false;

  const envPass = getEnvDeveloperAdminPasscode();
  if (envPass) {
    const a = crypto.createHash('sha256').update(cleanCandidate, 'utf8').digest();
    const b = crypto.createHash('sha256').update(envPass, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  }

  if (!state.adminPasscodeHash) {
    return false;
  }
  return verifyScryptPasscode(cleanCandidate, state.adminPasscodeHash);
}

export function issueAdminSessionToken(): { token: string; expiresAt: string } {
  const expMs = Date.now() + ADMIN_TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'nh24-developer-admin',
      exp: expMs,
      nonce: crypto.randomBytes(8).toString('hex')
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expMs).toISOString()
  };
}

export function verifyAdminSessionToken(token: string): boolean {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    return (
      decoded.sub === 'nh24-developer-admin' &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

export function createSiteApiKeyRecord(
  state: SiteApiKeysStoreState,
  params: {
    label: string;
    scopes: SiteApiScope[];
    rateLimitPerMinute?: number;
  }
): { rawKey: string; masked: MaskedSiteApiKey } {
  const secretBody = crypto.randomBytes(32).toString('base64url');
  const rawKey = `nh24_live_${secretBody}`;
  const validScopes = Array.from(
    new Set(
      params.scopes.filter((s) =>
        ALL_SITE_API_SCOPES.some((allowed) => allowed.id === s)
      )
    )
  );
  const resolvedScopes: SiteApiScope[] =
    validScopes.length > 0 ? validScopes : ['articles:read', 'reels:read'];
  const rpm = Math.min(
    2000,
    Math.max(10, Math.round(Number(params.rateLimitPerMinute || 120)))
  );

  const record: StoredSiteApiKey = {
    id: `key_${crypto.randomBytes(6).toString('hex')}`,
    label: params.label.trim().slice(0, 80),
    keyPrefix: rawKey.slice(0, 14),
    lastFour: rawKey.slice(-4),
    keyHash: hashApiKey(rawKey),
    scopes: resolvedScopes,
    rateLimitPerMinute: rpm,
    status: 'active',
    requestCount: 0,
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
    revokedAt: null
  };

  state.keys.unshift(record);
  if (state.keys.length > 50) {
    state.keys.length = 50;
  }
  saveSiteApiKeysState(state);

  return {
    rawKey,
    masked: maskSiteApiKey(record)
  };
}

export function rotateSiteApiKeyRecord(
  state: SiteApiKeysStoreState,
  keyId: string
): { rawKey: string; masked: MaskedSiteApiKey } | null {
  const target = state.keys.find((k) => k.id === keyId);
  if (!target) return null;

  const secretBody = crypto.randomBytes(32).toString('base64url');
  const rawKey = `nh24_live_${secretBody}`;
  target.keyPrefix = rawKey.slice(0, 14);
  target.lastFour = rawKey.slice(-4);
  target.keyHash = hashApiKey(rawKey);
  target.status = 'active';
  target.revokedAt = null;
  saveSiteApiKeysState(state);

  return {
    rawKey,
    masked: maskSiteApiKey(target)
  };
}

export function revokeSiteApiKeyRecord(
  state: SiteApiKeysStoreState,
  keyId: string
): MaskedSiteApiKey | null {
  const target = state.keys.find((k) => k.id === keyId);
  if (!target) return null;
  target.status = 'revoked';
  target.revokedAt = new Date().toISOString();
  saveSiteApiKeysState(state);
  return maskSiteApiKey(target);
}

export function verifySiteApiKeyRequest(
  state: SiteApiKeysStoreState,
  rawKey: string | undefined,
  requiredScope?: SiteApiScope
): {
  ok: boolean;
  statusCode: number;
  error?: string;
  key?: MaskedSiteApiKey;
  rateLimit?: { limit: number; remaining: number; resetEpochSec: number };
} {
  const cleanKey = (rawKey || '').trim();
  if (!cleanKey || !cleanKey.startsWith('nh24_live_') || cleanKey.length < 32) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Missing or invalid News Hub 24+ API key. Provide x-api-key or Authorization: Bearer nh24_live_...'
    };
  }

  const candidateHashBuf = Buffer.from(hashApiKey(cleanKey), 'hex');
  let matched: StoredSiteApiKey | undefined;
  for (const entry of state.keys) {
    const storedBuf = Buffer.from(entry.keyHash, 'hex');
    if (
      storedBuf.length === candidateHashBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateHashBuf)
    ) {
      matched = entry;
    }
  }

  if (!matched) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Unrecognized API key.'
    };
  }

  if (matched.status !== 'active') {
    return {
      ok: false,
      statusCode: 403,
      error: 'This API key has been revoked. Issue or rotate a new key in the Developer API Keys dashboard.'
    };
  }

  if (requiredScope && !matched.scopes.includes(requiredScope)) {
    return {
      ok: false,
      statusCode: 403,
      error: `API key "${matched.label}" lacks required scope "${requiredScope}".`
    };
  }

  const now = Date.now();
  const windowStart = now - 60_000;
  const recentTimestamps = (rateWindowMap.get(matched.id) ?? []).filter((ts) => ts > windowStart);
  const resetEpochSec = Math.ceil((now + 60_000) / 1000);

  if (recentTimestamps.length >= matched.rateLimitPerMinute) {
    rateWindowMap.set(matched.id, recentTimestamps);
    return {
      ok: false,
      statusCode: 429,
      error: `Rate limit exceeded (${matched.rateLimitPerMinute} requests/min). Retry shortly.`,
      rateLimit: {
        limit: matched.rateLimitPerMinute,
        remaining: 0,
        resetEpochSec
      }
    };
  }

  recentTimestamps.push(now);
  rateWindowMap.set(matched.id, recentTimestamps);
  matched.requestCount += 1;
  matched.lastUsedAt = new Date(now).toISOString();
  saveSiteApiKeysState(state);

  return {
    ok: true,
    statusCode: 200,
    key: maskSiteApiKey(matched),
    rateLimit: {
      limit: matched.rateLimitPerMinute,
      remaining: Math.max(0, matched.rateLimitPerMinute - recentTimestamps.length),
      resetEpochSec
    }
  };
}
