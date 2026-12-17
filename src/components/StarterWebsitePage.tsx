import { Check, Copy, Download, RefreshCw, Search, Send, Trash2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export interface StarterApiItem {
  id: number | string;
  name: string;
  plan: string;
}

export interface StarterUserRecord {
  id: number;
  name: string;
  email: string;
}

interface StarterItemsEnvelope {
  status?: string;
  count?: number;
  items?: StarterApiItem[];
}

interface StarterStatusResponse {
  status: string;
  message: string;
  version?: string;
  time?: string;
}

interface StarterHealthResponse {
  status: string;
  uptimeSeconds: number;
}

interface StarterWebsitePageProps {
  onBackToStories: () => void;
}

export function StarterWebsitePage({ onBackToStories }: StarterWebsitePageProps) {
  const [itemsPayload, setItemsPayload] = useState<StarterItemsEnvelope | null>(null);
  const [statusData, setStatusData] = useState<StarterStatusResponse | null>(null);
  const [healthData, setHealthData] = useState<StarterHealthResponse | null>(null);
  const [serverTimingHeader, setServerTimingHeader] = useState<string>('—');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [kitFeedback, setKitFeedback] = useState<string | null>(null);

  const [echoMessage, setEchoMessage] = useState<string>('Hello from AI Studio Express Starter');
  const [echoResponse, setEchoResponse] = useState<string>('');
  const [echoSending, setEchoSending] = useState<boolean>(false);

  const [users, setUsers] = useState<StarterUserRecord[]>([]);
  const [userNameInput, setUserNameInput] = useState<string>('');
  const [userEmailInput, setUserEmailInput] = useState<string>('');
  const [userSubmitting, setUserSubmitting] = useState<boolean>(false);
  const [deletingUserId, setDeletingUserId] = useState<number | null>(null);
  const [userFeedback, setUserFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const items = useMemo<StarterApiItem[]>(() => {
    if (!itemsPayload) return [];
    if (Array.isArray(itemsPayload)) return itemsPayload as StarterApiItem[];
    return Array.isArray(itemsPayload.items) ? itemsPayload.items : [];
  }, [itemsPayload]);

  const loadStarterData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, healthRes, itemsRes, usersRes] = await Promise.all([
        apiFetch('/api/starter/status', { cache: 'no-store' }),
        apiFetch('/api/starter/health', { cache: 'no-store' }),
        apiFetch('/api/items', { cache: 'no-store' }),
        apiFetch('/api/users', { cache: 'no-store' })
      ]);

      const timing = itemsRes.headers.get('server-timing') || itemsRes.headers.get('x-nh24-response-time-ms');
      if (timing) {
        setServerTimingHeader(timing);
      }

      const [statusJson, healthJson, itemsJson, usersJson] = await Promise.all([
        safeReadJson<StarterStatusResponse>(statusRes),
        safeReadJson<StarterHealthResponse>(healthRes),
        safeReadJson<StarterItemsEnvelope | StarterApiItem[]>(itemsRes),
        safeReadJson<StarterUserRecord[]>(usersRes)
      ]);

      setStatusData(statusJson);
      setHealthData(healthJson);
      if (Array.isArray(itemsJson)) {
        setItemsPayload({ status: 'ok', count: itemsJson.length, items: itemsJson });
      } else {
        setItemsPayload(itemsJson);
      }
      setUsers(Array.isArray(usersJson) ? usersJson : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch /api/items from server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStarterData();
  }, [loadStarterData]);

  const plans = useMemo(() => {
    const distinct = Array.from(new Set(items.map((item) => item.plan).filter(Boolean)));
    return ['All', ...distinct];
  }, [items]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedPlan !== 'All' && item.plan !== selectedPlan) return false;
      if (!needle) return true;
      return `${item.id} ${item.name} ${item.plan}`.toLowerCase().includes(needle);
    });
  }, [items, selectedPlan, searchQuery]);

  const handleSendEcho = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setEchoSending(true);
      try {
        const res = await apiFetch('/api/echo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: echoMessage.trim() || 'ping',
            sentAt: new Date().toISOString()
          })
        });
        const timing = res.headers.get('server-timing');
        if (timing) {
          setServerTimingHeader(timing);
        }
        const data = await safeReadJson<Record<string, unknown>>(res);
        setEchoResponse(JSON.stringify(data, null, 2));
      } catch (err: unknown) {
        setEchoResponse(
          JSON.stringify(
            { status: 'error', message: err instanceof Error ? err.message : 'Echo request failed.' },
            null,
            2
          )
        );
      } finally {
        setEchoSending(false);
      }
    },
    [echoMessage]
  );

  const handleAddUser = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const name = userNameInput.trim();
      const email = userEmailInput.trim();
      if (!name || !email) {
        setUserFeedback({ type: 'error', text: 'Name and email are required.' });
        return;
      }
      setUserSubmitting(true);
      setUserFeedback(null);
      try {
        const res = await apiFetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email })
        });
        const data = await safeReadJson<StarterUserRecord & { error?: string }>(res);
        if (!res.ok) {
          setUserFeedback({ type: 'error', text: data.error || 'Unable to add user.' });
          return;
        }
        setUsers((prev) => [...prev, data]);
        setUserNameInput('');
        setUserEmailInput('');
        setUserFeedback({ type: 'success', text: `Added user #${data.id} (${data.name}).` });
      } catch (err: unknown) {
        setUserFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to add user.'
        });
      } finally {
        setUserSubmitting(false);
      }
    },
    [userNameInput, userEmailInput]
  );

  const handleDeleteUser = useCallback(async (userId: number) => {
    setDeletingUserId(userId);
    setUserFeedback(null);
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(String(userId))}`, {
        method: 'DELETE'
      });
      const data = await safeReadJson<{ message?: string; error?: string }>(res);
      if (!res.ok) {
        setUserFeedback({ type: 'error', text: data.error || 'Unable to delete user.' });
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setUserFeedback({ type: 'success', text: data.message || 'User deleted successfully.' });
    } catch (err: unknown) {
      setUserFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete user.'
      });
    } finally {
      setDeletingUserId(null);
    }
  }, []);

  const handleStarterKitAction = useCallback(
    async (fileName: 'server.js' | 'package.json' | 'public/index.html', mode: 'copy' | 'download') => {
      setKitFeedback(null);
      try {
        const res = await apiFetch('/api/starter/kit', { cache: 'no-store' });
        const payload = await safeReadJson<{
          ok?: boolean;
          files?: Record<string, string>;
          error?: string;
        }>(res);
        const content = payload.files?.[fileName];
        if (!res.ok || !payload.ok || typeof content !== 'string') {
          setKitFeedback(payload.error || `Unable to load ${fileName}.`);
          return;
        }
        if (mode === 'copy') {
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            await navigator.clipboard.writeText(content);
            setCopiedFile(fileName);
            setKitFeedback(`Copied starter-website/${fileName} to clipboard.`);
            window.setTimeout(() => setCopiedFile(null), 1800);
          } else {
            setKitFeedback('Clipboard access is unavailable in this browser.');
          }
          return;
        }

        const downloadName = fileName.includes('/') ? fileName.split('/').pop() || 'file.txt' : fileName;
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = downloadName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        setKitFeedback(`Downloaded ${downloadName} from starter-website/.`);
      } catch (err: unknown) {
        setKitFeedback(err instanceof Error ? err.message : `Failed to access ${fileName}.`);
      }
    },
    []
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-10 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E2DC] dark:border-[#2C2A26] pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono text-[#57534E] dark:text-[#A8A29E]">
            ai-studio-express-starter · compression · trust proxy · Server-Timing
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#141413] dark:text-[#F5F3EE] tracking-tight text-balance">
            Full-Stack Express Starter Website
          </h1>
          <p className="text-sm text-[#57534E] dark:text-[#A8A29E]">
            Live integration reading <span className="font-mono">/api/items</span> (<span className="font-mono">{'{ status, count, items }'}</span>), <span className="font-mono">/health</span>, <span className="font-mono">POST /api/echo</span>, and exporting the standalone CommonJS package (<span className="font-mono">starter-website/</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToStories}
            className="px-3.5 py-2 text-xs font-medium border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] hover:border-[#141413] dark:hover:border-[#F5F3EE] whitespace-nowrap shrink-0"
          >
            Back to News Hub
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStarterData()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#991B1B] rounded-md hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing…' : 'Refresh Live API'}</span>
          </button>
        </div>
      </div>

      <section
        aria-label="Live server summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="p-4 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Root Status (GET /)</p>
          <p className="text-sm font-mono font-semibold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
            {statusData
              ? `${statusData.status} · ${statusData.message}${statusData.version ? ` (${statusData.version})` : ''}`
              : loading
                ? 'Loading…'
                : 'Unavailable'}
          </p>
        </div>

        <div className="p-4 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Health Check (GET /health)</p>
          <p className="text-sm font-mono font-semibold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
            {healthData ? `${healthData.status} · ${healthData.uptimeSeconds}s` : loading ? 'Loading…' : 'Unavailable'}
          </p>
        </div>

        <div className="p-4 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Items Count (GET /api/items)</p>
          <p className="text-sm font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
            {itemsPayload?.count ?? items.length} plans
          </p>
        </div>

        <div className="p-4 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Server-Timing Header</p>
          <p className="text-sm font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums truncate">
            {serverTimingHeader}
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter items by plan"
            className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
          >
            {plans.map((plan) => {
              const active = selectedPlan === plan;
              return (
                <button
                  key={plan}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedPlan(plan)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-[#262522] text-[#141413] dark:text-[#F5F3EE] shadow-xs'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                  }`}
                >
                  {plan === 'All' ? 'All Plans' : plan}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#78716C] dark:text-[#A8A29E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items or plans…"
              aria-label="Search items or plans"
              className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
          {error ? (
            <div role="alert" className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#991B1B] dark:text-[#FCA5A5]">{error}</p>
              <button
                type="button"
                onClick={() => void loadStarterData()}
                className="px-4 py-2 text-xs font-semibold bg-[#141413] text-white rounded-md"
              >
                Retry /api/items
              </button>
            </div>
          ) : loading && items.length === 0 ? (
            <div className="p-6 space-y-3" aria-busy="true">
              {[0, 1, 2].map((rowIdx) => (
                <div
                  key={rowIdx}
                  className="h-10 rounded bg-[#F5F2EB] dark:bg-[#23221F] animate-pulse"
                />
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-medium text-[#141413] dark:text-[#F5F3EE]">
                No starter items match your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan('All');
                  setSearchQuery('');
                }}
                className="px-3.5 py-1.5 text-xs font-medium border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] text-xs font-semibold text-[#57534E] dark:text-[#A8A29E]">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Tier Name</th>
                    <th className="py-3 px-4">Plan Key</th>
                    <th className="py-3 px-4 text-right">Endpoint</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {filteredItems.map((item) => (
                    <tr
                      key={String(item.id)}
                      className="hover:bg-[#FBF9F5] dark:hover:bg-[#1D1C19] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                        #{item.id}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#141413] dark:text-[#F5F3EE]">
                        {item.name}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#14532D] dark:text-[#4ADE80]">
                        {item.plan}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right text-[#57534E] dark:text-[#A8A29E]">
                        GET /api/items
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4">
        <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
                Users JSON API (<span className="font-mono">/api/users</span>)
              </h2>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1">
                CORS-enabled <span className="font-mono">GET /api/users</span>, <span className="font-mono">GET /api/users/:id</span>, <span className="font-mono">POST /api/users</span>, and <span className="font-mono">DELETE /api/users/:id</span> endpoints integrated from your uploaded server file.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              {users.length} users
            </span>
          </div>

          <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={userNameInput}
              onChange={(e) => setUserNameInput(e.target.value)}
              placeholder="Name (e.g. Alex)"
              aria-label="User name"
              className="px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
            />
            <input
              type="email"
              value={userEmailInput}
              onChange={(e) => setUserEmailInput(e.target.value)}
              placeholder="Email (e.g. alex@example.com)"
              aria-label="User email"
              className="px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
            />
            <button
              type="submit"
              disabled={userSubmitting}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#991B1B] rounded-md hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{userSubmitting ? 'Adding…' : 'Add User (POST)'}</span>
            </button>
          </form>

          {userFeedback && (
            <p
              role="status"
              className={`text-xs font-mono ${
                userFeedback.type === 'success'
                  ? 'text-[#14532D] dark:text-[#4ADE80]'
                  : 'text-[#991B1B] dark:text-[#FCA5A5]'
              }`}
            >
              {userFeedback.text}
            </p>
          )}

          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
            {users.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                No users currently in memory. Add a user above to test POST /api/users.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] font-semibold text-[#57534E] dark:text-[#A8A29E]">
                      <th className="py-2.5 px-3">ID</th>
                      <th className="py-2.5 px-3">Name</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                          {u.id}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-[#141413] dark:text-[#F5F3EE]">
                          {u.name}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#141413] dark:text-[#F5F3EE]">
                          {u.email}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={deletingUserId === u.id}
                            onClick={() => void handleDeleteUser(u.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#991B1B] dark:text-[#FCA5A5] border border-[#FECACA] dark:border-[#7F1D1D] rounded hover:bg-[#FEF2F2] dark:hover:bg-[#2A1515] disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{deletingUserId === u.id ? 'Deleting…' : 'Delete'}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
              JSON Echo Tester (<span className="font-mono">POST /api/echo</span>)
            </h2>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1">
              Sends a JSON payload to <span className="font-mono">POST /api/echo</span> and inspects the echoed <span className="font-mono">200 OK</span> response.
            </p>
          </div>
          <form onSubmit={handleSendEcho} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={echoMessage}
              onChange={(e) => setEchoMessage(e.target.value)}
              placeholder="Enter message to echo..."
              aria-label="Message payload for POST /api/echo"
              className="flex-1 px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
            />
            <button
              type="submit"
              disabled={echoSending}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{echoSending ? 'Sending…' : 'Test POST /api/echo'}</span>
            </button>
          </form>
          {echoResponse && (
            <pre className="p-3 text-[11px] font-mono leading-relaxed bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded overflow-auto max-h-48 text-[#141413] dark:text-[#F5F3EE]">
              {echoResponse}
            </pre>
          )}
        </div>

        <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
              Verified Starter Package (<span className="font-mono">starter-website/</span>)
            </h2>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1">
              Includes pre-flush <span className="font-mono">Server-Timing</span> header fix, malformed JSON handler, CommonJS <span className="font-mono">package.json</span> (<span className="font-mono">start</span> &amp; <span className="font-mono">dev</span>), and <span className="font-mono">/api/echo</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['server.js', 'package.json', 'public/index.html'] as const).map((kitFile) => (
              <div
                key={kitFile}
                className="inline-flex items-center border border-[#D6D1C7] dark:border-[#3A3732] rounded-md overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => void handleStarterKitAction(kitFile, 'download')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono text-[#141413] dark:text-[#F5F3EE] hover:bg-[#F5F2EB] dark:hover:bg-[#23221F] whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{kitFile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleStarterKitAction(kitFile, 'copy')}
                  aria-label={`Copy ${kitFile}`}
                  className="inline-flex items-center px-2 py-1.5 text-xs text-[#57534E] dark:text-[#A8A29E] border-l border-[#E5E2DC] dark:border-[#2C2A26] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                >
                  {copiedFile === kitFile ? (
                    <Check className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
          {kitFeedback && (
            <p className="text-xs font-mono text-[#14532D] dark:text-[#4ADE80]">{kitFeedback}</p>
          )}
          <pre className="p-3 text-[11px] font-mono leading-relaxed bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded overflow-auto max-h-48 text-[#141413] dark:text-[#F5F3EE]">
            {JSON.stringify(itemsPayload ?? {}, null, 2)}
          </pre>
        </div>
      </section>
    </div>
  );
}
