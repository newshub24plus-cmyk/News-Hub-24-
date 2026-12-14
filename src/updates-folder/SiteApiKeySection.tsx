import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch, safeReadJson } from '../lib/safeJson';

type SiteApiScopeId = 'articles:read' | 'reels:read' | 'analytics:read' | 'articles:write';

interface ScopeMetadata {
  id: SiteApiScopeId;
  label: string;
  description: string;
}

interface MaskedSiteApiKey {
  id: string;
  label: string;
  keyPrefix: string;
  lastFour: string;
  maskedKey: string;
  scopes: SiteApiScopeId[];
  rateLimitPerMinute: number;
  status: 'active' | 'revoked';
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

interface EndpointSpec {
  method: string;
  path: string;
  scope: string;
  url: string;
}

interface DeveloperKeysResponse {
  adminAuth: {
    envConfigured: boolean;
    passcodeClaimed: boolean;
    authenticated: boolean;
  };
  scopes: ScopeMetadata[];
  keys: MaskedSiteApiKey[];
  endpoints: EndpointSpec[];
}

const TEST_ENDPOINTS = [
  { id: 'health', label: 'GET /api/v1/health', path: '/api/v1/health' },
  { id: 'articles', label: 'GET /api/v1/articles?limit=5', path: '/api/v1/articles?limit=5' },
  { id: 'reels', label: 'GET /api/v1/reels?limit=5', path: '/api/v1/reels?limit=5' },
  { id: 'analytics', label: 'GET /api/v1/analytics', path: '/api/v1/analytics' }
] as const;

export function SiteApiKeySection() {
  const [data, setData] = useState<DeveloperKeysResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Admin session token stays strictly in React memory (never persisted to browser storage)
  const [adminToken, setAdminToken] = useState<string>('');
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Create key state
  const [newLabel, setNewLabel] = useState('News Hub 24+ Partner Integration');
  const [newRpm, setNewRpm] = useState(120);
  const [selectedScopes, setSelectedScopes] = useState<SiteApiScopeId[]>([
    'articles:read',
    'reels:read',
    'analytics:read'
  ]);
  const [creatingKey, setCreatingKey] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  // One-time revealed raw key (in memory only)
  const [revealedKey, setRevealedKey] = useState<{ label: string; rawKey: string } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Interactive API tester
  const [testApiKey, setTestApiKey] = useState('');
  const [selectedTestPath, setSelectedTestPath] = useState<string>('/api/v1/articles?limit=5');
  const [testingEndpoint, setTestingEndpoint] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: number;
    rateLimit: string | null;
    body: string;
  } | null>(null);

  const loadKeysState = useCallback(async (tokenOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const effectiveToken = tokenOverride !== undefined ? tokenOverride : adminToken;
      const headers: Record<string, string> = {};
      if (effectiveToken) {
        headers.Authorization = `Bearer ${effectiveToken}`;
      }
      const res = await apiFetch('/api/developer/keys', { headers });
      const json = await safeReadJson<DeveloperKeysResponse & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load site API key configuration.');
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Developer API endpoint.');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadKeysState();
  }, [loadKeysState]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setError('Enter your Site API Admin passcode.');
      return;
    }

    const shouldClaim = Boolean(
      data && !data.adminAuth.envConfigured && !data.adminAuth.passcodeClaimed
    );
    const endpoint = shouldClaim ? '/api/developer/admin/claim' : '/api/developer/admin/login';

