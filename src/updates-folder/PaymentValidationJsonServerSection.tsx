import {
  AlertTriangle,
  Braces,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, safeReadJson } from '../lib/safeJson';

interface RailSchemaDescriptor {
  rail: string;
  label: string;
  requiredFields: string[];
  accountPattern: string;
  examplePayload: Record<string, unknown>;
  supportedCurrencies: string[];
}

interface ValidationCheckResult {
  code: string;
  label: string;
  passed: boolean;
  severity: 'info' | 'warning' | 'error';
  detail: string;
}

interface ValidationResponsePayload {
  ok: boolean;
  httpStatus: number;
  server: string;
  accountMode: 'live_production';
  validationId: string;
  valid: boolean;
  rail: string;
  currency: string;
  country: string;
  normalized: {
    accountHolderName: string;
    accountMasked: string;
    bankOrNetworkCode: string | null;
    payoutType: string;
    cardBrand?: string | null;
  };
  riskScore: number;
  checksPassed: number;
  checksTotal: number;
  checks: ValidationCheckResult[];
  liveGatewayResolution: {
    attempted: boolean;
    provider: string | null;
    verifiedExternally: boolean;
    resolvedAccountName: string | null;
    detail: string | null;
  };
  errors: string[];
  warnings: string[];
  timestamp: string;
}

interface BatchValidationResponsePayload {
  ok: boolean;
  httpStatus: number;
  server: string;
  accountMode: 'live_production';
  totalCount: number;
  validCount: number;
  invalidCount: number;
  results: ValidationResponsePayload[];
  timestamp: string;
}

interface ValidationLogItem {
  validationId: string;
  valid: boolean;
  rail: string;
  currency: string;
  accountHolderName?: string;
  accountMasked: string;
  bankOrNetworkCode: string | null;
  checksPassed: number;
  checksTotal: number;
  riskScore: number;
  liveResolved: boolean;
  resolvedAccountName?: string | null;
  errors: string[];
  timestamp: string;
}

interface SavedMethodMeta {
  id: string;
  rail: string;
  railLabel: string;
  accountHolderName: string;
  destinationLabel: string;
  maskedAccount: string;
  routingOrCode: string;
  currency: string;
  country: string;
  isDefault: boolean;
  payoutType: string | null;
  addedAt: string;
}

interface JsonServerBootstrapPayload {
  ok: boolean;
  httpStatus: number;
  server: string;
  accountMode: 'live_production';
  endpoints: Array<{ method: string; path: string; description: string }>;
  schemas: Record<string, RailSchemaDescriptor>;
  statsAndLogs: {
    schemaVersion: string;
    accountMode: 'live_production';
    totalValidations: number;
    totalPassed: number;
    totalFailed: number;
    logs: ValidationLogItem[];
    updatedAt: string;
  };
  verifiedPaystackValidation?: ValidationResponsePayload;
  savedMethods: SavedMethodMeta[];
  timestamp: string;
}

interface PaymentValidationJsonServerSectionProps {
  externalRefreshKey?: number;
}

