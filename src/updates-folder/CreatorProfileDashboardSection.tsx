import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  Filter,
  Globe,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Users,
  Wallet
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { NewsArticle } from '../data/newsData';
import {
  auth,
  syncMomoWithdrawalOrderToFirestore,
  syncVerifiableRecordToFirestore
} from '../lib/firebase';
import { safeReadJson } from '../lib/safeJson';
import {
  DEFAULT_WITHDRAWAL_PATTERN_META,
  isPrefixWithdrawalId,
  matchesWithdrawalSearch,
  type WithdrawalPatternMetadata
} from '../lib/withdrawalPattern';
import type { CommunityFollowerRecord, CommunitySnapshotResponse } from './CommunityEngagementSection';
import type { MonetizationSummary } from './PaymentModal';
import type {
  OwnerPayoutsResponse,
  OwnerWithdrawalMethod,
  OwnerWithdrawalRail,
  OwnerWithdrawalRecord,
  RewardsSummaryResponse,
  SettlementStatusInfo,
  SolPriceInfo
} from './OwnerWithdrawalSection';
import type { AfricaFxRates } from './PaymentModal';
import type { PlatformThresholdsResponse } from './PlatformThresholdSection';
import type { RevenueEngineResponse } from './VideoReelsHubSection';

export interface CreatorWalletSourceBucket {
  sourceKey: string;
  sourceLabel: string;
  totalTransferredUsd: number;
  transferCount: number;
  lastTransferredAt: string | null;
}

export interface CreatorWalletTransferRecord {
  id: string;
  direction:
    | 'inbound_connected'
    | 'inbound_checkout'
    | 'outbound_external'
    | 'reversal_restore'
    | 'boost_spend';
  sourceKey: string;
  sourceLabel: string;
  amountUsd: number;
  balanceBeforeUsd: number;
  balanceAfterUsd: number;
  referenceId: string;
  externalReadyAfter: boolean;
  note: string;
  createdAt: string;
}

export interface CreatorWalletReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface CreatorWalletReadinessPayload {
  schemaVersion: string;
  accountMode: 'live_production';
  walletBalanceUsd: number;
  walletBalanceGhs: number;
  walletBalanceSol: number;
  openingProtectedUsd: number;
  totalTransferredFromConnectedUsd: number;
  totalDirectSettlementUsd: number;
  totalReversedBackUsd: number;
  totalExternalWithdrawnUsd: number;
  totalBoostSpentUsd: number;
  lockedInQueuedExternalUsd: number;
  totalExternalDisbursedUsd: number;
  readyForExternalPayment: boolean;
  liveGatewayReadyForDefault: boolean;
  anyFiatGatewayLive?: boolean;
  readinessStatusLabel: string;
  preferredDestination: {
    id: string;
    rail: OwnerWithdrawalRail;
    railLabel: string;
    destinationLabel: string;
    maskedAccount: string;
    currency: string;
    bankOrNetworkCode?: string;
  } | null;
  readinessChecks: CreatorWalletReadinessCheck[];
  sourceBuckets: CreatorWalletSourceBucket[];
  recentWalletTransfers: CreatorWalletTransferRecord[];
  updatedAt: string;
}

export interface ConnectedSourceAccountItem {
  accountKey: string;
  accountName: string;
  category:
    | 'linked_mother_app'
    | 'owned_channel'
    | 'creator_program'
    | 'carrier_bundles'
    | 'social_meta'
    | 'live_gateway';
  originOrHandle: string;
  status: string;
  verifiedRealReady: boolean;
  lifetimeNetUsd: number;
  alreadyTransferredUsd: number;
  walletCreditedUsd?: number;
  transferableNowUsd: number;
  transferActionLabel: string;
}

export interface CreatorProfileDashboardResponse {
  profile: {
    creatorName: string;
    handle: string;
    domain: string;
    email: string;
    accountMode: 'live_production';
    verifiedStatus: string;
    base44MotherOrigin: string;
    linkedFacebookUrl?: string;
  };
  audienceStats: {
    totalFollowers: number;
    emailSubscribersCount: number;
    directEmailFollowers: number;
    communityFollowers: number;
    verifiedCommunityFollowers: number;
    paidSubscribers: number;
    youtubeSubscribers: number;
    tiktokFollowers: number;
    facebookFollowers?: number;
    totalViews: number;
    totalStoryViews: number;
    totalReelViews: number;
    connectedPlatformViews: number;
    connectedPlatformClicks: number;
    emailRecipientsReached: number;
    totalDispatchesLogged: number;
    audienceReached: number;
    publishedStoriesCount: number;
    totalWatchHours: number;
    totalReactions: number;
    totalComments: number;
    totalSyndications: number;
    healthyScorePct: number;
    engagementRatePct: number;
  };
  followerSources: Array<{
    id: string;
    label: string;
    count: number;
    directOptIns: number;
    detail: string;
  }>;
  continentCounts: CommunitySnapshotResponse['stats']['continentCounts'];
  recentFollowers: CommunityFollowerRecord[];
  reachBreakdown: Array<{
    channel: string;
    viewsOrImpressions: number;
    interactions: number;
    sharePct: number;
  }>;
  catalogReach: Array<{
    category: string;
    storiesCount: number;
    totalViews: number;
    emailFollowers: number;
    reactions: number;
  }>;
  topStories: Array<{
    id: string;
    slug: string;
    title: string;
    category: string;
    author: string;
    publishedAt: string;
    views: number;
    reactions: number;
    readTime: string;
  }>;
  platformBreakdown: Array<{
    platform: string;
    label: string;
    shortLabel: string;
    handleOrPageId: string;
    clicks: number;
    videoViews: number;
    watchHours: number;
    estimatedCreatorUsd: number;
    alreadyCollectedUsd: number;
    uncollectedUsd: number;
  }>;
  creatorWallet: CreatorWalletReadinessPayload;
  connectedSources: ConnectedSourceAccountItem[];
  totalConsolidatableUsd: number;
  preferredMethods: OwnerWithdrawalMethod[];
  recentWithdrawals: OwnerWithdrawalRecord[];
  withdrawalPattern?: WithdrawalPatternMetadata;
  fxRates: AfricaFxRates;
  solUsdRate: SolPriceInfo;
  settlementStatus: SettlementStatusInfo;
  airtimePendingUsd: number;
  unconvertedRewardsUsd: number;
  creatorProgramClaimableUsd: number;
  revenueEnginePaidOutUsd: number;
  generatedAt: string;
}

