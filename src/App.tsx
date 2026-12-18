import {
  ArrowRight,
  Bell,
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  Film,
  FolderOpen,
  Globe2,
  Menu,
  Moon,
  Search,
  Share2,
  Sun,
  ThumbsUp,
  X
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AccountAuthMode } from './components/AccountAuthPage';
import { BreakingNewsBanner } from './components/BreakingNewsBanner';
import { EditorialImage } from './components/EditorialImage';
import { FollowerAlertsSection } from './components/FollowerAlertsSection';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PublicCommercialPortal, type PublicCommercialData } from './components/PublicCommercialPortal';
import type { ActiveCommercialSlot } from './components/ReelPlayerModal';
import type {
  CommunitySnapshotResponse,
  DeployStatusResponse,
  PostReactionKind
} from './updates-folder/CommunityEngagementSection';
import type {
  ContinentalNetworkStatusResponse,
  ContinentalRankedStory,
  TargetContinent
} from './updates-folder/ContinentalNetworkSection';
import type {
  CreatorNotificationItem,
  NotificationsStateResponse
} from './updates-folder/CreatorNotificationCenter';
import type {
  ApkInfoState,
  SearchIndexStatusState,
  SearchSubmitState
} from './updates-folder/EditorialOpsAndApkSection';
import type { EmailAlertsOverview } from './updates-folder/FollowerEmailAlertsSection';
import type { MonetizationStateResponse, PayoutConfig } from './updates-folder/MonetizationSection';
import type { DomainConfigResponse, DomainConfigState } from './updates-folder/OfficialDomainSection';
import type { OwnerPayoutsResponse, RewardsSummaryResponse } from './updates-folder/OwnerWithdrawalSection';
import type {
  MonetizationPlan,
  MonetizationSummary,
  MonetizationTransaction,
  SponsoredCampaign,
  TrendingAdBoost
} from './updates-folder/PaymentModal';
import type { AnalyticsResponse } from './updates-folder/PerformanceDashboardSection';
import type {
  ConnectedVideoPlatform,
  PlatformThresholdsResponse
} from './updates-folder/PlatformThresholdSection';
import type { SearchVisibilityAuditResponse } from './updates-folder/SearchVisibilityDiagnostics';
import type { AutoUpdateStatusResponse } from './updates-folder/AutoUpdateSystemSection';
import type { CreatorProfileDashboardResponse } from './updates-folder/CreatorProfileDashboardSection';
import type {
  RevenueChannel,
  RevenueEngineResponse,
  RevenueEventItem
} from './updates-folder/VideoReelsHubSection';

const AccountAuthPage = lazy(() =>
  import('./components/AccountAuthPage').then((m) => ({ default: m.AccountAuthPage }))
);
const StarterWebsitePage = lazy(() =>
  import('./components/StarterWebsitePage').then((m) => ({ default: m.StarterWebsitePage }))
);
const ArticleModal = lazy(() =>
  import('./components/ArticleModal').then((m) => ({ default: m.ArticleModal }))
);
const AuthorProfileDrawer = lazy(() =>
  import('./components/AuthorProfileDrawer').then((m) => ({ default: m.AuthorProfileDrawer }))
);
const ReelPlayerModal = lazy(() =>
  import('./components/ReelPlayerModal').then((m) => ({ default: m.ReelPlayerModal }))
);
const UpdatesFolderHub = lazy(() =>
  import('./updates-folder/UpdatesFolderHub').then((m) => ({ default: m.UpdatesFolderHub }))
);
const PaymentModal = lazy(() =>
  import('./updates-folder/PaymentModal').then((m) => ({ default: m.PaymentModal }))
);
const PublishStoryModal = lazy(() =>
  import('./updates-folder/PublishStoryModal').then((m) => ({ default: m.PublishStoryModal }))
);
const AiNewsroomModal = lazy(() =>
  import('./updates-folder/AiNewsroomModal').then((m) => ({ default: m.AiNewsroomModal }))
);
const ApkInspectionModal = lazy(() =>
  import('./updates-folder/ApkInspectionModal').then((m) => ({ default: m.ApkInspectionModal }))
);
const ConfidentialTipBotModal = lazy(() =>
  import('./updates-folder/ConfidentialTipBotModal').then((m) => ({ default: m.ConfidentialTipBotModal }))
);
const CreatorNotificationCenter = lazy(() =>
  import('./updates-folder/CreatorNotificationCenter').then((m) => ({ default: m.CreatorNotificationCenter }))
);
const SeoInspectorModal = lazy(() =>
  import('./updates-folder/SeoInspectorModal').then((m) => ({ default: m.SeoInspectorModal }))
);
const SeoSettingsModal = lazy(() =>
  import('./updates-folder/SeoSettingsModal').then((m) => ({ default: m.SeoSettingsModal }))
);
const UploadVideoModal = lazy(() =>
  import('./updates-folder/UploadVideoModal').then((m) => ({ default: m.UploadVideoModal }))
);
type SelectedAuthorTarget = { name: string; role: string; bureau: string };
import { calculateEstimatedReadTime } from './utils/readingTime';
import {
  auth,
  isAgencyAdminUser,
  loadFrontPageUpdatesFromFirestore,
  loadSeoSettingsFromFirestore,
  syncCreatorNotificationToFirestore,
  syncCreatorProfileSnapshotToFirestore,
  syncCrossPlatformSyndicationToFirestore,
  syncFrontPageUpdateToFirestore,
  syncPostReactionToFirestore,
  type GlobalSeoSettings
} from './lib/firebase';

const DEFAULT_GLOBAL_SEO_SETTINGS: GlobalSeoSettings = {
  title: 'News Hub 24+ – Global Breaking News & World Wire',
  description:
    'Independent 24/7 global breaking news, investigations, video reels, and regional feeds across Africa, Europe, America, and Asia on newshub24plus.com.',
  news_keywords:
    'newshub24plus.com, News Hub 24+, Ghana News, Africa News, Europe News, America News, Asia News, breaking news, investigative journalism, video reels, Android APK',
  author: 'News Hub 24+ Editorial Desk (newshub24plus.com)',
  ogTitle: 'News Hub 24+ – Global Breaking News & World Wire',
  ogDescription:
    'Independent 24/7 global breaking news, investigations, video reels, and regional feeds across Africa, Europe, America, and Asia on newshub24plus.com.',
  canonicalUrl: 'https://www.newshub24plus.com'
};
import {
  apiFetch,
  getServerWakeState,
  safeReadJson,
  safeReadJsonOrNull,
  startClientKeepWarmHeartbeat,
  subscribeServerWakeState,
  waitForLiveServerJsonReady,
  type ServerWakeState
} from './lib/safeJson';
import {
  APK_RELEASE_HISTORY,
  ARTICLE_CATALOGS,
  NEWS_ARTICLES,
  buildAllPostReels,
  buildArticleReel,
  type NewsArticle,
  type NewsCategory,
  type VideoReelItem
} from './data/newsData';

type ApkInfoResponse = ApkInfoState;
type SearchIndexStatusResponse = SearchIndexStatusState;
type SearchSubmitResponse = SearchSubmitState;

interface Base44LinkResponse {
  officialWebsiteUrl: string;
  base44AppUrl: string;
  isCustomAppUrl: boolean;
  integrationEndpoints: {
    articlesFeed: string;
    rssFeed: string;
    apkDownload: string;
    pressDeskApi: string;
  };
}

const UPDATES_HASH_TARGETS = new Set([
  'creator-profile',
  'mother-app',
  'owner-withdrawals',
  'treasury-integrity',
  'monetization',
  'global-transfers',
  'airtime-revenue',
  'video-hub',
  'platform-thresholds',
  'analytics',
  'community',
  'continental-network',
  'follower-email-alerts',
  'workspace-hub',
  'security-defense',
  'auto-update',
  'android-apk',
  'official-domain',
  'agency'
]);

const ACCOUNT_HASH_TO_MODE: Record<string, AccountAuthMode> = {
  login: 'login',
  signup: 'signup',
  logout: 'logout',
  account: 'login'
};

type CatalogTab = NewsCategory | 'Saved';

const CATEGORIES: CatalogTab[] = ['All', 'Saved', ...ARTICLE_CATALOGS];
const SAVED_ARTICLES_STORAGE_KEY = 'nh24-saved-articles';

const APK_MANIFEST_FILES = [
  { name: 'AndroidManifest.xml', role: 'Package declaration (com.newshub24plus.android, SDK 26–35)' },
  { name: 'classes.dex', role: 'Compiled Dalvik newsreader application bytecode' },
  { name: 'assets/agency_config.json', role: 'Live RSS 2.0, sitemap, and breaking wire endpoints' },
  { name: 'res/values/strings.xml', role: 'Localized News Hub 24+ editorial strings' },
  { name: 'META-INF/MANIFEST.MF', role: 'SHA-256 package entry verification digests' }
];