export function PaymentValidationJsonServerSection({
  externalRefreshKey = 0
}: PaymentValidationJsonServerSectionProps) {
  const [serverData, setServerData] = useState<JsonServerBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [inputMode, setInputMode] = useState<'form' | 'json'>('form');
  const [selectedRail, setSelectedRail] = useState<string>('paystack_merchant');
  const [selectedSavedMethodId, setSelectedSavedMethodId] = useState<string>('');
  const [accountHolderName, setAccountHolderName] = useState('Amewornu Derrick');
  const [accountNumberOrHandle, setAccountNumberOrHandle] = useState('0557711975');
  const [routingOrCode, setRoutingOrCode] = useState('MTN');
  const [currency, setCurrency] = useState('GHS');
  const [country, setCountry] = useState('Ghana');
  const [cardExpiry, setCardExpiry] = useState('12/28');
  const [liveLookup, setLiveLookup] = useState(true);

  const [rawJsonText, setRawJsonText] = useState<string>(
    JSON.stringify(
      {
        rail: 'paystack_merchant',
        accountHolderName: 'Amewornu Derrick',
        accountNumberOrHandle: '0557711975',
        routingOrCode: 'MTN',
        currency: 'GHS',
        country: 'Ghana'
      },
      null,
      2
    )
  );

  const [submitting, setSubmitting] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [lastSingleResult, setLastSingleResult] = useState<ValidationResponsePayload | null>(null);
  const [lastBatchResult, setLastBatchResult] = useState<BatchValidationResponsePayload | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'valid' | 'invalid'>('all');

  const loadJsonServerOverview = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await apiFetch('/api/payment-methods/json-server');
      const data = await safeReadJson<JsonServerBootstrapPayload>(res);
      setServerData(data);
      setLastSingleResult((prev) => prev ?? data.verifiedPaystackValidation ?? null);
    } catch (err: unknown) {
      setFetchError(
        err instanceof Error ? err.message : 'Unable to load payment validation JSON server.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJsonServerOverview();
  }, [loadJsonServerOverview, externalRefreshKey]);

  const handleInspectValidationRecord = async (validationId: string) => {
    setActionError(null);
    try {
      const res = await apiFetch(`/api/payment-methods/validations/${encodeURIComponent(validationId)}`);
      const data = await safeReadJson<ValidationResponsePayload>(res);
      if (!res.ok || !data.validationId) {
        setActionError(`Full JSON payload for ${validationId} is not cached on disk.`);
        return;
      }
      setLastSingleResult(data);
      setLastBatchResult(null);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : `Unable to fetch validation record ${validationId}.`
      );
    }
  };

  const schemasList = useMemo(() => {
    if (!serverData?.schemas) return [];
    return Object.values(serverData.schemas);
  }, [serverData]);

  const applyRailExample = (railKey: string) => {
    setSelectedSavedMethodId('');
    setSelectedRail(railKey);
    const schema = serverData?.schemas?.[railKey];
    if (!schema) return;
    const ex = schema.examplePayload;
    setAccountHolderName(String(ex.accountHolderName ?? 'News Hub 24+ Owner'));
    setAccountNumberOrHandle(String(ex.accountNumberOrHandle ?? ''));
    setRoutingOrCode(String(ex.routingOrCode ?? ''));
    setCurrency(String(ex.currency ?? schema.supportedCurrencies[0] ?? 'USD'));
    setCountry(String(ex.country ?? 'Global'));
    if (typeof ex.cardExpiry === 'string') {
      setCardExpiry(ex.cardExpiry);
    }
    setRawJsonText(JSON.stringify(ex, null, 2));
  };

  const handleCopyText = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleRunValidation = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setSubmitting(true);
    setActionError(null);
    try {
      let bodyPayload: Record<string, unknown>;
      if (selectedSavedMethodId) {
        bodyPayload = {
          methodId: selectedSavedMethodId,
          liveLookup
        };
      } else if (inputMode === 'json') {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawJsonText);
        } catch {
          setActionError('Raw JSON body contains invalid JSON syntax. Check commas and quotes.');
          setSubmitting(false);
          return;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setActionError('Raw JSON body must be a JSON object with a `rail` field.');
          setSubmitting(false);
          return;
        }
        bodyPayload = {
          ...(parsed as Record<string, unknown>),
          liveLookup
        };
      } else {
        bodyPayload = {
          rail: selectedRail,
          accountHolderName: accountHolderName.trim(),
          accountNumberOrHandle: accountNumberOrHandle.trim(),
          routingOrCode: routingOrCode.trim() || undefined,
          currency: currency.trim().toUpperCase(),
          country: country.trim(),
          ...(selectedRail === 'debit_card' ? { cardExpiry: cardExpiry.trim() } : {}),
          liveLookup
        };
        setRawJsonText(
          JSON.stringify(
            {
              rail: selectedRail,
              accountHolderName: accountHolderName.trim(),
              accountNumberOrHandle: accountNumberOrHandle.trim(),
              routingOrCode: routingOrCode.trim() || undefined,
              currency: currency.trim().toUpperCase(),
              country: country.trim(),
              ...(selectedRail === 'debit_card' ? { cardExpiry: cardExpiry.trim() } : {})
            },
            null,
            2
          )
        );
      }

      const res = await apiFetch('/api/payment-methods/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });
      const result = await safeReadJson<ValidationResponsePayload>(res);
      setLastSingleResult(result);
      setLastBatchResult(null);
      await loadJsonServerOverview();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to validate payment method JSON payload.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchValidateSaved = async () => {
    setBatchRunning(true);
    setActionError(null);
    try {
      const res = await apiFetch('/api/payment-methods/validate/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          validateSavedMethods: true,
          liveLookup
        })
      });
      const batch = await safeReadJson<BatchValidationResponsePayload>(res);
      setLastBatchResult(batch);
      setLastSingleResult(null);
      await loadJsonServerOverview();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Batch validation failed against saved payout methods.'
      );
    } finally {
      setBatchRunning(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const logs = serverData?.statsAndLogs?.logs ?? [];
    const q = logSearch.trim().toLowerCase();
    return logs.filter((item) => {
      if (logFilter === 'valid' && !item.valid) return false;
      if (logFilter === 'invalid' && item.valid) return false;
      if (!q) return true;
      return (
        item.validationId.toLowerCase().includes(q) ||
        item.rail.toLowerCase().includes(q) ||
        item.accountMasked.toLowerCase().includes(q) ||
        (item.bankOrNetworkCode || '').toLowerCase().includes(q)
      );
    });
  }, [serverData, logSearch, logFilter]);

  const totalValidations = serverData?.statsAndLogs?.totalValidations ?? 0;
  const totalPassed = serverData?.statsAndLogs?.totalPassed ?? 0;
  const passRate =
    totalValidations > 0 ? Math.round((totalPassed / totalValidations) * 100) : 100;

  const activeJsonPreview = useMemo(() => {
    if (lastBatchResult) return JSON.stringify(lastBatchResult, null, 2);
    if (lastSingleResult) return JSON.stringify(lastSingleResult, null, 2);
    return JSON.stringify(
      {
        server: serverData?.server ?? 'NewsHub24-Payment-Validation-JSON-Server/1.0',
        accountMode: 'live_production',
        railCount: schemasList.length || 10,
        savedMethodsCount: serverData?.savedMethods?.length ?? 0,
        note: 'Run single validation or batch-validate all saved owner payout methods to inspect live HTTP 200 JSON responses.'
      },
      null,
      2
    );
  }, [lastBatchResult, lastSingleResult, serverData, schemasList.length]);

  return (
    <section
      id="payment-json-server"
      className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#111110] py-10"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-5">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#991B1B] dark:text-[#F87171]">
              Live Payment JSON Server · Luhn · IBAN MOD-97 · US ABA · Ghana MoMo · Base58 Solana
            </p>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] mt-1">
              Payment Method Validation JSON Server
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1 max-w-3xl">
              Live REST JSON validation server enforcing structural checksums, carrier prefix verification, disposable domain blocking, and optional live gateway lookups across all 10 owner payout rails.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {serverData?.verifiedPaystackValidation && (
              <button
                type="button"
                onClick={() => {
                  setLastSingleResult(serverData.verifiedPaystackValidation ?? null);
                  setLastBatchResult(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono font-semibold text-[#14532D] dark:text-[#4ADE80] bg-white dark:bg-[#1C1B19] border border-[#BBF7D0] dark:border-[#166534] rounded-md hover:border-[#14532D] transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Inspect {serverData.verifiedPaystackValidation.validationId}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleBatchValidateSaved()}
              disabled={batchRunning || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#166534] dark:hover:bg-[#15803D] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {batchRunning ? 'Validating Saved Methods...' : 'Batch-Validate Saved Methods'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void loadJsonServerOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh JSON Server</span>
            </button>
          </div>
        </div>

        {fetchError && (
          <div className="p-3 border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1212] text-xs text-[#991B1B] dark:text-[#FCA5A5] rounded-md">
            {fetchError}
          </div>
        )}

        {/* 4-column summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] divide-y lg:divide-y-0 lg:divide-x divide-[#E5E2DC] dark:divide-[#2C2A26]">
          <div className="p-4">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
              Supported Payment Rails
            </div>
            <div className="text-2xl font-serif font-bold font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE] mt-1">
              {schemasList.length || 10}
            </div>
            <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
              {serverData?.savedMethods?.length ?? 0} saved live owner methods
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
              Total JSON Validations
            </div>
            <div className="text-2xl font-serif font-bold font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE] mt-1">
              {totalValidations}
            </div>
            <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5 font-mono tabular-nums">
              {totalPassed} passed · {serverData?.statsAndLogs?.totalFailed ?? 0} failed
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
              Validation Pass Rate
            </div>
            <div className="text-2xl font-serif font-bold font-mono tabular-nums text-[#14532D] dark:text-[#4ADE80] mt-1">
              {passRate}%
            </div>
            <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
              Masked audit persistence active
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
              Server Operating Mode
            </div>
            <div className="text-sm font-mono font-bold text-[#141413] dark:text-[#F5F3EE] mt-2">
              LIVE PRODUCTION
            </div>
            <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-1 font-mono">
              HTTP 200 · no-store JSON
            </div>
          </div>
        </div>

        {/* Interactive Console Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Request Builder + REST Endpoints */}
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleRunValidation}
              className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-3">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                  <h3 className="text-sm font-bold text-[#141413] dark:text-[#F5F3EE]">
                    JSON Validation Request Builder
                  </h3>
                </div>
                <div className="flex items-center border border-[#E5E2DC] dark:border-[#2C2A26] rounded-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setInputMode('form')}
                    className={`px-2.5 py-1 text-[11px] font-mono ${
                      inputMode === 'form'
                        ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413]'
                        : 'text-[#57534E] dark:text-[#A8A29E]'
                    }`}
                  >
                    Guided Form
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('json')}
                    className={`px-2.5 py-1 text-[11px] font-mono ${
                      inputMode === 'json'
                        ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413]'
                        : 'text-[#57534E] dark:text-[#A8A29E]'
                    }`}
                  >
                    Raw JSON
                  </button>
                </div>
              </div>

              {/* Saved Owner Method Selector */}
              {(serverData?.savedMethods?.length ?? 0) > 0 && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#57534E] dark:text-[#A8A29E] mb-1">
                    Inspect Saved Owner Payout Method (Optional)
                  </label>
                  <select
                    value={selectedSavedMethodId}
                    onChange={(e) => setSelectedSavedMethodId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="">-- Custom Payload / Schema Template --</option>
                    {serverData?.savedMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.railLabel} · {m.maskedAccount} ({m.currency}) {m.isDefault ? '[Default]' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!selectedSavedMethodId && (
                <>
                  {/* Rail Schema Selector */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-mono uppercase tracking-wider text-[#57534E] dark:text-[#A8A29E]">
                        Payment Rail Schema
                      </label>
                      <button
                        type="button"
                        onClick={() => applyRailExample(selectedRail)}
                        className="text-[11px] font-mono text-[#991B1B] dark:text-[#F87171] hover:underline"
                      >
                        Load Example JSON
                      </button>
                    </div>
                    <select
                      value={selectedRail}
                      onChange={(e) => applyRailExample(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    >
                      {schemasList.map((schema) => (
                        <option key={schema.rail} value={schema.rail}>
                          {schema.label} ({schema.rail})
                        </option>
                      ))}
                    </select>
                  </div>

                  {inputMode === 'form' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                          Account Holder Name
                        </label>
                        <input
                          type="text"
                          value={accountHolderName}
                          onChange={(e) => setAccountHolderName(e.target.value)}
                          required
                          className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                          Account Number / MoMo Phone / IBAN / Card / Pubkey / Email
                        </label>
                        <input
                          type="text"
                          value={accountNumberOrHandle}
                          onChange={(e) => setAccountNumberOrHandle(e.target.value)}
                          required
                          className="w-full px-3 py-2 text-xs font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                            Routing / Bank / Carrier Code
                          </label>
                          <input
                            type="text"
                            value={routingOrCode}
                            onChange={(e) => setRoutingOrCode(e.target.value)}
                            placeholder="MTN / GCB / SWIFT / ABA"
                            className="w-full px-3 py-2 text-xs font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                            Currency
                          </label>
                          <input
                            type="text"
                            value={currency}
                            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                            maxLength={6}
                            className="w-full px-3 py-2 text-xs font-mono uppercase bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                            Country
                          </label>
                          <input
                            type="text"
                            value={country}
                            onChange={(e) => setCountry(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                          />
                        </div>
                        {selectedRail === 'debit_card' && (
                          <div>
                            <label className="block text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] mb-1">
                              Card Expiry (MM/YY)
                            </label>
                            <input
                              type="text"
                              value={cardExpiry}
                              onChange={(e) => setCardExpiry(e.target.value)}
                              placeholder="12/28"
                              className="w-full px-3 py-2 text-xs font-mono bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] flex items-center gap-1">
                          <Braces className="w-3.5 h-3.5" />
                          <span>POST /api/payment-methods/validate Body</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              setRawJsonText(JSON.stringify(JSON.parse(rawJsonText), null, 2));
                            } catch {
                              // Keep editable text if malformed
                            }
                          }}
                          className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] hover:underline"
                        >
                          Prettify JSON
                        </button>
                      </div>
                      <textarea
                        rows={8}
                        value={rawJsonText}
                        onChange={(e) => setRawJsonText(e.target.value)}
                        spellCheck={false}
                        className="w-full px-3 py-2 text-xs font-mono bg-[#0D0D0C] text-[#E7E5E4] border border-[#3A3732] rounded-sm leading-relaxed"
                      />
                    </div>
                  )}
                </>
              )}

              <label className="flex items-start gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveLookup}
                  onChange={(e) => setLiveLookup(e.target.checked)}
                  className="mt-0.5 rounded-sm border-[#D6D1C7]"
                />
                <span className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Enable Live External Resolution (Paystack Bank Resolve, Solana Mainnet RPC, Email MX Lookup)
                </span>
              </label>

              {actionError && (
                <div className="p-2.5 border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1212] text-xs text-[#991B1B] dark:text-[#FCA5A5] rounded-sm">
                  {actionError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Running JSON Validation...'
                    : selectedSavedMethodId
                      ? 'Validate Selected Saved Method (POST)'
                      : 'Run JSON Validation (POST)'}
                </span>
              </button>
            </form>

            {/* Endpoint Reference */}
            <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#141413] dark:text-[#F5F3EE]">
                <Database className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                <span>Live JSON Server REST Endpoints</span>
              </div>
              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                {(serverData?.endpoints ?? []).map((ep) => (
                  <div key={ep.path} className="py-2 first:pt-1 last:pb-0 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-[#141413] dark:text-[#F5F3EE] break-all">
                        <span className="font-bold text-[#991B1B] dark:text-[#F87171] mr-1.5">
                          {ep.method}
                        </span>
                        {ep.path}
                      </div>
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                        {ep.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyText(ep.path, ep.path)}
                      className="shrink-0 p-1 text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                      title="Copy endpoint path"
                    >
                      {copiedKey === ep.path ? (
                        <Check className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Live JSON Response Inspector & Audit Log */}
          <div className="lg:col-span-7 space-y-5">
            {/* Verdict + Checks */}
            {lastSingleResult && (
              <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-3">
                  <div className="flex items-center gap-2.5">
                    {lastSingleResult.valid ? (
                      <CheckCircle2 className="w-5 h-5 text-[#14532D] dark:text-[#4ADE80]" />
                    ) : (
                      <XCircle className="w-5 h-5 text-[#991B1B] dark:text-[#F87171]" />
                    )}
                    <div>
                      <div className="text-sm font-bold text-[#141413] dark:text-[#F5F3EE]">
                        {lastSingleResult.valid ? 'VALID PAYMENT METHOD' : 'INVALID PAYMENT METHOD'}
                      </div>
                      <div className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E]">
                        {lastSingleResult.validationId} · {lastSingleResult.rail} ·{' '}
                        {lastSingleResult.normalized.accountMasked}
                        {lastSingleResult.normalized.cardBrand
                          ? ` (${lastSingleResult.normalized.cardBrand})`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs">
                    <div className="text-[#141413] dark:text-[#F5F3EE] font-bold">
                      Checks {lastSingleResult.checksPassed}/{lastSingleResult.checksTotal}
                    </div>
                    <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      Risk Score {lastSingleResult.riskScore}/100
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#111110] px-3 py-2.5">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
                      Normalized Account Holder &amp; Destination
                    </div>
                    <div className="font-semibold text-[#141413] dark:text-[#F5F3EE] mt-0.5">
                      {lastSingleResult.normalized.accountHolderName} ·{' '}
                      <span className="font-mono">{lastSingleResult.normalized.accountMasked}</span>
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                    <div>
                      {lastSingleResult.normalized.bankOrNetworkCode || 'STANDARD'} ·{' '}
                      {lastSingleResult.normalized.payoutType}
                    </div>
                    <div>
                      {lastSingleResult.currency} · {lastSingleResult.country}
                    </div>
                  </div>
                </div>

                {lastSingleResult.liveGatewayResolution?.attempted && (
                  <div
                    className={`border px-3 py-2.5 text-xs ${
                      lastSingleResult.liveGatewayResolution.verifiedExternally
                        ? 'border-[#BBF7D0] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#0D1E14]'
                        : 'border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#111110]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold uppercase text-[11px] text-[#141413] dark:text-[#F5F3EE]">
                        Live Gateway Resolution ({lastSingleResult.liveGatewayResolution.provider || 'gateway'})
                      </span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          lastSingleResult.liveGatewayResolution.verifiedExternally
                            ? 'text-[#14532D] dark:text-[#4ADE80]'
                            : 'text-[#57534E] dark:text-[#A8A29E]'
                        }`}
                      >
                        {lastSingleResult.liveGatewayResolution.verifiedExternally
                          ? 'VERIFIED EXTERNALLY'
                          : 'LOCAL SCHEMA CHECK'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      {lastSingleResult.liveGatewayResolution.resolvedAccountName && (
                        <span className="font-semibold text-[#141413] dark:text-[#F5F3EE] mr-2">
                          Resolved Legal Name: {lastSingleResult.liveGatewayResolution.resolvedAccountName} ·
                        </span>
                      )}
                      <span>{lastSingleResult.liveGatewayResolution.detail}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {lastSingleResult.checks.map((chk) => (
                    <div
                      key={chk.code}
                      className="flex items-start justify-between gap-3 p-2.5 border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#111110]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] flex items-center gap-1.5">
                          {chk.passed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80] shrink-0" />
                          ) : chk.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24] shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171] shrink-0" />
                          )}
                          <span>{chk.label}</span>
                        </div>
                        <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5 pl-5">
                          {chk.detail}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-mono uppercase shrink-0 ${
                          chk.passed
                            ? 'text-[#14532D] dark:text-[#4ADE80]'
                            : chk.severity === 'warning'
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#991B1B] dark:text-[#F87171]'
                        }`}
                      >
                        {chk.code}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {lastBatchResult && (
              <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-3">
                  <div>
                    <div className="text-sm font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Batch Validation Summary
                    </div>
                    <div className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                      {lastBatchResult.validCount}/{lastBatchResult.totalCount} valid ·{' '}
                      {lastBatchResult.invalidCount} invalid
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {lastBatchResult.results.map((item) => (
                    <div
                      key={item.validationId}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {item.rail}
                        </span>
                        <span className="mx-1.5 text-[#A8A29E]">·</span>
                        <span className="font-mono text-[#57534E] dark:text-[#A8A29E]">
                          {item.normalized.accountMasked}
                        </span>
                      </div>
                      <div className="font-mono tabular-nums shrink-0">
                        <span
                          className={
                            item.valid
                              ? 'text-[#14532D] dark:text-[#4ADE80] font-semibold'
                              : 'text-[#991B1B] dark:text-[#F87171] font-semibold'
                          }
                        >
                          {item.valid ? 'VALID' : 'INVALID'}
                        </span>
                        <span className="ml-2 text-[#57534E] dark:text-[#A8A29E]">
                          ({item.checksPassed}/{item.checksTotal})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Raw HTTP 200 JSON Inspector */}
            <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#0D0D0C] text-[#E7E5E4]">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#2C2A26] bg-[#161614]">
                <span className="text-[11px] font-mono text-[#A8A29E]">
                  Live JSON Server Response (HTTP 200 · application/json)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyText('response-json', activeJsonPreview)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#E7E5E4] hover:text-white"
                >
                  {copiedKey === 'response-json' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-4 text-[11px] font-mono overflow-x-auto max-h-80 leading-relaxed">
                {activeJsonPreview}
              </pre>
            </div>

            {/* Validation Audit Trail */}
            <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171614] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider font-mono text-[#141413] dark:text-[#F5F3EE]">
                  Recent Validation Audit Trail (PMV-*)
                </h4>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      placeholder="Filter ID, rail, account..."
                      className="pl-7 pr-2.5 py-1 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <select
                    value={logFilter}
                    onChange={(e) => setLogFilter(e.target.value as 'all' | 'valid' | 'invalid')}
                    className="px-2 py-1 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="all">All</option>
                    <option value="valid">Valid</option>
                    <option value="invalid">Invalid</option>
                  </select>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#78716C] dark:text-[#A8A29E]">
                  No validation records match the current filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] text-[10px] font-mono uppercase text-[#78716C] dark:text-[#A8A29E]">
                        <th className="py-2 pr-3">Validation ID</th>
                        <th className="py-2 pr-3">Rail / Code</th>
                        <th className="py-2 pr-3">Masked Account</th>
                        <th className="py-2 pr-3">Checks</th>
                        <th className="py-2 pr-3">Verdict</th>
                        <th className="py-2 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                      {filteredLogs.slice(0, 12).map((row) => (
                        <tr key={row.validationId}>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[#141413] dark:text-[#F5F3EE]">
                            <button
                              type="button"
                              onClick={() => void handleInspectValidationRecord(row.validationId)}
                              className="hover:underline text-left font-semibold text-[#991B1B] dark:text-[#F87171]"
                              title="Inspect full JSON validation record"
                            >
                              {row.validationId}
                            </button>
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                            {row.rail}
                            {row.bankOrNetworkCode ? ` (${row.bankOrNetworkCode})` : ''}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[#141413] dark:text-[#F5F3EE]">
                            {row.accountMasked}
                            {row.resolvedAccountName ? (
                              <span className="ml-1.5 text-[10px] font-sans text-[#14532D] dark:text-[#4ADE80]">
                                ({row.resolvedAccountName})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 pr-3 font-mono tabular-nums text-[11px]">
                            {row.checksPassed}/{row.checksTotal}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] font-semibold">
                            <span
                              className={
                                row.valid
                                  ? 'text-[#14532D] dark:text-[#4ADE80]'
                                  : 'text-[#991B1B] dark:text-[#F87171]'
                              }
                            >
                              {row.valid ? 'VALID' : 'INVALID'}
                            </span>
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                            {row.timestamp.slice(11, 19)} UTC
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