export interface CreatorProfileSyncedPayload {
  profileDashboard?: CreatorProfileDashboardResponse;
  ownerPayouts?: OwnerPayoutsResponse;
  rewards?: RewardsSummaryResponse;
  monetizationSummary?: MonetizationSummary;
  revenueEngine?: RevenueEngineResponse;
  platformThresholds?: PlatformThresholdsResponse;
}

interface CreatorProfileDashboardSectionProps {
  data: CreatorProfileDashboardResponse | null;
  loading?: boolean;
  articles: NewsArticle[];
  onOpenArticle: (article: NewsArticle) => void;
  onRefresh: () => void;
  onStateSynced: (payload: CreatorProfileSyncedPayload) => void;
}

function estimateExternalFeeUsd(rail: OwnerWithdrawalRail | undefined, amountUsd: number): number {
  const cents = Math.max(0, Math.round((Number.isFinite(amountUsd) ? amountUsd : 0) * 100));
  if (cents <= 1) return 0;
  let feeCents = 0;
  if (rail === 'bank_wire') {
    feeCents = cents >= 1000 ? 150 : Math.round(cents * 0.02);
  } else if (rail === 'paypal') {
    feeCents = Math.min(1000, Math.round(cents * 0.01));
  } else if (rail === 'solana') {
    feeCents = cents >= 25 ? 1 : 0;
  } else if (
    rail === 'ghana_momo' ||
    rail === 'ghanapay_transfer' ||
    rail === 'paystack_merchant' ||
    rail === 'flutterwave_payout' ||
    rail === 'mobile_money'
  ) {
    feeCents = Math.min(300, Math.round(cents * 0.01));
  } else {
    feeCents = Math.min(500, Math.round(cents * 0.005));
  }
  return Math.min(Math.max(0, cents - 1), feeCents) / 100;
}

