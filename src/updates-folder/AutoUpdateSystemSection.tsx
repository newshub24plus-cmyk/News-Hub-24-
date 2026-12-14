import {
  CalendarClock,
  CheckCircle2,
  Cpu,
  Database,
  DownloadCloud,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  auth,
  isAgencyAdminUser,
  loadSystemAnnualUpdatesFromFirestore,
  syncSystemAnnualUpdateToFirestore,
  type SystemAnnualUpdateFirestore
} from '../lib/firebase';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export type AutoUpdateChannel = 'production_stable' | 'rapid_security' | 'hydrogen_preview';
export type AutoUpdateTriggerSource =
  | 'scheduled_annual_cron'
  | 'manual_ota_install'
  | 'rapid_security_response'
  | 'boot_year_rollover';

export interface SystemUpdateReleaseRecord {
  id: string;
  osVersion: string;
  buildNumber: string;
  releaseYear: number;
  codename: string;
  aiEngineModel: string;
  triggerSource: AutoUpdateTriggerSource;
  sha256Digest: string;
  swCacheVersion: string;
  tasksCompleted: string[];
  summaryNote: string;
  hydrogenAi4Notes?: string;
  installedAt: string;
}

export interface AutoUpdateStatusResponse {
  currentRelease: SystemUpdateReleaseRecord;
  copyrightYear: number;
  minorPatchCount: number;
  settings: {
    automaticUpdatesEnabled: boolean;
    autoDownloadAndStage: boolean;
    autoSecurityResponses: boolean;
    hydrogenAi4AutonomousAudit: boolean;
    releaseChannel: AutoUpdateChannel;
    annualRolloverMonth: number;
    annualRolloverDay: number;
    preferredWindowUtc: string;
  };
  otaPipeline: {
    phase:
      | 'up_to_date'
      | 'checking'
      | 'available'
      | 'downloading'
      | 'verifying'
      | 'staged_for_install'
      | 'installing'
      | 'completed';
    pendingTargetYear: number;
    pendingOsVersion: string;
    pendingBuildNumber: string;
    pendingCodename: string;
    progressPercent: number;
    sha256Digest: string;
    lastCheckedAt: string;
    nextScheduledAnnualAt: string;
    releaseNotes: string[];
    hydrogenAi4Brief: string | null;
    hydrogenAi4BriefGeneratedAt: string | null;
    hydrogenAi4Model: string;
    hydrogenAi4Status: 'ready' | 'key_not_configured' | 'error';
    hydrogenAi4Detail: string | null;
  };
  history: SystemUpdateReleaseRecord[];
  updatedAt: string;
  serverUtcNow: string;
  daysUntilNextAnnualRollover: number;
}

interface AutoUpdateSystemSectionProps {
  data: AutoUpdateStatusResponse | null;
  onUpdated: (next: AutoUpdateStatusResponse) => void;
  onSyncNotifications?: () => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

export function AutoUpdateSystemSection({
  data,
  onUpdated,
  onSyncNotifications
}: AutoUpdateSystemSectionProps) {
  const [checking, setChecking] = useState(false);
  const [installingMode, setInstallingMode] = useState<string | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [syncingFirestore, setSyncingFirestore] = useState(false);
  const [firestoreReleases, setFirestoreReleases] = useState<SystemAnnualUpdateFirestore[]>([]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    void loadSystemAnnualUpdatesFromFirestore()
      .then((rows) => {
        if (rows.length > 0) setFirestoreReleases(rows);
      })
      .catch(() => {
        // Non-fatal Firestore read when unauthenticated or offline
      });
  }, [data?.currentRelease.id]);