    setAuthSubmitting(true);
    try {
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed })
      });
      const json = await safeReadJson<{
        token?: string;
        adminAuth?: DeveloperKeysResponse['adminAuth'];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'Unable to authenticate Developer API admin session.');
      }
      setAdminToken(json.token);
      setPasscodeInput('');
      setStatusMessage(json.message || 'Developer API Key manager unlocked.');
      await loadKeysState(json.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLockWorkspace = () => {
    setAdminToken('');
    setRevealedKey(null);
    setStatusMessage('Developer API Key manager locked.');
    void loadKeysState('');
  };

  const toggleScope = (scopeId: SiteApiScopeId) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((item) => item !== scopeId) : [...prev, scopeId]
    );
  };

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setError(null);
    setStatusMessage(null);
    if (selectedScopes.length === 0) {
      setError('Select at least one permission scope for this API key.');
      return;
    }

    setCreatingKey(true);
    try {
      const res = await apiFetch('/api/developer/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          label: newLabel.trim(),
          scopes: selectedScopes,
          rateLimitPerMinute: Number(newRpm) || 120
        })
      });
      const json = await safeReadJson<{
        apiKey?: string;
        keyRecord?: MaskedSiteApiKey;
        keys?: MaskedSiteApiKey[];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !json.apiKey) {
        throw new Error(json.error || 'Could not generate API key.');
      }
      setRevealedKey({
        label: json.keyRecord?.label || newLabel.trim(),
        rawKey: json.apiKey
      });
      setTestApiKey(json.apiKey);
      setCopiedSecret(false);
      setStatusMessage(json.message || 'API key created.');
      if (json.keys) {
        setData((prev) => (prev ? { ...prev, keys: json.keys! } : prev));
      } else {
        await loadKeysState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Key generation failed.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRotateKey = async (keyId: string) => {
    if (!adminToken) return;
    setMutatingId(keyId);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch(`/api/developer/keys/${encodeURIComponent(keyId)}/rotate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });
      const json = await safeReadJson<{
        apiKey?: string;
        keyRecord?: MaskedSiteApiKey;
        keys?: MaskedSiteApiKey[];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !json.apiKey) {
        throw new Error(json.error || 'Failed to rotate key.');
      }
      setRevealedKey({
        label: json.keyRecord?.label || 'Rotated Key',
        rawKey: json.apiKey
      });
      setTestApiKey(json.apiKey);
      setCopiedSecret(false);
      setStatusMessage(json.message || 'API key rotated.');
      if (json.keys) {
        setData((prev) => (prev ? { ...prev, keys: json.keys! } : prev));
      } else {
        await loadKeysState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rotation failed.');
    } finally {
      setMutatingId(null);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!adminToken) return;
    setMutatingId(keyId);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch(`/api/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });
      const json = await safeReadJson<{
        keys?: MaskedSiteApiKey[];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(json.error || 'Failed to revoke key.');
      }
      setStatusMessage(json.message || 'API key revoked.');
      if (json.keys) {
        setData((prev) => (prev ? { ...prev, keys: json.keys! } : prev));
      } else {
        await loadKeysState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revocation failed.');
    } finally {
      setMutatingId(null);
    }
  };

  const handleCopy = async (text: string, which: 'secret' | 'curl') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'secret') {
        setCopiedSecret(true);
        window.setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedCurl(true);
        window.setTimeout(() => setCopiedCurl(false), 2000);
      }
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRunApiTest = async (e: FormEvent) => {
    e.preventDefault();
    setTestingEndpoint(true);
    setTestResult(null);
    try {
      const res = await apiFetch(selectedTestPath, {
        headers: {
          'x-api-key': testApiKey.trim()
        }
      });
      const limit = res.headers.get('X-RateLimit-Limit');
      const remaining = res.headers.get('X-RateLimit-Remaining');
      const rateLimitText = limit ? `${remaining ?? '?'}/${limit} remaining in 60s window` : null;
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Keep plain text
      }
      setTestResult({
        status: res.status,
        rateLimit: rateLimitText,
        body: formatted
      });
      await loadKeysState();
    } catch (err) {
      setTestResult({
        status: 0,
        rateLimit: null,
        body: err instanceof Error ? err.message : 'Request failed.'
      });
    } finally {
      setTestingEndpoint(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://newshub24plus.com';
  const curlExample = `curl -sS -H "x-api-key: ${revealedKey?.rawKey || testApiKey.trim() || 'nh24_live_YOUR_API_KEY'}" "${origin}${selectedTestPath}"`;

  const isAuthenticated = Boolean(data?.adminAuth.authenticated && adminToken);
  const needsClaim = Boolean(data && !data.adminAuth.envConfigured && !data.adminAuth.passcodeClaimed);

  return (
    <section
      id="developer-api"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-16 space-y-8">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-6">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-2">
              <KeyRound className="w-4 h-4" />
              <span>Site API &amp; Headless Developer Gateway</span>
            </div>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE]">
              News Hub 24+ Site API Keys
            </h2>
            <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] mt-2 leading-relaxed">
              Generate scoped cryptographic <span className="font-mono text-xs">nh24_live_...</span> API keys for mobile apps, partner syndication feeds, and headless newsroom pipelines. Keys are stored solely as SHA-256 hashes, verified in constant time, and enforced with sliding-window rate limits.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md text-[#141413] dark:text-[#F5F3EE]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
              <span>SHA-256 Hashed · Timing-Safe</span>
            </span>
            {isAuthenticated && (
              <button
                type="button"
                onClick={handleLockWorkspace}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Key Manager</span>
              </button>
            )}
          </div>
        </div>

        {/* Alerts */}
        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] px-4 py-3 rounded-md"
          >
            {error}
          </p>
        )}
        {statusMessage && (
          <p className="text-xs font-medium text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] px-4 py-3 rounded-md">
            {statusMessage}
          </p>
        )}

        {/* Admin Auth Gate or Key Manager */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-6">
            {!isAuthenticated ? (
              <form
                onSubmit={handleAuthSubmit}
                noValidate
                className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4"
              >
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-md bg-[#F5F2EB] dark:bg-[#242320] text-[#991B1B] dark:text-[#F87171]">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                      {needsClaim
                        ? 'Claim Site API Admin Passcode'
                        : 'Unlock Site API Key Manager'}
                    </h3>
                    <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1 leading-relaxed">
                      {needsClaim
                        ? 'Set an 8+ character admin passcode (scrypt-hashed on the server) to authorize issuing, rotating, and revoking live site API keys.'
                        : data?.adminAuth.envConfigured
                          ? 'Enter the NEWSHUB_DEVELOPER_ADMIN_KEY secret configured on your server to manage API keys.'
                          : 'Enter your Site API Admin passcode to generate, rotate, or revoke keys. Session tokens stay strictly in memory.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="password"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder={needsClaim ? 'Choose 8+ character passcode' : 'Enter admin passcode'}
                    minLength={needsClaim ? 8 : 1}
                    required
                    className="flex-1 px-3.5 py-2.5 text-sm bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#991B1B]"
                  />
                  <button
                    type="submit"
                    disabled={authSubmitting || loading}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>
                      {authSubmitting
                        ? 'Verifying…'
                        : needsClaim
                          ? 'Claim & Unlock'
                          : 'Unlock Manager'}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* One-time revealed raw key banner */}
                {revealedKey && (
                  <div className="p-5 bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#86EFAC] dark:border-[#166534] rounded-md space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#14532D] dark:text-[#4ADE80]">
                        Copy Your Raw API Key Now — Shown Once ({revealedKey.label})
                      </span>
                      <button
                        type="button"
                        onClick={() => setRevealedKey(null)}
                        className="text-xs underline text-[#14532D] dark:text-[#86EFAC]"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <code className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-[#0D0D0C] border border-[#BBF7D0] dark:border-[#166534] rounded-md text-[#141413] dark:text-[#F5F3EE] break-all select-all">
                        {revealedKey.rawKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopy(revealedKey.rawKey, 'secret')}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md shrink-0"
                      >
                        {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedSecret ? 'Copied' : 'Copy Secret'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Generate API Key Form */}
                <form
                  onSubmit={handleCreateKey}
                  noValidate
                  className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-5"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#F0EDE6] dark:border-[#2C2A26] pb-3">
                    <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Issue New Site API Key
                    </h3>
                    <span className="text-xs font-mono text-[#57534E] dark:text-[#A8A29E]">
                      Prefix: nh24_live_
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="sm:col-span-2 block space-y-1.5">
                      <span className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        Integration Label
                      </span>
                      <input
                        type="text"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        placeholder="e.g. Android App, Newsletter Sync, Syndication"
                        minLength={2}
                        maxLength={80}
                        required
                        className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        Rate Limit (req / min)
                      </span>
                      <input
                        type="number"
                        min={10}
                        max={2000}
                        value={newRpm}
                        onChange={(e) => setNewRpm(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                      Permission Scopes
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(data?.scopes ?? []).map((scope) => {
                        const checked = selectedScopes.includes(scope.id);
                        return (
                          <label
                            key={scope.id}
                            className={`flex items-start gap-2.5 p-3 border rounded-md cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#FBF9F5] dark:bg-[#242320] border-[#991B1B] dark:border-[#F87171]'
                                : 'bg-white dark:bg-[#171715] border-[#E5E2DC] dark:border-[#2C2A26]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleScope(scope.id)}
                              className="mt-0.5 accent-[#991B1B]"
                            />
                            <span className="text-xs leading-snug">
                              <strong className="block text-[#141413] dark:text-[#F5F3EE] font-mono">
                                {scope.id}
                              </strong>
                              <span className="text-[#57534E] dark:text-[#A8A29E]">
                                {scope.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={creatingKey}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{creatingKey ? 'Generating Cryptographic Key…' : 'Generate API Key'}</span>
                  </button>
                </form>
              </>
            )}

            {/* Issued Keys Table (read-only masked summary visible, actions unlocked when admin) */}
            <div className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Issued Site API Keys ({data?.keys.length ?? 0})
                </h3>
                <button
                  type="button"
                  onClick={() => void loadKeysState()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              {loading && !data ? (
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">Loading key inventory…</p>
              ) : (data?.keys.length ?? 0) === 0 ? (
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] py-3">
                  No API keys issued yet. Unlock the manager above to generate your first live site key.
                </p>
              ) : (
                <div className="space-y-3">
                  {data?.keys.map((keyItem) => (
                    <div
                      key={keyItem.id}
                      className="p-4 bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            {keyItem.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-mono rounded-sm ${
                              keyItem.status === 'active'
                                ? 'bg-[#F0FDF4] text-[#14532D] dark:bg-[#0E2416] dark:text-[#4ADE80]'
                                : 'bg-[#FEF2F2] text-[#991B1B] dark:bg-[#2A1515] dark:text-[#FCA5A5]'
                            }`}
                          >
                            {keyItem.status}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-[#57534E] dark:text-[#A8A29E]">
                          {keyItem.maskedKey} · {keyItem.rateLimitPerMinute} req/min ·{' '}
                          {keyItem.requestCount} calls
                        </p>
                        <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                          Scopes: <span className="font-mono">{keyItem.scopes.join(', ')}</span>
                          {keyItem.lastUsedAt
                            ? ` · Last used ${new Date(keyItem.lastUsedAt).toLocaleString()}`
                            : ' · Never used yet'}
                        </p>
                      </div>

                      {isAuthenticated && keyItem.status === 'active' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={mutatingId === keyItem.id}
                            onClick={() => void handleRotateKey(keyItem.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Rotate</span>
                          </button>
                          <button
                            type="button"
                            disabled={mutatingId === keyItem.id}
                            onClick={() => void handleRevokeKey(keyItem.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] bg-white dark:bg-[#171715] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md hover:bg-[#FEF2F2] dark:hover:bg-[#2A1515] disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live /api/v1/* Tester & Endpoints */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleRunApiTest}
              noValidate
              className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#991B1B] dark:text-[#F87171]">
                <Terminal className="w-4 h-4" />
                <span>Live Site API Verification Console</span>
              </div>
              <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Test Authenticated /api/v1/* Endpoints
              </h3>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Endpoint
                </span>
                <select
                  value={selectedTestPath}
                  onChange={(e) => setSelectedTestPath(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                >
                  {TEST_ENDPOINTS.map((ep) => (
                    <option key={ep.id} value={ep.path}>
                      {ep.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  x-api-key Header Value
                </span>
                <input
                  type="text"
                  value={testApiKey}
                  onChange={(e) => setTestApiKey(e.target.value)}
                  placeholder="Paste nh24_live_... key"
                  required
                  className="w-full px-3 py-2 text-xs font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </label>

              <button
                type="submit"
                disabled={testingEndpoint || !testApiKey.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:opacity-90 disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{testingEndpoint ? 'Sending Request…' : 'Send Authenticated Request'}</span>
              </button>

              {testResult && (
                <div className="space-y-2 pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span
                      className={
                        testResult.status >= 200 && testResult.status < 300
                          ? 'text-[#14532D] dark:text-[#4ADE80] font-semibold'
                          : 'text-[#991B1B] dark:text-[#FCA5A5] font-semibold'
                      }
                    >
                      HTTP {testResult.status}
                    </span>
                    {testResult.rateLimit && (
                      <span className="text-[#57534E] dark:text-[#A8A29E]">{testResult.rateLimit}</span>
                    )}
                  </div>
                  <pre className="p-3 max-h-56 overflow-auto text-[11px] font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md text-[#141413] dark:text-[#F5F3EE]">
                    {testResult.body}
                  </pre>
                </div>
              )}
            </form>

            {/* Quick cURL & Scope Reference */}
            <div className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  cURL Integration Example
                </h4>
                <button
                  type="button"
                  onClick={() => void handleCopy(curlExample, 'curl')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#991B1B] dark:text-[#F87171]"
                >
                  {copiedCurl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCurl ? 'Copied' : 'Copy cURL'}</span>
                </button>
              </div>
              <pre className="p-3 overflow-x-auto text-[11px] font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md text-[#141413] dark:text-[#F5F3EE]">
                {curlExample}
              </pre>
              <div className="pt-2 space-y-1.5 text-xs text-[#57534E] dark:text-[#A8A29E]">
                {(data?.endpoints ?? []).map((ep) => (
                  <div key={`${ep.method}-${ep.path}`} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#141413] dark:text-[#F5F3EE]">
                      {ep.method} {ep.path}
                    </span>
                    <span className="font-mono text-[11px]">{ep.scope}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