function formatDirectionLabel(dir: CreatorWalletTransferRecord['direction']): string {
  switch (dir) {
    case 'inbound_connected':
      return 'Connected Transfer In';
    case 'inbound_checkout':
      return 'Direct Checkout In';
    case 'outbound_external':
      return 'External Withdrawal';
    case 'reversal_restore':
      return 'Reversal Restored';
    case 'boost_spend':
      return 'Promoted Boost Spend';
    default:
      return 'Ledger Entry';
  }
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cw-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreatorProfileDashboardSection({
  data,
  loading = false,
  articles,
  onOpenArticle,
  onRefresh,
  onStateSynced
}: CreatorProfileDashboardSectionProps) {
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [motherAppAmountInput, setMotherAppAmountInput] = useState<string>('');
  const [transferNoteInput, setTransferNoteInput] = useState<string>('');
  const [transferring, setTransferring] = useState<boolean>(false);
  const [transferFeedback, setTransferFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [withdrawAmountInput, setWithdrawAmountInput] = useState<string>('');
  const [withdrawNoteInput, setWithdrawNoteInput] = useState<string>('');
  const [requireLiveGateway, setRequireLiveGateway] = useState<boolean>(false);
  const [withdrawing, setWithdrawing] = useState<boolean>(false);
  const [withdrawingAccountKey, setWithdrawingAccountKey] = useState<string | null>(null);
  const [withdrawFeedback, setWithdrawFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [payoutActionFeedback, setPayoutActionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [storySearch, setStorySearch] = useState<string>('');
  const [storyCategoryFilter, setStoryCategoryFilter] = useState<string>('All');
  const [ledgerDirectionFilter, setLedgerDirectionFilter] = useState<string>('all');
  const [payoutSearchQuery, setPayoutSearchQuery] = useState<string>('');
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<
    'all' | 'wd_pattern' | 'settled' | 'queued' | 'reversed'
  >('all');

  // Initialize selected method & default withdrawal amount when profile payload loads
  useEffect(() => {
    if (!data) return;
    if (!selectedMethodId && data.preferredMethods.length > 0) {
      const def = data.preferredMethods.find((m) => m.isDefault) ?? data.preferredMethods[0];
      if (def) setSelectedMethodId(def.id);
    }
    if (withdrawAmountInput === '' && data.creatorWallet.walletBalanceUsd >= 0) {
      setWithdrawAmountInput(data.creatorWallet.walletBalanceUsd.toFixed(2));
    }
  }, [data, selectedMethodId, withdrawAmountInput]);

  // Select transferable connected sources by default when available
  useEffect(() => {
    if (!data) return;
    const transferableKeys = data.connectedSources
      .filter((s) => s.accountKey !== 'live_gateways' && s.transferableNowUsd >= 0.01)
      .map((s) => s.accountKey);
    if (transferableKeys.length > 0 && selectedSources.length === 0) {
      setSelectedSources(transferableKeys);
    }
  }, [data, selectedSources.length]);

  const activeMethod = useMemo(() => {
    if (!data || data.preferredMethods.length === 0) return null;
    return (
      data.preferredMethods.find((m) => m.id === selectedMethodId) ??
      data.preferredMethods.find((m) => m.isDefault) ??
      data.preferredMethods[0]
    );
  }, [data, selectedMethodId]);

  const walletBalanceUsd = data?.creatorWallet.walletBalanceUsd ?? 0;
  const parsedWithdrawAmount = Number(withdrawAmountInput) || 0;
  const estimatedFeeUsd = estimateExternalFeeUsd(activeMethod?.rail, parsedWithdrawAmount);
  const estimatedNetUsd = Math.max(0, Number((parsedWithdrawAmount - estimatedFeeUsd).toFixed(2)));
  const solRate = data?.solUsdRate?.usdPerSol ?? 180;
  const estimatedLocalAmount = useMemo(() => {
    if (!activeMethod || !data) return 0;
    const cur = (activeMethod.currency || 'USD').toUpperCase();
    const rate =
      cur === 'GHS'
        ? data.fxRates.GHS
        : cur === 'NGN'
          ? data.fxRates.NGN
          : cur === 'KES'
            ? data.fxRates.KES
            : cur === 'ZAR'
              ? data.fxRates.ZAR
              : 1;
    return Number((estimatedNetUsd * rate).toFixed(2));
  }, [activeMethod, data, estimatedNetUsd]);
  const estimatedSolAmount = Number((estimatedNetUsd / Math.max(1, solRate)).toFixed(4));

  const transferableSources = useMemo(
    () =>
      (data?.connectedSources ?? []).filter(
        (s) => s.accountKey !== 'live_gateways'
      ),
    [data]
  );

  const selectedTransferableTotalUsd = useMemo(() => {
    return Number(
      transferableSources
        .filter((s) => selectedSources.includes(s.accountKey))
        .reduce((sum, s) => sum + s.transferableNowUsd, 0)
        .toFixed(2)
    );
  }, [transferableSources, selectedSources]);

  const storyCategories = useMemo(() => {
    const cats = new Set<string>(['All']);
    for (const s of data?.topStories ?? []) {
      cats.add(s.category);
    }
    for (const c of data?.catalogReach ?? []) {
      cats.add(c.category);
    }
    return Array.from(cats);
  }, [data]);

  const filteredTopStories = useMemo(() => {
    const rows = data?.topStories ?? [];
    const q = storySearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (storyCategoryFilter !== 'All' && row.category !== storyCategoryFilter) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.author.toLowerCase().includes(q)
      );
    });
  }, [data?.topStories, storySearch, storyCategoryFilter]);

  const filteredLedgerTransfers = useMemo(() => {
    const rows = data?.creatorWallet.recentWalletTransfers ?? [];
    const byDir =
      ledgerDirectionFilter === 'all'
        ? rows
        : rows.filter((t) => t.direction === ledgerDirectionFilter);
    if (!payoutSearchQuery.trim()) return byDir;
    return byDir.filter((t) => matchesWithdrawalSearch(t, payoutSearchQuery));
  }, [data?.creatorWallet.recentWalletTransfers, ledgerDirectionFilter, payoutSearchQuery]);

  const withdrawalPatternMeta = data?.withdrawalPattern ?? DEFAULT_WITHDRAWAL_PATTERN_META;

  const filteredRecentWithdrawals = useMemo(() => {
    const rows = data?.recentWithdrawals ?? [];
    return rows.filter((wd) => {
      if (payoutStatusFilter === 'wd_pattern' && !isPrefixWithdrawalId(wd.id)) return false;
      if (payoutStatusFilter === 'settled' && !wd.externalGatewaySettled) return false;
      if (
        payoutStatusFilter === 'queued' &&
        (wd.externalGatewaySettled || wd.status === 'Reversed')
      ) {
        return false;
      }
      if (payoutStatusFilter === 'reversed' && wd.status !== 'Reversed') return false;
      return matchesWithdrawalSearch(wd, payoutSearchQuery);
    });
  }, [data?.recentWithdrawals, payoutSearchQuery, payoutStatusFilter]);

  const continentEntries = useMemo(() => {
    const map = data?.continentCounts ?? {};
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [data?.continentCounts]);

  const toggleSourceSelection = (accountKey: string) => {
    setSelectedSources((prev) =>
      prev.includes(accountKey) ? prev.filter((k) => k !== accountKey) : [...prev, accountKey]
    );
  };

  const handleTransferToCreatorWallet = async (
    transferAll = false,
    specificAccountKey?: string
  ) => {
    if (transferring) return;
    setTransferFeedback(null);
    setTransferring(true);
    try {
      const motherUsd = Number(motherAppAmountInput);
      const sourcesPayload = specificAccountKey
        ? [specificAccountKey]
        : transferAll
          ? transferableSources.map((s) => s.accountKey)
          : selectedSources;

      const res = await fetch('/api/creator/wallet/transfer-from-connected', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sources: sourcesPayload,
          withdrawNow: false,
          motherAppAmountUsd:
            Number.isFinite(motherUsd) && motherUsd >= 0.02 ? motherUsd : undefined,
          note: transferNoteInput.trim() || undefined
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not transfer connected funds into Creator Wallet.');
      }
      onStateSynced({
        profileDashboard: payload.profileDashboard,
        ownerPayouts: payload.ownerPayouts,
        rewards: payload.rewards,
        monetizationSummary: payload.monetizationSummary,
        revenueEngine: payload.revenueEngine,
        platformThresholds: payload.platformThresholds
      });
      if (payload.profileDashboard?.creatorWallet) {
        setWithdrawAmountInput(
          payload.profileDashboard.creatorWallet.walletBalanceUsd.toFixed(2)
        );
      }
      setMotherAppAmountInput('');
      setTransferNoteInput('');
      setTransferFeedback({
        type: 'success',
        text: payload.message || 'Connected funds stabilized inside Creator Wallet.'
      });
    } catch (err: unknown) {
      setTransferFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to transfer connected funds right now.'
      });
    } finally {
      setTransferring(false);
    }
  };

  const handleWithdrawConnectedAccount = async (src: ConnectedSourceAccountItem) => {
    if (withdrawingAccountKey || withdrawing || !data) return;
    setTransferFeedback(null);
    setWithdrawFeedback(null);
    setWithdrawingAccountKey(src.accountKey);
    try {
      const res = await fetch('/api/creator/accounts/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountKey: src.accountKey,
          methodId: activeMethod?.id,
          requireLiveGateway,
          idempotencyKey: generateIdempotencyKey()
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(
          payload.error || `Unable to withdraw ${src.accountName}. Creator Wallet was not debited.`
        );
      }

      if (auth.currentUser?.emailVerified && payload.verifiableRecord) {
        const wd = payload.withdrawal as OwnerWithdrawalRecord | undefined;
        void (async () => {
          try {
            if (!auth.currentUser) return;
            await syncVerifiableRecordToFirestore(auth.currentUser, payload.verifiableRecord);
            if (wd && (wd.currencyLocal === 'GHS' || wd.railLabel.toLowerCase().includes('momo'))) {
              await syncMomoWithdrawalOrderToFirestore(auth.currentUser, {
                id: wd.id,
                destinationLabel: wd.destinationLabel,
                maskedAccount: wd.maskedAccount,
                networkCode: payload.verifiableRecord.networkCode || 'MTN',
                currency: wd.currencyLocal || wd.currency || 'GHS',
                amountUsd: wd.amountUsd,
                feeUsd: wd.processorFeeUsd ?? 0,
                netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
                amountGhs: wd.amountLocal ?? 0,
                settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
                settlementReference: wd.settlementReference ?? wd.id,
                status: wd.status,
                verifiableRecordHash: payload.verifiableRecord.recordHash,
                note: wd.note
              });
            }
          } catch {
            // Optional cloud backup never disrupts withdrawal state
          }
        })();
      }

      onStateSynced({
        profileDashboard: payload.profileDashboard,
        ownerPayouts: payload.ownerPayouts,
        rewards: payload.rewards,
        monetizationSummary: payload.monetizationSummary,
        revenueEngine: payload.revenueEngine,
        platformThresholds: payload.platformThresholds
      });
      if (payload.profileDashboard?.creatorWallet) {
        setWithdrawAmountInput(
          payload.profileDashboard.creatorWallet.walletBalanceUsd.toFixed(2)
        );
      }
      const msg =
        (payload.message as string) ||
        `Withdrew ${src.accountName} funds externally to ${activeMethod?.destinationLabel ?? 'Preferred Account'}.`;
      setTransferFeedback({ type: 'success', text: msg });
      setWithdrawFeedback({ type: 'success', text: msg });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : `Unable to withdraw ${src.accountName}. Creator Wallet remains unchanged.`;
      setTransferFeedback({ type: 'error', text: msg });
      setWithdrawFeedback({ type: 'error', text: msg });
    } finally {
      setWithdrawingAccountKey(null);
    }
  };

  const handleWithdrawExternal = async (e: FormEvent) => {
    e.preventDefault();
    if (withdrawing || !data) return;
    setWithdrawFeedback(null);

    if (!activeMethod) {
      setWithdrawFeedback({
        type: 'error',
        text: 'Select or configure a preferred external payout account first.'
      });
      return;
    }

    if (!Number.isFinite(parsedWithdrawAmount) || parsedWithdrawAmount < 0.01) {
      setWithdrawFeedback({
        type: 'error',
        text: 'Enter a withdrawal amount of at least $0.01 USD.'
      });
      return;
    }

    if (parsedWithdrawAmount > walletBalanceUsd + 0.0001) {
      setWithdrawFeedback({
        type: 'error',
        text: `Requested $${parsedWithdrawAmount.toFixed(2)} exceeds stable Creator Wallet balance ($${walletBalanceUsd.toFixed(2)} USD).`
      });
      return;
    }

    setWithdrawing(true);
    try {
      const res = await fetch('/api/creator/wallet/withdraw-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          methodId: activeMethod.id,
          amountUsd: Number(parsedWithdrawAmount.toFixed(2)),
          note: withdrawNoteInput.trim() || undefined,
          idempotencyKey: generateIdempotencyKey(),
          requireLiveGateway
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(
          payload.error || 'External withdrawal could not be processed. Creator Wallet was not debited.'
        );
      }

      if (auth.currentUser?.emailVerified && payload.verifiableRecord) {
        const wd = payload.withdrawal as OwnerWithdrawalRecord | undefined;
        void (async () => {
          try {
            if (!auth.currentUser) return;
            await syncVerifiableRecordToFirestore(auth.currentUser, payload.verifiableRecord);
            if (wd && (wd.currencyLocal === 'GHS' || wd.railLabel.toLowerCase().includes('momo'))) {
              await syncMomoWithdrawalOrderToFirestore(auth.currentUser, {
                id: wd.id,
                destinationLabel: wd.destinationLabel,
                maskedAccount: wd.maskedAccount,
                networkCode: payload.verifiableRecord.networkCode || 'MTN',
                currency: wd.currencyLocal || wd.currency || 'GHS',
                amountUsd: wd.amountUsd,
                feeUsd: wd.processorFeeUsd ?? 0,
                netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
                amountGhs: wd.amountLocal ?? 0,
                settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
                settlementReference: wd.settlementReference ?? wd.id,
                status: wd.status,
                verifiableRecordHash: payload.verifiableRecord.recordHash,
                note: wd.note
              });
            }
          } catch {
            // Optional cloud backup never disrupts withdrawal state
          }
        })();
      }

      onStateSynced({
        profileDashboard: payload.profileDashboard,
        ownerPayouts: payload.ownerPayouts,
        rewards: payload.rewards,
        monetizationSummary: payload.monetizationSummary,
        revenueEngine: payload.revenueEngine
      });
      if (payload.profileDashboard?.creatorWallet) {
        setWithdrawAmountInput(
          payload.profileDashboard.creatorWallet.walletBalanceUsd.toFixed(2)
        );
      }
      setWithdrawNoteInput('');
      setWithdrawFeedback({
        type: 'success',
        text: payload.message || 'External withdrawal submitted cleanly from Creator Wallet.'
      });
    } catch (err: unknown) {
      setWithdrawFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to submit external withdrawal. Creator Wallet remains unchanged.'
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const handleDispatchLive = async (withdrawalId: string) => {
    if (dispatchingId) return;
    setPayoutActionFeedback(null);
    setDispatchingId(withdrawalId);
    try {
      const res = await fetch(
        `/api/owner/withdrawals/${encodeURIComponent(withdrawalId)}/dispatch-live`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        }
      );
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not dispatch queued payout live.');
      }
      onStateSynced({ ownerPayouts: payload.ownerPayouts });
      onRefresh();
      setPayoutActionFeedback({
        type: 'success',
        text: payload.message || 'Dispatched queued withdrawal to external rail.'
      });
    } catch (err: unknown) {
      setPayoutActionFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to dispatch live payout.'
      });
    } finally {
      setDispatchingId(null);
    }
  };

  const handleReverseWithdrawal = async (withdrawalId: string) => {
    if (reversingId) return;
    setPayoutActionFeedback(null);
    setReversingId(withdrawalId);
    try {
      const res = await fetch(
        `/api/owner/withdrawals/${encodeURIComponent(withdrawalId)}/reverse`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason: 'Reversed back into stable Creator Wallet by publisher'
          })
        }
      );
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not reverse withdrawal back to Creator Wallet.');
      }
      onStateSynced({
        ownerPayouts: payload.ownerPayouts,
        rewards: payload.rewards,
        revenueEngine: payload.revenueEngine
      });
      onRefresh();
      setPayoutActionFeedback({
        type: 'success',
        text: payload.message || 'Withdrawal reversed and funds restored to Creator Wallet.'
      });
    } catch (err: unknown) {
      setPayoutActionFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reverse withdrawal.'
      });
    } finally {
      setReversingId(null);
    }
  };

  const openStoryByIdOrSlug = (storyId: string, slug: string) => {
    const matched = articles.find((a) => a.id === storyId || a.slug === slug);
    if (matched) {
      onOpenArticle(matched);
    }
  };

  if (loading && !data) {
    return (
      <section
        id="creator-profile"
        className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10 space-y-6">
          <div className="h-20 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md"
              />
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <section
        id="creator-profile"
        className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Creator Profile &amp; Wallet Telemetry Unavailable
              </h2>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1">
                Reload the creator profile telemetry snapshot to view followers, views reached, and Creator Wallet status.
              </p>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Snapshot</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      id="creator-profile"
      className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6">
        {/* 1. Profile Header */}
        <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-[#57534E] dark:text-[#A8A29E]">
                <span className="font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  {data.profile.verifiedStatus}
                </span>
                <span aria-hidden="true">·</span>
                <span>{data.profile.handle}</span>
                <span aria-hidden="true">·</span>
                <span>{data.profile.domain}</span>
                <span aria-hidden="true">·</span>
                <span>{data.profile.email}</span>
                {data.profile.linkedFacebookUrl && (
                  <>
                    <span aria-hidden="true">·</span>
                    <a
                      href={data.profile.linkedFacebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#14532D] dark:text-[#4ADE80] underline hover:text-[#991B1B]"
                    >
                      <span>Facebook Linked</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </>
                )}
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                {data.profile.creatorName}
              </h2>
              <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E]">
                Followers &amp; audience reach across front-page stories, email alerts, video reels, Facebook, and connected creator accounts · Default Payout Account:{' '}
                <span className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                  {data.creatorWallet.preferredDestination
                    ? `${data.creatorWallet.preferredDestination.destinationLabel} (${data.creatorWallet.preferredDestination.maskedAccount})`
                    : 'Not configured'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh Metrics</span>
              </button>
              <button
                type="button"
                disabled={transferring}
                onClick={() => void handleTransferToCreatorWallet(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>
                  {transferring
                    ? 'Transferring…'
                    : `Transfer Connected ($${data.totalConsolidatableUsd.toFixed(2)}) → Wallet`}
                </span>
              </button>
              <a
                href="#creator-wallet-external-payout"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Withdraw to External Account</span>
              </a>
            </div>
          </div>
        </div>

        {/* 2. 4-Column Single-Elevation KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="font-medium">Total Followers</span>
              <Users className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
            </div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]">
              {data.audienceStats.totalFollowers.toLocaleString()}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              {data.audienceStats.emailSubscribersCount.toLocaleString()} email ·{' '}
              {data.audienceStats.communityFollowers.toLocaleString()} community ·{' '}
              {(
                data.audienceStats.youtubeSubscribers +
                data.audienceStats.tiktokFollowers +
                (data.audienceStats.facebookFollowers ?? 0)
              ).toLocaleString()} social
            </p>
          </div>

          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="font-medium">Total Views</span>
              <Eye className="w-4 h-4 text-[#141413] dark:text-[#F5F3EE]" />
            </div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]">
              {data.audienceStats.totalViews.toLocaleString()}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              {data.audienceStats.totalStoryViews.toLocaleString()} stories ·{' '}
              {data.audienceStats.totalReelViews.toLocaleString()} reels ·{' '}
              {data.audienceStats.connectedPlatformViews.toLocaleString()} platforms
            </p>
          </div>

          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="font-medium">Audience Reached</span>
              <Globe className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
            </div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]">
              {data.audienceStats.audienceReached.toLocaleString()}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              {data.audienceStats.emailRecipientsReached.toLocaleString()} email alerts ·{' '}
              {data.audienceStats.connectedPlatformClicks.toLocaleString()} clicks ·{' '}
              {data.audienceStats.engagementRatePct.toFixed(2)}% engagement
            </p>
          </div>

          <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#57534E] dark:text-[#A8A29E]">
              <span className="font-medium">Creator Wallet Balance</span>
              <Wallet className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
            </div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#14532D] dark:text-[#4ADE80]">
              ${data.creatorWallet.walletBalanceUsd.toFixed(2)}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
              GH₵ {data.creatorWallet.walletBalanceGhs.toFixed(2)} · {data.creatorWallet.walletBalanceSol.toFixed(4)} SOL ·{' '}
              <span
                className={
                  data.creatorWallet.liveGatewayReadyForDefault
                    ? 'text-[#14532D] dark:text-[#4ADE80] font-semibold'
                    : walletBalanceUsd >= 0.01
                      ? 'text-[#92400E] dark:text-[#FCD34D] font-semibold'
                      : 'text-[#991B1B] dark:text-[#F87171] font-semibold'
                }
              >
                {data.creatorWallet.liveGatewayReadyForDefault
                  ? 'Live Gateway Payout Ready'
                  : walletBalanceUsd >= 0.01
                    ? 'Ledger Credit · Gateway Keys Needed'
                    : 'Wallet Empty'}
              </span>
            </p>
          </div>
        </div>

        {/* 3. Creator Wallet Stability & External Payment Workspace */}
        <div
          id="creator-wallet-external-payout"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          {/* Left: Connected Accounts -> Creator Wallet Transfer Table */}
          <div className="lg:col-span-7 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Connected Accounts → Stable Creator Wallet
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Transferred amounts stay locked in the Creator Wallet ledger (and can queue for external disbursement once live payment processor keys and merchant funds are configured).
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E] whitespace-nowrap shrink-0">
                Consolidatable: <strong className="text-[#141413] dark:text-[#F5F3EE]">${data.totalConsolidatableUsd.toFixed(2)}</strong>
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                    <th className="py-2.5 px-3 font-medium w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all connected sources"
                        checked={
                          transferableSources.length > 0 &&
                          selectedSources.length === transferableSources.length
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSources(transferableSources.map((s) => s.accountKey));
                          } else {
                            setSelectedSources([]);
                          }
                        }}
                      />
                    </th>
                    <th className="py-2.5 px-3 font-medium">Connected Source</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Already in Wallet</th>
                    <th className="py-2.5 px-3 font-medium text-right">Ready Now</th>
                    <th className="py-2.5 px-3 font-medium text-right">Creator Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {data.connectedSources.map((src) => {
                    const isGatewayRow = src.accountKey === 'live_gateways';
                    const checked = selectedSources.includes(src.accountKey);
                    const isLinkedUrl = src.originOrHandle.startsWith('http');
                    return (
                      <tr
                        key={src.accountKey}
                        className="hover:bg-[#FBF9F5] dark:hover:bg-[#1C1B19]/60 transition-colors"
                      >
                        <td className="py-2.5 px-3">
                          {isGatewayRow ? (
                            <span className="text-[11px] font-mono text-[#78716C]">—</span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={checked}
                              aria-label={`Select ${src.accountName}`}
                              onChange={() => toggleSourceSelection(src.accountKey)}
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                            {src.accountName}
                          </div>
                          {isLinkedUrl ? (
                            <a
                              href={src.originOrHandle}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block text-[11px] font-mono text-[#14532D] dark:text-[#4ADE80] underline truncate max-w-[240px]"
                            >
                              {src.originOrHandle}
                            </a>
                          ) : (
                            <div className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] truncate max-w-[240px]">
                              {src.originOrHandle}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[#57534E] dark:text-[#A8A29E]">
                          {src.status}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                          ${Math.max(src.alreadyTransferredUsd, src.walletCreditedUsd ?? 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          ${src.transferableNowUsd.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {isGatewayRow ? (
                            <a
                              href="#payout-hub"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded text-[#141413] dark:text-[#F5F3EE] whitespace-nowrap"
                            >
                              Rails
                            </a>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1">
                              {src.transferableNowUsd >= 0.01 && (
                                <button
                                  type="button"
                                  disabled={transferring}
                                  onClick={() => void handleTransferToCreatorWallet(false, src.accountKey)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#141413] dark:bg-[#F5F3EE] text-white dark:text-[#141413] rounded hover:bg-[#292524] disabled:opacity-50 whitespace-nowrap"
                                >
                                  Transfer
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={withdrawingAccountKey !== null || withdrawing}
                                onClick={() => void handleWithdrawConnectedAccount(src)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded disabled:opacity-50 whitespace-nowrap"
                              >
                                <Send className="w-3 h-3" />
                                <span>
                                  {withdrawingAccountKey === src.accountKey ? 'Paying…' : 'Withdraw'}
                                </span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-4 sm:p-5 border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E]">
                    Optional Base44 Mother App Settlement (USD)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={motherAppAmountInput}
                    onChange={(e) => setMotherAppAmountInput(e.target.value)}
                    placeholder="0.00 (optional)"
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E]">
                    Transfer Reference Note (Optional)
                  </span>
                  <input
                    type="text"
                    maxLength={120}
                    value={transferNoteInput}
                    onChange={(e) => setTransferNoteInput(e.target.value)}
                    placeholder="Consolidate connected earnings to Creator Wallet"
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                  Selected sweep: <strong className="text-[#141413] dark:text-[#F5F3EE]">${selectedTransferableTotalUsd.toFixed(2)}</strong> · Protected opening: <strong className="text-[#141413] dark:text-[#F5F3EE]">${data.creatorWallet.openingProtectedUsd.toFixed(2)}</strong>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={transferring}
                    onClick={() => void handleTransferToCreatorWallet(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>{transferring ? 'Transferring…' : 'Transfer Selected → Creator Wallet'}</span>
                  </button>
                </div>
              </div>

              {transferFeedback && (
                <div
                  role="status"
                  className={`p-3 rounded-md border text-xs ${
                    transferFeedback.type === 'success'
                      ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#4ADE80]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#F87171]'
                  }`}
                >
                  {transferFeedback.text}
                </div>
              )}
            </div>
          </div>

          {/* Right: Stable External Payment Withdrawal Form & Readiness Checks */}
          <div className="lg:col-span-5 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  External Payment Withdrawal
                </h3>
                <span className="text-[11px] font-mono text-[#14532D] dark:text-[#4ADE80] font-semibold">
                  Zero-Debit Guard Active
                </span>
              </div>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                {data.creatorWallet.readinessStatusLabel}
              </p>
            </div>

            {!data.creatorWallet.liveGatewayReadyForDefault && (
              <div className="mx-4 mt-4 p-3.5 rounded-md border border-[#FDE68A] dark:border-[#78350F] bg-[#FFFBEB] dark:bg-[#271F0E] text-xs text-[#92400E] dark:text-[#FCD34D] space-y-1.5 leading-relaxed">
                <p>
                  <strong className="font-semibold">Live Funds Status:</strong> Your{' '}
                  <span className="font-mono font-semibold">${walletBalanceUsd.toFixed(2)}</span> balance is currently internal app ledger credit (not yet backed by real bank or MoMo settlement funds).
                </p>
                <p>
                  <strong className="font-semibold">How to make it real &amp; withdrawable via Paystack Merchant App:</strong>{' '}
                  (1) Add <span className="font-mono">PAYSTACK_SECRET_KEY</span> and <span className="font-mono">PAYSTACK_PUBLIC_KEY</span> in AI Studio Settings → Secrets,{' '}
                  (2) Receive real paid revenue (commercial ads, subscriptions, or Paystack balance top-up) into your Paystack Merchant account, and{' '}
                  (3) Select <strong>Paystack Merchant App</strong> below to disburse directly.
                </p>
              </div>
            )}

            <form onSubmit={handleWithdrawExternal} noValidate className="p-4 sm:p-5 space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#141413] dark:text-[#F5F3EE]">
                  Preferred External Account
                </span>
                <select
                  value={selectedMethodId}
                  onChange={(e) => setSelectedMethodId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                >
                  {data.preferredMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.destinationLabel} ({m.maskedAccount}) · {m.railLabel}
                      {m.isDefault ? ' [Default]' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cw-withdraw-amount"
                    className="text-xs font-medium text-[#141413] dark:text-[#F5F3EE]"
                  >
                    Withdrawal Amount (USD)
                  </label>
                  <div className="flex items-center gap-1">
                    {[
                      { label: '25%', pct: 0.25 },
                      { label: '50%', pct: 0.5 },
                      { label: '100%', pct: 1 }
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setWithdrawAmountInput((walletBalanceUsd * preset.pct).toFixed(2))
                        }
                        className="px-2 py-0.5 text-[11px] font-mono tabular-nums border border-[#D6D1C7] dark:border-[#3A3732] rounded bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE] hover:border-[#991B1B]"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="cw-withdraw-amount"
                  type="number"
                  min="0.01"
                  max={Math.max(0.01, walletBalanceUsd)}
                  step="0.01"
                  value={withdrawAmountInput}
                  onChange={(e) => setWithdrawAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#141413] dark:text-[#F5F3EE]">
                  Payout Memo (Optional)
                </span>
                <input
                  type="text"
                  maxLength={140}
                  value={withdrawNoteInput}
                  onChange={(e) => setWithdrawNoteInput(e.target.value)}
                  placeholder="Creator Wallet external settlement"
                  className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </label>

              {/* Settlement Breakdown Preview */}
              <div className="border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C] rounded-md divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] text-xs">
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="text-[#57534E] dark:text-[#A8A29E]">Estimated Processor Fee</span>
                  <span className="font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE]">
                    -${estimatedFeeUsd.toFixed(2)} USD
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="text-[#57534E] dark:text-[#A8A29E]">Net External Payout</span>
                  <span className="font-mono tabular-nums font-semibold text-[#14532D] dark:text-[#4ADE80]">
                    ${estimatedNetUsd.toFixed(2)} USD
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="text-[#57534E] dark:text-[#A8A29E]">
                    Equivalent ({activeMethod?.currency || 'GHS'} / SOL)
                  </span>
                  <span className="font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE]">
                    {activeMethod?.currency || 'GHS'} {estimatedLocalAmount.toFixed(2)} · {estimatedSolAmount.toFixed(4)} SOL
                  </span>
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireLiveGateway}
                  onChange={(e) => setRequireLiveGateway(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Require instant live API gateway only (if gateway keys are absent or unavailable, return HTTP 412 with zero wallet debit)
                </span>
              </label>

              <button
                type="submit"
                disabled={withdrawing || walletBalanceUsd < 0.01}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {withdrawing
                    ? 'Processing External Withdrawal…'
                    : `Withdraw $${parsedWithdrawAmount.toFixed(2)} to External Account`}
                </span>
              </button>

              {withdrawFeedback && (
                <div
                  role="status"
                  className={`p-3 rounded-md border text-xs ${
                    withdrawFeedback.type === 'success'
                      ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#4ADE80]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#F87171]'
                  }`}
                >
                  {withdrawFeedback.text}
                </div>
              )}
            </form>

            {/* Readiness Checks List */}
            <div className="border-t border-[#E5E2DC] dark:border-[#2C2A26] divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
              {data.creatorWallet.readinessChecks.map((chk) => (
                <div key={chk.id} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#141413] dark:text-[#F5F3EE] inline-flex items-center gap-1.5">
                      {chk.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80] shrink-0" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                      )}
                      <span>{chk.label}</span>
                    </div>
                    <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">{chk.detail}</p>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      chk.passed
                        ? 'text-[#14532D] dark:text-[#4ADE80]'
                        : 'text-[#78716C] dark:text-[#A8A29E]'
                    }`}
                  >
                    {chk.passed ? 'Passed' : 'Standby'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 4. Audience, Followers & Reach Analytics */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Audience Reach by Channel */}
          <div className="lg:col-span-6 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                Audience Reach by Channel
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                {data.audienceStats.totalWatchHours.toFixed(2)}h watch ·{' '}
                {data.audienceStats.totalDispatchesLogged} email alerts
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                    <th className="py-2.5 px-3 font-medium">Channel</th>
                    <th className="py-2.5 px-3 font-medium text-right">Views / Reach</th>
                    <th className="py-2.5 px-3 font-medium text-right">Interactions</th>
                    <th className="py-2.5 px-3 font-medium text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {data.reachBreakdown.map((item) => (
                    <tr key={item.channel}>
                      <td className="py-2.5 px-3 font-medium text-[#141413] dark:text-[#F5F3EE]">
                        {item.channel}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE]">
                        {item.viewsOrImpressions.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                        {item.interactions.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE]">
                        {item.sharePct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Followers by Source & Continent */}
          <div className="lg:col-span-6 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                Followers by Source &amp; Region
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                Health {data.audienceStats.healthyScorePct}% · {data.audienceStats.totalSyndications} syndications
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                    <th className="py-2.5 px-3 font-medium">Follower Stream</th>
                    <th className="py-2.5 px-3 font-medium">Detail</th>
                    <th className="py-2.5 px-3 font-medium text-right">Followers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {data.followerSources.map((src) => (
                    <tr key={src.id}>
                      <td className="py-2.5 px-3 font-medium text-[#141413] dark:text-[#F5F3EE]">
                        {src.label}
                      </td>
                      <td className="py-2.5 px-3 text-[#57534E] dark:text-[#A8A29E]">
                        {src.detail}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        {src.count.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {continentEntries.length > 0 && (
              <div className="px-4 py-3 border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E] dark:text-[#A8A29E]">
                <span className="font-medium text-[#141413] dark:text-[#F5F3EE]">Continents:</span>
                {continentEntries.map(([continent, count]) => (
                  <span key={continent} className="font-mono tabular-nums">
                    {continent} {count}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 5. Catalog Reach & Searchable Top Stories Performance */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
              <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                Catalog Reach Breakdown
              </h3>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                Views, email alert followers, and reactions grouped by story catalog.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                    <th className="py-2.5 px-3 font-medium">Catalog</th>
                    <th className="py-2.5 px-3 font-medium text-right">Stories</th>
                    <th className="py-2.5 px-3 font-medium text-right">Views</th>
                    <th className="py-2.5 px-3 font-medium text-right">Alerts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {data.catalogReach.map((cat) => (
                    <tr key={cat.category}>
                      <td className="py-2.5 px-3 font-medium text-[#141413] dark:text-[#F5F3EE]">
                        {cat.category}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                        {cat.storiesCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        {cat.totalViews.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                        {cat.emailFollowers.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-7 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Top Stories Readership
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Click any headline to open the full dispatch reader.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={storySearch}
                    onChange={(e) => setStorySearch(e.target.value)}
                    placeholder="Filter headlines..."
                    aria-label="Filter top stories"
                    className="pl-8 pr-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
                <select
                  value={storyCategoryFilter}
                  onChange={(e) => setStoryCategoryFilter(e.target.value)}
                  aria-label="Filter top stories by catalog"
                  className="px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                >
                  {storyCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredTopStories.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                No stories match the current search or catalog filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                      <th className="py-2.5 px-3 font-medium">Headline</th>
                      <th className="py-2.5 px-3 font-medium">Catalog</th>
                      <th className="py-2.5 px-3 font-medium text-right">Reactions</th>
                      <th className="py-2.5 px-3 font-medium text-right">Views</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                    {filteredTopStories.map((story) => (
                      <tr key={story.id}>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => openStoryByIdOrSlug(story.id, story.slug)}
                            className="text-left font-medium text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] hover:underline underline-offset-2"
                          >
                            {story.title}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-[#57534E] dark:text-[#A8A29E] whitespace-nowrap">
                          {story.category}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E]">
                          {story.reactions.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {story.views.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* 6. Recent External Withdrawals & Creator Wallet Transfer Ledger */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Recent Withdrawals with Dispatch Live & Reverse */}
          <div className="lg:col-span-6 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                    External Payout Queue &amp; History
                  </h3>
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                    ID Format: <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE]">{withdrawalPatternMeta.format}</span> ({withdrawalPatternMeta.example}) · Disbursed: <span className="font-mono tabular-nums">${data.creatorWallet.totalExternalDisbursedUsd.toFixed(2)}</span> · Queued: <span className="font-mono tabular-nums">${data.creatorWallet.lockedInQueuedExternalUsd.toFixed(2)}</span>
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={payoutSearchQuery}
                    onChange={(e) => setPayoutSearchQuery(e.target.value)}
                    placeholder={`Search ${withdrawalPatternMeta.example}, WD-, date, or Paystack ref…`}
                    aria-label="Search external payout queue by transaction ID or prefix"
                    className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
                <select
                  value={payoutStatusFilter}
                  onChange={(e) =>
                    setPayoutStatusFilter(
                      e.target.value as 'all' | 'wd_pattern' | 'settled' | 'queued' | 'reversed'
                    )
                  }
                  aria-label="Filter external payouts by pattern or status"
                  className="px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                >
                  <option value="all">All Payouts</option>
                  <option value="wd_pattern">WD- Pattern</option>
                  <option value="settled">Settled</option>
                  <option value="queued">Queued</option>
                  <option value="reversed">Reversed</option>
                </select>
              </div>
            </div>

            {payoutActionFeedback && (
              <div
                role="status"
                className={`mx-4 mt-3 p-2.5 rounded border text-xs ${
                  payoutActionFeedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#4ADE80]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#F87171]'
                }`}
              >
                {payoutActionFeedback.text}
              </div>
            )}

            {filteredRecentWithdrawals.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                {data.recentWithdrawals.length === 0
                  ? `No external withdrawals submitted yet. New transactions follow ${withdrawalPatternMeta.format} (e.g. ${withdrawalPatternMeta.example}).`
                  : 'No external withdrawals match your current search or filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                      <th className="py-2.5 px-3 font-medium">Destination</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                    {filteredRecentWithdrawals.slice(0, 10).map((wd) => {
                      const canDispatch =
                        wd.status !== 'Reversed' && !wd.externalGatewaySettled;
                      const canReverse = wd.status !== 'Reversed';
                      return (
                        <tr key={wd.id}>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                              {wd.destinationLabel} ({wd.maskedAccount})
                            </div>
                            <div className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] break-all">
                              {wd.id} · Ref {wd.settlementReference ?? wd.id} · {wd.railLabel}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[#57534E] dark:text-[#A8A29E]">
                            {wd.status === 'Reversed' ? (
                              <span className="text-[#991B1B] dark:text-[#F87171] font-medium">
                                Reversed
                              </span>
                            ) : wd.externalGatewaySettled ? (
                              <span className="text-[#14532D] dark:text-[#4ADE80] font-medium">
                                External Settled
                              </span>
                            ) : (
                              <span>{wd.status}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            ${wd.amountUsd.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {canDispatch && (
                                <button
                                  type="button"
                                  disabled={dispatchingId === wd.id}
                                  onClick={() => void handleDispatchLive(wd.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#D6D1C7] dark:border-[#3A3732] rounded bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE] hover:border-[#14532D] whitespace-nowrap"
                                >
                                  <ArrowUpRight className="w-3 h-3" />
                                  <span>{dispatchingId === wd.id ? 'Sending…' : 'Dispatch Live'}</span>
                                </button>
                              )}
                              {canReverse && (
                                <button
                                  type="button"
                                  disabled={reversingId === wd.id}
                                  onClick={() => void handleReverseWithdrawal(wd.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#D6D1C7] dark:border-[#3A3732] rounded bg-white dark:bg-[#141413] text-[#991B1B] dark:text-[#F87171] hover:border-[#991B1B] whitespace-nowrap"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{reversingId === wd.id ? 'Restoring…' : 'Reverse'}</span>
                                </button>
                              )}
                              {!canDispatch && !canReverse && (
                                <span className="text-[11px] font-mono text-[#78716C]">Settled</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Creator Wallet Integer-Cent Transfer Audit Ledger */}
          <div className="lg:col-span-6 border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413] rounded-md overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Creator Wallet Transfer Ledger
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Audit trail of connected transfers, reversals, and external payments.
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-[#78716C]" />
                <select
                  value={ledgerDirectionFilter}
                  onChange={(e) => setLedgerDirectionFilter(e.target.value)}
                  aria-label="Filter Creator Wallet ledger direction"
                  className="px-2.5 py-1 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                >
                  <option value="all">All Wallet Movements</option>
                  <option value="inbound_connected">Connected Transfers In</option>
                  <option value="inbound_checkout">Direct Checkouts In</option>
                  <option value="outbound_external">External Withdrawals</option>
                  <option value="reversal_restore">Reversals Restored</option>
                  <option value="boost_spend">Boost Spend</option>
                </select>
              </div>
            </div>

            {filteredLedgerTransfers.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                No Creator Wallet ledger records match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19] text-[#57534E] dark:text-[#A8A29E]">
                      <th className="py-2.5 px-3 font-medium">Movement</th>
                      <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-3 font-medium text-right">Wallet After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                    {filteredLedgerTransfers.slice(0, 12).map((entry) => {
                      const isDebit =
                        entry.direction === 'outbound_external' ||
                        entry.direction === 'boost_spend';
                      return (
                        <tr key={entry.id}>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                              {entry.sourceLabel}
                            </div>
                            <div className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E]">
                              {formatDirectionLabel(entry.direction)} · {entry.referenceId}
                            </div>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                              isDebit
                                ? 'text-[#991B1B] dark:text-[#F87171]'
                                : 'text-[#14532D] dark:text-[#4ADE80]'
                            }`}
                          >
                            {isDebit ? '-' : '+'}${entry.amountUsd.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#141413] dark:text-[#F5F3EE]">
                            ${entry.balanceAfterUsd.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