const FALLBACK_APK_INFO: ApkInfoResponse = {
  filename: 'NewsHub24Plus-v2.4.0.apk',
  version: '2.4.0',
  versionCode: 240,
  packageId: 'com.newshub24plus.android',
  minAndroid: 'Android 8.0+ (API 26)',
  sizeBytes: 51680,
  sizeFormatted: '50.5 KB',
  sha256: 'Verified on download from /api/apk-info',
  downloadUrl: '/downloads/NewsHub24Plus-v2.4.0.apk',
  releasedAt: '2026-11-13',
  downloadsCount: 1482
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('nh24-theme');
        if (stored === 'dark' || stored === 'light') return stored;
      } catch {
        // Ignore storage read errors
      }
      if (document.documentElement.classList.contains('dark')) return 'dark';
    }
    return 'light';
  });

  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [lastLoggedOutReceipt, setLastLoggedOutReceipt] = useState<{
    signedOutAt: string;
    previousEmail?: string | null;
  } | null>(null);
  const prevAuthUidRef = useRef<string | null>(auth.currentUser?.uid ?? null);

  const [activeView, setActiveView] = useState<'stories' | 'updates' | 'account' | 'starter'>(() => {
    if (typeof window === 'undefined') return 'stories';
    const params = new URLSearchParams(window.location.search);
    const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
    if (params.get('view') === 'starter' || cleanHash === 'starter') {
      return 'starter';
    }
    if (params.get('view') === 'account' || cleanHash in ACCOUNT_HASH_TO_MODE) {
      return 'account';
    }
    if (params.get('view') === 'updates' || Boolean(params.get('reel')) || UPDATES_HASH_TARGETS.has(cleanHash)) {
      return 'updates';
    }
    return 'stories';
  });
  const [accountMode, setAccountMode] = useState<AccountAuthMode>(() => {
    if (typeof window === 'undefined') return 'login';
    const params = new URLSearchParams(window.location.search);
    const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
    if (cleanHash in ACCOUNT_HASH_TO_MODE) {
      return ACCOUNT_HASH_TO_MODE[cleanHash];
    }
    const modeParam = params.get('mode')?.toLowerCase();
    if (modeParam === 'signup' || modeParam === 'logout' || modeParam === 'login') {
      return modeParam;
    }
    return 'login';
  });
  const [pendingUpdatesHash, setPendingUpdatesHash] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const cleanHash = window.location.hash.replace(/^#/, '');
    if (UPDATES_HASH_TARGETS.has(cleanHash)) return cleanHash;
    if (params.get('reel')) return 'video-hub';
    return null;
  });

  const [articles, setArticles] = useState<NewsArticle[]>(NEWS_ARTICLES);
  const [selectedCategory, setSelectedCategory] = useState<CatalogTab>('All');
  const [savedArticleIds, setSavedArticleIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(SAVED_ARTICLES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeArticle, setActiveArticle] = useState<NewsArticle | null>(null);
  const [selectedAuthor, setSelectedAuthor] = useState<SelectedAuthorTarget | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [publishModalOpen, setPublishModalOpen] = useState<boolean>(false);
  const [aiNewsroomOpen, setAiNewsroomOpen] = useState<boolean>(false);
  const [tipBotOpen, setTipBotOpen] = useState<boolean>(false);
  const [uploadVideoModalOpen, setUploadVideoModalOpen] = useState<boolean>(false);
  const [featuredReelId, setFeaturedReelId] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);
  const [serverWakeState, setServerWakeState] = useState<ServerWakeState>(() => getServerWakeState());

  const [apkInfo, setApkInfo] = useState<ApkInfoResponse>(FALLBACK_APK_INFO);
  const [apkInfoLoading, setApkInfoLoading] = useState<boolean>(true);
  const [apkInspectionModalOpen, setApkInspectionModalOpen] = useState<boolean>(false);
  const [hashCopied, setHashCopied] = useState<boolean>(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const [searchStatus, setSearchStatus] = useState<SearchIndexStatusResponse | null>(null);
  const [inspectorTarget, setInspectorTarget] = useState<{ path: string; label: string } | null>(null);
  const [submittingSearchEngines, setSubmittingSearchEngines] = useState<boolean>(false);
  const [searchSubmitResult, setSearchSubmitResult] = useState<SearchSubmitResponse | null>(null);
  const [searchSubmitError, setSearchSubmitError] = useState<string | null>(null);

  // Base44 Official Mother App Link state
  const [base44Link, setBase44Link] = useState<Base44LinkResponse>({
    officialWebsiteUrl: typeof window !== 'undefined' ? window.location.origin : '',
    base44AppUrl: 'https://aloof-daily-news-pulse.base44.app/story/6b04f190aa908b27ce284a57',
    isCustomAppUrl: true,
    integrationEndpoints: {
      articlesFeed: '/api/articles',
      rssFeed: '/rss.xml',
      apkDownload: '/downloads/NewsHub24Plus-v2.4.0.apk',
      pressDeskApi: '/api/press-inquiry'
    }
  });

  // Press inquiry form state
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formOrg, setFormOrg] = useState('');
  const [formType, setFormType] = useState('Syndication & Licensing');
  const [formMessage, setFormMessage] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formReceipt, setFormReceipt] = useState<{ referenceId: string; message: string } | null>(null);

  // Content Performance Dashboard, Monetization & Revenue Engine State
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState<boolean>(true);
  const [monetization, setMonetization] = useState<MonetizationStateResponse | null>(null);
  const [revenueEngine, setRevenueEngine] = useState<RevenueEngineResponse | null>(null);
  const [domainConfig, setDomainConfig] = useState<DomainConfigResponse | null>(null);
  const [ownerPayouts, setOwnerPayouts] = useState<OwnerPayoutsResponse | null>(null);
  const [rewardsData, setRewardsData] = useState<RewardsSummaryResponse | null>(null);
  const [creatorProfile, setCreatorProfile] = useState<CreatorProfileDashboardResponse | null>(null);
  const [creatorProfileLoading, setCreatorProfileLoading] = useState<boolean>(true);
  const [commercialData, setCommercialData] = useState<PublicCommercialData | null>(null);
  const [activeReelPlayer, setActiveReelPlayer] = useState<{
    reel: VideoReelItem;
    article?: NewsArticle;
  } | null>(null);
  const [alertEmail, setAlertEmail] = useState<string>('');
  const [alertCatalog, setAlertCatalog] = useState<string>('All Dispatches');
  const [alertSubmitting, setAlertSubmitting] = useState<boolean>(false);
  const [alertFeedback, setAlertFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [emailAlertsOverview, setEmailAlertsOverview] = useState<EmailAlertsOverview | null>(null);
  const [unsubscribeBanner, setUnsubscribeBanner] = useState<string | null>(null);
  const [searchVisibilityAudit, setSearchVisibilityAudit] = useState<SearchVisibilityAuditResponse | null>(null);
  const [seoSettingsModalOpen, setSeoSettingsModalOpen] = useState<boolean>(false);
  const [seoSettings, setSeoSettings] = useState<GlobalSeoSettings>(DEFAULT_GLOBAL_SEO_SETTINGS);
  const [sharedArticleId, setSharedArticleId] = useState<string | null>(null);
  const [frontPageDbInfo, setFrontPageDbInfo] = useState<{
    count: number;
    firestoreCount: number;
  }>({ count: NEWS_ARTICLES.length, firestoreCount: 0 });
  const [checkoutTarget, setCheckoutTarget] = useState<{
    plan: MonetizationPlan;
    cycle: 'monthly' | 'annual';
  } | null>(null);
  const [trendsRefreshKey, setTrendsRefreshKey] = useState<number>(0);

  // Live Creator Milestone & Withdrawal Notification Center State
  const [notificationCenterOpen, setNotificationCenterOpen] = useState<boolean>(false);
  const [notificationsState, setNotificationsState] = useState<NotificationsStateResponse | null>(null);
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [liveToastNotification, setLiveToastNotification] = useState<CreatorNotificationItem | null>(null);
  const [browserNotifyEnabled, setBrowserNotifyEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('nh24-browser-notify') === 'true';
    } catch {
      return false;
    }
  });
  const [platformThresholds, setPlatformThresholds] = useState<PlatformThresholdsResponse | null>(null);
  const [communityState, setCommunityState] = useState<CommunitySnapshotResponse | null>(null);
  const [continentalNetwork, setContinentalNetwork] = useState<ContinentalNetworkStatusResponse | null>(null);
  const [selectedContinent, setSelectedContinent] = useState<'All' | TargetContinent>('All');
  const [continentRankedStories, setContinentRankedStories] = useState<ContinentalRankedStory[]>([]);
  const [deployStatus, setDeployStatus] = useState<DeployStatusResponse | null>(null);
  const [autoUpdateStatus, setAutoUpdateStatus] = useState<AutoUpdateStatusResponse | null>(null);
  const [attributedPlatform, setAttributedPlatform] = useState<ConnectedVideoPlatform | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = sessionStorage.getItem('nh24-video-attribution');
      if (saved) return saved as ConnectedVideoPlatform;
    } catch {
      // Ignore storage read errors
    }
    return null;
  });

  const refreshAnalytics = () => {
    setTrendsRefreshKey((k) => k + 1);
    apiFetch('/api/analytics')
      .then((res) => (res.ok ? safeReadJson<AnalyticsResponse>(res) : Promise.reject(new Error('Failed to load analytics'))))
      .then((data: AnalyticsResponse) => {
        setAnalytics(data);
        setAnalyticsLoading(false);
      })
      .catch(() => {
        setAnalyticsLoading(false);
      });
  };

  const refreshOwnerPayouts = useCallback(() => {
    apiFetch('/api/owner/payouts')
      .then((res) => (res.ok ? safeReadJsonOrNull<OwnerPayoutsResponse>(res) : null))
      .then((data: OwnerPayoutsResponse | null) => {
        if (data) setOwnerPayouts(data);
      })
      .catch(() => {
        // Ignore non-fatal fetch error
      });
  }, []);

  const refreshRewardsSummary = useCallback(() => {
    apiFetch('/api/rewards/summary')
      .then((res) => (res.ok ? safeReadJsonOrNull<RewardsSummaryResponse>(res) : null))
      .then((data: RewardsSummaryResponse | null) => {
        if (data) setRewardsData(data);
      })
      .catch(() => {
        // Ignore non-fatal fetch error
      });
  }, []);

  const refreshNotifications = useCallback(() => {
    apiFetch('/api/notifications')
      .then((res) => (res.ok ? safeReadJsonOrNull<NotificationsStateResponse>(res) : null))
      .then((data: NotificationsStateResponse | null) => {
        if (data) setNotificationsState(data);
      })
      .catch(() => {
        // Ignore non-fatal fetch error
      });
  }, []);

  const refreshSearchVisibilityAudit = useCallback(async () => {
    try {
      const res = await apiFetch('/api/search-visibility-audit');
      if (!res.ok) return;
      const data = await safeReadJsonOrNull<SearchVisibilityAuditResponse>(res);
      if (data) setSearchVisibilityAudit(data);
    } catch {
      // Ignore non-fatal fetch error
    }
  }, []);

  const refreshCommunityState = useCallback(async () => {
    try {
      const res = await apiFetch('/api/community/state');
      if (!res.ok) return;
      const data = await safeReadJsonOrNull<CommunitySnapshotResponse>(res);
      if (data) setCommunityState(data);
    } catch {
      // Ignore non-fatal fetch error
    }
  }, []);

  const refreshContinentalNetwork = useCallback(async () => {
    try {
      const res = await apiFetch('/api/continental-network/status');
      if (!res.ok) return;
      const data = await safeReadJsonOrNull<ContinentalNetworkStatusResponse>(res);
      if (data) setContinentalNetwork(data);
    } catch {
      // Ignore non-fatal fetch error
    }
  }, []);

  const refreshDeployStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/api/deploy/status');
      if (!res.ok) return;
      const data = await safeReadJsonOrNull<DeployStatusResponse>(res);
      if (data) setDeployStatus(data);
    } catch {
      // Ignore non-fatal fetch error
    }
  }, []);

  const refreshEmailAlertsOverview = useCallback(() => {
    apiFetch('/api/alerts/status')
      .then((res) => (res.ok ? safeReadJsonOrNull<EmailAlertsOverview>(res) : null))
      .then((data: EmailAlertsOverview | null) => {
        if (data) setEmailAlertsOverview(data);
      })
      .catch(() => {
        // Ignore non-fatal alert status fetch error
      });
  }, []);

  const refreshCreatorProfile = useCallback(() => {
    apiFetch('/api/creator/profile-dashboard')
      .then((res) => (res.ok ? safeReadJsonOrNull<CreatorProfileDashboardResponse>(res) : null))
      .then((data: CreatorProfileDashboardResponse | null) => {
        if (data) setCreatorProfile(data);
        setCreatorProfileLoading(false);
      })
      .catch(() => {
        setCreatorProfileLoading(false);
      });
  }, []);

  const refreshCommercialPublic = useCallback(async () => {
    try {
      const res = await apiFetch('/api/commercials/public');
      if (!res.ok) return;
      const data = await safeReadJsonOrNull<PublicCommercialData>(res);
      if (data) setCommercialData(data);
    } catch {
      // Ignore non-fatal fetch error
    }
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!creatorProfile || !user || !isAgencyAdminUser(user)) return;
    void syncCreatorProfileSnapshotToFirestore(user, {
      id: 'nh24_primary_creator',
      creatorHandle: creatorProfile.profile.handle,
      totalFollowers: creatorProfile.audienceStats.totalFollowers,
      emailSubscribersCount: creatorProfile.audienceStats.emailSubscribersCount,
      totalViews: creatorProfile.audienceStats.totalViews,
      audienceReached: creatorProfile.audienceStats.audienceReached,
      walletBalanceUsd: creatorProfile.creatorWallet.walletBalanceUsd,
      totalTransferredFromConnectedUsd:
        creatorProfile.creatorWallet.totalTransferredFromConnectedUsd,
      totalExternalWithdrawnUsd: creatorProfile.creatorWallet.totalExternalWithdrawnUsd,
      readyForExternalPayment: creatorProfile.creatorWallet.readyForExternalPayment,
      preferredDestinationLabel:
        creatorProfile.creatorWallet.preferredDestination?.destinationLabel ?? 'MTN MoMo Ghana'
    }).catch(() => {
      // Optional cloud backup never disrupts live dashboard
    });
  }, [creatorProfile]);

  useEffect(() => {
    if (!liveToastNotification) return;
    const timer = window.setTimeout(() => {
      setLiveToastNotification((curr) => (curr?.id === liveToastNotification.id ? null : curr));
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [liveToastNotification]);

  const secondaryDataLoadedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    let cancelled = false;
    let es: EventSource | null = null;

    const stopKeepWarm = startClientKeepWarmHeartbeat(60_000);
    const stopWakeSub = subscribeServerWakeState((next) => {
      if (!cancelled) setServerWakeState(next);
    });

    const connectTimer = window.setTimeout(() => {
      if (cancelled) return;
      apiFetch('/api/notifications')
        .then((res) => (res.ok ? safeReadJsonOrNull<NotificationsStateResponse>(res) : null))
        .then((data: NotificationsStateResponse | null) => {
          if (!cancelled && data) setNotificationsState(data);
        })
        .catch(() => {
          // Ignore non-fatal initial load error
        });

      if (typeof EventSource === 'undefined') return;
      void waitForLiveServerJsonReady(25_000).then((wake) => {
        if (cancelled || !wake.ready) return;
        es = new EventSource('/api/notifications/stream');

        es.onopen = () => {
          setSseConnected(true);
        };

      es.addEventListener('init', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as NotificationsStateResponse;
          setNotificationsState(data);
          setSseConnected(true);
        } catch {
          // Ignore malformed init frame
        }
      });

      es.addEventListener('sync', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as NotificationsStateResponse;
          setNotificationsState(data);
        } catch {
          // Ignore malformed sync frame
        }
      });

      es.addEventListener('notification', (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as {
            notification: CreatorNotificationItem;
            unreadCount: number;
            metrics: NotificationsStateResponse['metrics'];
          };
          const incoming = payload.notification;
          setNotificationsState((prev) => {
            if (!prev) return prev;
            const exists = prev.notifications.some((n) => n.id === incoming.id);
            const nextList = exists
              ? prev.notifications.map((n) => (n.id === incoming.id ? incoming : n))
              : [incoming, ...prev.notifications].slice(0, 80);
            return {
              ...prev,
              notifications: nextList,
              unreadCount: payload.unreadCount,
              metrics: payload.metrics
            };
          });
          setLiveToastNotification(incoming);

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted' &&
            localStorage.getItem('nh24-browser-notify') === 'true'
          ) {
            try {
              new Notification(incoming.title, {
                body: incoming.message,
                tag: incoming.id
              });
            } catch {
              // Ignore browser notification failure
            }
          }

          if (auth.currentUser?.emailVerified) {
            void syncCreatorNotificationToFirestore(auth.currentUser, {
              id: incoming.id,
              type: incoming.type,
              title: incoming.title,
              message: incoming.message,
              metricDate: incoming.metricDate,
              actualAmountUsd: incoming.actualAmountUsd,
              thresholdUsd: incoming.thresholdUsd,
              verifiedRealFunds: incoming.verifiedRealFunds,
              referenceId: incoming.referenceId,
              read: incoming.read
            }).catch(() => {});
          }
        } catch {
          // Ignore malformed notification frame
        }
      });

      es.onerror = () => {
        setSseConnected(false);
      };
      });
    }, 900);

    return () => {
      cancelled = true;
      window.clearTimeout(connectTimer);
      stopKeepWarm();
      stopWakeSub();
      es?.close();
      setSseConnected(false);
    };
  }, [authReady, firebaseUser]);

  const handleMarkNotificationRead = useCallback(async (id: string, read: boolean) => {
    const res = await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ read })
    });
    if (res.ok) {
      const payload = await safeReadJsonOrNull<
        NotificationsStateResponse & {
          notification?: CreatorNotificationItem;
        }
      >(res);
      if (payload) {
        setNotificationsState(payload);
        if (payload.notification && auth.currentUser?.emailVerified) {
          void syncCreatorNotificationToFirestore(auth.currentUser, {
            id: payload.notification.id,
            type: payload.notification.type,
            title: payload.notification.title,
            message: payload.notification.message,
            metricDate: payload.notification.metricDate,
            actualAmountUsd: payload.notification.actualAmountUsd,
            thresholdUsd: payload.notification.thresholdUsd,
            verifiedRealFunds: payload.notification.verifiedRealFunds,
            referenceId: payload.notification.referenceId,
            read: payload.notification.read
          }).catch(() => {});
        }
      }
    }
  }, []);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    const res = await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
    if (res.ok) {
      const payload = await safeReadJsonOrNull<NotificationsStateResponse>(res);
      if (payload) setNotificationsState(payload);
    }
  }, []);

  const handleClearReadNotifications = useCallback(async () => {
    const res = await apiFetch('/api/notifications/clear', { method: 'DELETE' });
    if (res.ok) {
      const payload = await safeReadJsonOrNull<NotificationsStateResponse>(res);
      if (payload) setNotificationsState(payload);
    }
  }, []);

  const handleSaveNotificationSettings = useCallback(
    async (next: {
      dailyVerifiedMilestonesUsd: number[];
      dailyTotalMilestonesUsd: number[];
      notifyOnWithdrawalProcessed: boolean;
      notifyOnVerifiedSettlement: boolean;
    }) => {
      const res = await apiFetch('/api/notifications/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next)
      });
      const payload = await safeReadJson<
        NotificationsStateResponse & { message?: string; error?: string }
      >(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to save notification settings.');
      }
      setNotificationsState(payload);
      return payload.message ?? 'Milestone thresholds saved.';
    },
    []
  );

  const handleToggleBrowserNotify = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setBrowserNotifyEnabled(true);
        try {
          localStorage.setItem('nh24-browser-notify', 'true');
        } catch {
          // Ignore storage error
        }
      }
      return;
    }
    if (Notification.permission === 'granted') {
      setBrowserNotifyEnabled((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('nh24-browser-notify', String(next));
        } catch {
          // Ignore storage error
        }
        return next;
      });
    }
  }, []);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('nh24-theme', theme);
    } catch {
      // Ignore storage write errors
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (themeMeta) {
      themeMeta.content = isDark ? '#0D0D0C' : '#FBF9F5';
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const wasSignedOut = prevAuthUidRef.current === null;
      prevAuthUidRef.current = nextUser?.uid ?? null;
      setFirebaseUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setLastLoggedOutReceipt(null);
        if (wasSignedOut && typeof window !== 'undefined') {
          const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
          const params = new URLSearchParams(window.location.search);
          if (cleanHash in ACCOUNT_HASH_TO_MODE || params.get('view') === 'account') {
            setActiveView('stories');
            const url = new URL(window.location.href);
            url.searchParams.delete('view');
            url.searchParams.delete('mode');
            url.hash = '';
            window.history.replaceState({}, '', url.toString());
          }
        }
      }
    });
    return unsubscribe;
  }, []);

  const openUpdatesFolder = useCallback((hash?: string) => {
    setActiveView('updates');
    setMobileMenuOpen(false);
    const cleanHash = hash ? hash.replace(/^#/, '') : null;
    setPendingUpdatesHash(cleanHash);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'updates');
      url.searchParams.delete('mode');
      if (cleanHash) {
        url.hash = `#${cleanHash}`;
      } else {
        url.hash = '';
      }
      window.history.replaceState({}, '', url.toString());
      if (!cleanHash) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, []);

  const openAccountPage = useCallback((mode: AccountAuthMode = 'login') => {
    setActiveView('account');
    setAccountMode(mode);
    setMobileMenuOpen(false);
    setPendingUpdatesHash(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'account');
      url.searchParams.set('mode', mode);
      url.hash = `#${mode}`;
      window.history.replaceState({}, '', url.toString());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const openStoriesFrontPage = useCallback((storySectionHash?: string) => {
    setActiveView('stories');
    setMobileMenuOpen(false);
    setPendingUpdatesHash(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('view');
      url.searchParams.delete('mode');
      url.hash = storySectionHash ? `#${storySectionHash.replace(/^#/, '')}` : '';
      window.history.replaceState({}, '', url.toString());
      if (storySectionHash) {
        const clean = storySectionHash.replace(/^#/, '');
        window.setTimeout(() => {
          document.getElementById(clean)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, []);

  const openStarterWebsitePage = useCallback(() => {
    setActiveView('starter');
    setMobileMenuOpen(false);
    setPendingUpdatesHash(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'starter');
      url.searchParams.delete('mode');
      url.hash = '#starter';
      window.history.replaceState({}, '', url.toString());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const syncRouteFromBrowser = () => {
      const params = new URLSearchParams(window.location.search);
      const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
      if (params.get('view') === 'starter' || cleanHash === 'starter') {
        setActiveView('starter');
      } else if (cleanHash in ACCOUNT_HASH_TO_MODE || params.get('view') === 'account') {
        const modeParam = params.get('mode')?.toLowerCase();
        const nextMode: AccountAuthMode =
          cleanHash in ACCOUNT_HASH_TO_MODE
            ? ACCOUNT_HASH_TO_MODE[cleanHash]
            : modeParam === 'signup' || modeParam === 'logout'
              ? modeParam
              : 'login';
        setActiveView('account');
        setAccountMode(nextMode);
      } else if (UPDATES_HASH_TARGETS.has(cleanHash)) {
        setActiveView('updates');
        setPendingUpdatesHash(cleanHash);
      } else if (params.get('view') === 'updates') {
        setActiveView('updates');
      } else {
        setActiveView('stories');
      }
    };
    window.addEventListener('hashchange', syncRouteFromBrowser);
    window.addEventListener('popstate', syncRouteFromBrowser);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromBrowser);
      window.removeEventListener('popstate', syncRouteFromBrowser);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_ARTICLES_STORAGE_KEY, JSON.stringify(savedArticleIds));
    } catch {
      // Ignore storage write errors
    }
  }, [savedArticleIds]);

  const toggleSaveArticle = (articleId: string) => {
    setSavedArticleIds((prev) =>
      prev.includes(articleId) ? prev.filter((id) => id !== articleId) : [articleId, ...prev]
    );
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const storySlug = params.get('story');
    const reelParam = params.get('reel');
    const queryParam = params.get('q');
    const regionParam = (params.get('region') || params.get('utm_continent') || '').trim().toLowerCase();
    if (regionParam === 'europe') setSelectedContinent('Europe');
    else if (regionParam === 'africa') setSelectedContinent('Africa');
    else if (regionParam === 'america') setSelectedContinent('America');
    else if (regionParam === 'asia') setSelectedContinent('Asia');
    const platformParam = (params.get('platform') || params.get('utm_source') || '').toLowerCase();

    const mappedAttribution: ConnectedVideoPlatform | null =
      platformParam === 'meta_facebook' || platformParam === 'facebook' || platformParam === 'fb' || platformParam === 'meta'
        ? 'meta_facebook'
        : platformParam === 'meta_instagram' || platformParam === 'instagram' || platformParam === 'ig'
          ? 'meta_instagram'
          : platformParam === 'meta_threads' || platformParam === 'threads'
            ? 'meta_threads'
            : platformParam === 'meta_whatsapp' || platformParam === 'whatsapp' || platformParam === 'wa'
              ? 'meta_whatsapp'
              : platformParam === 'youtube' || platformParam === 'yt'
                ? 'youtube'
                : platformParam === 'android_apk' || platformParam === 'base44_app'
                  ? (platformParam as ConnectedVideoPlatform)
                  : null;

    if (mappedAttribution) {
      setAttributedPlatform(mappedAttribution);
      try {
        sessionStorage.setItem('nh24-video-attribution', mappedAttribution);
        const dedupeKey = `nh24-ref-tracked:${mappedAttribution}:${storySlug || reelParam || 'home'}`;
        if (!sessionStorage.getItem(dedupeKey)) {
          sessionStorage.setItem(dedupeKey, '1');
          apiFetch('/api/revenue-engine/click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceType: reelParam ? 'ad_link' : 'article',
              platform: 'website',
              attributionPlatform: mappedAttribution,
              targetId: storySlug || reelParam || undefined,
              targetLabel:
                mappedAttribution === 'meta_facebook'
                  ? `Facebook Referral${storySlug ? `: ${storySlug}` : reelParam ? `: ${reelParam}` : ''}`
                  : `${mappedAttribution} Referral${storySlug ? `: ${storySlug}` : ''}`
            })
          })
            .then((res) => (res.ok ? safeReadJsonOrNull(res) : null))
            .then(
              (
                payload: {
                  revenueEngine?: RevenueEngineResponse;
                  monetizationSummary?: MonetizationSummary;
                  platformThresholds?: PlatformThresholdsResponse;
                } | null
              ) => {
                if (!payload) return;
                if (payload.revenueEngine) setRevenueEngine(payload.revenueEngine);
                if (payload.monetizationSummary) {
                  setMonetization((prev) =>
                    prev ? { ...prev, summary: payload.monetizationSummary! } : prev
                  );
                }
                if (payload.platformThresholds) setPlatformThresholds(payload.platformThresholds);
                refreshOwnerPayouts();
                refreshCreatorProfile();
              }
            )
            .catch(() => {});
        }
      } catch {
        // Ignore session storage errors
      }
    }

    if (queryParam) {
      setSearchQuery(queryParam);
    }

    if (reelParam) {
      setFeaturedReelId(reelParam);
      setActiveView('updates');
      setPendingUpdatesHash('video-hub');
    }

    if (storySlug) {
      const matched = NEWS_ARTICLES.find((a) => a.slug === storySlug);
      if (matched) {
        setActiveArticle(matched);
      }
    }

    const syncCanonicalMeta = (canonicalHref: string) => {
      let canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!canonicalEl) {
        canonicalEl = document.createElement('link');
        canonicalEl.rel = 'canonical';
        canonicalEl.id = 'canonical-link';
        document.head.appendChild(canonicalEl);
      }
      canonicalEl.href = canonicalHref;

      let ogUrl = document.querySelector('meta[property="og:url"]') as HTMLMetaElement | null;
      if (!ogUrl) {
        ogUrl = document.createElement('meta');
        ogUrl.setAttribute('property', 'og:url');
        document.head.appendChild(ogUrl);
      }
      ogUrl.content = canonicalHref;
    };

    syncCanonicalMeta(
      storySlug
        ? `${window.location.origin}${window.location.pathname}?story=${encodeURIComponent(storySlug)}`
        : `${window.location.origin}${window.location.pathname}`
    );

    if (!authReady || !firebaseUser) {
      return;
    }

    // Tier 1: Critical front-page fetches (loaded immediately so above-the-fold UI renders without contention)
    apiFetch('/api/articles')
      .then((res) => (res.ok ? safeReadJson<{ articles?: NewsArticle[] }>(res) : Promise.reject(new Error('Failed to load articles'))))
      .then((data: { articles?: NewsArticle[] }) => {
        if (Array.isArray(data.articles) && data.articles.length > 0) {
          setArticles(data.articles);
          setFrontPageDbInfo((prev) => ({ ...prev, count: data.articles!.length }));
          if (storySlug) {
            const matchedFromApi = data.articles.find((a) => a.slug === storySlug);
            if (matchedFromApi) {
              setActiveArticle(matchedFromApi);
            }
          }
        }
      })
      .catch(() => {
        // Keep static initial articles fallback
      });

    apiFetch('/api/domain-config')
      .then((res) => (res.ok ? safeReadJson<DomainConfigResponse>(res) : Promise.reject(new Error('Failed to load domain config'))))
      .then((data: DomainConfigResponse) => {
        setDomainConfig(data);
      })
      .catch(() => {
        // Ignore non-fatal fetch error
      });

    apiFetch('/api/monetization')
      .then((res) => (res.ok ? safeReadJson<MonetizationStateResponse>(res) : Promise.reject(new Error('Failed to load monetization state'))))
      .then((data: MonetizationStateResponse) => {
        setMonetization(data);
      })
      .catch(() => {
        // Ignore non-fatal fetch error
      });

    void refreshCommercialPublic();

    apiFetch('/api/seo-settings')
      .then((res) => (res.ok ? safeReadJsonOrNull<{ settings?: GlobalSeoSettings }>(res) : null))
      .then((data: { settings?: GlobalSeoSettings } | null) => {
        if (data?.settings) {
          setSeoSettings(data.settings);
        }
      })
      .catch(() => {
        // Keep defaults
      });

    const loadSecondaryAndDashboardData = () => {
      if (secondaryDataLoadedRef.current) return;
      secondaryDataLoadedRef.current = true;

      apiFetch('/api/revenue-engine')
        .then((res) => (res.ok ? safeReadJson<RevenueEngineResponse>(res) : Promise.reject(new Error('Failed to load revenue engine'))))
        .then((data: RevenueEngineResponse) => {
          setRevenueEngine(data);
        })
        .catch(() => {
          // Ignore non-fatal fetch error
        });

      refreshAnalytics();
      refreshEmailAlertsOverview();
      refreshCreatorProfile();
      refreshOwnerPayouts();
      refreshRewardsSummary();
      void refreshCommunityState();
      void refreshContinentalNetwork();

      apiFetch('/api/apk-info')
        .then((res) => (res.ok ? safeReadJson<ApkInfoResponse>(res) : Promise.reject(new Error('Failed to load APK info'))))
        .then((data: ApkInfoResponse) => {
          setApkInfo(data);
          setApkInfoLoading(false);
        })
        .catch(() => {
          setApkInfoLoading(false);
        });

      apiFetch('/api/search-index-status')
        .then((res) => (res.ok ? safeReadJson<SearchIndexStatusResponse>(res) : Promise.reject(new Error('Failed to load index status'))))
        .then((data: SearchIndexStatusResponse) => {
          setSearchStatus(data);
        })
        .catch(() => {
          // Keep static fallback rendering cleanly
        });

      apiFetch('/api/base44-link')
        .then((res) => (res.ok ? safeReadJson<Base44LinkResponse>(res) : Promise.reject(new Error('Failed to load Base44 link'))))
        .then((data: Base44LinkResponse) => {
          setBase44Link(data);
        })
        .catch(() => {
          // Keep fallback
        });

      apiFetch('/api/platform-thresholds')
        .then((res) => (res.ok ? safeReadJson<PlatformThresholdsResponse>(res) : Promise.reject(new Error('Failed to load platform thresholds'))))
        .then((data: PlatformThresholdsResponse) => {
          setPlatformThresholds(data);
        })
        .catch(() => {
          // Ignore non-fatal fetch error
        });

      void refreshSearchVisibilityAudit();
      void refreshDeployStatus();

      apiFetch('/api/auto-update/status')
        .then((res) => (res.ok ? safeReadJsonOrNull<AutoUpdateStatusResponse>(res) : null))
        .then((data: AutoUpdateStatusResponse | null) => {
          if (data?.currentRelease) setAutoUpdateStatus(data);
        })
        .catch(() => {
          // Ignore non-fatal auto-update fetch error
        });

      void loadSeoSettingsFromFirestore()
        .then((fsSeo) => {
          if (fsSeo && fsSeo.title) {
            setSeoSettings(fsSeo);
          }
        })
        .catch(() => {
          // Firestore read fallback silently ignored
        });

      void loadFrontPageUpdatesFromFirestore()
        .then((fsUpdates) => {
          if (Array.isArray(fsUpdates) && fsUpdates.length > 0) {
            setFrontPageDbInfo((prev) => ({ ...prev, firestoreCount: fsUpdates.length }));
          }
        })
        .catch(() => {
          // Firestore collection not yet seeded
        });
    };

    let cleanupIdle: (() => void) | undefined;
    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (activeView === 'updates') {
      loadSecondaryAndDashboardData();
    } else if (typeof winWithIdle.requestIdleCallback === 'function') {
      const idleId = winWithIdle.requestIdleCallback(
        () => loadSecondaryAndDashboardData(),
        { timeout: 1200 }
      );
      cleanupIdle = () => {
        winWithIdle.cancelIdleCallback?.(idleId);
      };
    } else {
      const timerId = window.setTimeout(loadSecondaryAndDashboardData, 650);
      cleanupIdle = () => window.clearTimeout(timerId);
    }

    const urlParams = new URLSearchParams(window.location.search);
    const commercialOrderId = urlParams.get('commercial_order');
    const stripeSessionId = urlParams.get('stripe_session_id');
    const flwGateway = urlParams.get('gateway');
    const flwStatus = urlParams.get('status');
    const flwTxId = urlParams.get('transaction_id');

    if (commercialOrderId && flwStatus !== 'cancelled') {
      apiFetch('/api/commercials/orders/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: commercialOrderId,
          provider: flwGateway || urlParams.get('provider') || undefined,
          sessionId: urlParams.get('session_id') || undefined,
          reference: urlParams.get('reference') || urlParams.get('trxref') || undefined,
          transactionId: flwTxId || undefined,
          paypalOrderId: urlParams.get('token') || undefined
        })
      })
        .then(async (res) => {
          const payload = await safeReadJson<{ message?: string; error?: string }>(res);
          if (!res.ok) {
            throw new Error(payload.error || 'Commercial payment verification failed.');
          }
          return payload;
        })
        .then((payload) => {
          void refreshCommercialPublic();
          refreshOwnerPayouts();
          refreshCreatorProfile();
          if (payload.message) {
            setPublishNotice(payload.message);
            window.setTimeout(() => setPublishNotice(null), 7000);
          }
        })
        .catch(() => {
          // Non-fatal commercial redirect check
        })
        .finally(() => {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        });
    } else if (stripeSessionId) {
      apiFetch('/api/monetization/stripe/verify-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: stripeSessionId })
      })
        .then((res) =>
          res.ok
            ? safeReadJson<{ summary: MonetizationSummary; recentTransactions: MonetizationTransaction[]; message: string }>(res)
            : Promise.reject(new Error('Stripe verification failed'))
        )
        .then((payload: { summary: MonetizationSummary; recentTransactions: MonetizationTransaction[]; message: string }) => {
          setMonetization((prev) =>
            prev
              ? {
                  ...prev,
                  summary: payload.summary,
                  recentTransactions: payload.recentTransactions
                }
              : prev
          );
          refreshOwnerPayouts();
          setPublishNotice(payload.message);
          window.setTimeout(() => setPublishNotice(null), 6000);
        })
        .catch(() => {
          // Ignore non-fatal session check
        })
        .finally(() => {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        });
    } else if (flwGateway === 'flutterwave' && flwTxId && flwStatus === 'successful') {
      apiFetch('/api/monetization/flutterwave/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: flwTxId })
      })
        .then((res) =>
          res.ok
            ? safeReadJson<{ summary: MonetizationSummary; recentTransactions: MonetizationTransaction[]; message: string }>(res)
            : Promise.reject(new Error('Flutterwave verification failed'))
        )
        .then((payload: { summary: MonetizationSummary; recentTransactions: MonetizationTransaction[]; message: string }) => {
          setMonetization((prev) =>
            prev
              ? {
                  ...prev,
                  summary: payload.summary,
                  recentTransactions: payload.recentTransactions
                }
              : prev
          );
          refreshOwnerPayouts();
          setPublishNotice(payload.message);
          window.setTimeout(() => setPublishNotice(null), 7000);
        })
        .catch(() => {
          // Ignore non-fatal Flutterwave check
        })
        .finally(() => {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        });
    } else if (flwGateway === 'paystack' && (urlParams.get('reference') || urlParams.get('trxref'))) {
      const psRef = urlParams.get('reference') || urlParams.get('trxref') || '';
      apiFetch('/api/monetization/paystack/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: psRef })
      })
        .then((res) =>
          res.ok
            ? safeReadJson<{
                paid?: boolean;
                summary?: MonetizationSummary;
                recentTransactions?: MonetizationTransaction[];
                message?: string;
              }>(res)
            : Promise.reject(new Error('Paystack verification failed'))
        )
        .then(
          (payload: {
            paid?: boolean;
            summary?: MonetizationSummary;
            recentTransactions?: MonetizationTransaction[];
            message?: string;
          }) => {
            if (payload.paid && payload.summary && payload.recentTransactions) {
              setMonetization((prev) =>
                prev
                  ? {
                      ...prev,
                      summary: payload.summary!,
                      recentTransactions: payload.recentTransactions!
                    }
                  : prev
              );
              refreshOwnerPayouts();
              refreshCreatorProfile();
            }
            if (payload.message) {
              setPublishNotice(payload.message);
              window.setTimeout(() => setPublishNotice(null), 7000);
            }
          }
        )
        .catch(() => {
          // Ignore non-fatal Paystack redirect check
        })
        .finally(() => {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        });
    }
    const unsubscribeToken = urlParams.get('unsubscribe');
    if (unsubscribeToken && unsubscribeToken !== 'manage') {
      apiFetch(`/api/alerts/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`)
        .then((res) => safeReadJson<{ message?: string; error?: string }>(res))
        .then((payload: { message?: string; error?: string }) => {
          setUnsubscribeBanner(payload.message || payload.error || 'Updated email alert preferences.');
          refreshEmailAlertsOverview();
        })
        .catch(() => {})
        .finally(() => {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('unsubscribe');
          window.history.replaceState({}, '', cleanUrl.toString());
        });
    }
    return cleanupIdle;
  }, [
    authReady,
    firebaseUser,
    activeView,
    refreshCommercialPublic,
    refreshCommunityState,
    refreshContinentalNetwork,
    refreshCreatorProfile,
    refreshDeployStatus,
    refreshEmailAlertsOverview,
    refreshOwnerPayouts,
    refreshRewardsSummary,
    refreshSearchVisibilityAudit
  ]);

  useEffect(() => {
    if (selectedContinent === 'All') {
      setContinentRankedStories([]);
      return;
    }
    const slug = selectedContinent.toLowerCase();
    let cancelled = false;
    apiFetch(`/api/continental-network/feed/${encodeURIComponent(slug)}?track=1`)
      .then((res) => (res.ok ? safeReadJsonOrNull<{ stories?: ContinentalRankedStory[] }>(res) : null))
      .then((data: { stories?: ContinentalRankedStory[] } | null) => {
        if (!cancelled && Array.isArray(data?.stories)) {
          setContinentRankedStories(data.stories);
        }
      })
      .catch(() => {
        // Keep cached summary ranking if network fails
      });
    return () => {
      cancelled = true;
    };
  }, [selectedContinent]);

  useEffect(() => {
    const syncMetaName = (name: string, content: string) => {
      let el = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
      if (content) {
        if (!el) {
          el = document.createElement('meta');
          el.name = name;
          document.head.appendChild(el);
        }
        el.content = content;
      } else if (el) {
        el.remove();
      }
    };
    const syncMetaProperty = (property: string, content: string) => {
      let el = document.querySelector(`meta[property="${property}"]`) as HTMLMetaElement | null;
      if (content) {
        if (!el) {
          el = document.createElement('meta');
          el.setAttribute('property', property);
          document.head.appendChild(el);
        }
        el.content = content;
      }
    };

    if (searchVisibilityAudit?.verification) {
      syncMetaName('google-site-verification', searchVisibilityAudit.verification.googleSiteVerification);
      syncMetaName('msvalidate.01', searchVisibilityAudit.verification.bingSiteVerification);
    }

    if (!activeArticle && seoSettings.title) {
      document.title = seoSettings.title;
    }
    syncMetaName('description', seoSettings.description);
    syncMetaName('news_keywords', seoSettings.news_keywords);
    syncMetaName('author', seoSettings.author);
    syncMetaProperty('og:title', seoSettings.ogTitle || seoSettings.title);
    syncMetaProperty('og:description', seoSettings.ogDescription || seoSettings.description);
    syncMetaName('twitter:title', seoSettings.ogTitle || seoSettings.title);
    syncMetaName('twitter:description', seoSettings.ogDescription || seoSettings.description);
  }, [searchVisibilityAudit?.verification, seoSettings, activeArticle]);

  const updateCanonicalUrl = (fullUrl: string) => {
    const canonicalEl = document.getElementById('canonical-link') as HTMLLinkElement | null;
    if (canonicalEl) {
      canonicalEl.href = fullUrl;
    }
    const ogUrl = document.querySelector('meta[property="og:url"]') as HTMLMetaElement | null;
    if (ogUrl) {
      ogUrl.content = fullUrl;
    }
  };

  const recordRevenueClick = useCallback(
    async (
      sourceType: 'article' | 'ad_link' | 'app_apk',
      platform: RevenueChannel,
      targetId?: string,
      targetLabel?: string
    ): Promise<RevenueEventItem | null> => {
      try {
        const res = await apiFetch('/api/revenue-engine/click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceType,
            platform,
            attributionPlatform: attributedPlatform ?? platform,
            targetId,
            targetLabel
          })
        });
        if (!res.ok) return null;
        const payload = await safeReadJsonOrNull<{
          event: RevenueEventItem;
          monetizationSummary: MonetizationSummary;
          revenueEngine: RevenueEngineResponse;
          platformThresholds?: PlatformThresholdsResponse;
        }>(res);
        if (!payload) return null;
        setRevenueEngine(payload.revenueEngine);
        setMonetization((prev) => (prev ? { ...prev, summary: payload.monetizationSummary } : prev));
        if (payload.platformThresholds) {
          setPlatformThresholds(payload.platformThresholds);
        }
        refreshOwnerPayouts();
        refreshCreatorProfile();
        return payload.event;
      } catch {
        return null;
      }
    },
    [refreshOwnerPayouts, refreshCreatorProfile, attributedPlatform]
  );

  const recordVideoWatch = useCallback(
    async (
      reelId: string,
      platform: RevenueChannel,
      secondsDelta: number,
      milestone: 'qualified_view' | 'watch_slice' | 'instream_ad_complete'
    ): Promise<RevenueEventItem | null> => {
      try {
        const res = await apiFetch('/api/revenue-engine/video-watch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reelId,
            platform,
            attributionPlatform: attributedPlatform ?? platform,
            secondsDelta,
            milestone
          })
        });
        if (!res.ok) return null;
        const payload = await safeReadJsonOrNull<{
          event: RevenueEventItem;
          monetizationSummary: MonetizationSummary;
          revenueEngine: RevenueEngineResponse;
          platformThresholds?: PlatformThresholdsResponse;
        }>(res);
        if (!payload) return null;
        setRevenueEngine(payload.revenueEngine);
        setMonetization((prev) => (prev ? { ...prev, summary: payload.monetizationSummary } : prev));
        if (payload.platformThresholds) {
          setPlatformThresholds(payload.platformThresholds);
        }
        refreshOwnerPayouts();
        refreshCreatorProfile();
        refreshNotifications();
        setTrendsRefreshKey((k) => k + 1);
        return payload.event;
      } catch {
        return null;
      }
    },
    [refreshOwnerPayouts, refreshCreatorProfile, refreshNotifications, attributedPlatform]
  );

  const handleReadingEngage = useCallback(
    (articleId: string, seconds: number) => {
      apiFetch('/api/rewards/accrue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'article_read', articleId, seconds })
      })
        .then((res) => (res.ok ? safeReadJsonOrNull<{ rewards?: RewardsSummaryResponse }>(res) : null))
        .then((payload: { rewards?: RewardsSummaryResponse } | null) => {
          if (payload?.rewards) {
            setRewardsData(payload.rewards);
          }
          refreshNotifications();
        })
        .catch(() => {
          // Non-fatal background accrual
        });
    },
    [refreshNotifications]
  );

  const openArticle = (article: NewsArticle) => {
    const optimisticArticle = { ...article, views: article.views + 1 };
    setActiveArticle(optimisticArticle);
    setArticles((prev) =>
      prev.map((item) => (item.id === article.id ? { ...item, views: item.views + 1 } : item))
    );

    const url = new URL(window.location.href);
    url.searchParams.set('story', article.slug);
    window.history.replaceState({}, '', url.toString());
    updateCanonicalUrl(url.toString());
    document.title = `${article.title} – News Hub 24+.com`;

    apiFetch(`/api/articles/${encodeURIComponent(article.id)}/view`, { method: 'POST' })
      .then((res) => (res.ok ? safeReadJsonOrNull<{ id?: string; views?: number }>(res) : null))
      .then((data: { id?: string; views?: number } | null) => {
        if (data && typeof data.views === 'number') {
          setArticles((prev) =>
            prev.map((item) => (item.id === article.id ? { ...item, views: data.views! } : item))
          );
          setActiveArticle((curr) =>
            curr && curr.id === article.id ? { ...curr, views: data.views! } : curr
          );
          refreshAnalytics();
        }
      })
      .catch(() => {
        // Keep optimistic view count
      });

    if (selectedContinent !== 'All') {
      apiFetch('/api/continental-network/engage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleId: article.id,
          continent: selectedContinent,
          action: 'click',
          channel: 'Front-Page Story Feed'
        })
      })
        .then((res) =>
          res.ok
            ? safeReadJsonOrNull<{ network?: ContinentalNetworkStatusResponse; stories?: ContinentalRankedStory[] }>(res)
            : null
        )
        .then((payload: { network?: ContinentalNetworkStatusResponse; stories?: ContinentalRankedStory[] } | null) => {
          if (payload?.network) setContinentalNetwork(payload.network);
          if (Array.isArray(payload?.stories)) setContinentRankedStories(payload.stories);
        })
        .catch(() => {});
    }

    const activeBoost = activeBoostByArticleId.get(article.id);
    if (activeBoost) {
      apiFetch(`/api/trending-boosts/${encodeURIComponent(activeBoost.id)}/click`, { method: 'POST' })
        .then((res) => (res.ok ? safeReadJsonOrNull<{ trendingBoosts?: TrendingAdBoost[] }>(res) : null))
        .then((data: { trendingBoosts?: TrendingAdBoost[] } | null) => {
          if (data?.trendingBoosts) {
            setMonetization((prev) => (prev ? { ...prev, trendingBoosts: data.trendingBoosts } : prev));
          }
        })
        .catch(() => {
          // Ignore non-fatal boost click telemetry
        });
    }

    void recordRevenueClick('article', 'website', article.id, article.title);
  };

  const closeArticle = () => {
    setActiveArticle(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('story');
    window.history.replaceState({}, '', url.toString());
    updateCanonicalUrl(`${window.location.origin}${window.location.pathname}`);
    document.title = seoSettings.title || 'News Hub 24+ – Global Breaking News & World Wire';
  };

  const handleShareArticle = async (article: NewsArticle) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?story=${encodeURIComponent(article.slug)}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: article.title,
          text: article.deck,
          url: shareUrl
        });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setSharedArticleId(article.id);
      window.setTimeout(() => setSharedArticleId((curr) => (curr === article.id ? null : curr)), 2500);
    } catch {
      // User dismissed native share sheet or clipboard permission denied; try clipboard fallback silently
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(shareUrl);
          setSharedArticleId(article.id);
          window.setTimeout(() => setSharedArticleId((curr) => (curr === article.id ? null : curr)), 2500);
        }
      } catch {
        // Ignore silently
      }
    }
  };

  const handleStoryPublished = (newArticle: NewsArticle, message: string) => {
    setArticles((prev) => [newArticle, ...prev]);
    setSelectedCategory(newArticle.category);
    setPublishModalOpen(false);
    setPublishNotice(message);
    setFrontPageDbInfo((prev) => ({ ...prev, count: prev.count + 1 }));
    if (auth.currentUser && isAgencyAdminUser(auth.currentUser)) {
      void syncFrontPageUpdateToFirestore(auth.currentUser, {
        id: newArticle.id,
        title: newArticle.title,
        deck: newArticle.deck,
        body: newArticle.paragraphs?.join('\n\n'),
        category: newArticle.category,
        author: newArticle.author,
        breaking: newArticle.breaking,
        publishedAt: newArticle.publishedAt,
        url: `${window.location.origin}/?story=${encodeURIComponent(newArticle.slug)}`
      })
        .then((synced) => {
          if (synced) {
            setFrontPageDbInfo((prev) => ({ ...prev, firestoreCount: prev.firestoreCount + 1 }));
          }
        })
        .catch(() => {});
    }
    refreshAnalytics();
    refreshEmailAlertsOverview();
    refreshCreatorProfile();
    void refreshCommunityState();
    window.setTimeout(() => setPublishNotice(null), 5000);
  };

  const handleReactToArticle = async (articleId: string, reactionType: PostReactionKind) => {
    try {
      const currentUser = auth.currentUser;
      const res = await apiFetch(`/api/articles/${encodeURIComponent(articleId)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reactionType,
          sourcePlatform: 'website',
          reactorLabel: currentUser?.displayName || 'News Hub Reader',
          ownerUid: currentUser?.uid ?? 'reader'
        })
      });
      if (!res.ok) return;
      const payload = await safeReadJsonOrNull<
        CommunitySnapshotResponse & {
          reaction?: {
            id: string;
            articleId: string;
            reactionType: PostReactionKind;
            sourcePlatform: string;
            reactorLabel: string;
          };
        }
      >(res);
      if (!payload) return;
      setCommunityState(payload);
      refreshCreatorProfile();
      if (currentUser?.emailVerified && payload.reaction) {
        void syncPostReactionToFirestore(currentUser, payload.reaction).catch(() => {});
      }
    } catch {
      // Ignore non-fatal reaction error
    }
  };

  const handleSyndicateArticleAcrossPlatforms = async (article: NewsArticle) => {
    try {
      const currentUser = auth.currentUser;
      const res = await apiFetch(`/api/articles/${encodeURIComponent(article.id)}/publish-across-platforms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerUid: currentUser?.uid ?? 'creator'
        })
      });
      if (!res.ok) return;
      const payload = await safeReadJsonOrNull<
        CommunitySnapshotResponse & {
          message?: string;
          syndication?: {
            id: string;
            articleId: string;
            articleTitle: string;
            category: string;
            platforms: string[];
            canonicalUrl: string;
            summaryNote: string;
            status: 'published' | 'partial';
          };
        }
      >(res);
      if (!payload) return;
      setCommunityState(payload);
      if (currentUser && isAgencyAdminUser(currentUser) && payload.syndication) {
        void syncCrossPlatformSyndicationToFirestore(currentUser, payload.syndication).catch(() => {});
      }
      if (payload.message) {
        setPublishNotice(payload.message);
        window.setTimeout(() => setPublishNotice(null), 5000);
      }
    } catch {
      // Ignore non-fatal syndication error
    }
  };

  const handleAiArticlesPublished = (newArticles: NewsArticle[], message: string) => {
    if (newArticles.length === 0) return;
    setArticles((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const fresh = newArticles.filter((a) => !existingIds.has(a.id));
      return [...fresh, ...prev];
    });
    if (newArticles.length === 1) {
      setSelectedCategory(newArticles[0].category);
    } else {
      setSelectedCategory('All');
    }
    setFrontPageDbInfo((prev) => ({ ...prev, count: prev.count + newArticles.length }));
    if (auth.currentUser && isAgencyAdminUser(auth.currentUser)) {
      for (const art of newArticles) {
        void syncFrontPageUpdateToFirestore(auth.currentUser, {
          id: art.id,
          title: art.title,
          deck: art.deck,
          body: art.paragraphs?.join('\n\n'),
          category: art.category,
          author: art.author,
          breaking: art.breaking,
          publishedAt: art.publishedAt,
          url: `${window.location.origin}/?story=${encodeURIComponent(art.slug)}`
        }).catch(() => {});
      }
    }
    setPublishNotice(message);
    refreshAnalytics();
    refreshEmailAlertsOverview();
    window.setTimeout(() => setPublishNotice(null), 6000);
  };

  const handleCheckoutSuccess = (payload: {
    transaction: MonetizationTransaction;
    summary: MonetizationSummary;
    sponsoredCampaigns?: SponsoredCampaign[];
    trendingBoosts?: TrendingAdBoost[];
    message: string;
  }) => {
    setMonetization((prev) =>
      prev
        ? {
            ...prev,
            summary: payload.summary,
            recentTransactions: [payload.transaction, ...prev.recentTransactions].slice(0, 10),
            sponsoredCampaigns: payload.sponsoredCampaigns ?? prev.sponsoredCampaigns,
            trendingBoosts: payload.trendingBoosts ?? prev.trendingBoosts
          }
        : prev
    );
    setTrendsRefreshKey((k) => k + 1);
    refreshOwnerPayouts();
    refreshCreatorProfile();
  };

  const handlePayoutUpdated = (payoutConfig: PayoutConfig) => {
    setMonetization((prev) => (prev ? { ...prev, payoutConfig } : prev));
    setRevenueEngine((prev) => (prev ? { ...prev, payoutConfig } : prev));
  };

  const handleWithdrawSuccess = (payload: {
    withdrawalId: string;
    amountUsd: number;
    message: string;
    revenueEngine: RevenueEngineResponse;
    ownerPayouts?: unknown;
    rewards?: unknown;
    monetizationSummary?: unknown;
  }) => {
    setRevenueEngine(payload.revenueEngine);
    if (payload.ownerPayouts) {
      setOwnerPayouts(payload.ownerPayouts as OwnerPayoutsResponse);
    } else {
      refreshOwnerPayouts();
    }
    if (payload.rewards) {
      setRewardsData(payload.rewards as RewardsSummaryResponse);
    } else {
      refreshRewardsSummary();
    }
    refreshCreatorProfile();
    setMonetization((prev) =>
      prev
        ? {
            ...prev,
            summary:
              (payload.monetizationSummary as MonetizationSummary | undefined) ?? {
                ...prev.summary,
                pendingCreatorPayoutUsd: payload.revenueEngine.totals.pendingPayoutUsd
              }
          }
        : prev
    );
  };

  const handleVideoUploaded = (payload: {
    video: VideoReelItem;
    message: string;
    revenueEngine: RevenueEngineResponse;
  }) => {
    setRevenueEngine(payload.revenueEngine);
    setFeaturedReelId(payload.video.id);
    setUploadVideoModalOpen(false);
    setPublishNotice(payload.message);
    window.setTimeout(() => setPublishNotice(null), 5000);
  };

  const handleDeleteUploadedVideo = async (videoId: string) => {
    try {
      const res = await apiFetch(`/api/videos/${encodeURIComponent(videoId)}`, {
        method: 'DELETE'
      });
      if (!res.ok) return;
      const payload = await safeReadJsonOrNull<{ revenueEngine: RevenueEngineResponse }>(res);
      if (!payload) return;
      setRevenueEngine(payload.revenueEngine);
      setFeaturedReelId((prev) => (prev === videoId ? 'reel-001' : prev));
    } catch {
      // Ignore non-fatal delete errors cleanly
    }
  };

  const leadArticle = useMemo(
    () => articles.find((a) => a.tier === 'lead') || articles[0],
    [articles]
  );

  const secondaryFeatures = useMemo(
    () => articles.filter((a) => a.id !== leadArticle.id && a.tier === 'featured').slice(0, 3),
    [articles, leadArticle.id]
  );

  const activeBoostByArticleId = useMemo(() => {
    const map = new Map<string, TrendingAdBoost>();
    const list = monetization?.trendingBoosts ?? [];
    for (const boost of list) {
      if (boost.status !== 'Active') continue;
      const existing = map.get(boost.articleId);
      if (!existing || boost.boostScore > existing.boostScore) {
        map.set(boost.articleId, boost);
      }
    }
    return map;
  }, [monetization?.trendingBoosts]);

  const continentalRankByArticleId = useMemo(() => {
    const map = new Map<string, ContinentalRankedStory>();
    if (selectedContinent === 'All') return map;
    const sourceList =
      continentRankedStories.length > 0
        ? continentRankedStories
        : continentalNetwork?.continents.find((c) => c.continent === selectedContinent)?.topStories ?? [];
    for (const s of sourceList) {
      map.set(s.id, s);
    }
    return map;
  }, [selectedContinent, continentRankedStories, continentalNetwork]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = articles.filter((article) => {
      const matchesCategory =
        selectedCategory === 'All'
          ? true
          : selectedCategory === 'Saved'
            ? savedArticleIds.includes(article.id)
            : article.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        article.title.toLowerCase().includes(q) ||
        article.deck.toLowerCase().includes(q) ||
        article.bureau.toLowerCase().includes(q) ||
        article.author.toLowerCase().includes(q) ||
        article.category.toLowerCase().includes(q)
      );
    });
    return [...matched].sort((a, b) => {
      const boostA = activeBoostByArticleId.get(a.id)?.boostScore ?? 0;
      const boostB = activeBoostByArticleId.get(b.id)?.boostScore ?? 0;
      if (selectedContinent !== 'All') {
        const scoreA = boostA + (continentalRankByArticleId.get(a.id)?.trendScore ?? 0);
        const scoreB = boostB + (continentalRankByArticleId.get(b.id)?.trendScore ?? 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
      }
      return boostB - boostA;
    });
  }, [
    articles,
    selectedCategory,
    savedArticleIds,
    searchQuery,
    activeBoostByArticleId,
    selectedContinent,
    continentalRankByArticleId
  ]);

  const investigationArticles = useMemo(
    () =>
      articles
        .filter((article) => article.category === 'Investigations' || article.tier === 'wire')
        .slice(0, 8),
    [articles]
  );

  const allPostReels = useMemo(() => {
    const serverReels = revenueEngine?.reels ?? [];
    const byArticleId = new Map<string, VideoReelItem>();
    for (const r of serverReels) {
      if (r.linkedArticleId && !byArticleId.has(r.linkedArticleId)) {
        byArticleId.set(r.linkedArticleId, r);
      }
    }
    const merged: VideoReelItem[] = [...serverReels];
    articles.forEach((article, idx) => {
      if (!byArticleId.has(article.id)) {
        const built = buildArticleReel(article, idx);
        byArticleId.set(article.id, built);
        merged.push(built);
      }
    });
    return merged.length > 0 ? merged : buildAllPostReels(articles);
  }, [revenueEngine?.reels, articles]);

  const reelsByArticleId = useMemo(() => {
    const map = new Map<string, VideoReelItem>();
    for (const reel of allPostReels) {
      if (reel.linkedArticleId && !map.has(reel.linkedArticleId)) {
        map.set(reel.linkedArticleId, reel);
      }
    }
    return map;
  }, [allPostReels]);

  const openReelPlayer = useCallback(
    (reel: VideoReelItem, article?: NewsArticle) => {
      setActiveArticle(null);
      setActiveReelPlayer({ reel, article });
    },
    []
  );

  const activeReelCommercial = useMemo<ActiveCommercialSlot | null>(() => {
    if (!activeReelPlayer) return null;
    const embedded = (activeReelPlayer.reel as { activeCommercial?: ActiveCommercialSlot | null })
      .activeCommercial;
    if (embedded) return embedded;
    const campaigns = commercialData?.activeCampaigns ?? [];
    const bracket =
      activeReelPlayer.reel.durationBracket ??
      (activeReelPlayer.reel.durationSec < 60 ? 'beneath_1m' : 'above_1m_to_2m');
    const matched = campaigns.find(
      (c) =>
        c.escrowRemainingUsd > 0 &&
        (c.targetBracket === 'all' || c.targetBracket === bracket) &&
        (c.targetCategory === 'All' || c.targetCategory === activeReelPlayer.reel.category)
    );
    return matched ?? null;
  }, [activeReelPlayer, commercialData?.activeCampaigns]);

  const handleCopyChecksum = async () => {
    try {
      await navigator.clipboard.writeText(apkInfo.sha256);
      setHashCopied(true);
      window.setTimeout(() => setHashCopied(false), 2200);
    } catch {
      setHashCopied(false);
    }
  };

  const handleApkDownloadClick = () => {
    setApkInfo((prev) => ({ ...prev, downloadsCount: prev.downloadsCount + 1 }));
    setDownloadFeedback(`Downloading ${apkInfo.filename} (${apkInfo.sizeFormatted})…`);
    window.setTimeout(() => setDownloadFeedback(null), 4000);
    void recordRevenueClick('app_apk', 'android_apk', 'apk-download', apkInfo.filename);
  };

  const handleSubmitToSearchEngines = async () => {
    setSubmittingSearchEngines(true);
    setSearchSubmitError(null);
    try {
      const res = await apiFetch('/api/submit-search-engines', { method: 'POST' });
      const data = await safeReadJson<SearchSubmitResponse>(res);
      if (!res.ok) {
        throw new Error('Failed to submit search engine broadcast.');
      }
      setSearchSubmitResult(data);
    } catch (err: unknown) {
      setSearchSubmitError(
        err instanceof Error ? err.message : 'Unable to reach IndexNow submission handler.'
      );
    } finally {
      setSubmittingSearchEngines(false);
    }
  };

  const handlePressSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormReceipt(null);

    if (formName.trim().length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formEmail.trim())) {
      setFormError('Please enter a valid work or press email address.');
      return;
    }
    if (formMessage.trim().length < 10) {
      setFormError('Please include at least 10 characters in your inquiry or dispatch note.');
      return;
    }

    setFormSubmitting(true);
    try {
      const res = await apiFetch('/api/press-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName,
          email: formEmail,
          organization: formOrg,
          inquiryType: formType,
          message: formMessage
        })
      });
      const payload = await safeReadJson<{ error?: string; referenceId: string; message: string }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Submission failed');
      }
      setFormReceipt({
        referenceId: payload.referenceId,
        message: payload.message
      });
      setFormName('');
      setFormEmail('');
      setFormOrg('');
      setFormMessage('');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to send inquiry.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleAlertSubscribe = async (e: FormEvent) => {
    e.preventDefault();
    setAlertFeedback(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail.trim())) {
      setAlertFeedback({ type: 'error', text: 'Enter a valid email address for breaking alerts.' });
      return;
    }
    setAlertSubmitting(true);
    try {
      const res = await apiFetch('/api/alerts/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: alertEmail.trim(), catalog: alertCatalog })
      });
      const payload = await safeReadJson<{ error?: string; message?: string }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not activate breaking alerts.');
      }
      setAlertEmail('');
      setAlertFeedback({ type: 'success', text: payload.message as string });
      refreshEmailAlertsOverview();
      refreshCreatorProfile();
    } catch (err: unknown) {
      setAlertFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to subscribe right now.'
      });
    } finally {
      setAlertSubmitting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FBF9F5] dark:bg-[#0D0D0C] text-[#141413] dark:text-[#F5F3EE] flex flex-col">
        <header className="border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
            <span className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-[#141413] dark:text-[#F5F3EE]">
              News Hub 24+
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#FBBF24]" /> : <Moon className="w-3.5 h-3.5 text-[#44403C]" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="max-w-md w-full p-8 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md text-center space-y-2">
            <p className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
              Verifying Active Session
            </p>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
              Checking authentication credentials before opening News Hub 24+…
            </p>
          </div>
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div id="top" className="min-h-screen bg-[#FBF9F5] dark:bg-[#0D0D0C] text-[#141413] dark:text-[#F5F3EE] transition-colors duration-150 flex flex-col">
        <header className="sticky top-0 z-40 bg-[#FBF9F5]/95 dark:bg-[#0D0D0C]/95 backdrop-blur-sm border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
            <span className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-[#141413] dark:text-[#F5F3EE] whitespace-nowrap shrink-0">
              News Hub 24+
            </span>

            <span className="hidden sm:inline text-xs font-mono text-[#57534E] dark:text-[#A8A29E] truncate">
              {domainConfig?.config.primaryDomain ?? 'newshub24plus.com'} · Sign-In Dashboard
            </span>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-pressed={theme === 'dark'}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:bg-[#F5F2EB] dark:hover:bg-[#262420] transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#44403C]" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1">
          <Suspense
            fallback={
              <div className="max-w-md mx-auto px-4 py-16 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                Loading sign-in portal…
              </div>
            }
          >
            <AccountAuthPage
              user={null}
              authReady={authReady}
              initialMode={accountMode === 'signup' ? 'signup' : accountMode === 'logout' ? 'logout' : 'login'}
              primaryDomain={domainConfig?.config.primaryDomain ?? 'newshub24plus.com'}
              requireAuthGate={true}
              externalLoggedOutReceipt={lastLoggedOutReceipt}
              onLoggedOut={(receipt) => setLastLoggedOutReceipt(receipt)}
              onBackToStories={() => {}}
              onOpenUpdatesWallet={() => {}}
              onModeChanged={(nextMode) => {
                setAccountMode(nextMode);
              }}
            />
          </Suspense>
        </main>

        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div id="top" className="min-h-screen bg-[#FBF9F5] dark:bg-[#0D0D0C] text-[#141413] dark:text-[#F5F3EE] transition-colors duration-150">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#FBF9F5]/95 dark:bg-[#0D0D0C]/95 backdrop-blur-sm border-b border-[#E5E2DC] dark:border-[#2C2A26]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              openStoriesFrontPage();
            }}
            className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-[#141413] dark:text-[#F5F3EE] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#991B1B]"
          >
            News Hub 24+
          </a>

          {/* Zone 2: Single-line navigation links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden lg:flex items-center gap-4 text-sm font-medium text-[#44403C] dark:text-[#D6D3CD]"
          >
            <a
              href="#top-stories"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('top-stories');
              }}
              className="hover:text-[#141413] dark:hover:text-[#F5F3EE] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Top Stories
            </a>
            <a
              href="#world-wire"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('world-wire');
              }}
              className="hover:text-[#141413] dark:hover:text-[#F5F3EE] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              World Wire
            </a>
            <a
              href="#story-reels"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('story-reels');
              }}
              className="hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Reels
            </a>
            <a
              href="#business-model"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('business-model');
              }}
              className="hidden xl:inline-block hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Commercial &amp; Model
            </a>
            <a
              href="#investigations"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('investigations');
              }}
              className="hidden xl:inline-block hover:text-[#141413] dark:hover:text-[#F5F3EE] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Investigations
            </a>
            <a
              href="#follow-alerts"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('follow-alerts');
              }}
              className="hidden xl:inline-block hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Alerts
            </a>
            <button
              type="button"
              onClick={() => openUpdatesFolder('creator-profile')}
              className="hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Wallet
            </button>
            <button
              type="button"
              onClick={() => openUpdatesFolder()}
              className={`inline-flex items-center gap-1.5 hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'updates' ? 'font-semibold text-[#991B1B] dark:text-[#F87171] underline' : ''
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Updates</span>
            </button>
            <button
              type="button"
              onClick={() => openAccountPage(firebaseUser ? 'logout' : 'login')}
              className={`hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'account' ? 'font-semibold text-[#991B1B] dark:text-[#F87171] underline' : ''
              }`}
            >
              {firebaseUser ? 'Account · Log Out' : 'Log In / Sign Up'}
            </button>
          </nav>

          {/* Zone 3: Theme toggle + Standalone PWA Install + Updates Folder Switch + Mobile Menu Trigger */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={theme === 'dark'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:bg-[#F5F2EB] dark:hover:bg-[#262420] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991B1B]"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#FBBF24]" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#44403C]" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => (activeView === 'updates' ? openStoriesFrontPage() : openUpdatesFolder())}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#991B1B] ${
                activeView === 'updates'
                  ? 'text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] hover:bg-[#F5F2EB]'
                  : 'text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{activeView === 'updates' ? 'Front Page Stories' : 'Updates Folder'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 border border-[#D6D1C7] dark:border-[#3A3732] rounded-md bg-white dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE]"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="lg:hidden border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#141413] px-4 py-4 flex flex-col gap-3 text-sm font-medium text-[#292524] dark:text-[#E5E2DC]"
          >
            <a
              href="#top-stories"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('top-stories');
              }}
              className="py-1.5"
            >
              Top Stories
            </a>
            <a
              href="#world-wire"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('world-wire');
              }}
              className="py-1.5"
            >
              World Wire
            </a>
            <a
              href="#story-reels"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('story-reels');
              }}
              className="py-1.5 text-[#991B1B] dark:text-[#F87171]"
            >
              Story Reels (&lt;1m &amp; 1m–2m)
            </a>
            <a
              href="#business-model"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('business-model');
              }}
              className="py-1.5"
            >
              Commercials &amp; Business Model
            </a>
            <a
              href="#investigations"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('investigations');
              }}
              className="py-1.5"
            >
              Investigations
            </a>
            <a
              href="#follow-alerts"
              onClick={(e) => {
                e.preventDefault();
                openStoriesFrontPage('follow-alerts');
              }}
              className="py-1.5"
            >
              Follow &amp; Email Alerts
            </a>
            <button
              type="button"
              onClick={() => openUpdatesFolder('creator-profile')}
              className="py-1.5 text-left font-medium text-[#141413] dark:text-[#F5F3EE]"
            >
              Creator Profile &amp; Wallet
            </button>
            <button
              type="button"
              onClick={() => openUpdatesFolder()}
              className="py-1.5 text-left inline-flex items-center gap-2 font-semibold text-[#991B1B] dark:text-[#F87171]"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Open Separate Updates Folder</span>
            </button>
            <div className="pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26] flex items-center gap-4">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => openAccountPage('logout')}
                  className="py-1.5 text-left font-semibold text-[#991B1B] dark:text-[#F87171]"
                >
                  Account &amp; Log Out ({firebaseUser.email ?? 'Member'})
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => openAccountPage('login')}
                    className="py-1.5 text-left font-semibold text-[#141413] dark:text-[#F5F3EE]"
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => openAccountPage('signup')}
                    className="py-1.5 text-left font-semibold text-[#991B1B] dark:text-[#F87171]"
                  >
                    Sign Up
                  </button>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      {serverWakeState.booting && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-[#FDE68A] dark:border-[#78350F] bg-[#FFFBEB] dark:bg-[#1F1809] px-4 sm:px-8 py-2 text-xs font-mono text-[#92400E] dark:text-[#FCD34D]"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              Waking live server · Retry attempt {serverWakeState.attempt}
              {serverWakeState.delayMs ? ` (backoff ${serverWakeState.delayMs}ms)` : ''}
              {serverWakeState.reason ? ` · ${serverWakeState.reason}` : ''}
            </span>
            <span>Auto-retrying JSON connection…</span>
          </div>
        </div>
      )}

      {/* Clean Stories Edition Ribbon */}
      <div className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#141413]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E] dark:text-[#A8A29E]">
            <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
              {domainConfig?.config.primaryDomain ?? 'newshub24plus.com'} ·{' '}
              {activeView === 'account'
                ? 'Member Account'
                : activeView === 'updates'
                  ? 'Updates & Creator Studio'
                  : activeView === 'starter'
                    ? 'Express Starter Website'
                    : 'Front Page Stories'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Friday, November 13, 2026</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => (activeView === 'updates' ? openStoriesFrontPage() : openUpdatesFolder())}
              className="inline-flex items-center gap-1 font-medium text-[#991B1B] dark:text-[#F87171] hover:underline underline-offset-4"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{activeView === 'updates' ? 'Return to Front Page Stories' : 'Open Updates Folder'}</span>
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => (activeView === 'starter' ? openStoriesFrontPage() : openStarterWebsitePage())}
              className="font-medium text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4"
            >
              {activeView === 'starter' ? 'Front Page' : 'Express Starter (/api/items)'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => openAccountPage(firebaseUser ? 'logout' : 'login')}
              className="font-medium text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4"
            >
              {firebaseUser ? 'Account · Log Out' : 'Log In / Sign Up'}
            </button>
          </div>

          {activeView === 'stories' && (
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#78716C] dark:text-[#A8A29E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search headlines, catalogs, bureaus..."
                aria-label="Search headlines, catalogs, bureaus"
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] dark:placeholder:text-[#A8A29E] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Breaking News Banner pulling top-most article marked as breaking */}
      {activeView === 'stories' && (
        <BreakingNewsBanner articles={articles} onSelectArticle={openArticle} />
      )}

      {/* Download confirmation toast */}
      {downloadFeedback && (
        <div
          role="status"
          className="fixed top-20 right-5 z-50 px-4 py-3 bg-[#141413] dark:bg-[#F5F3EE] text-[#FBF9F5] dark:text-[#141413] text-xs font-medium rounded-md shadow-lg border border-[#292524] dark:border-[#D6D1C7]"
        >
          {downloadFeedback}
        </div>
      )}

      {/* Email Alert Unsubscribe Confirmation */}
      {unsubscribeBanner && (
        <div
          role="status"
          className="bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#DFDBD2] dark:border-[#2E2C28] px-4 sm:px-8 py-3"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-xs text-[#141413] dark:text-[#F5F3EE]">
            <span>{unsubscribeBanner}</span>
            <button
              type="button"
              onClick={() => setUnsubscribeBanner(null)}
              className="font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Story published confirmation toast */}
      {publishNotice && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-50 px-4 py-3 bg-[#14532D] text-white text-xs font-medium rounded-md shadow-lg border border-[#166534]"
        >
          {publishNotice}
        </div>
      )}

      <main>
        {activeView === 'account' ? (
          <Suspense
            fallback={
              <div className="max-w-3xl mx-auto px-4 py-12 text-xs text-[#57534E] dark:text-[#A8A29E]">
                Loading account portal…
              </div>
            }
          >
            <AccountAuthPage
              user={firebaseUser}
              authReady={authReady}
              initialMode={accountMode}
              primaryDomain={domainConfig?.config.primaryDomain ?? 'newshub24plus.com'}
              externalLoggedOutReceipt={lastLoggedOutReceipt}
              onLoggedOut={(receipt) => setLastLoggedOutReceipt(receipt)}
              onBackToStories={() => openStoriesFrontPage()}
              onOpenUpdatesWallet={() => openUpdatesFolder('creator-profile')}
              onModeChanged={(nextMode) => {
                setAccountMode(nextMode);
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.set('view', 'account');
                  url.searchParams.set('mode', nextMode);
                  url.hash = `#${nextMode}`;
                  window.history.replaceState({}, '', url.toString());
                }
              }}
            />
          </Suspense>
        ) : activeView === 'starter' ? (
          <Suspense
            fallback={
              <div className="max-w-5xl mx-auto px-4 py-12 text-xs text-[#57534E] dark:text-[#A8A29E]">
                Loading Express Starter…
              </div>
            }
          >
            <StarterWebsitePage onBackToStories={() => openStoriesFrontPage()} />
          </Suspense>
        ) : activeView === 'updates' ? (
          <Suspense
            fallback={
              <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 text-xs text-[#57534E] dark:text-[#A8A29E]">
                Loading Updates Folder &amp; Dashboards…
              </div>
            }
          >
            <UpdatesFolderHub
            onBackToStories={() => openStoriesFrontPage()}
            targetHash={pendingUpdatesHash}
            articles={articles}
            onOpenArticle={openArticle}
            creatorProfile={creatorProfile}
            creatorProfileLoading={creatorProfileLoading}
            setCreatorProfile={setCreatorProfile}
            onRefreshCreatorProfile={refreshCreatorProfile}
            trendsRefreshKey={trendsRefreshKey}
            bumpTrendsRefreshKey={() => setTrendsRefreshKey((k) => k + 1)}
            revenueEngine={revenueEngine}
            setRevenueEngine={setRevenueEngine}
            recordRevenueClick={recordRevenueClick}
            recordVideoWatch={recordVideoWatch}
            onWithdrawSuccess={handleWithdrawSuccess}
            onOpenUploadModal={() => setUploadVideoModalOpen(true)}
            onDeleteUploadedVideo={handleDeleteUploadedVideo}
            featuredReelId={featuredReelId}
            platformThresholds={platformThresholds}
            setPlatformThresholds={setPlatformThresholds}
            analytics={analytics}
            analyticsLoading={analyticsLoading}
            monetization={monetization}
            setMonetization={setMonetization}
            onSelectPlan={(plan, cycle) => setCheckoutTarget({ plan, cycle })}
            onPayoutUpdated={handlePayoutUpdated}
            onCheckoutSuccess={handleCheckoutSuccess}
            ownerPayouts={ownerPayouts}
            setOwnerPayouts={setOwnerPayouts}
            refreshOwnerPayouts={refreshOwnerPayouts}
            rewardsData={rewardsData}
            setRewardsData={setRewardsData}
            refreshRewardsSummary={refreshRewardsSummary}
            notificationsState={notificationsState}
            setNotificationsState={setNotificationsState}
            refreshNotifications={refreshNotifications}
            communityState={communityState}
            setCommunityState={setCommunityState}
            continentalNetwork={continentalNetwork}
            onContinentalNetworkUpdated={(next) => {
              setContinentalNetwork(next);
              void refreshCommunityState();
              refreshCreatorProfile();
            }}
            emailAlertsOverview={emailAlertsOverview}
            onRefreshEmailAlerts={refreshEmailAlertsOverview}
            deployStatus={deployStatus}
            refreshDeployStatus={refreshDeployStatus}
            autoUpdateStatus={autoUpdateStatus}
            onAutoUpdateUpdated={(next) => {
              setAutoUpdateStatus(next);
              void refreshDeployStatus();
            }}
            onOpenPublishModal={() => setPublishModalOpen(true)}
            onOpenAiNewsroom={() => setAiNewsroomOpen(true)}
            onOpenNotificationCenter={() => setNotificationCenterOpen(true)}
            onOpenSeoSettings={() => setSeoSettingsModalOpen(true)}
            onOpenTipBot={() => setTipBotOpen(true)}
            onInspectEndpoint={setInspectorTarget}
            frontPageDbInfo={frontPageDbInfo}
            base44AppUrl={base44Link.base44AppUrl}
            onBase44UrlUpdated={(nextUrl) =>
              setBase44Link((prev) => ({
                ...prev,
                base44AppUrl: nextUrl,
                isCustomAppUrl: true
              }))
            }
            apkInfo={apkInfo}
            apkInfoLoading={apkInfoLoading}
            hashCopied={hashCopied}
            onCopyChecksum={handleCopyChecksum}
            onApkDownloadClick={handleApkDownloadClick}
            onOpenApkInspection={() => setApkInspectionModalOpen(true)}
            domainConfig={domainConfig}
            onDomainUpdated={(nextConfig) => {
              setDomainConfig((prev) => (prev ? { ...prev, config: nextConfig } : null));
              apiFetch('/api/domain-config')
                .then((res) => (res.ok ? safeReadJsonOrNull<DomainConfigResponse>(res) : null))
                .then((fresh: DomainConfigResponse | null) => {
                  if (fresh) setDomainConfig(fresh);
                })
                .catch(() => {});
            }}
            submittingSearchEngines={submittingSearchEngines}
            onSubmitToSearchEngines={handleSubmitToSearchEngines}
            searchSubmitError={searchSubmitError}
            searchSubmitResult={searchSubmitResult}
            searchVisibilityAudit={searchVisibilityAudit}
            onRefreshSearchVisibilityAudit={refreshSearchVisibilityAudit}
            onSearchVisibilityAuditUpdated={setSearchVisibilityAudit}
            searchStatus={searchStatus}
            formName={formName}
            onFormNameChange={setFormName}
            formEmail={formEmail}
            onFormEmailChange={setFormEmail}
            formOrg={formOrg}
            onFormOrgChange={setFormOrg}
            formType={formType}
            onFormTypeChange={setFormType}
            formMessage={formMessage}
            onFormMessageChange={setFormMessage}
            formSubmitting={formSubmitting}
            formError={formError}
            formReceipt={formReceipt}
            onPressSubmit={handlePressSubmit}
          />
          </Suspense>
        ) : (
          <>
        {/* SECTION 1: BROADSHEET FRONT PAGE STORIES */}
        <section id="top-stories" className="max-w-7xl mx-auto px-4 sm:px-8 pt-8 pb-12 sm:pt-12 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Tier 1 Lead Story */}
            <div className="lg:col-span-8 flex flex-col justify-between pb-8 lg:pb-0 border-b lg:border-b-0 lg:border-r border-[#E5E2DC] dark:border-[#2C2A26] lg:pr-10">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-3">
                  <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">{leadArticle.kicker}</span>
                  <span aria-hidden="true">·</span>
                  <span>{leadArticle.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{calculateEstimatedReadTime(leadArticle).summary}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{leadArticle.views.toLocaleString()} views</span>
                </div>

                <h1 className="font-serif text-3xl sm:text-5xl font-bold text-[#141413] dark:text-[#F5F3EE] leading-[1.08] tracking-tight mb-4 max-w-3xl">
                  {leadArticle.title}
                </h1>

                <p className="text-base sm:text-lg text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-6 max-w-2xl">
                  {leadArticle.deck}
                </p>

                <div className="overflow-hidden rounded-md border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#EFECE6] dark:bg-[#1F1E1B] mb-3">
                  <EditorialImage
                    imageKey={leadArticle.imageKey || 'hero_lead_summit'}
                    alt={leadArticle.figureCaption || leadArticle.title}
                    className="aspect-video"
                  />
                </div>
                {leadArticle.figureCaption && (
                  <p className="text-xs font-serif italic text-[#57534E] dark:text-[#A8A29E] mb-6">
                    {leadArticle.figureCaption}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
                <div className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedAuthor({
                        name: leadArticle.author,
                        role: leadArticle.authorRole,
                        bureau: leadArticle.bureau
                      })
                    }
                    className="font-semibold text-[#141413] dark:text-[#F5F3EE] underline decoration-[#D6D1C7] dark:decoration-[#57534E] underline-offset-4 hover:text-[#991B1B] dark:hover:text-[#F87171] hover:decoration-[#991B1B] transition-colors"
                  >
                    {leadArticle.author}
                  </button>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>{leadArticle.bureau}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <time dateTime={leadArticle.publishedAt} className="font-mono tabular-nums">
                    {leadArticle.displayDate}
                  </time>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {(() => {
                    const leadReel = reelsByArticleId.get(leadArticle.id) ?? buildArticleReel(leadArticle, 0);
                    return (
                      <button
                        type="button"
                        onClick={() => openReelPlayer(leadReel, leadArticle)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span className="font-mono tabular-nums">
                          Watch Reel ({Math.floor(leadReel.durationSec / 60)}:
                          {String(Math.round(leadReel.durationSec) % 60).padStart(2, '0')})
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => toggleSaveArticle(leadArticle.id)}
                    aria-pressed={savedArticleIds.includes(leadArticle.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      savedArticleIds.includes(leadArticle.id)
                        ? 'text-[#991B1B] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                        : 'text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border-[#D6D1C7] dark:border-[#3A3732] hover:bg-[#F5F2EB] dark:hover:bg-[#242320]'
                    }`}
                  >
                    {savedArticleIds.includes(leadArticle.id) ? (
                      <BookmarkCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                    <span>{savedArticleIds.includes(leadArticle.id) ? 'Saved' : 'Save for Later'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openArticle(leadArticle)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Read Full Dispatch</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Tier 2 Secondary Features */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-6">
              <div>
                <h2 className="font-serif text-lg font-semibold text-[#141413] dark:text-[#F5F3EE] pb-3 border-b border-[#141413] dark:border-[#3A3732]">
                  Latest Global Dispatches
                </h2>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {secondaryFeatures.map((story) => (
                    <article key={story.id} className="py-5 first:pt-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1.5">
                        <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">{story.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{story.bureau}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{calculateEstimatedReadTime(story).shortLabel}</span>
                      </div>
                      <h3 className="font-serif text-xl font-semibold text-[#141413] dark:text-[#F5F3EE] leading-snug mb-2">
                        <button
                          type="button"
                          onClick={() => openArticle(story)}
                          className="text-left hover:text-[#991B1B] dark:hover:text-[#F87171] transition-colors"
                        >
                          {story.title}
                        </button>
                      </h3>
                      <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-2.5">
                        {story.deck}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#78716C] dark:text-[#A8A29E] font-mono tabular-nums">
                        <span>{story.displayDate} · {story.views.toLocaleString()} views</span>
                        <div className="flex items-center gap-3">
                          {(() => {
                            const storyReel = reelsByArticleId.get(story.id) ?? buildArticleReel(story, 1);
                            return (
                              <button
                                type="button"
                                onClick={() => openReelPlayer(storyReel, story)}
                                className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline whitespace-nowrap shrink-0"
                              >
                                <Film className="w-3 h-3" />
                                <span>
                                  Reel {Math.floor(storyReel.durationSec / 60)}:
                                  {String(Math.round(storyReel.durationSec) % 60).padStart(2, '0')}
                                </span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => toggleSaveArticle(story.id)}
                            aria-pressed={savedArticleIds.includes(story.id)}
                            className={`inline-flex items-center gap-1 font-sans text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              savedArticleIds.includes(story.id)
                                ? 'text-[#991B1B] dark:text-[#F87171]'
                                : 'text-[#44403C] dark:text-[#D6D3CD] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                            }`}
                          >
                            {savedArticleIds.includes(story.id) ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                            <span>{savedArticleIds.includes(story.id) ? 'Saved' : 'Save'}</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: WORLD WIRE & STORY CATALOGS */}
        <section id="world-wire" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413]">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-16">
            <div className="flex flex-col gap-5 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1.5">
                    Continuous Wire &amp; Reader Editions
                  </p>
                  <h2 className="font-serif text-2xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                    World Wire &amp; Story Catalogs
                  </h2>
                </div>

                <span className="text-xs font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                  {filteredArticles.length} {filteredArticles.length === 1 ? 'story' : 'stories'}
                </span>
              </div>

              {/* Interactive Catalog Filter Tabs */}
              <div
                role="tablist"
                aria-label="Filter stories by catalog"
                className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
              >
                {CATEGORIES.map((category) => {
                  const active = selectedCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedCategory(category)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] shadow-xs font-semibold'
                          : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                      }`}
                    >
                      <span>{category}</span>
                      {category === 'Saved' && savedArticleIds.length > 0 && (
                        <span className="font-mono text-[11px] tabular-nums opacity-80">
                          ({savedArticleIds.length})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {/* Continental Trending Feed Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 font-medium text-[#57534E] dark:text-[#A8A29E] mr-1">
                    <Globe2 className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                    <span>Continental Feed:</span>
                  </span>
                  {(['All', 'Europe', 'Africa', 'America', 'Asia'] as const).map((region) => {
                    const active = selectedContinent === region;
                    const count =
                      region === 'All'
                        ? continentalNetwork?.totals.totalFollowers ?? 0
                        : continentalNetwork?.continents.find((c) => c.continent === region)?.followerCount ?? 0;
                    return (
                      <button
                        key={region}
                        type="button"
                        onClick={() => setSelectedContinent(region)}
                        aria-pressed={active}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          active
                            ? 'bg-[#991B1B] text-white border-[#991B1B] dark:bg-[#DC2626] dark:border-[#DC2626] font-semibold'
                            : 'bg-[#FBF9F5] dark:bg-[#1C1B19] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#991B1B]'
                        }`}
                      >
                        {region === 'All' ? 'All Regions' : region}
                        {count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                {selectedContinent !== 'All' && (
                  <a
                    href={`/rss/${selectedContinent.toLowerCase()}.xml`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-[11px] text-[#991B1B] dark:text-[#F87171] hover:underline underline-offset-4 whitespace-nowrap"
                  >
                    {selectedContinent} RSS Feed →
                  </a>
                )}
              </div>
            </div>

            {filteredArticles.length === 0 ? (
              <div className="py-16 text-center border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <p className="font-serif text-xl text-[#141413] dark:text-[#F5F3EE] mb-2">
                  {selectedCategory === 'Saved' && !searchQuery
                    ? 'No saved stories yet'
                    : `No dispatches match ${searchQuery ? `“${searchQuery}”` : selectedCategory}`}
                </p>
                <p className="text-sm text-[#57534E] dark:text-[#A8A29E] mb-5">
                  {selectedCategory === 'Saved' && !searchQuery
                    ? 'Click “Save for Later” on any story card to bookmark it for offline or later reading.'
                    : 'Reset your story catalog filters to view all dispatches.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('All');
                      setSelectedContinent('All');
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#242320] rounded-md hover:bg-[#292524] transition-colors"
                  >
                    {selectedCategory === 'Saved' ? 'Browse All Stories' : 'Reset Filters'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10 pt-8">
                {filteredArticles.map((article) => {
                  const continentRank = continentalRankByArticleId.get(article.id);
                  return (
                  <article
                    key={article.id}
                    className="flex flex-col justify-between pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]"
                  >
                    <div>
                      {article.imageKey && (
                        <button
                          type="button"
                          onClick={() => openArticle(article)}
                          className="block w-full overflow-hidden rounded-md border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#EFECE6] dark:bg-[#1F1E1B] mb-4 text-left"
                        >
                          <EditorialImage
                            imageKey={article.imageKey}
                            alt={article.figureCaption || article.title}
                            className="aspect-[4/3] hover:scale-[1.02] transition-transform duration-200"
                          />
                        </button>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-2">
                        {continentRank && (
                          <>
                            <span className="font-mono font-semibold text-[#991B1B] dark:text-[#F87171] tabular-nums">
                              Trending #{continentRank.feedRank} in {selectedContinent} · Score {continentRank.trendScore}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {activeBoostByArticleId.get(article.id) && (
                          <>
                            <span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">
                              Promoted Trending
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">{article.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{article.bureau}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{calculateEstimatedReadTime(article).summary}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{article.views.toLocaleString()} views</span>
                      </div>

                      <h3 className="font-serif text-xl font-semibold text-[#141413] dark:text-[#F5F3EE] leading-snug mb-2">
                        <button
                          type="button"
                          onClick={() => openArticle(article)}
                          className="text-left hover:text-[#991B1B] dark:hover:text-[#F87171] transition-colors"
                        >
                          {article.title}
                        </button>
                      </h3>

                      <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-4">
                        {article.deck}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#A8A29E]">
                      <span className="truncate">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedAuthor({
                              name: article.author,
                              role: article.authorRole,
                              bureau: article.bureau
                            })
                          }
                          className="font-medium text-[#292524] dark:text-[#D6D3CD] hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-4 transition-colors"
                        >
                          {article.author}
                        </button>
                        {article.isUserPublished ? ' · Reader Edition' : ''}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {(() => {
                          const cardReel = reelsByArticleId.get(article.id) ?? buildArticleReel(article, 0);
                          return (
                            <button
                              type="button"
                              onClick={() => openReelPlayer(cardReel, article)}
                              title="Play <= 2m Story Reel"
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border text-[#991B1B] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] hover:bg-[#FEE2E2] dark:hover:bg-[#3A1B1B] transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums"
                            >
                              <Film className="w-3 h-3" />
                              <span>
                                {Math.floor(cardReel.durationSec / 60)}:
                                {String(Math.round(cardReel.durationSec) % 60).padStart(2, '0')}
                              </span>
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => void handleReactToArticle(article.id, 'support')}
                          title="React to this post"
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border text-[#44403C] dark:text-[#D6D3CD] bg-[#FBF9F5] dark:bg-[#1C1B19] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums"
                        >
                          <ThumbsUp className="w-3 h-3 text-[#991B1B] dark:text-[#F87171]" />
                          <span>{communityState?.reactionsByArticle[article.id]?.total ?? 0}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSaveArticle(article.id)}
                          aria-pressed={savedArticleIds.includes(article.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            savedArticleIds.includes(article.id)
                              ? 'text-[#991B1B] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                              : 'text-[#44403C] dark:text-[#D6D3CD] bg-[#FBF9F5] dark:bg-[#1C1B19] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#141413] dark:hover:border-[#F5F3EE]'
                          }`}
                        >
                          {savedArticleIds.includes(article.id) ? (
                            <BookmarkCheck className="w-3.5 h-3.5" />
                          ) : (
                            <Bookmark className="w-3.5 h-3.5" />
                          )}
                          <span>{savedArticleIds.includes(article.id) ? 'Saved' : 'Save'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShareArticle(article)}
                          aria-label={`Share ${article.title}`}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            sharedArticleId === article.id
                              ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                              : 'text-[#44403C] dark:text-[#D6D3CD] bg-[#FBF9F5] dark:bg-[#1C1B19] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#141413] dark:hover:border-[#F5F3EE]'
                          }`}
                        >
                          {sharedArticleId === article.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                          <span>{sharedArticleId === article.id ? 'Shared' : 'Share'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openArticle(article)}
                          className="font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] transition-colors whitespace-nowrap shrink-0 ml-0.5"
                        >
                          Read →
                        </button>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 3: INVESTIGATIONS & SPECIAL DOSSIERS */}
        <section id="investigations" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
              <div className="lg:col-span-4">
                <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-2">Editorial Desk</p>
                <h2 className="font-serif text-2xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-4">
                  Investigative Dossiers &amp; Wire Briefs
                </h2>
                <p className="text-sm sm:text-base text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-6">
                  Long-horizon reporting audited against primary maritime logs, municipal filings, and signed field telemetry before syndication.
                </p>
                <a
                  href="/rss.xml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4"
                >
                  <span>Subscribe via RSS 2.0 Wire Feed</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="lg:col-span-8 divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] border-t border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                {investigationArticles.map((item, idx) => (
                  <article
                    key={item.id}
                    className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1.5">
                        <span className="font-mono tabular-nums text-[#78716C] dark:text-[#A8A29E]">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">{item.kicker}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.bureau}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{calculateEstimatedReadTime(item).shortLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{item.views.toLocaleString()} views</span>
                      </div>
                      <h3 className="font-serif text-xl font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1.5">
                        <button
                          type="button"
                          onClick={() => openArticle(item)}
                          className="text-left hover:text-[#991B1B] dark:hover:text-[#F87171] transition-colors"
                        >
                          {item.title}
                        </button>
                      </h3>
                      <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">{item.deck}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                      {(() => {
                        const dossierReel = reelsByArticleId.get(item.id) ?? buildArticleReel(item, idx);
                        return (
                          <button
                            type="button"
                            onClick={() => openReelPlayer(dossierReel, item)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <Film className="w-3.5 h-3.5" />
                            <span className="font-mono tabular-nums">
                              Reel ({Math.floor(dossierReel.durationSec / 60)}:
                              {String(Math.round(dossierReel.durationSec) % 60).padStart(2, '0')})
                            </span>
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => openArticle(item)}
                        className="px-4 py-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors whitespace-nowrap shrink-0"
                      >
                        Open Dossier
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: FOLLOWER ACCESS & EMAIL STORY ALERTS */}
        <FollowerAlertsSection
          alertStatus={emailAlertsOverview}
          onSubscribed={() => refreshEmailAlertsOverview()}
          onNetworkFollowed={() => {
            void refreshContinentalNetwork();
            void refreshCommunityState();
            refreshCreatorProfile();
          }}
          defaultCatalog={selectedCategory}
        />

        {/* SECTION 5: STORY REELS (BENEATH & ABOVE 1M UP TO 2M) + PUBLIC COMMERCIAL & BUSINESS MODEL */}
        <PublicCommercialPortal
          data={commercialData}
          reels={allPostReels}
          articles={articles}
          onPlayReel={openReelPlayer}
          onRefreshCommercials={refreshCommercialPublic}
        />
          </>
        )}
      </main>

      {/* Quiet Stories-Focused Editorial Footer */}
      <footer className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#141413]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-[#DFDBD2] dark:border-[#2C2A26]">
            <div className="md:col-span-5">
              <p className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-2">
                News Hub 24+ ({domainConfig?.config.primaryDomain ?? 'newshub24plus.com'}) — Official Stories Edition
              </p>
              <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] leading-relaxed max-w-md mb-4">
                Independent front-page breaking stories, world wire dispatches, and investigative dossiers. All non-story operational updates are housed separately in the Updates Folder.
              </p>

              {/* Breaking Wire Email Alerts Subscription */}
              <form onSubmit={handleAlertSubscribe} noValidate className="space-y-2 max-w-md">
                <label htmlFor="breaking-alert-email" className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Breaking Story Wire Alerts
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="breaking-alert-email"
                    type="email"
                    value={alertEmail}
                    onChange={(e) => setAlertEmail(e.target.value)}
                    placeholder="reader@domain.com"
                    className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                  <select
                    aria-label="Alert catalog"
                    value={alertCatalog}
                    onChange={(e) => setAlertCatalog(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="All Dispatches">All Dispatches</option>
                    {ARTICLE_CATALOGS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={alertSubmitting}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    {alertSubmitting ? 'Saving…' : 'Subscribe'}
                  </button>
                </div>
                {alertFeedback && (
                  <p
                    role="status"
                    className={`text-xs font-medium ${
                      alertFeedback.type === 'success'
                        ? 'text-[#14532D] dark:text-[#4ADE80]'
                        : 'text-[#991B1B] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {alertFeedback.text}
                  </p>
                )}
              </form>
            </div>

            <div className="md:col-span-3">
              <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-3">Story Sections</p>
              <ul className="space-y-2 text-xs text-[#57534E] dark:text-[#A8A29E]">
                <li>
                  <a
                    href="#top-stories"
                    onClick={(e) => {
                      e.preventDefault();
                      openStoriesFrontPage('top-stories');
                    }}
                    className="hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                  >
                    Top Stories
                  </a>
                </li>
                <li>
                  <a
                    href="#world-wire"
                    onClick={(e) => {
                      e.preventDefault();
                      openStoriesFrontPage('world-wire');
                    }}
                    className="hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                  >
                    World Wire &amp; Story Catalogs
                  </a>
                </li>
                <li>
                  <a
                    href="#investigations"
                    onClick={(e) => {
                      e.preventDefault();
                      openStoriesFrontPage('investigations');
                    }}
                    className="hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                  >
                    Investigative Dossiers
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openUpdatesFolder()}
                    className="font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline"
                  >
                    Open Separate Updates Folder →
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openStarterWebsitePage()}
                    className="hover:text-[#141413] dark:hover:text-[#F5F3EE] hover:underline"
                  >
                    Express Starter Website (/api/items)
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openAccountPage(firebaseUser ? 'logout' : 'login')}
                    className="hover:text-[#141413] dark:hover:text-[#F5F3EE] hover:underline"
                  >
                    {firebaseUser ? 'Account Session & Log Out' : 'Log In / Sign Up'}
                  </button>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4">
              <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-3">Story Feeds &amp; Wire Syndication</p>
              <ul className="space-y-2 text-xs text-[#57534E] dark:text-[#A8A29E]">
                <li><a href="/rss.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">RSS 2.0 Story Feed (/rss.xml)</a></li>
                <li><a href="/rss/europe.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">Europe Trending RSS (/rss/europe.xml)</a></li>
                <li><a href="/rss/africa.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">Africa Trending RSS (/rss/africa.xml)</a></li>
                <li><a href="/rss/america.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">America Trending RSS (/rss/america.xml)</a></li>
                <li><a href="/rss/asia.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">Asia Trending RSS (/rss/asia.xml)</a></li>
                <li><a href="/atom.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">Google Discover Atom (/atom.xml)</a></li>
                <li><a href="/news-sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">Google News Sitemap (/news-sitemap.xml)</a></li>
                <li><a href="/feed.json" target="_blank" rel="noopener noreferrer" className="hover:text-[#141413] dark:hover:text-[#F5F3EE]">JSON Feed 1.1 (/feed.json)</a></li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#78716C] dark:text-[#A8A29E]">
            <span>© {autoUpdateStatus?.copyrightYear ?? new Date().getFullYear()} News Hub 24+ ({domainConfig?.config.primaryDomain ?? 'newshub24plus.com'}). All rights reserved.</span>
            <button
              type="button"
              onClick={() => openUpdatesFolder()}
              className="font-mono hover:text-[#141413] dark:hover:text-[#F5F3EE]"
            >
              Updates Folder ({frontPageDbInfo.count} indexed stories)
            </button>
          </div>
        </div>
      </footer>

      {/* Reader Modal */}
      {activeArticle && (
        <Suspense fallback={null}>
          <ArticleModal
            article={activeArticle}
            onClose={closeArticle}
            isSaved={savedArticleIds.includes(activeArticle.id)}
            onToggleSave={toggleSaveArticle}
            onSelectAuthor={(name, role, bureau) =>
              setSelectedAuthor({
                name,
                role: role || 'Correspondent',
                bureau: bureau || 'Global Desk'
              })
            }
            onReadingEngage={handleReadingEngage}
            reactionTally={communityState?.reactionsByArticle[activeArticle.id]}
            onReact={handleReactToArticle}
            onSyndicateAcrossPlatforms={handleSyndicateArticleAcrossPlatforms}
            onEmailAlertSubscribed={refreshEmailAlertsOverview}
            articleReel={reelsByArticleId.get(activeArticle.id) ?? buildArticleReel(activeArticle, 0)}
            onWatchReel={openReelPlayer}
          />
        </Suspense>
      )}

      {/* Story Reel Player Modal (Beneath & Above 1m up to 2m Max + Pre-Roll/Mid-Roll Commercials) */}
      {activeReelPlayer && (
        <Suspense fallback={null}>
          <ReelPlayerModal
            reel={activeReelPlayer.reel}
            article={activeReelPlayer.article}
            activeCommercial={activeReelCommercial}
            onClose={() => setActiveReelPlayer(null)}
            onReadArticle={(art) => {
              setActiveReelPlayer(null);
              openArticle(art);
            }}
            onBookCommercial={() => {
              setActiveReelPlayer(null);
              openStoriesFrontPage('business-model');
            }}
            onCommercialMetered={() => {
              void refreshCommercialPublic();
              refreshOwnerPayouts();
              refreshCreatorProfile();
              apiFetch('/api/revenue-engine')
                .then((r) => (r.ok ? safeReadJsonOrNull<RevenueEngineResponse>(r) : null))
                .then((d: RevenueEngineResponse | null) => {
                  if (d) setRevenueEngine(d);
                })
                .catch(() => {});
            }}
          />
        </Suspense>
      )}

      {/* Editorial Author Profile Side-View Drawer */}
      {selectedAuthor && (
        <Suspense fallback={null}>
          <AuthorProfileDrawer
            target={selectedAuthor}
            articles={articles}
            onClose={() => setSelectedAuthor(null)}
            onSelectArticle={openArticle}
          />
        </Suspense>
      )}

      {/* Publish New Story Modal */}
      {publishModalOpen && (
        <Suspense fallback={null}>
          <PublishStoryModal
            isOpen={publishModalOpen}
            defaultCategory={selectedCategory === 'Saved' ? 'All' : selectedCategory}
            onClose={() => setPublishModalOpen(false)}
            onPublished={handleStoryPublished}
          />
        </Suspense>
      )}

      {/* AI Trending Newsroom Desk Modal (World, Europe & Asia) */}
      {aiNewsroomOpen && (
        <Suspense fallback={null}>
          <AiNewsroomModal
            isOpen={aiNewsroomOpen}
            defaultCatalog={selectedCategory === 'Saved' ? 'All' : selectedCategory}
            onClose={() => setAiNewsroomOpen(false)}
            onArticlesPublished={handleAiArticlesPublished}
            onOpenArticleById={(articleId) => {
              const found = articles.find((a) => a.id === articleId);
              if (found) {
                setAiNewsroomOpen(false);
                openArticle(found);
              }
            }}
          />
        </Suspense>
      )}

      {/* APK Inspection & Changelog Modal */}
      {apkInspectionModalOpen && (
        <Suspense fallback={null}>
          <ApkInspectionModal
            isOpen={apkInspectionModalOpen}
            onClose={() => setApkInspectionModalOpen(false)}
            apkInfo={apkInfo}
            manifestFiles={APK_MANIFEST_FILES}
            releaseHistory={APK_RELEASE_HISTORY}
            onDownloadClick={handleApkDownloadClick}
          />
        </Suspense>
      )}

      {/* Live SEO / Crawler Payload Inspector */}
      {inspectorTarget && (
        <Suspense fallback={null}>
          <SeoInspectorModal
            endpointPath={inspectorTarget.path}
            label={inspectorTarget.label}
            onClose={() => setInspectorTarget(null)}
          />
        </Suspense>
      )}

      {/* Dynamic Global SEO Meta Tags Settings Modal */}
      {seoSettingsModalOpen && (
        <Suspense fallback={null}>
          <SeoSettingsModal
            isOpen={seoSettingsModalOpen}
            initialSettings={seoSettings}
            onClose={() => setSeoSettingsModalOpen(false)}
            onSaved={(nextSettings) => {
              setSeoSettings(nextSettings);
            }}
          />
        </Suspense>
      )}

      {/* Monetization Checkout & Payment Methods Modal */}
      {checkoutTarget?.plan && (
        <Suspense fallback={null}>
          <PaymentModal
            plan={checkoutTarget.plan}
            billingCycle={checkoutTarget.cycle || 'monthly'}
            paymentMethods={monetization?.paymentMethods || []}
            realCapabilities={monetization?.realCapabilities || null}
            africaFxRates={monetization?.fxRates || null}
            onClose={() => setCheckoutTarget(null)}
            onSuccess={handleCheckoutSuccess}
          />
        </Suspense>
      )}

      {/* Unlimited-Size Video Upload Modal */}
      {uploadVideoModalOpen && (
        <Suspense fallback={null}>
          <UploadVideoModal
            isOpen={uploadVideoModalOpen}
            onClose={() => setUploadVideoModalOpen(false)}
            onUploaded={handleVideoUploaded}
          />
        </Suspense>
      )}

      {/* Anonymous Confidential Tip & High-Profile Case Chatbot Modal */}
      {tipBotOpen && (
        <Suspense fallback={null}>
          <ConfidentialTipBotModal
            isOpen={tipBotOpen}
            onClose={() => setTipBotOpen(false)}
          />
        </Suspense>
      )}

      {/* Creator Revenue Milestones & Withdrawal Alert Center */}
      {notificationCenterOpen && (
        <Suspense fallback={null}>
          <CreatorNotificationCenter
            isOpen={notificationCenterOpen}
            onClose={() => setNotificationCenterOpen(false)}
            state={notificationsState}
            sseConnected={sseConnected}
            browserNotifyEnabled={browserNotifyEnabled}
            onToggleBrowserNotify={handleToggleBrowserNotify}
            onMarkRead={handleMarkNotificationRead}
            onMarkAllRead={handleMarkAllNotificationsRead}
            onClearRead={handleClearReadNotifications}
            onSaveSettings={handleSaveNotificationSettings}
          />
        </Suspense>
      )}

      {/* Live Incoming Revenue Milestone / Withdrawal Toast Alert (Updates Folder only) */}
      {activeView === 'updates' && liveToastNotification && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-50 max-w-sm w-[calc(100vw-2.5rem)] bg-white dark:bg-[#1C1B19] border border-[#141413] dark:border-[#D6D3CD] rounded-md shadow-2xl p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#065F46] dark:text-[#34D399] font-semibold">
              <Bell className="w-3.5 h-3.5" />
              <span>
                {liveToastNotification.type === 'withdrawal_processed'
                  ? 'Withdrawal Settled'
                  : liveToastNotification.verifiedRealFunds
                    ? 'Verified Revenue Alert'
                    : 'Daily Milestone Alert'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLiveToastNotification(null)}
              aria-label="Dismiss notification toast"
              className="text-[#78716C] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs font-bold text-[#141413] dark:text-[#F5F3EE] mt-1">
            {liveToastNotification.title}
          </p>
          <p className="text-xs text-[#44403C] dark:text-[#D6D3CD] mt-1 line-clamp-2">
            {liveToastNotification.message}
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLiveToastNotification(null);
                setNotificationCenterOpen(true);
              }}
              className="px-2.5 py-1 text-[11px] font-semibold bg-[#991B1B] dark:bg-[#DC2626] text-white rounded"
            >
              View Alert Center
            </button>
            <button
              type="button"
              onClick={() => {
                const targetId = liveToastNotification.id;
                setLiveToastNotification(null);
                void handleMarkNotificationRead(targetId, true);
              }}
              className="px-2.5 py-1 text-[11px] font-medium bg-[#F5F2EB] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded text-[#141413] dark:text-[#F5F3EE]"
            >
              Mark Read
            </button>
          </div>
        </div>
      )}
      {/* Standalone Offline Mode Indicator */}
      <OfflineIndicator />
    </div>
  );
}