  const refreshServiceWorkerCache = () => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update())
        .catch(() => {});
    }
  };

  const handleToggleSetting = async (
    patch: Partial<AutoUpdateStatusResponse['settings']>
  ) => {
    setSavingSettings(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auto-update/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const payload = await safeReadJson<{
        autoUpdate?: AutoUpdateStatusResponse;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !payload.autoUpdate) {
        throw new Error(payload.error || 'Unable to update schedule settings.');
      }
      onUpdated(payload.autoUpdate);
      setNotice({ type: 'success', text: payload.message || 'Auto-update schedule saved.' });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save auto-update settings.'
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCheckForUpdates = async () => {
    setChecking(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auto-update/check', { method: 'POST' });
      const payload = await safeReadJson<{
        autoUpdate?: AutoUpdateStatusResponse;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !payload.autoUpdate) {
        throw new Error(payload.error || 'OTA update check failed.');
      }
      onUpdated(payload.autoUpdate);
      refreshServiceWorkerCache();
      setNotice({ type: 'success', text: payload.message || 'Checked annual OTA feed.' });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to check for updates.'
      });
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async (mode: 'annual_rollover' | 'ota_patch' | 'rapid_security') => {
    setInstallingMode(mode);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auto-update/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      const payload = await safeReadJson<{
        autoUpdate?: AutoUpdateStatusResponse;
        release?: SystemUpdateReleaseRecord;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !payload.autoUpdate) {
        throw new Error(payload.error || 'Failed to install OTA update.');
      }
      onUpdated(payload.autoUpdate);
      refreshServiceWorkerCache();
      onSyncNotifications?.();

      if (payload.release && auth.currentUser && isAgencyAdminUser(auth.currentUser)) {
        void syncSystemAnnualUpdateToFirestore(auth.currentUser, {
          id: payload.release.id,
          osVersion: payload.release.osVersion,
          buildNumber: payload.release.buildNumber,
          releaseYear: payload.release.releaseYear,
          codename: payload.release.codename,
          aiEngineModel: payload.release.aiEngineModel,
          triggerSource: payload.release.triggerSource,
          sha256Digest: payload.release.sha256Digest,
          swCacheVersion: payload.release.swCacheVersion,
          tasksCompleted: payload.release.tasksCompleted,
          summaryNote: payload.release.summaryNote
        })
          .then(() => loadSystemAnnualUpdatesFromFirestore().then(setFirestoreReleases))
          .catch(() => {});
      }

      setNotice({
        type: 'success',
        text: payload.message || 'OTA system update installed cleanly.'
      });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to install OTA update.'
      });
    } finally {
      setInstallingMode(null);
    }
  };

  const handleRunHydrogenAudit = async () => {
    setAuditing(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auto-update/hydrogen-audit', { method: 'POST' });
      const payload = await safeReadJson<{
        autoUpdate?: AutoUpdateStatusResponse;
        audit?: { ok: boolean; status: string; detail: string };
        message?: string;
      }>(res);
      if (payload.autoUpdate) {
        onUpdated(payload.autoUpdate);
      }
      setNotice({
        type: payload.audit?.ok ? 'success' : 'error',
        text: payload.message || 'Completed Hydrogen AI 4 readiness audit.'
      });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Hydrogen AI 4 audit failed.'
      });
    } finally {
      setAuditing(false);
    }
  };

  const handleSyncCurrentToFirestore = async () => {
    if (!data?.currentRelease) return;
    if (!auth.currentUser || !isAgencyAdminUser(auth.currentUser)) {
      setNotice({
        type: 'error',
        text: 'Sign in with verified admin Google account (newshub24plus@gmail.com) in GhanaPay/Security to push release manifests to Firestore.'
      });
      return;
    }
    setSyncingFirestore(true);
    setNotice(null);
    try {
      const r = data.currentRelease;
      await syncSystemAnnualUpdateToFirestore(auth.currentUser, {
        id: r.id,
        osVersion: r.osVersion,
        buildNumber: r.buildNumber,
        releaseYear: r.releaseYear,
        codename: r.codename,
        aiEngineModel: r.aiEngineModel,
        triggerSource: r.triggerSource,
        sha256Digest: r.sha256Digest,
        swCacheVersion: r.swCacheVersion,
        tasksCompleted: r.tasksCompleted,
        summaryNote: r.summaryNote
      });
      const fresh = await loadSystemAnnualUpdatesFromFirestore();
      setFirestoreReleases(fresh);
      setNotice({
        type: 'success',
        text: `Synced ${r.osVersion} (${r.buildNumber}) release manifest to Firestore.`
      });
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Firestore sync failed.'
      });
    } finally {
      setSyncingFirestore(false);
    }
  };

  const current = data?.currentRelease;
  const settings = data?.settings;
  const pipeline = data?.otaPipeline;

  return (
    <section
      id="auto-update"
      aria-labelledby="auto-update-heading"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-14">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-[#991B1B] dark:text-[#F87171] font-semibold mb-1.5">
              Autonomous Annual OS &amp; OTA Lifecycle
            </p>
            <h2
              id="auto-update-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]"
            >
              Hydrogen AI 4 &amp; iOS-Style Annual Auto-Update System
            </h2>
            <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] max-w-3xl mt-1.5 leading-relaxed">
              Automatically upgrades the standalone website every year on schedule—rotating PWA Service Worker caches, rolling forward live copyright &amp; canonical edition years, refreshing sitemaps/RSS, verifying Firestore rules, and running Hydrogen AI 4 (<span className="font-mono">gemini-4-hydrogen</span>) release audits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCheckForUpdates}
              disabled={checking || !data}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking OTA Feed…' : 'Check for Updates'}</span>
            </button>
            <button
              type="button"
              onClick={handleRunHydrogenAudit}
              disabled={auditing || !data}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#F5F3EE] dark:text-[#141413] dark:hover:bg-[#E5E2DC] rounded-md transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{auditing ? 'Auditing with Hydrogen AI 4…' : 'Run Hydrogen AI 4 Audit'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`mb-6 px-4 py-3 rounded-md border text-xs font-medium flex items-center gap-2 ${
              notice.type === 'success'
                ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#86EFAC]'
                : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        {/* iOS Software Update Card + Schedule Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 Cols: Active Release & Upcoming Annual OTA Card */}
          <div className="lg:col-span-7 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
            <div className="px-5 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-md bg-[#141413] dark:bg-[#F5F3EE] text-[#FBF9F5] dark:text-[#141413] flex items-center justify-center shrink-0">
                  <Cpu className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#141413] dark:text-[#F5F3EE] font-mono tabular-nums">
                    {current ? `${current.osVersion} · Build ${current.buildNumber}` : 'Loading OS…'}
                  </p>
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                    {current ? `${current.codename} · Copyright Edition © ${data?.copyrightYear}` : 'Checking system release'}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono font-semibold rounded-sm bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#4ADE80] border border-[#BBF7D0] dark:border-[#166534]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {settings?.automaticUpdatesEnabled ? 'AUTO ANNUAL OTA ON' : 'MANUAL APPROVAL'}
                </span>
              </span>
            </div>

            <div className="p-5 space-y-5">
              {/* Next Annual Rollover Card (iOS Software Update Staging Box) */}
              {pipeline && (
                <div className="p-4 rounded-md bg-[#F5F2EB]/75 dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-wider text-[#991B1B] dark:text-[#F87171] font-semibold">
                        {pipeline.phase === 'staged_for_install'
                          ? 'Staged Next Annual Release'
                          : pipeline.phase === 'available'
                            ? 'Annual Update Ready to Install'
                            : 'Next Scheduled Annual Rollout'}
                      </p>
                      <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE] mt-0.5">
                        {pipeline.pendingOsVersion} ({pipeline.pendingTargetYear}) · {pipeline.pendingCodename}
                      </h3>
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E] font-mono tabular-nums mt-0.5">
                        Scheduled: {new Date(pipeline.nextScheduledAnnualAt).toUTCString()} ({data?.daysUntilNextAnnualRollover ?? 0}d remaining)
                      </p>
                    </div>
                    <span className="font-mono text-[11px] px-2 py-1 rounded-sm bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE]">
                      {pipeline.hydrogenAi4Model}
                    </span>
                  </div>

                  <ul className="space-y-1.5 text-xs text-[#44403C] dark:text-[#D6D3CD] list-disc pl-4">
                    {pipeline.releaseNotes.map((note, i) => (
                      <li key={i}>{note}</li>
                    ))}
                  </ul>

                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleInstallUpdate('ota_patch')}
                      disabled={installingMode !== null}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors disabled:opacity-50"
                    >
                      <DownloadCloud className="w-3.5 h-3.5" />
                      <span>
                        {installingMode === 'ota_patch'
                          ? 'Installing OTA Maintenance…'
                          : 'Install OTA Maintenance Update'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleInstallUpdate('rapid_security')}
                      disabled={installingMode !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {installingMode === 'rapid_security'
                          ? 'Applying Rapid Security…'
                          : 'Rapid Security Response'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleInstallUpdate('annual_rollover')}
                      disabled={installingMode !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14532D] dark:text-[#4ADE80] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md hover:border-[#14532D] transition-colors disabled:opacity-50"
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>
                        {installingMode === 'annual_rollover'
                          ? 'Rolling Over Annual Edition…'
                          : `Deploy ${pipeline.pendingTargetYear} Annual Edition Now`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Hydrogen AI 4 Autonomous Audit Panel */}
              <div className="p-4 rounded-md border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#141413] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    <Terminal className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                    <span>Hydrogen AI 4 Autonomous Release Brief (gemini-4-hydrogen)</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                    {pipeline?.hydrogenAi4Status === 'ready'
                      ? 'API Connected'
                      : pipeline?.hydrogenAi4Status === 'key_not_configured'
                        ? 'Deterministic Mode'
                        : 'Notice'}
                  </span>
                </div>
                {pipeline?.hydrogenAi4Brief ? (
                  <p className="text-xs text-[#292524] dark:text-[#D6D3CD] whitespace-pre-line leading-relaxed">
                    {pipeline.hydrogenAi4Brief}
                  </p>
                ) : (
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                    {pipeline?.hydrogenAi4Detail ||
                      'Click "Run Hydrogen AI 4 Audit" to inspect live stories, reels, PWA cache, and Firestore rules readiness.'}
                  </p>
                )}
              </div>

              {/* Active Subsystem Verification */}
              {current && (
                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    Active Build Verification ({current.swCacheVersion})
                  </p>
                  <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] break-all">
                    SHA-256: {current.sha256Digest}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right 5 Cols: iOS-Style Automatic Update Toggles & Annual Cron Cadence */}
          <div className="lg:col-span-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26]">
              <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                iOS-Style Automatic Update Policy
              </h3>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                Configure unattended annual website upgrades and background security patches.
              </p>
            </div>

            {settings && (
              <div className="p-5 space-y-4 flex-1">
                {(
                  [
                    {
                      key: 'automaticUpdatesEnabled',
                      label: 'Automatic Annual Updates',
                      desc: 'Automatically install major yearly website editions & metadata rollovers.'
                    },
                    {
                      key: 'autoDownloadAndStage',
                      label: 'Auto-Download & Stage Packages',
                      desc: 'Pre-stage next year’s OS package 45 days ahead of rollover.'
                    },
                    {
                      key: 'autoSecurityResponses',
                      label: 'Security Responses & System Files',
                      desc: 'Auto-verify Firestore security rules & rotate PWA cache namespaces.'
                    },
                    {
                      key: 'hydrogenAi4AutonomousAudit',
                      label: 'Hydrogen AI 4 Release Audits',
                      desc: 'Run gemini-4-hydrogen readiness brief during every OTA rollout.'
                    }
                  ] as const
                ).map((item) => {
                  const enabled = settings[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-start justify-between gap-3 pb-3 border-b border-[#EFECE6] dark:border-[#262420] last:border-b-0 last:pb-0"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                          {item.desc}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={savingSettings}
                        onClick={() => void handleToggleSetting({ [item.key]: !enabled })}
                        className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-sm border transition-colors shrink-0 ${
                          enabled
                            ? 'bg-[#14532D] text-white border-[#14532D] dark:bg-[#15803D]'
                            : 'bg-[#F5F2EB] dark:bg-[#242320] text-[#57534E] dark:text-[#A8A29E] border-[#D6D1C7] dark:border-[#3A3732]'
                        }`}
                      >
                        {enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  );
                })}

                <div className="pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26] grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#44403C] dark:text-[#D6D3CD] mb-1">
                      Annual Month
                    </span>
                    <select
                      value={settings.annualRolloverMonth}
                      disabled={savingSettings}
                      onChange={(e) =>
                        void handleToggleSetting({ annualRolloverMonth: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded text-[#141413] dark:text-[#F5F3EE]"
                    >
                      {MONTH_NAMES.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#44403C] dark:text-[#D6D3CD] mb-1">
                      Day of Month
                    </span>
                    <select
                      value={settings.annualRolloverDay}
                      disabled={savingSettings}
                      onChange={(e) =>
                        void handleToggleSetting({ annualRolloverDay: Number(e.target.value) })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded text-[#141413] dark:text-[#F5F3EE] font-mono"
                    >
                      {[1, 5, 10, 15, 20, 25, 28].map((d) => (
                        <option key={d} value={d}>
                          Day {d}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-[#44403C] dark:text-[#D6D3CD] mb-1">
                      Channel
                    </span>
                    <select
                      value={settings.releaseChannel}
                      disabled={savingSettings}
                      onChange={(e) =>
                        void handleToggleSetting({
                          releaseChannel: e.target.value as AutoUpdateChannel
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded text-[#141413] dark:text-[#F5F3EE]"
                    >
                      <option value="production_stable">Production Stable</option>
                      <option value="rapid_security">Rapid Security</option>
                      <option value="hydrogen_preview">Hydrogen AI 4</option>
                    </select>
                  </label>
                </div>

                <div className="pt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                    Firestore Ledger ({firestoreReleases.length} synced)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSyncCurrentToFirestore()}
                    disabled={syncingFirestore || !current}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>{syncingFirestore ? 'Syncing…' : 'Sync Release to Firestore'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Installed Release History Ledger */}
        {data && data.history.length > 0 && (
          <div className="mt-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
            <div className="px-5 py-3 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
              <h3 className="font-serif text-sm font-bold text-[#141413] dark:text-[#F5F3EE]">
                Annual &amp; OTA System Update History
              </h3>
              <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                {data.history.length} release(s)
              </span>
            </div>
            <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
              {data.history.slice(0, 6).map((rel) => (
                <div
                  key={rel.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#141413] dark:text-[#F5F3EE]">
                        {rel.osVersion}
                      </span>
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-sm bg-[#F5F2EB] dark:bg-[#242320] text-[#44403C] dark:text-[#D6D3CD]">
                        Build {rel.buildNumber}
                      </span>
                      <span className="text-[11px] text-[#991B1B] dark:text-[#F87171] font-semibold">
                        {rel.releaseYear} · {rel.codename}
                      </span>
                    </div>
                    <p className="text-[#44403C] dark:text-[#D6D3CD] mt-1">{rel.summaryNote}</p>
                    <p className="font-mono text-[10px] text-[#78716C] dark:text-[#A8A29E] mt-1">
                      SW: {rel.swCacheVersion} · Digest: {rel.sha256Digest.slice(0, 20)}…
                    </p>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] block">
                      {new Date(rel.installedAt).toLocaleString()}
                    </span>
                    <span className="font-mono text-[10px] text-[#14532D] dark:text-[#4ADE80]">
                      {rel.aiEngineModel} · {rel.triggerSource}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
