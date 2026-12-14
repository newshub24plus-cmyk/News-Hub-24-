import {
  ArrowLeft,
  Bell,
  Database,
  ExternalLink,
  FolderOpen,
  Lock,
  PenSquare,
  Settings,
  ShieldAlert,
  Sparkles
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { NewsArticle, VideoReelItem } from '../data/newsData';
import { VIDEO_REELS } from '../data/newsData';
import { apiFetch, safeReadJsonOrNull } from '../lib/safeJson';
import { AirtimeBundleRevenueSection } from './AirtimeBundleRevenueSection';
import {
  AutoUpdateSystemSection,
  type AutoUpdateStatusResponse
} from './AutoUpdateSystemSection';
import {
  CommunityEngagementSection,
  type CommunitySnapshotResponse,
  type DeployStatusResponse
} from './CommunityEngagementSection';
import {
  ContinentalNetworkSection,
  type ContinentalNetworkStatusResponse
} from './ContinentalNetworkSection';
import type { NotificationsStateResponse } from './CreatorNotificationCenter';
import {
  CreatorProfileDashboardSection,
  type CreatorProfileDashboardResponse,
  type CreatorProfileSyncedPayload
} from './CreatorProfileDashboardSection';
import {
  EditorialOpsAndApkSection,
  type ApkInfoState,
  type SearchIndexStatusState,
  type SearchSubmitState
} from './EditorialOpsAndApkSection';
import {
  FollowerEmailAlertsSection,
  type EmailAlertsOverview
} from './FollowerEmailAlertsSection';
import { GlobalFinancialPlatformSection } from './GlobalFinancialPlatformSection';
import {
  MonetizationSection,
  type MonetizationStateResponse,
  type PayoutConfig
} from './MonetizationSection';
import { MotherAppHubSection } from './MotherAppHubSection';
import type { DomainConfigResponse, DomainConfigState } from './OfficialDomainSection';
import {
  OwnerWithdrawalSection,
  type OwnerPayoutsResponse,
  type RewardsSummaryResponse
} from './OwnerWithdrawalSection';
import type {
  MonetizationPlan,
  MonetizationSummary,
  MonetizationTransaction,
  SponsoredCampaign,
  TrendingAdBoost
} from './PaymentModal';
import { PerformanceDashboardSection, type AnalyticsResponse } from './PerformanceDashboardSection';
import { PlatformThresholdSection, type PlatformThresholdsResponse } from './PlatformThresholdSection';
import type { SearchVisibilityAuditResponse } from './SearchVisibilityDiagnostics';
import { SecurityShieldSection } from './SecurityShieldSection';
import { SiteApiKeySection } from './SiteApiKeySection';
import { ComplianceWalletLedgerSection } from './ComplianceWalletLedgerSection';
import { PaymentValidationJsonServerSection } from './PaymentValidationJsonServerSection';
import { TreasuryIntegrityYieldSection } from './TreasuryIntegrityYieldSection';
import {
  VideoReelsHubSection,
  type RevenueChannel,
  type RevenueEngineResponse,
  type RevenueEventItem
} from './VideoReelsHubSection';
import { WorkspaceHubSection } from './WorkspaceHubSection';

export type UpdatesFolderTab =
  | 'all'
  | 'profile'
  | 'treasury'
  | 'monetization'
  | 'media'
  | 'community'
  | 'infrastructure';

const HASH_TO_TAB: Record<string, UpdatesFolderTab> = {
  'creator-profile': 'profile',
  'mother-app': 'treasury',
  'owner-withdrawals': 'treasury',
  'compliance-ledger': 'treasury',
  'payment-json-server': 'treasury',
  'treasury-integrity': 'treasury',
  monetization: 'monetization',
  'global-transfers': 'monetization',
  'airtime-revenue': 'monetization',
  'video-hub': 'media',
  'platform-thresholds': 'media',
  analytics: 'media',
  community: 'community',
  'continental-network': 'community',
  'follower-email-alerts': 'community',
  'workspace-hub': 'community',
  'security-defense': 'community',
  'auto-update': 'infrastructure',
  'android-apk': 'infrastructure',
  'developer-api': 'infrastructure',
  'official-domain': 'infrastructure',
  agency: 'infrastructure'
};

interface UpdatesFolderHubProps {
  onBackToStories: () => void;
  targetHash?: string | null;
  articles: NewsArticle[];
  onOpenArticle: (article: NewsArticle) => void;
  creatorProfile: CreatorProfileDashboardResponse | null;
  creatorProfileLoading?: boolean;
  setCreatorProfile: React.Dispatch<React.SetStateAction<CreatorProfileDashboardResponse | null>>;
  onRefreshCreatorProfile: () => void;
  trendsRefreshKey: number;
  bumpTrendsRefreshKey: () => void;
  revenueEngine: RevenueEngineResponse | null;
  setRevenueEngine: React.Dispatch<React.SetStateAction<RevenueEngineResponse | null>>;
  recordRevenueClick: (
    sourceType: 'article' | 'ad_link' | 'app_apk',
    platform: RevenueChannel,
    targetId?: string,
    targetLabel?: string
  ) => Promise<RevenueEventItem | null>;
  recordVideoWatch: (
    reelId: string,
    platform: RevenueChannel,
    secondsDelta: number,
    milestone: 'qualified_view' | 'watch_slice' | 'instream_ad_complete'
  ) => Promise<RevenueEventItem | null>;
  onWithdrawSuccess: (payload: {
    withdrawalId: string;
    amountUsd: number;
    message: string;
    revenueEngine: RevenueEngineResponse;
    ownerPayouts?: unknown;
    rewards?: unknown;
    monetizationSummary?: unknown;
  }) => void;
  onOpenUploadModal: () => void;
  onDeleteUploadedVideo: (videoId: string) => void;
  featuredReelId: string | null;
  platformThresholds: PlatformThresholdsResponse | null;
  setPlatformThresholds: React.Dispatch<React.SetStateAction<PlatformThresholdsResponse | null>>;
  analytics: AnalyticsResponse | null;
  analyticsLoading: boolean;
  monetization: MonetizationStateResponse | null;
  setMonetization: React.Dispatch<React.SetStateAction<MonetizationStateResponse | null>>;
  onSelectPlan: (plan: MonetizationPlan, cycle: 'monthly' | 'annual') => void;
  onPayoutUpdated: (payoutConfig: PayoutConfig) => void;
  onCheckoutSuccess: (payload: {
    transaction: MonetizationTransaction;
    summary: MonetizationSummary;
    sponsoredCampaigns?: SponsoredCampaign[];
    trendingBoosts?: TrendingAdBoost[];
    message: string;
  }) => void;
  ownerPayouts: OwnerPayoutsResponse | null;
  setOwnerPayouts: React.Dispatch<React.SetStateAction<OwnerPayoutsResponse | null>>;
  refreshOwnerPayouts: () => void;
  rewardsData: RewardsSummaryResponse | null;
  setRewardsData: React.Dispatch<React.SetStateAction<RewardsSummaryResponse | null>>;
  refreshRewardsSummary: () => void;
  notificationsState: NotificationsStateResponse | null;
  setNotificationsState: React.Dispatch<React.SetStateAction<NotificationsStateResponse | null>>;
  refreshNotifications: () => void;
  communityState: CommunitySnapshotResponse | null;
  setCommunityState: React.Dispatch<React.SetStateAction<CommunitySnapshotResponse | null>>;
  continentalNetwork: ContinentalNetworkStatusResponse | null;
  onContinentalNetworkUpdated: (next: ContinentalNetworkStatusResponse) => void;
  emailAlertsOverview: EmailAlertsOverview | null;
  onRefreshEmailAlerts: () => void;
  deployStatus: DeployStatusResponse | null;
  refreshDeployStatus: () => Promise<void>;
  autoUpdateStatus: AutoUpdateStatusResponse | null;
  onAutoUpdateUpdated: (next: AutoUpdateStatusResponse) => void;
  onOpenPublishModal: () => void;
  onOpenAiNewsroom: () => void;
  onOpenNotificationCenter: () => void;
  onOpenSeoSettings: () => void;
  onOpenTipBot: () => void;
  onInspectEndpoint: (target: { path: string; label: string }) => void;
  frontPageDbInfo: { count: number; firestoreCount: number };
  base44AppUrl: string;
  onBase44UrlUpdated: (nextUrl: string) => void;
  apkInfo: ApkInfoState;
  apkInfoLoading: boolean;
  hashCopied: boolean;
  onCopyChecksum: () => void;
  onApkDownloadClick: () => void;
  onOpenApkInspection: () => void;
  domainConfig: DomainConfigResponse | null;
  onDomainUpdated: (nextConfig: DomainConfigState) => void;
  submittingSearchEngines: boolean;
  onSubmitToSearchEngines: () => void;
  searchSubmitError: string | null;
  searchSubmitResult: SearchSubmitState | null;
  searchVisibilityAudit: SearchVisibilityAuditResponse | null;
  onRefreshSearchVisibilityAudit: () => Promise<void>;
  onSearchVisibilityAuditUpdated: (next: SearchVisibilityAuditResponse) => void;
  searchStatus: SearchIndexStatusState | null;
  formName: string;
  onFormNameChange: (val: string) => void;
  formEmail: string;
  onFormEmailChange: (val: string) => void;
  formOrg: string;
  onFormOrgChange: (val: string) => void;
  formType: string;
  onFormTypeChange: (val: string) => void;
  formMessage: string;
  onFormMessageChange: (val: string) => void;
  formSubmitting: boolean;
  formError: string | null;
  formReceipt: { referenceId: string; message: string } | null;
  onPressSubmit: (e: FormEvent) => void;
}

const FOLDER_TABS: Array<{ id: UpdatesFolderTab; label: string }> = [
  { id: 'all', label: 'All Housed Updates' },
  { id: 'profile', label: 'Creator Profile & Wallet' },
  { id: 'treasury', label: 'Master Treasury & Withdrawals' },
  { id: 'monetization', label: 'Monetization, Remit & Airtime' },
  { id: 'media', label: 'Video, Thresholds & Analytics' },
  { id: 'community', label: 'Community, Workspace & Security' },
  { id: 'infrastructure', label: 'APK, Domain, SEO & Press Desk' }
];

export function UpdatesFolderHub(props: UpdatesFolderHubProps) {
  const {
    onBackToStories,
    targetHash,
    articles,
    onOpenArticle,
    creatorProfile,
    creatorProfileLoading,
    setCreatorProfile,
    onRefreshCreatorProfile,
    trendsRefreshKey,
    bumpTrendsRefreshKey,
    revenueEngine,
    setRevenueEngine,
    recordRevenueClick,
    recordVideoWatch,
    onWithdrawSuccess,
    onOpenUploadModal,
    onDeleteUploadedVideo,
    featuredReelId,
    platformThresholds,
    setPlatformThresholds,
    analytics,
    analyticsLoading,
    monetization,
    setMonetization,
    onSelectPlan,
    onPayoutUpdated,
    onCheckoutSuccess,
    ownerPayouts,
    setOwnerPayouts,
    refreshOwnerPayouts,
    rewardsData,
    setRewardsData,
    refreshRewardsSummary,
    notificationsState,
    setNotificationsState,
    refreshNotifications,
    communityState,
    setCommunityState,
    continentalNetwork,
    onContinentalNetworkUpdated,
    emailAlertsOverview,
    onRefreshEmailAlerts,
    deployStatus,
    refreshDeployStatus,
    autoUpdateStatus,
    onAutoUpdateUpdated,
    onOpenPublishModal,
    onOpenAiNewsroom,
    onOpenNotificationCenter,
    onOpenSeoSettings,
    onOpenTipBot,
    onInspectEndpoint,
    frontPageDbInfo,
    base44AppUrl,
    onBase44UrlUpdated,
    apkInfo,
    apkInfoLoading,
    hashCopied,
    onCopyChecksum,
    onApkDownloadClick,
    onOpenApkInspection,
    domainConfig,
    onDomainUpdated,
    submittingSearchEngines,
    onSubmitToSearchEngines,
    searchSubmitError,
    searchSubmitResult,
    searchVisibilityAudit,
    onRefreshSearchVisibilityAudit,
    onSearchVisibilityAuditUpdated,
    searchStatus,
    formName,
    onFormNameChange,
    formEmail,
    onFormEmailChange,
    formOrg,
    onFormOrgChange,
    formType,
    onFormTypeChange,
    formMessage,
    onFormMessageChange,
    formSubmitting,
    formError,
    formReceipt,
    onPressSubmit
  } = props;

  const [activeTab, setActiveTab] = useState<UpdatesFolderTab>('all');

  useEffect(() => {
    if (!targetHash) return;
    const cleanHash = targetHash.replace(/^#/, '');
    if (HASH_TO_TAB[cleanHash]) {
      setActiveTab('all');
    }
    const timer = window.setTimeout(() => {
      const targetEl = document.getElementById(cleanHash);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [targetHash]);

  const showSection = (group: Exclude<UpdatesFolderTab, 'all'>) =>
    activeTab === 'all' || activeTab === group;

  const handleProfileStateSynced = (payload: CreatorProfileSyncedPayload) => {
    if (payload.profileDashboard) {
      setCreatorProfile(payload.profileDashboard);
    } else {
      onRefreshCreatorProfile();
    }
    if (payload.ownerPayouts) {
      setOwnerPayouts(payload.ownerPayouts);
    } else {
      refreshOwnerPayouts();
    }
    if (payload.rewards) {
      setRewardsData(payload.rewards);
    } else {
      refreshRewardsSummary();
    }
    if (payload.revenueEngine) {
      setRevenueEngine(payload.revenueEngine);
    }
    if (payload.platformThresholds) {
      setPlatformThresholds(payload.platformThresholds);
    }
    if (payload.monetizationSummary) {
      setMonetization((prev) =>
        prev ? { ...prev, summary: payload.monetizationSummary! } : prev
      );
    }
    refreshNotifications();
    bumpTrendsRefreshKey();
  };

  return (
    <div id="updates-folder-root">
      {/* Separate Updates Folder Header & Controls */}
      <section className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#141413]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-[#991B1B] dark:text-[#F87171] mb-1">
                <FolderOpen className="w-4 h-4" />
                <span>updates-folder / separate-operations-workspace</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                News Hub 24+ Updates Folder
              </h1>
              <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1">
                All non-story operational hubs, Master Treasury &amp; Base44 Mother App transfers, withdrawals, analytics, video reels, security, APK distribution, and editorial desk tools are housed separately here to keep the front page exclusively stories.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBackToStories}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Front Page Stories</span>
              </button>
              <a
                href={base44AppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void recordRevenueClick('app_apk', 'base44_app', 'base44-folder', 'Mother App Launch')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap"
              >
                <span>Open Base44 Mother App</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Housed Newsroom & Admin Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap"
            >
              <PenSquare className="w-3.5 h-3.5" />
              <span>Publish Story</span>
            </button>
            <button
              type="button"
              onClick={onOpenAiNewsroom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
              <span>AI Trending Desk</span>
            </button>
            <button
              type="button"
              onClick={onOpenNotificationCenter}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
              <span>
                Creator Alerts
                {(notificationsState?.unreadCount ?? 0) > 0 ? ` (${notificationsState?.unreadCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenSeoSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-[#57534E] dark:text-[#A8A29E]" />
              <span>SEO Meta</span>
            </button>
            <button
              type="button"
              onClick={onOpenTipBot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
              <span>Anonymous Tip Bot</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onInspectEndpoint({
                  path: '/api/frontpage-updates',
                  label: 'Front-Page Stories Database (Firestore + /api/frontpage-updates)'
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono text-[#14532D] dark:text-[#4ADE80] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md hover:opacity-90 whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              <span>
                Stories DB: {frontPageDbInfo.count}
                {frontPageDbInfo.firestoreCount > 0 ? ` (${frontPageDbInfo.firestoreCount} Firestore)` : ''}
              </span>
            </button>
          </div>

          {/* Folder Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter updates folder sections"
            className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
          >
            {FOLDER_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Group 0: Creator Profile Dashboard (Followers, Views, Audience Reached & Creator Wallet) */}
      {showSection('profile') && (
        <CreatorProfileDashboardSection
          data={creatorProfile}
          loading={creatorProfileLoading}
          articles={articles}
          onOpenArticle={onOpenArticle}
          onRefresh={onRefreshCreatorProfile}
          onStateSynced={handleProfileStateSynced}
        />
      )}

      {/* Group 1: Master Treasury, Base44 Mother App, Owner Withdrawals & Integrity */}
      {showSection('treasury') && (
        <>
          <MotherAppHubSection
            withdrawalMethods={ownerPayouts?.methods ?? []}
            onMotherAppUpdated={({
              base44AppUrl: nextUrl,
              ownerPayouts: nextOwnerPayouts,
              rewards: nextRewards,
              revenueEngine: nextRev,
              platformThresholds: nextPlatformThresholds
            }) => {
              if (nextUrl) {
                onBase44UrlUpdated(nextUrl);
              }
              if (nextOwnerPayouts) {
                setOwnerPayouts(nextOwnerPayouts as OwnerPayoutsResponse);
              } else {
                refreshOwnerPayouts();
              }
              if (nextRewards) {
                setRewardsData(nextRewards as RewardsSummaryResponse);
              } else {
                refreshRewardsSummary();
              }
              if (nextRev) {
                setRevenueEngine(nextRev as RevenueEngineResponse);
              }
              if (nextPlatformThresholds) {
                setPlatformThresholds(nextPlatformThresholds as PlatformThresholdsResponse);
              }
              apiFetch('/api/monetization')
                .then((res) => (res.ok ? safeReadJsonOrNull<MonetizationStateResponse>(res) : null))
                .then((freshMon: MonetizationStateResponse | null) => {
                  if (freshMon) setMonetization(freshMon);
                })
                .catch(() => {});
              refreshNotifications();
              onRefreshCreatorProfile();
              void refreshDeployStatus();
              bumpTrendsRefreshKey();
            }}
            onInspectEndpoint={onInspectEndpoint}
            onLaunchRealCheckout={(planId) => {
              const targetPlan =
                monetization?.plans.find((p) => p.id === planId) ??
                monetization?.plans.find((p) => p.id === 'commercials-slot') ??
                monetization?.plans[0];
              if (targetPlan) {
                onSelectPlan(targetPlan, 'monthly');
              }
            }}
          />

          <OwnerWithdrawalSection
            data={ownerPayouts}
            rewardsData={rewardsData}
            externalRefreshKey={trendsRefreshKey}
            platformUncollectedUsd={platformThresholds?.totals.totalUncollectedAllPlatformsUsd ?? 0}
            platformTotalClicks={platformThresholds?.totals.totalClicks ?? 0}
            platformTotalWatchHours={platformThresholds?.totals.totalWatchHours ?? 0}
            onUpdated={({
              ownerPayouts: nextOwnerPayouts,
              rewards: nextRewards,
              payoutConfig,
              revenueEngine: nextRev,
              platformThresholds: nextPlatformThresholds,
              availableUsd
            }) => {
              setOwnerPayouts(nextOwnerPayouts);
              if (nextRewards) {
                setRewardsData(nextRewards);
              } else {
                refreshRewardsSummary();
              }
              if (payoutConfig) {
                onPayoutUpdated(payoutConfig);
              }
              if (nextRev) {
                setRevenueEngine(nextRev);
              }
              if (nextPlatformThresholds) {
                setPlatformThresholds(nextPlatformThresholds as PlatformThresholdsResponse);
              }
              if (typeof availableUsd === 'number') {
                setMonetization((prev) =>
                  prev
                    ? {
                        ...prev,
                        summary: {
                          ...prev.summary,
                          pendingCreatorPayoutUsd: availableUsd
                        }
                      }
                    : prev
                );
              }
              apiFetch('/api/monetization')
                .then((res) => (res.ok ? safeReadJsonOrNull<MonetizationStateResponse>(res) : null))
                .then((freshMon: MonetizationStateResponse | null) => {
                  if (freshMon) setMonetization(freshMon);
                })
                .catch(() => {});
              bumpTrendsRefreshKey();
              onRefreshCreatorProfile();
            }}
          />

          <ComplianceWalletLedgerSection
            externalRefreshKey={trendsRefreshKey}
            onComplianceUpdated={({ ownerPayouts: nextOwnerPayouts }) => {
              if (nextOwnerPayouts) {
                setOwnerPayouts(nextOwnerPayouts as OwnerPayoutsResponse);
              } else {
                refreshOwnerPayouts();
              }
              refreshRewardsSummary();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
            }}
          />

          <PaymentValidationJsonServerSection externalRefreshKey={trendsRefreshKey} />

          <TreasuryIntegrityYieldSection
            externalRefreshKey={trendsRefreshKey}
            onTreasuryMutated={() => {
              refreshOwnerPayouts();
              refreshRewardsSummary();
              onRefreshCreatorProfile();
              apiFetch('/api/monetization')
                .then((res) => (res.ok ? safeReadJsonOrNull<MonetizationStateResponse>(res) : null))
                .then((freshMon: MonetizationStateResponse | null) => {
                  if (freshMon) setMonetization(freshMon);
                })
                .catch(() => {});
              bumpTrendsRefreshKey();
            }}
          />
        </>
      )}

      {/* Group 2: Monetization, Global Remittance & Airtime Revenue Converter */}
      {showSection('monetization') && (
        <>
          <MonetizationSection
            data={monetization}
            articles={articles}
            trendsRefreshKey={trendsRefreshKey}
            onSelectPlan={onSelectPlan}
            onPayoutUpdated={onPayoutUpdated}
            onOpenArticle={onOpenArticle}
            onBoostsUpdated={({ trendingBoosts, summary }) => {
              setMonetization((prev) =>
                prev
                  ? {
                      ...prev,
                      trendingBoosts,
                      summary: summary ?? prev.summary
                    }
                  : prev
              );
              refreshOwnerPayouts();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
            }}
            onTransactionReversed={({ summary, recentTransactions }) => {
              setMonetization((prev) =>
                prev
                  ? {
                      ...prev,
                      summary,
                      recentTransactions
                    }
                  : prev
              );
              refreshOwnerPayouts();
              refreshRewardsSummary();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
              apiFetch('/api/revenue-engine')
                .then((res) => (res.ok ? safeReadJsonOrNull<RevenueEngineResponse>(res) : null))
                .then((rev: RevenueEngineResponse | null) => {
                  if (rev) setRevenueEngine(rev);
                })
                .catch(() => {});
            }}
            onGhanaPayCheckout={onCheckoutSuccess}
            onCreatorSupportSuccess={({ summary, recentTransactions, revenueEngine: nextRev }) => {
              setMonetization((prev) =>
                prev
                  ? {
                      ...prev,
                      summary,
                      recentTransactions
                    }
                  : prev
              );
              if (nextRev) {
                setRevenueEngine(nextRev as RevenueEngineResponse);
              }
              refreshOwnerPayouts();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
            }}
            withdrawals={ownerPayouts?.withdrawals}
            onRefreshWithdrawals={refreshOwnerPayouts}
            onRealSessionUpdated={({
              summary,
              recentTransactions,
              revenueEngine: nextRev,
              rewards: nextRewards,
              ownerPayouts: nextOwnerPayouts
            }) => {
              setMonetization((prev) =>
                prev
                  ? {
                      ...prev,
                      summary: summary ?? prev.summary,
                      recentTransactions: recentTransactions ?? prev.recentTransactions
                    }
                  : prev
              );
              if (nextRev) {
                setRevenueEngine(nextRev as RevenueEngineResponse);
              }
              if (nextRewards) {
                setRewardsData(nextRewards as RewardsSummaryResponse);
              }
              if (nextOwnerPayouts) {
                setOwnerPayouts(nextOwnerPayouts as OwnerPayoutsResponse);
              } else {
                refreshOwnerPayouts();
              }
              bumpTrendsRefreshKey();
              onRefreshCreatorProfile();
            }}
          />

          <GlobalFinancialPlatformSection
            fxRates={monetization?.fxRates}
            onFinancialActivitySettled={() => {
              apiFetch('/api/monetization')
                .then((res) => (res.ok ? safeReadJsonOrNull<MonetizationStateResponse>(res) : null))
                .then((freshMon: MonetizationStateResponse | null) => {
                  if (freshMon) setMonetization(freshMon);
                })
                .catch(() => {});
              apiFetch('/api/notifications')
                .then((res) => (res.ok ? safeReadJsonOrNull<NotificationsStateResponse>(res) : null))
                .then((freshNotifs: NotificationsStateResponse | null) => {
                  if (freshNotifs) setNotificationsState(freshNotifs);
                })
                .catch(() => {});
              refreshOwnerPayouts();
              refreshRewardsSummary();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
            }}
          />

          <AirtimeBundleRevenueSection
            articles={articles}
            reels={(revenueEngine?.reels ?? VIDEO_REELS) as VideoReelItem[]}
            withdrawalMethods={ownerPayouts?.methods ?? []}
            availableBalanceUsd={
              ownerPayouts?.balances.availableUsd ?? monetization?.summary.pendingCreatorPayoutUsd ?? 0
            }
            onRevenueConverted={({
              ownerPayouts: nextOwnerPayouts,
              rewards: nextRewards,
              revenueEngine: nextRev,
              availableUsd
            }) => {
              if (nextOwnerPayouts) {
                setOwnerPayouts(nextOwnerPayouts as OwnerPayoutsResponse);
              } else {
                refreshOwnerPayouts();
              }
              if (nextRewards) {
                setRewardsData(nextRewards as RewardsSummaryResponse);
              } else {
                refreshRewardsSummary();
              }
              if (nextRev) {
                setRevenueEngine(nextRev as RevenueEngineResponse);
              }
              if (typeof availableUsd === 'number') {
                setMonetization((prev) =>
                  prev
                    ? {
                        ...prev,
                        summary: {
                          ...prev.summary,
                          pendingCreatorPayoutUsd: availableUsd
                        }
                      }
                    : prev
                );
              }
              apiFetch('/api/monetization')
                .then((res) => (res.ok ? safeReadJsonOrNull<MonetizationStateResponse>(res) : null))
                .then((freshMon: MonetizationStateResponse | null) => {
                  if (freshMon) setMonetization(freshMon);
                })
                .catch(() => {});
              refreshNotifications();
              onRefreshCreatorProfile();
              bumpTrendsRefreshKey();
            }}
          />
        </>
      )}

      {/* Group 3: Video Reels Hub, Platform Thresholds & Performance Analytics */}
      {showSection('media') && (
        <>
          <VideoReelsHubSection
            data={revenueEngine}
            articles={articles}
            onRecordClick={recordRevenueClick}
            onRecordVideoWatch={recordVideoWatch}
            onWithdrawSuccess={onWithdrawSuccess}
            onOpenArticle={onOpenArticle}
            onOpenUploadModal={onOpenUploadModal}
            onDeleteUploadedVideo={onDeleteUploadedVideo}
            featuredReelId={featuredReelId}
          />

          <PlatformThresholdSection
            data={platformThresholds}
            reels={revenueEngine?.reels ?? []}
            articles={articles}
            onDataUpdated={(payload) => {
              setPlatformThresholds(payload.platformThresholds);
              if (payload.revenueEngine) {
                setRevenueEngine(payload.revenueEngine as RevenueEngineResponse);
              }
              if (payload.monetizationSummary) {
                setMonetization((prev) =>
                  prev
                    ? { ...prev, summary: payload.monetizationSummary as MonetizationSummary }
                    : prev
                );
              }
              if (payload.ownerPayouts) {
                setOwnerPayouts(payload.ownerPayouts as OwnerPayoutsResponse);
              } else {
                refreshOwnerPayouts();
              }
              refreshRewardsSummary();
              onRefreshCreatorProfile();
              apiFetch('/api/notifications')
                .then((res) => (res.ok ? safeReadJsonOrNull<NotificationsStateResponse>(res) : null))
                .then((freshNotifs: NotificationsStateResponse | null) => {
                  if (freshNotifs) setNotificationsState(freshNotifs);
                })
                .catch(() => {});
              bumpTrendsRefreshKey();
            }}
          />

          <PerformanceDashboardSection
            analytics={analytics}
            loading={analyticsLoading}
            articles={articles}
            onSelectArticle={onOpenArticle}
            trendsRefreshKey={trendsRefreshKey}
            creatorProfile={creatorProfile}
          />
        </>
      )}

      {/* Group 4: Community, 4-Continent Network, Google Workspace & Security Shield */}
      {showSection('community') && (
        <>
          <ContinentalNetworkSection
            data={continentalNetwork}
            articles={articles}
            onNetworkUpdated={onContinentalNetworkUpdated}
            onOpenArticle={onOpenArticle}
          />

          <CommunityEngagementSection
            community={communityState}
            deployStatus={deployStatus}
            articles={articles}
            onCommunityUpdated={(next) => {
              setCommunityState(next);
              onRefreshCreatorProfile();
            }}
            onRefreshDeployStatus={() => void refreshDeployStatus()}
            onOpenArticle={onOpenArticle}
            onOpenPublishModal={onOpenPublishModal}
          />

          <FollowerEmailAlertsSection
            articles={articles}
            alertOverview={emailAlertsOverview}
            onRefreshOverview={() => {
              onRefreshEmailAlerts();
              onRefreshCreatorProfile();
            }}
            onOpenArticle={onOpenArticle}
          />

          <WorkspaceHubSection
            articles={articles}
            availableUsd={ownerPayouts?.balances.availableUsd ?? monetization?.summary.pendingCreatorPayoutUsd ?? 0}
            totalWatchHours={rewardsData?.totals.totalWatchHoursTracked ?? 0}
            totalClicks={rewardsData?.totals.totalClicksTracked ?? 0}
          />

          <SecurityShieldSection />
        </>
      )}

      {/* Group 5: Annual OTA Auto-Update, Android APK, Official Domain, Search Visibility & Press Desk */}
      {showSection('infrastructure') && (
        <>
          <AutoUpdateSystemSection
            data={autoUpdateStatus}
            onUpdated={onAutoUpdateUpdated}
            onSyncNotifications={refreshNotifications}
          />

          <EditorialOpsAndApkSection
            apkInfo={apkInfo}
            apkInfoLoading={apkInfoLoading}
            hashCopied={hashCopied}
            onCopyChecksum={onCopyChecksum}
            onApkDownloadClick={onApkDownloadClick}
            onOpenApkInspection={onOpenApkInspection}
            domainConfig={domainConfig}
            onDomainUpdated={onDomainUpdated}
            onInspectEndpoint={onInspectEndpoint}
            onOpenSeoSettings={onOpenSeoSettings}
            submittingSearchEngines={submittingSearchEngines}
            onSubmitToSearchEngines={onSubmitToSearchEngines}
            searchSubmitError={searchSubmitError}
            searchSubmitResult={searchSubmitResult}
            searchVisibilityAudit={searchVisibilityAudit}
            onRefreshSearchVisibilityAudit={onRefreshSearchVisibilityAudit}
            onSearchVisibilityAuditUpdated={onSearchVisibilityAuditUpdated}
            searchStatus={searchStatus}
            onOpenTipBot={onOpenTipBot}
            formName={formName}
            onFormNameChange={onFormNameChange}
            formEmail={formEmail}
            onFormEmailChange={onFormEmailChange}
            formOrg={formOrg}
            onFormOrgChange={onFormOrgChange}
            formType={formType}
            onFormTypeChange={onFormTypeChange}
            formMessage={formMessage}
            onFormMessageChange={onFormMessageChange}
            formSubmitting={formSubmitting}
            formError={formError}
            formReceipt={formReceipt}
            onPressSubmit={onPressSubmit}
          />

          <SiteApiKeySection />
        </>
      )}

      {/* Bottom confidential lock reminder bar inside folder */}
      <div className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C] py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 flex flex-wrap items-center justify-between gap-3 text-xs text-[#57534E] dark:text-[#A8A29E]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
            <span>Housed in separate <span className="font-mono">updates-folder</span> · Front page remains stories-only.</span>
          </span>
          <button
            type="button"
            onClick={onBackToStories}
            className="font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4"
          >
            Return to Front Page Stories →
          </button>
        </div>
      </div>
    </div>
  );
}
