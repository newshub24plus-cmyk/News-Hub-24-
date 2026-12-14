import {
  ArrowDownToLine,
  ArrowRightLeft,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  Database,
  Download,
  FileJson,
  Infinity as InfinityIcon,
  Landmark,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  apiFetch,
  fastInitiateStartingServerPayouts,
  fetchGenuineHealthProbe,
  fetchGenuinePayoutReadiness,
  fetchGenuineStartingServer,
  fetchWithRetryBackoff,
  initiateGenuinePayoutHttpServer,
  safeReadJson,
  safeWithdrawalPost,
  verifyCurlEndpointContract,
  wakePayoutStartingServer
} from '../lib/safeJson';
import {
  DEFAULT_WITHDRAWAL_PATTERN_META,
  isPrefixWithdrawalId,
  matchesWithdrawalSearch,
  parseWithdrawalIdParts,
  type WithdrawalPatternMetadata
} from '../lib/withdrawalPattern';
import {
  auth,
  loadMomoWithdrawalOrdersFromFirestore,
  loadVerifiableRecordsFromFirestore,
  syncMomoWithdrawalOrderToFirestore,
  syncVerifiableRecordToFirestore,
  type MomoWithdrawalOrderFirestore
} from '../lib/firebase';
import type { PayoutConfig } from './MonetizationSection';
import type { RevenueEngineResponse } from './VideoReelsHubSection';

import type { AfricaFxRates } from './PaymentModal';

const GHANA_MOMO_NETWORK_OPTIONS = [
  { code: 'MTN', label: 'MTN Mobile Money Ghana (024 / 054 / 055 / 059)' },
  { code: 'VOD', label: 'Telecel Cash Ghana (020 / 050)' },
  { code: 'ATL', label: 'AT Money / AirtelTigo Ghana (026 / 027 / 056 / 057)' }
];

const PAN_AFRICA_MOMO_NETWORK_OPTIONS = [
  { code: 'MTN', label: 'MTN Mobile Money (Ghana / Uganda / Rwanda / Cameroon)' },
  { code: 'VOD', label: 'Telecel Cash Ghana (020 / 050)' },
  { code: 'ATL', label: 'AT Money / AirtelTigo Ghana' },
  { code: 'MPS', label: 'M-Pesa Kenya / Tanzania (Safaricom / Vodacom)' },
  { code: 'AIRTEL', label: 'Airtel Money Pan-Africa' }
];

const GHANA_BANK_OPTIONS = [
  { code: 'GCB', label: 'GCB Bank Limited (Ghana · 040100)' },
  { code: 'ECO', label: 'Ecobank Ghana Limited (130100)' },
  { code: 'FID', label: 'Fidelity Bank Ghana Limited (240100)' },
  { code: 'STB', label: 'Stanbic Bank Ghana Limited (190100)' },
  { code: 'CAL', label: 'CAL Bank Limited (140100)' },
  { code: 'CBG', label: 'Consolidated Bank Ghana (CBG · 340100)' },
  { code: 'ABG', label: 'Absa Bank Ghana Limited (030100)' },
  { code: 'SCB', label: 'Standard Chartered Bank Ghana (020100)' },
  { code: 'ZEN', label: 'Zenith Bank Ghana Limited (120100)' },
  { code: 'UBA', label: 'United Bank for Africa (UBA Ghana · 060100)' },
  { code: 'ACC', label: 'Access Bank (Ghana) PLC (280100)' },
  { code: 'ADB', label: 'ADB Bank Limited (080100)' },
  { code: 'SGB', label: 'Société Générale Ghana Limited (090100)' },
  { code: 'REP', label: 'Republic Bank (GH) Limited (110100)' },
  { code: 'PRU', label: 'Prudential Bank Limited (180100)' },
  { code: 'FAB', label: 'First Atlantic Bank Limited (170100)' },
  { code: 'FNB', label: 'First National Bank Ghana (330100)' },
  { code: 'GTB', label: 'Guaranty Trust Bank (GTBank Ghana · 230100)' },
  { code: 'BOA', label: 'Bank of Africa Ghana (210100)' },
  { code: 'FBN', label: 'FBNBank Ghana Limited (200100)' },
  { code: 'OMN', label: 'OmniBSCI Bank Ghana (360100)' },
  { code: 'UMB', label: 'Universal Merchant Bank Ghana (100100)' },
  { code: 'NIB', label: 'National Investment Bank Limited (050100)' }
];

function computeEstimatedWithdrawalFeeUsd(rail: OwnerWithdrawalRail, amountUsd: number): number {
  const withdrawCents = Math.max(0, Math.round((Number.isFinite(amountUsd) ? amountUsd : 0) * 100));
  if (withdrawCents <= 1) return 0;
  let feeCents = 0;
  if (rail === 'bank_wire') {
    feeCents = withdrawCents >= 1000 ? 150 : Math.round(withdrawCents * 0.02);
  } else if (rail === 'paypal') {
    feeCents = Math.min(1000, Math.round(withdrawCents * 0.01));
  } else if (rail === 'solana') {
    feeCents = withdrawCents >= 25 ? 1 : 0;
  } else if (
    rail === 'ghana_momo' ||
    rail === 'ghanapay_transfer' ||
    rail === 'paystack_merchant' ||
    rail === 'flutterwave_payout' ||
    rail === 'mobile_money'
  ) {
    feeCents = Math.min(300, Math.round(withdrawCents * 0.01));
  } else {
    feeCents = Math.min(500, Math.round(withdrawCents * 0.005));
  }
  return Math.min(Math.max(0, withdrawCents - 1), feeCents) / 100;
}

export type OwnerWithdrawalRail =
  | 'paystack_merchant'
  | 'ghana_momo'
  | 'ghanapay_transfer'
  | 'flutterwave_payout'
  | 'bank_wire'
  | 'paypal'
  | 'mobile_money'
  | 'debit_card'
  | 'wise'
  | 'solana';

export interface OwnerWithdrawalMethod {
  id: string;
  rail: OwnerWithdrawalRail;
  railLabel: string;
  accountHolderName: string;
  destinationLabel: string;
  maskedAccount: string;
  routingOrCode: string;
  currency: string;
  country: string;
  isDefault: boolean;
  paystackRecipientCode?: string;
  expirationPolicy?: 'unlimited';
  expiresAt?: null;
  addedAt: string;
}

export interface PaystackBankEntry {
  name: string;
  code: string;
  type: 'mobile_money' | 'ghipss' | 'nuban' | string;
  currency: string;
  country: string;
}

export interface PaystackBeneficiaryTransferRecord {
  id: string;
  reference: string;
  transferCode: string;
  recipientCode: string;
  recipientName: string;
  accountMasked: string;
  bankOrNetworkCode: string;
  bankOrNetworkName: string;
  payoutType: 'mobile_money' | 'ghipss' | 'nuban';
  currency: 'GHS' | 'NGN' | 'KES';
  amountLocal: number;
  amountUsd?: number;
  fundingSource: 'paystack_balance' | 'creator_wallet';
  reason: string;
  status: 'success' | 'pending' | 'otp' | 'failed' | 'reversed';
  requiresOtp: boolean;
  gatewayMessage: string;
  ownerWithdrawalId?: string;
  createdAt: string;
  updatedAt: string;
}

export type AutoPayoutTriggerMode = 'threshold_sweep' | 'scheduled_interval' | 'on_credit';
export type AutoPayoutScheduleInterval = 'hourly' | 'daily' | 'weekly';

export interface AutoPayoutRunRecord {
  id: string;
  triggeredBy: 'scheduler' | 'on_credit' | 'manual_sweep';
  status: 'settled' | 'otp_required' | 'skipped' | 'failed';
  amountUsd: number;
  netSettledUsd?: number;
  currencyLocal?: string;
  amountLocal?: number;
  targetMethodId?: string;
  targetLabel?: string;
  maskedAccount?: string;
  payoutType?: string;
  withdrawalId?: string;
  transferCode?: string;
  settlementReference?: string;
  reason: string;
  createdAt: string;
}

export interface AutoPayoutConfigState {
  enabled: boolean;
  triggerMode: AutoPayoutTriggerMode;
  minimumThresholdUsd: number;
  reserveFloorUsd: number;
  scheduleInterval: AutoPayoutScheduleInterval;
  targetMethodId: string | null;
  sourceScope: string;
  lastSweepAt: string | null;
  nextSweepAt: string | null;
  lastStatus: 'idle' | 'settled' | 'otp_required' | 'skipped' | 'failed' | 'paused_failures';
  lastMessage: string;
  consecutiveFailures: number;
  autoPausedDueToFailures: boolean;
  totalAutoSettledUsd: number;
  totalAutoRunsCount: number;
  updatedAt: string;
  history: AutoPayoutRunRecord[];
}

export interface AutoPayoutEligibilityEvaluation {
  eligible: boolean;
  code:
    | 'READY_TO_SETTLE'
    | 'DISABLED'
    | 'AUTO_PAUSED_FAILURES'
    | 'KYC_LOCKED'
    | 'GATEWAY_NOT_LIVE'
    | 'NO_ELIGIBLE_METHOD'
    | 'BELOW_RESERVE_OR_THRESHOLD'
    | 'SCHEDULE_NOT_DUE';
  reason: string;
  clearedAvailableUsd: number;
  reserveFloorUsd: number;
  sweepableUsd: number;
  minimumThresholdUsd: number;
  estimatedFeeUsd: number;
  estimatedNetUsd: number;
  estimatedNetGhs: number;
  scheduleDue: boolean;
  nextSweepAt: string | null;
  targetMethod: OwnerWithdrawalMethod | null;
}

export interface AutoPayoutsApiPayload {
  ok: boolean;
  config: AutoPayoutConfigState;
  eligibleMethods: OwnerWithdrawalMethod[];
  selectedMethod: OwnerWithdrawalMethod | null;
  preview: AutoPayoutEligibilityEvaluation;
  liveEligibility: AutoPayoutEligibilityEvaluation;
  paystackLiveConfigured: boolean;
  paystackDiagnostics?: PaystackKeyDiagnosticsInfo;
  paystackBalance?: {
    configured: boolean;
    availableLocal: number;
    currency: string;
    message?: string;
  };
  clearingSummary?: {
    availableUsd: number;
    pendingUsd: number;
  };
}

export interface OwnerWithdrawalRecord {
  id: string;
  methodId: string;
  railLabel: string;
  destinationLabel: string;
  maskedAccount: string;
  currency: string;
  sourceScope:
    | 'all_channels'
    | 'website'
    | 'android_apk'
    | 'base44_app'
    | 'meta_facebook'
    | 'meta_instagram'
    | 'meta_threads'
    | 'meta_whatsapp'
    | 'youtube'
    | 'creator_studio'
    | 'airtime_bundles'
    | 'rewards_ledger';
  sourceScopeLabel: string;
  amountUsd: number;
  processorFeeUsd?: number;
  netSettledUsd?: number;
  currencyLocal?: string;
  amountLocal?: number;
  amountSol?: number;
  solUsdRate?: number;
  settlementMode?: 'live_configured' | 'live_treasury_ledger';
  settlementReference?: string;
  paystackTransferCode?: string;
  requiresOtp?: boolean;
  externalGatewaySettled?: boolean;
  gatewayFallbackNote?: string;
  expirationPolicy?: 'unlimited';
  expiresAt?: null;
  expirationLabel?: string;
  status: 'Disbursed' | 'Processing (1-2 Business Days)' | 'Reversed';
  settlementEta: string;
  note: string;
  createdAt: string;
  ownerEmail: string;
  reversedAt?: string;
  reversalId?: string;
  reversalReason?: string;
}

export interface OwnerRailMeta {
  rail: OwnerWithdrawalRail;
  label: string;
  monetizationMethodId: string;
  settlementEta: string;
  placeholderDestination: string;
  placeholderAccount: string;
  placeholderRouting: string;
}

export interface SolPriceInfo {
  usdPerSol: number;
  source: 'live' | 'cached' | 'fallback';
  updatedAt: string;
}

export interface PaystackKeyDiagnosticsInfo {
  configured: boolean;
  keyMode: 'live' | 'test' | 'public_key_error' | 'invalid_pattern' | 'missing';
  patternValid: boolean;
  publicKeyConfigured?: boolean;
  publicKeyMode?: 'live' | 'test' | 'secret_key_error' | 'invalid_pattern' | 'missing';
  publicKeyPatternValid?: boolean;
  modeMismatch?: boolean;
  hint: string;
}

export interface SettlementStatusInfo {
  settlementMode: 'live_configured' | 'live_treasury_ledger';
  anyFiatGatewayLive?: boolean;
  mtnMomoConfigured?: boolean;
  ghanaPayConfigured?: boolean;
  flutterwaveConfigured?: boolean;
  paypalConfigured?: boolean;
  paystackDiagnostics?: PaystackKeyDiagnosticsInfo;
  configuredRails: string[];
  solanaRpcUrl: string;
  note: string;
}

export interface OwnerPayoutsResponse {
  owner: {
    name: string;
    email: string;
    domain: string;
    packageId: string;
  };
  withdrawalPolicy?: {
    expirationDuration: 'unlimited';
    expiresAt: null;
    label: string;
    reversalSupported: boolean;
  };
  solUsdRate?: SolPriceInfo;
  fxRates?: AfricaFxRates;
  settlementStatus?: SettlementStatusInfo;
  complianceGate?: {
    kycGate: {
      allowed: boolean;
      status: string;
      sessionId: string;
      provider: string;
      requireVerifiedKycBeforePayout: boolean;
      reason: string;
    };
    taxProfile: {
      id: string;
      formType: string;
      taxIdMasked: string;
      withholdingRatePercent: number;
      status: string;
    } | null;
    clearingSummary: {
      availableUsd: number;
      pendingClearingUsd: number;
      totalLedgerUsd: number;
      nextClearingAt: string | null;
      defaultClearingHours: number;
      pendingCount: number;
    };
  };
  balances: {
    availableUsd: number;
    pendingClearingUsd?: number;
    totalLedgerUsd?: number;
    taxWithheldYtdUsd?: number;
    availableSol?: number;
    availableGhs?: number;
    totalWithdrawnUsd: number;
    totalWithdrawnSol?: number;
    lifetimeCreatorNetUsd: number;
    websiteNetUsd: number;
    androidApkNetUsd: number;
    base44AppNetUsd: number;
  };
  withdrawalPattern?: WithdrawalPatternMetadata;
  autoPayoutSummary?: {
    enabled: boolean;
    triggerMode: AutoPayoutTriggerMode;
    minimumThresholdUsd: number;
    reserveFloorUsd: number;
    scheduleInterval: AutoPayoutScheduleInterval;
    targetMethodId: string | null;
    lastSweepAt: string | null;
    nextSweepAt: string | null;
    lastStatus: string;
    autoPausedDueToFailures: boolean;
    totalAutoSettledUsd: number;
    totalAutoRunsCount: number;
  };
  methods: OwnerWithdrawalMethod[];
  withdrawals: OwnerWithdrawalRecord[];
  supportedRails: OwnerRailMeta[];
}

export interface RewardConversionRecord {
  id: string;
  mode: 'accrued' | 'custom';
  platform: 'website' | 'android_apk' | 'base44_app';
  clicksConverted: number;
  watchMinutesConverted: number;
  watchHoursConverted: number;
  articleReadMinutesConverted: number;
  qualifiedViewsConverted: number;
  grossUsd: number;
  creatorNetUsd: number;
  equivalentSol: number;
  solUsdRate: number;
  note: string;
  createdAt: string;
}

export interface RewardsSummaryResponse {
  solUsdRate: SolPriceInfo;
  settlementStatus: SettlementStatusInfo;
  rates: {
    webClickNetUsd: number;
    appClickNetUsd: number;
    watchHourNetUsd: number;
    watchMinuteNetUsd: number;
    articleReadHourNetUsd: number;
    qualifiedViewNetUsd: number;
    creatorSharePercent: number;
  };
  unconverted: {
    clicks: number;
    watchSeconds: number;
    watchMinutes: number;
    watchHours: number;
    articleReadSeconds: number;
    articleReadMinutes: number;
    qualifiedViews: number;
    grossUsd: number;
    creatorNetUsd: number;
    equivalentSol: number;
    breakdown: {
      clicksNetUsd: number;
      watchTimeNetUsd: number;
      articleReadNetUsd: number;
      qualifiedViewsNetUsd: number;
    };
  };
  totals: {
    totalClicksTracked: number;
    totalWatchHoursTracked: number;
    lifetimeConvertedUsd: number;
    lifetimeConvertedSol: number;
    availableToWithdrawUsd: number;
    availableToWithdrawSol: number;
  };
  conversions: RewardConversionRecord[];
}

export type VerifiableRecordType =
  | 'GENESIS_VERIFIED_OPENING'
  | 'REVENUE_CREDIT'
  | 'CREATOR_EARNINGS_CLAIM'
  | 'AIRTIME_CONVERSION'
  | 'MOMO_WITHDRAWAL'
  | 'PAYOUT_WITHDRAWAL'
  | 'WITHDRAWAL_REVERSAL'
  | 'LEDGER_RECONCILIATION';

export interface VerifiableLedgerRecord {
  seq: number;
  id: string;
  recordType: VerifiableRecordType;
  timestamp: string;
  rail: string;
  networkCode: string;
  accountMasked: string;
  amountUsd: number;
  deltaUsd: number;
  amountLocal?: number;
  currencyLocal?: string;
  balanceBeforeUsd: number;
  balanceAfterUsd: number;
  referenceId: string;
  settlementMode: 'live_configured' | 'live_treasury_ledger';
  note: string;
  prevHash: string;
  recordHash: string;
}

export interface VerifiableDatabaseCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VerifiableDatabaseReport {
  status: 'verified' | 'tamper_or_mismatch';
  chainValid: boolean;
  balanceMatched: boolean;
  zeroSandboxConfirmed: boolean;
  treasuryMatched: boolean;
  engine: string;
  accountMode: 'live_production';
  sandboxDisabledAt: string;
  verifiedAt: string;
  totalRecords: number;
  headSeq: number;
  genesisHash: string;
  headHash: string;
  verifiedBalanceUsd: number;
  verifiedBalanceGhs: number;
  livePendingPayoutUsd: number;
  treasuryCreatorPayableUsd: number;
  momoReady: boolean;
  momoDefaultWallet: string;
  momoDefaultNetwork: string;
  checksPassed: number;
  checksTotal: number;
  checks: VerifiableDatabaseCheck[];
  records: VerifiableLedgerRecord[];
  withdrawalPattern?: WithdrawalPatternMetadata;
}

interface OwnerWithdrawalSectionProps {
  data: OwnerPayoutsResponse | null;
  rewardsData: RewardsSummaryResponse | null;
  externalRefreshKey?: number;
  platformUncollectedUsd?: number;
  platformTotalClicks?: number;
  platformTotalWatchHours?: number;
  onUpdated: (payload: {
    ownerPayouts: OwnerPayoutsResponse;
    rewards?: RewardsSummaryResponse;
    payoutConfig?: PayoutConfig;
    revenueEngine?: RevenueEngineResponse;
    platformThresholds?: unknown;
    availableUsd?: number;
  }) => void;
}

function downloadReceiptText(record: OwnerWithdrawalRecord) {
  const solLine =
    typeof record.amountSol === 'number'
      ? `SOL Equivalent:    ${record.amountSol.toFixed(4)} SOL (@ $${(record.solUsdRate ?? 185).toFixed(2)}/SOL)`
      : null;
  const localLine =
    typeof record.amountLocal === 'number' && record.currencyLocal
      ? `Local Settlement:  ${record.currencyLocal} ${record.amountLocal.toFixed(2)}`
      : null;
  const fallbackLine = record.gatewayFallbackNote
    ? `Gateway Note:      ${record.gatewayFallbackNote}`
    : null;
  const reversalLines =
    record.status === 'Reversed'
      ? [
          `Reversal ID:       ${record.reversalId ?? 'Recorded'}`,
          `Reversed At:       ${record.reversedAt ?? 'Recorded'}`,
          `Reversal Reason:   ${record.reversalReason ?? 'Wrong transaction reversed'}`
        ]
      : [];

  const lines = [
    'NEWS HUB 24+ OFFICIAL OWNER WITHDRAWAL RECEIPT',
    '================================================',
    `Receipt ID:        ${record.id}`,
    `Settlement Ref:    ${record.settlementReference ?? record.id}`,
    `Owner Email:       ${record.ownerEmail}`,
    `Gross Amount:      $${record.amountUsd.toFixed(2)} USD (${record.currency} payout)`,
    `Processor Fee:     $${(record.processorFeeUsd ?? 0).toFixed(2)} USD`,
    `Net Settled:       $${(record.netSettledUsd ?? record.amountUsd).toFixed(2)} USD`,
    ...(localLine ? [localLine] : []),
    ...(solLine ? [solLine] : []),
    `Revenue Source:    ${record.sourceScopeLabel}`,
    `Payout Rail:       ${record.railLabel}`,
    `Destination:       ${record.destinationLabel} (${record.maskedAccount})`,
    `Expiration Policy: ${record.expirationLabel ?? 'Unlimited · Never Expires'}`,
    `Status:            ${record.status}`,
    ...reversalLines,
    `Settlement Mode:   ${record.settlementMode === 'live_configured' ? 'Live Gateway Configured' : 'Live Treasury Ledger'}`,
    ...(fallbackLine ? [fallbackLine] : []),
    `Settlement ETA:    ${record.settlementEta}`,
    `Issued At:         ${record.createdAt}`,
    `Treasury Note:     ${record.note}`,
    '================================================',
    'Issued by News Hub 24+ (newshub24plus.com)'
  ].join('\n');

  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${record.id}-receipt.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OwnerWithdrawalSection({
  data,
  rewardsData,
  externalRefreshKey = 0,
  platformUncollectedUsd = 0,
  platformTotalClicks = 0,
  platformTotalWatchHours = 0,
  onUpdated
}: OwnerWithdrawalSectionProps) {
  const methods = data?.methods ?? [];
  const withdrawals = data?.withdrawals ?? [];
  const supportedRails = data?.supportedRails ?? [];
  const balances = data?.balances;
  const availableUsd = balances?.availableUsd ?? 0;
  const solRate = data?.solUsdRate?.usdPerSol ?? rewardsData?.solUsdRate.usdPerSol ?? 185;
  const ghsRate = data?.fxRates?.GHS ?? 15.5;
  const solRateSource = data?.solUsdRate?.source ?? rewardsData?.solUsdRate.source ?? 'fallback';
  const availableSol = balances?.availableSol ?? Number((availableUsd / solRate).toFixed(4));
  const availableGhs = balances?.availableGhs ?? Number((availableUsd * ghsRate).toFixed(2));
  const settlementStatus = data?.settlementStatus ?? rewardsData?.settlementStatus;

  // Verifiable SHA-256 Database & Express MTN MoMo Withdrawal State
  const [verifiableDb, setVerifiableDb] = useState<VerifiableDatabaseReport | null>(null);
  const [loadingVerifiableDb, setLoadingVerifiableDb] = useState<boolean>(false);
  const [reVerifyingDb, setReVerifyingDb] = useState<boolean>(false);
  const [exportingProof, setExportingProof] = useState<boolean>(false);
  const [syncingFirestore, setSyncingFirestore] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [firestoreSyncedCount, setFirestoreSyncedCount] = useState<number | null>(null);
  const [firestoreMomoOrders, setFirestoreMomoOrders] = useState<MomoWithdrawalOrderFirestore[]>([]);
  const [dbFeedback, setDbFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [momoPhoneInput, setMomoPhoneInput] = useState<string>('0557711975');
  const [momoNetworkInput, setMomoNetworkInput] = useState<string>('MTN');
  const [momoHolderInput, setMomoHolderInput] = useState<string>('Amewornu Derrick');
  const [momoCurrencyMode, setMomoCurrencyMode] = useState<'GHS' | 'USD'>('GHS');
  const [momoAmountInput, setMomoAmountInput] = useState<string>('');
  const [momoNoteInput, setMomoNoteInput] = useState<string>('');
  const [withdrawingMomo, setWithdrawingMomo] = useState<boolean>(false);
  const [momoFeedback, setMomoFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const hasInitializedMomoWalletRef = useRef<boolean>(false);
  const hasInitializedMomoAmountRef = useRef<boolean>(false);

  // Reward Converter State (Clicks + Watch Time + Watch Hours -> USD & SOL)
  const [converterMode, setConverterMode] = useState<'accrued' | 'custom'>('accrued');
  const [batchClicks, setBatchClicks] = useState<string>('250');
  const [batchWatchMinutes, setBatchWatchMinutes] = useState<string>('90');
  const [batchWatchHours, setBatchWatchHours] = useState<string>('4');
  const [batchPlatform, setBatchPlatform] = useState<'website' | 'android_apk' | 'base44_app'>('website');
  const [convertingRewards, setConvertingRewards] = useState<boolean>(false);
  const [sweepingAndTransferring, setSweepingAndTransferring] = useState<boolean>(false);
  const [convertFeedback, setConvertFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add new withdrawal method form state
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newRail, setNewRail] = useState<OwnerWithdrawalRail>('solana');
  const [accountHolderName, setAccountHolderName] = useState<string>('News Hub 24+ Owner');
  const [destinationLabel, setDestinationLabel] = useState<string>('');
  const [accountNumberOrHandle, setAccountNumberOrHandle] = useState<string>('');
  const [routingOrCode, setRoutingOrCode] = useState<string>('');
  const [newCurrency, setNewCurrency] = useState<string>('SOL');
  const [country, setCountry] = useState<string>('Solana Mainnet');
  const [setAsDefault, setSetAsDefault] = useState<boolean>(true);
  const [addingMethod, setAddingMethod] = useState<boolean>(false);
  const [mutatingMethodId, setMutatingMethodId] = useState<string | null>(null);
  const [methodFeedback, setMethodFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Request withdrawal form state
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const hasInitializedAmountRef = useRef<boolean>(false);
  const [sourceScope, setSourceScope] = useState<'all_channels' | 'website' | 'android_apk' | 'base44_app'>(
    'all_channels'
  );
  const [withdrawNote, setWithdrawNote] = useState<string>('');
  const [withdrawing, setWithdrawing] = useState<boolean>(false);
  const [withdrawFeedback, setWithdrawFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Wrong-transaction reversal state
  const REVERSAL_PRESET_REASONS = [
    'Wrong Destination Account',
    'Incorrect Withdrawal Amount',
    'Duplicate Payout Request',
    'Wrong Currency / Rail'
  ];
  const [reversingWithdrawalId, setReversingWithdrawalId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState<string>('Wrong Destination Account');
  const [submittingReversal, setSubmittingReversal] = useState<boolean>(false);
  const [reversalFeedback, setReversalFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dispatchingWithdrawalId, setDispatchingWithdrawalId] = useState<string | null>(null);
  const [dispatchFeedback, setDispatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [verifyingWithdrawalId, setVerifyingWithdrawalId] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [checkingPaystackDiag, setCheckingPaystackDiag] = useState<boolean>(false);
  const [paystackDiagResult, setPaystackDiagResult] = useState<{
    connected: boolean;
    diagnostics: PaystackKeyDiagnosticsInfo;
    balanceGhs?: number;
    ghanaBanksCount?: number;
    momoSupported?: boolean;
    message: string;
  } | null>(null);
  const [activatingPayoutServer, setActivatingPayoutServer] = useState<boolean>(false);
  const [processingQueuedLive, setProcessingQueuedLive] = useState<boolean>(false);
  const [payoutServerActivation, setPayoutServerActivation] = useState<{
    ok: boolean;
    status: string;
    activated: boolean;
    queuedWithdrawalsCount: number;
    kycGate?: { allowed: boolean; status: string; reason: string };
    characterValidation?: { ok: boolean; error?: string };
    paystackBalance?: {
      connected: boolean;
      balances: Array<{ currency: string; balanceLocal: number }>;
      error?: string;
    };
    recipientActivation?: {
      ok: boolean;
      active?: boolean;
      recipientCode?: string;
      accountName?: string;
      message: string;
    } | null;
    otpPendingWithdrawals?: Array<{
      id: string;
      transferCode?: string;
      destinationLabel: string;
      maskedAccount: string;
      amountUsd: number;
      amountLocal?: number;
      currencyLocal?: string;
    }>;
    queuedResults?: Array<{
      withdrawalId: string;
      dispatched: boolean;
      requiresOtp?: boolean;
      transferCode?: string;
      statusCode: number;
      message: string;
    }>;
    message: string;
  } | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [finalizingOtpId, setFinalizingOtpId] = useState<string | null>(null);
  const [otpFeedback, setOtpFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Prefix-Based Transaction ID (WD-YYYYMMDD-XXXX) Search & Filter State
  const [withdrawalSearchQuery, setWithdrawalSearchQuery] = useState<string>('');
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<
    'all' | 'wd_pattern' | 'disbursed' | 'queued' | 'reversed'
  >('all');
  const [auditSearchQuery, setAuditSearchQuery] = useState<string>('');
  const [sampleJsonOpen, setSampleJsonOpen] = useState<boolean>(false);
  const [sampleJsonPayload, setSampleJsonPayload] = useState<string>('');
  const [loadingSampleJson, setLoadingSampleJson] = useState<boolean>(false);
  const [copiedSampleJson, setCopiedSampleJson] = useState<boolean>(false);

  // Direct Live Payout API (POST /api/starting-server or POST /api/payout) Form State
  const [apiPayoutEndpoint, setApiPayoutEndpoint] = useState<'/api/starting-server' | '/api/payout'>('/api/starting-server');
  const [apiPayoutAmount, setApiPayoutAmount] = useState<string>('5.00');
  const [apiPayoutCurrency, setApiPayoutCurrency] = useState<'USD' | 'GHS' | 'NGN' | 'KES' | 'SOL'>('USD');
  const [apiPayoutDestination, setApiPayoutDestination] = useState<string>('default');
  const [apiPayoutReference, setApiPayoutReference] = useState<string>('Live Payout');
  const [apiPayoutSubmitting, setApiPayoutSubmitting] = useState<boolean>(false);
  const [apiPayoutFeedback, setApiPayoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [retryStatusText, setRetryStatusText] = useState<string | null>(null);
  const [startupConfigState, setStartupConfigState] = useState<{
    environment: string;
    viteReady: boolean;
    distBuilt: boolean;
    metrics: {
      port?: number;
      bindHost?: string;
      envPortConfigured?: boolean;
      keepWarmActive: boolean;
      intervalSeconds: number;
      startupDurationMs: number | null;
      viteInitDurationMs: number | null;
      uptimeSeconds: number;
      totalPings: number;
      successfulPings: number;
      lastPingLatencyMs: number | null;
      backoffPolicy: {
        strategy: string;
        baseDelayMs: number;
        maxDelayMs: number;
        factor: number;
        maxRetries: number;
        sampleScheduleMs: number[];
      };
    };
    steps: Array<{
      stepNumber: number;
      title: string;
      category: string;
      impact: string;
      description: string;
      commandOrSnippet: string;
    }>;
  } | null>(null);
  const [externalHostUrl, setExternalHostUrl] = useState<string>('');
  const [externalHostVerifying, setExternalHostVerifying] = useState<boolean>(false);
  const [externalHostResult, setExternalHostResult] = useState<{
    ok: boolean;
    message: string;
    webhookUrl?: string;
    withdrawUrl?: string;
    statusUrl?: string;
    observedHttpStatus?: number;
  } | null>(null);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState<boolean>(false);
  const [copiedStepNumber, setCopiedStepNumber] = useState<number | null>(null);
  const [copiedDeployFile, setCopiedDeployFile] = useState<string | null>(null);
  const [deployKitActionStatus, setDeployKitActionStatus] = useState<string | null>(null);
  const [warmingPingRunning, setWarmingPingRunning] = useState<boolean>(false);

  // Automatic Paystack Payouts + Paystack Transfers API state
  const [autoPayoutsData, setAutoPayoutsData] = useState<AutoPayoutsApiPayload | null>(null);
  const [autoEnabledInput, setAutoEnabledInput] = useState<boolean>(false);
  const [autoTriggerModeInput, setAutoTriggerModeInput] =
    useState<AutoPayoutTriggerMode>('threshold_sweep');
  const [autoThresholdInput, setAutoThresholdInput] = useState<string>('5.00');
  const [autoReserveFloorInput, setAutoReserveFloorInput] = useState<string>('0.00');
  const [autoScheduleInput, setAutoScheduleInput] =
    useState<AutoPayoutScheduleInterval>('daily');
  const [autoTargetMethodIdInput, setAutoTargetMethodIdInput] = useState<string>('');
  const [savingAutoPayouts, setSavingAutoPayouts] = useState<boolean>(false);
  const [previewingAutoPayouts, setPreviewingAutoPayouts] = useState<boolean>(false);
  const [runningAutoSweep, setRunningAutoSweep] = useState<boolean>(false);
  const [autoPayoutFeedback, setAutoPayoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [paystackGhanaBanks, setPaystackGhanaBanks] = useState<PaystackBankEntry[]>([]);
  const [paystackMomoNetworks, setPaystackMomoNetworks] = useState<PaystackBankEntry[]>([]);
  const [paystackBalanceState, setPaystackBalanceState] = useState<{
    configured: boolean;
    availableLocal: number;
    currency: string;
    message?: string;
  } | null>(null);
  const [paystackTransfers, setPaystackTransfers] = useState<PaystackBeneficiaryTransferRecord[]>([]);
  const [userTransferType, setUserTransferType] = useState<'mobile_money' | 'ghipss'>('mobile_money');
  const [userTransferBankCode, setUserTransferBankCode] = useState<string>('MTN');
  const [userTransferAccount, setUserTransferAccount] = useState<string>('');
  const [userTransferRecipientName, setUserTransferRecipientName] = useState<string>('');
  const [userTransferAmountGhs, setUserTransferAmountGhs] = useState<string>('20.00');
  const [userTransferFundingSource, setUserTransferFundingSource] = useState<
    'paystack_balance' | 'creator_wallet'
  >('paystack_balance');
  const [userTransferReason, setUserTransferReason] = useState<string>(
    'News Hub 24+ Creator / User Payout'
  );
  const [resolvingUserAccount, setResolvingUserAccount] = useState<boolean>(false);
  const [userAccountResolutionInfo, setUserAccountResolutionInfo] = useState<string | null>(null);
  const [sendingUserTransfer, setSendingUserTransfer] = useState<boolean>(false);
  const [userTransferFeedback, setUserTransferFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [otpInputsByTransfer, setOtpInputsByTransfer] = useState<Record<string, string>>({});
  const [finalizingTransferCode, setFinalizingTransferCode] = useState<string | null>(null);
  const [verifyingTransferRef, setVerifyingTransferRef] = useState<string | null>(null);

  const [resolvingAddMethodAccount, setResolvingAddMethodAccount] = useState<boolean>(false);
  const [addMethodVerifyFeedback, setAddMethodVerifyFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const withdrawalPatternMeta =
    data?.withdrawalPattern ?? verifiableDb?.withdrawalPattern ?? DEFAULT_WITHDRAWAL_PATTERN_META;

  const filteredWithdrawals = useMemo(() => {
    return withdrawals.filter((wd) => {
      if (withdrawalStatusFilter === 'wd_pattern' && !isPrefixWithdrawalId(wd.id)) return false;
      if (withdrawalStatusFilter === 'disbursed' && wd.status !== 'Disbursed') return false;
      if (
        withdrawalStatusFilter === 'queued' &&
        (wd.status === 'Disbursed' || wd.status === 'Reversed')
      ) {
        return false;
      }
      if (withdrawalStatusFilter === 'reversed' && wd.status !== 'Reversed') return false;
      return matchesWithdrawalSearch(wd, withdrawalSearchQuery);
    });
  }, [withdrawals, withdrawalSearchQuery, withdrawalStatusFilter]);

  const filteredAuditRecords = useMemo(() => {
    const records = verifiableDb?.records ?? [];
    return records.filter((rec) => matchesWithdrawalSearch(rec, auditSearchQuery));
  }, [verifiableDb?.records, auditSearchQuery]);

  const handleCheckPaystackDiagnostics = async () => {
    if (checkingPaystackDiag) return;
    setCheckingPaystackDiag(true);
    try {
      const res = await apiFetch('/api/monetization/paystack/diagnostics', { cache: 'no-store' });
      const payload = await safeReadJson<{
        connected: boolean;
        diagnostics: PaystackKeyDiagnosticsInfo;
        balanceGhs?: number;
        ghanaBanksCount?: number;
        momoSupported?: boolean;
        message: string;
      }>(res);
      setPaystackDiagResult(payload);
    } catch (err: unknown) {
      setPaystackDiagResult({
        connected: false,
        diagnostics: settlementStatus?.paystackDiagnostics ?? {
          configured: Boolean(settlementStatus?.ghanaPayConfigured),
          keyMode: 'invalid_pattern',
          patternValid: false,
          hint: 'Unable to check Paystack diagnostics right now.'
        },
        message: err instanceof Error ? err.message : 'Unable to check Paystack diagnostics.'
      });
    } finally {
      setCheckingPaystackDiag(false);
    }
  };

  const handleActivatePayoutServer = async (processQueued = false) => {
    if (activatingPayoutServer || processingQueuedLive) return;
    if (processQueued) {
      setProcessingQueuedLive(true);
    } else {
      setActivatingPayoutServer(true);
    }
    setOtpFeedback(null);
    try {
      const res = await apiFetch('/api/payouts/live/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          methodId: selectedMethodId || undefined,
          activateRecipient: true,
          processQueued
        })
      });
      const payload = await safeReadJson<{
        ok: boolean;
        status: string;
        activated: boolean;
        queuedWithdrawalsCount: number;
        kycGate?: { allowed: boolean; status: string; reason: string };
        characterValidation?: { ok: boolean; error?: string };
        paystackBalance?: {
          connected: boolean;
          balances: Array<{ currency: string; balanceLocal: number }>;
          error?: string;
        };
        recipientActivation?: {
          ok: boolean;
          active?: boolean;
          recipientCode?: string;
          accountName?: string;
          message: string;
        } | null;
        otpPendingWithdrawals?: Array<{
          id: string;
          transferCode?: string;
          destinationLabel: string;
          maskedAccount: string;
          amountUsd: number;
          amountLocal?: number;
          currencyLocal?: string;
        }>;
        queuedResults?: Array<{
          withdrawalId: string;
          dispatched: boolean;
          requiresOtp?: boolean;
          transferCode?: string;
          statusCode: number;
          message: string;
        }>;
        ownerPayouts?: OwnerPayoutsResponse;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || payload.message || 'Could not activate live payout server.');
      }
      if (payload.ownerPayouts) {
        onUpdated({
          ownerPayouts: payload.ownerPayouts,
          availableUsd: payload.ownerPayouts.balances.availableUsd
        });
      }
      setPayoutServerActivation({
        ok: Boolean(payload.ok),
        status: payload.status || (payload.activated ? 'activated' : 'attention_required'),
        activated: Boolean(payload.activated),
        queuedWithdrawalsCount: Number(payload.queuedWithdrawalsCount ?? 0),
        kycGate: payload.kycGate,
        characterValidation: payload.characterValidation,
        paystackBalance: payload.paystackBalance,
        recipientActivation: payload.recipientActivation ?? null,
        otpPendingWithdrawals: payload.otpPendingWithdrawals ?? [],
        queuedResults: payload.queuedResults ?? [],
        message: payload.message || 'Live payout server activation verified.'
      });
    } catch (err: unknown) {
      setPayoutServerActivation({
        ok: false,
        status: 'error',
        activated: false,
        queuedWithdrawalsCount: 0,
        message: err instanceof Error ? err.message : 'Unable to activate live payout server right now.'
      });
    } finally {
      setActivatingPayoutServer(false);
      setProcessingQueuedLive(false);
    }
  };

  const handleFinalizeTransferOtp = async (withdrawalId: string, transferCode?: string) => {
    if (finalizingOtpId) return;
    const rawOtp = (otpInputs[withdrawalId] || '').trim();
    if (!/^\d{4,10}$/.test(rawOtp)) {
      setOtpFeedback({
        type: 'error',
        text: 'Enter the 4–10 digit Paystack Transfer OTP code before confirming.'
      });
      return;
    }
    setOtpFeedback(null);
    setFinalizingOtpId(withdrawalId);
    try {
      const res = await apiFetch('/api/payouts/live/finalize-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          withdrawalId,
          transferCode,
          otp: rawOtp
        })
      });
      const payload = await safeReadJson<{
        ok?: boolean;
        message?: string;
        error?: string;
        ownerPayouts?: OwnerPayoutsResponse;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not confirm Paystack Transfer OTP.');
      }
      if (payload.ownerPayouts) {
        onUpdated({
          ownerPayouts: payload.ownerPayouts,
          availableUsd: payload.ownerPayouts.balances.availableUsd
        });
      }
      setOtpInputs((prev) => {
        const next = { ...prev };
        delete next[withdrawalId];
        return next;
      });
      setPayoutServerActivation((prev) =>
        prev
          ? {
              ...prev,
              otpPendingWithdrawals: (prev.otpPendingWithdrawals ?? []).filter(
                (item) => item.id !== withdrawalId
              )
            }
          : prev
      );
      setOtpFeedback({
        type: 'success',
        text: payload.message || 'Paystack transfer OTP confirmed and withdrawal disbursed.'
      });
    } catch (err: unknown) {
      setOtpFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to finalize Paystack transfer OTP.'
      });
    } finally {
      setFinalizingOtpId(null);
    }
  };

  const initiateLivePayoutHttpServer = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data, serverProof } = await initiateGenuinePayoutHttpServer(selectedMethodId);
      setSampleJsonPayload(
        `HTTP/1.1 200 OK\nContent-Type: application/json\nX-NH24-Server-Proof: ${serverProof}\n\n${JSON.stringify(data)}`
      );
      setApiPayoutFeedback({
        type: 'success',
        text: `Live payout starting server initiated (${data.status} · ready=${String(data.ready)} · ${data.timestamp}).`
      });
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            status: 'starting',
            ready: false,
            error:
              err instanceof Error ? err.message : 'Unable to initiate live payout starting server.'
          },
          null,
          2
        )
      );
      setApiPayoutFeedback({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Unable to initiate live payout starting server.'
      });
    } finally {
      setLoadingSampleJson(false);
    }
  }, [selectedMethodId]);

  const fastInitiateLivePayoutServer = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data, responseTimeMs } = await fastInitiateStartingServerPayouts(selectedMethodId);
      setSampleJsonPayload(JSON.stringify(data, null, 2));
      setApiPayoutFeedback({
        type: 'success',
        text: `Fast API initiated live payout starting server in ${responseTimeMs}ms (HTTP 200 HMAC-SHA256).`
      });
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            fastApi: true,
            status: 'starting',
            ready: false,
            error:
              err instanceof Error ? err.message : 'Unable to reach /api/fast/initiate.'
          },
          null,
          2
        )
      );
      setApiPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reach /api/fast/initiate.'
      });
    } finally {
      setLoadingSampleJson(false);
    }
  }, [selectedMethodId]);

  const verifyStatusHeadersCurl = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data } = await verifyCurlEndpointContract('/api/fast/initiate');
      setSampleJsonPayload(JSON.stringify(data, null, 2));
      setApiPayoutFeedback({
        type: 'success',
        text: `Verified HTTP ${data.statusCode} ${data.statusText}, strict headers, valid JSON, and platform splash disabled in ${data.responseTimeMs}ms.`
      });
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Unable to complete /api/curl-verify audit.'
          },
          null,
          2
        )
      );
      setApiPayoutFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to complete /api/curl-verify audit.'
      });
    } finally {
      setLoadingSampleJson(false);
    }
  }, []);

  const handleVerifyExternalHttpsHost = useCallback(async () => {
    const target = externalHostUrl.trim();
    if (!target) {
      setExternalHostResult({
        ok: false,
        message: 'Enter your deployed HTTPS host URL first (e.g. https://nh24-live-payout-server.onrender.com).'
      });
      return;
    }
    setExternalHostVerifying(true);
    setExternalHostResult(null);
    try {
      const res = await apiFetch('/api/payouts/verify-external-host', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target })
      });
      const payload = await safeReadJson<{
        ok?: boolean;
        message?: string;
        error?: string;
        webhookUrl?: string;
        withdrawUrl?: string;
        statusUrl?: string;
        observedHttpStatus?: number;
      }>(res);
      setExternalHostResult({
        ok: Boolean(res.ok && payload.ok),
        message: payload.message || payload.error || `Checked ${target} (HTTP ${res.status}).`,
        webhookUrl: payload.webhookUrl,
        withdrawUrl: payload.withdrawUrl,
        statusUrl: payload.statusUrl,
        observedHttpStatus: payload.observedHttpStatus ?? res.status
      });
    } catch (err: unknown) {
      setExternalHostResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to verify external HTTPS host.'
      });
    } finally {
      setExternalHostVerifying(false);
    }
  }, [externalHostUrl]);

  const handleDeployKitFile = useCallback(
    async (
      fileName: 'server.js' | 'package.json' | 'render.yaml' | 'fly.toml' | 'railway.json',
      mode: 'copy' | 'download'
    ) => {
      setDeployKitActionStatus(null);
      try {
        const res = await apiFetch('/api/payouts/deploy-kit', {
          method: 'GET',
          cache: 'no-store'
        });
        const payload = await safeReadJson<{
          ok?: boolean;
          files?: Record<string, string>;
          error?: string;
        }>(res);
        const content = payload.files?.[fileName];
        if (!res.ok || !payload.ok || typeof content !== 'string') {
          setDeployKitActionStatus(payload.error || `Unable to load ${fileName} from deploy kit.`);
          return;
        }
        if (mode === 'copy') {
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            await navigator.clipboard.writeText(content);
            setCopiedDeployFile(fileName);
            setDeployKitActionStatus(`Copied standalone ${fileName} to clipboard.`);
            window.setTimeout(() => setCopiedDeployFile(null), 1800);
          } else {
            setDeployKitActionStatus('Clipboard access is unavailable in this browser.');
          }
          return;
        }

        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        setDeployKitActionStatus(`Downloaded standalone ${fileName}.`);
      } catch (err: unknown) {
        setDeployKitActionStatus(
          err instanceof Error ? err.message : `Failed to load ${fileName}.`
        );
      }
    },
    []
  );

  const wakeLivePayoutStartingServer = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data } = await wakePayoutStartingServer({
        methodId: selectedMethodId || undefined,
        wakeReason: 'console_live_wake',
        verifyGateway: true,
        activateRecipient: false,
        forceRefresh: true
      });
      setSampleJsonPayload(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            genuineHttp200: false,
            error: err instanceof Error ? err.message : 'Unable to wake Live Payout Starting Server.'
          },
          null,
          2
        )
      );
    } finally {
      setLoadingSampleJson(false);
    }
  }, [selectedMethodId]);

  const fetchStartingServerHttp200Json = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data } = await fetchGenuineStartingServer(selectedMethodId);
      setSampleJsonPayload(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            genuineHttp200: false,
            error:
              err instanceof Error ? err.message : 'Unable to load Starting Server HTTP 200 JSON.'
          },
          null,
          2
        )
      );
    } finally {
      setLoadingSampleJson(false);
    }
  }, [selectedMethodId]);

  const fetchApiHealthHttp200Json = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data } = await fetchGenuineHealthProbe();
      setSampleJsonPayload(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            genuineHttp200: false,
            error: err instanceof Error ? err.message : 'Unable to reach /api/health.'
          },
          null,
          2
        )
      );
    } finally {
      setLoadingSampleJson(false);
    }
  }, []);

  const fetchApiPayoutReadinessJson = useCallback(async () => {
    setLoadingSampleJson(true);
    try {
      const { data } = await fetchGenuinePayoutReadiness(selectedMethodId);
      setSampleJsonPayload(JSON.stringify(data, null, 2));
    } catch (err: unknown) {
      setSampleJsonPayload(
        JSON.stringify(
          {
            ok: false,
            genuineHttp200: false,
            error: err instanceof Error ? err.message : 'Unable to reach /api/payouts/readiness.'
          },
          null,
          2
        )
      );
    } finally {
      setLoadingSampleJson(false);
    }
  }, [selectedMethodId]);

  const fetchStartupConfigAndSteps = useCallback(async (alsoShowJson = false) => {
    if (alsoShowJson) setLoadingSampleJson(true);
    setRetryStatusText(null);
    try {
      const res = await fetchWithRetryBackoff(
        '/api/startup-config',
        { cache: 'no-store' },
        {
          maxRetries: 4,
          baseDelayMs: 300,
          maxDelayMs: 8000,
          jitter: 'equal',
          onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
            setRetryStatusText(
              `Retry ${attempt}/${maxRetries} in ${delayMs}ms (${reason})…`
            );
          }
        }
      );
      const payload = await safeReadJson(res);
      if (payload.ok && Array.isArray(payload.steps) && payload.metrics) {
        setStartupConfigState({
          environment: String(payload.environment || 'live_preview'),
          viteReady: Boolean(payload.viteReady),
          distBuilt: Boolean(payload.distBuilt),
          metrics: payload.metrics,
          steps: payload.steps
        });
      }
      if (alsoShowJson) {
        setSampleJsonPayload(JSON.stringify(payload, null, 2));
      }
      setRetryStatusText(null);
    } catch (err: unknown) {
      setRetryStatusText(null);
      if (alsoShowJson) {
        setSampleJsonPayload(
          JSON.stringify(
            {
              success: false,
              error: err instanceof Error ? err.message : 'Unable to reach /api/startup-config.'
            },
            null,
            2
          )
        );
      }
    } finally {
      if (alsoShowJson) setLoadingSampleJson(false);
    }
  }, []);

  const handleExecuteWarmPingWithBackoff = useCallback(async () => {
    setWarmingPingRunning(true);
    setLoadingSampleJson(true);
    setRetryStatusText(null);
    try {
      const res = await fetchWithRetryBackoff(
        '/api/keep-warm/ping',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store'
        },
        {
          retryMutations: true,
          maxRetries: 3,
          baseDelayMs: 300,
          maxDelayMs: 4000,
          jitter: 'equal',
          onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
            setRetryStatusText(
              `Backoff retry ${attempt}/${maxRetries} after ${delayMs}ms (${reason})…`
            );
          }
        }
      );
      const payload = await safeReadJson(res);
      setSampleJsonPayload(JSON.stringify(payload, null, 2));
      setRetryStatusText(null);
      await fetchStartupConfigAndSteps(false);
    } catch (err: unknown) {
      setRetryStatusText(null);
      setSampleJsonPayload(
        JSON.stringify(
          {
            success: false,
            error: err instanceof Error ? err.message : 'Unable to reach /api/keep-warm/ping.'
          },
          null,
          2
        )
      );
    } finally {
      setWarmingPingRunning(false);
      setLoadingSampleJson(false);
    }
  }, [fetchStartupConfigAndSteps]);

  const handleStartingServerPreflight = async () => {
    if (apiPayoutSubmitting) return;
    setApiPayoutFeedback(null);
    setRetryStatusText(null);
    const parsedAmt = Number(apiPayoutAmount);
    const cleanRef = (apiPayoutReference.trim() || 'Live Payout')
      .normalize('NFKC')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
      .replace(/[\u2013\u2014\u2212]/g, '-');

    setApiPayoutSubmitting(true);
    try {
      const res = await apiFetch('/api/starting-server', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preflight',
          amountUsd: Number.isFinite(parsedAmt) && parsedAmt >= 0.01 ? parsedAmt : undefined,
          methodId:
            apiPayoutDestination !== 'default' && apiPayoutDestination !== 'primary'
              ? apiPayoutDestination
              : undefined,
          reference: cleanRef
        })
      });
      const payload = await safeReadJson<{
        ok?: boolean;
        success?: boolean;
        preflightPassed?: boolean;
        message?: string;
        error?: string;
        balances?: { availableUsd?: number };
      }>(res);
      setSampleJsonPayload(JSON.stringify(payload, null, 2));
      if (!res.ok || payload.preflightPassed === false) {
        throw new Error(payload.error || payload.message || 'Starting server preflight blocked.');
      }
      setApiPayoutFeedback({
        type: 'success',
        text: `${payload.message || 'Starting Server preflight passed (non-mutating).'} Available: $${Number(payload.balances?.availableUsd ?? availableUsd).toFixed(2)} USD.`
      });
    } catch (err: unknown) {
      setApiPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to run Starting Server preflight check.'
      });
    } finally {
      setApiPayoutSubmitting(false);
    }
  };

  const handleSubmitDirectApiPayout = async (e: FormEvent) => {
    e.preventDefault();
    if (apiPayoutSubmitting) return;
    setApiPayoutFeedback(null);
    setRetryStatusText(null);

    const parsedAmt = Number(apiPayoutAmount);
    const cleanCurrency = apiPayoutCurrency.trim().toUpperCase();
    const cleanDest = apiPayoutDestination.trim();
    const cleanRef = (apiPayoutReference.trim() || 'Live Payout')
      .normalize('NFKC')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
      .replace(/[\u2013\u2014\u2212]/g, '-');

    if (!apiPayoutAmount.trim() || !cleanCurrency || !cleanDest) {
      const errObj = {
        success: false,
        error: 'Missing required fields: amount, currency, or destination.'
      };
      setSampleJsonPayload(JSON.stringify(errObj, null, 2));
      setApiPayoutFeedback({ type: 'error', text: errObj.error });
      return;
    }

    if (!Number.isFinite(parsedAmt) || parsedAmt < 0.01) {
      const errObj = {
        success: false,
        error: 'Enter a numeric payout amount of at least 0.01.'
      };
      setSampleJsonPayload(JSON.stringify(errObj, null, 2));
      setApiPayoutFeedback({ type: 'error', text: errObj.error });
      return;
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `payout-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setApiPayoutSubmitting(true);
    try {
      await fetchWithRetryBackoff(
        '/api/starting-server',
        { cache: 'no-store' },
        {
          maxRetries: 3,
          baseDelayMs: 300,
          maxDelayMs: 4000,
          jitter: 'equal',
          onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
            setRetryStatusText(
              `Waking starting server (retry ${attempt}/${maxRetries} · ${delayMs}ms backoff · ${reason})…`
            );
          }
        }
      ).catch(() => null);
      setRetryStatusText(null);
      const requestBody =
        apiPayoutEndpoint === '/api/starting-server'
          ? {
              action: 'withdraw',
              amount: parsedAmt,
              currency: cleanCurrency,
              destination: cleanDest,
              reference: cleanRef,
              idempotencyKey
            }
          : {
              amount: parsedAmt,
              currency: cleanCurrency,
              destination: cleanDest,
              reference: cleanRef,
              idempotencyKey
            };

      const res = await apiFetch(apiPayoutEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
      const payload = await safeReadJson<{
        success?: boolean;
        message?: string;
        error?: string;
        data?: {
          transactionId?: string;
          status?: string;
          amount?: number;
          currency?: string;
          destination?: string;
          reference?: string;
        };
        withdrawal?: OwnerWithdrawalRecord;
        verifiableRecord?: VerifiableLedgerRecord;
        verifiableDatabase?: VerifiableDatabaseReport;
        ownerPayouts?: OwnerPayoutsResponse;
        rewards?: RewardsSummaryResponse;
        revenueEngine?: RevenueEngineResponse;
      }>(res);

      setSampleJsonPayload(JSON.stringify(payload, null, 2));

      if (!res.ok || payload.success === false) {
        throw new Error(payload.error || payload.message || 'Payout request did not succeed.');
      }

      if (payload.verifiableDatabase) {
        setVerifiableDb(payload.verifiableDatabase);
      }
      if (auth.currentUser?.emailVerified && payload.verifiableRecord) {
        const rec = payload.verifiableRecord;
        const wd = payload.withdrawal;
        void (async () => {
          try {
            if (!auth.currentUser) return;
            await syncVerifiableRecordToFirestore(auth.currentUser, rec);
            if (
              wd &&
              (rec.rail === 'ghana_momo' ||
                rec.rail === 'mobile_money' ||
                rec.rail === 'paystack_merchant' ||
                rec.rail === 'ghanapay_transfer')
            ) {
              await syncMomoWithdrawalOrderToFirestore(auth.currentUser, {
                id: wd.id,
                destinationLabel: wd.destinationLabel,
                maskedAccount: wd.maskedAccount,
                networkCode: rec.networkCode || 'MTN',
                currency: wd.currencyLocal || wd.currency || 'GHS',
                amountUsd: wd.amountUsd,
                feeUsd: wd.processorFeeUsd ?? 0,
                netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
                amountGhs: wd.amountLocal ?? 0,
                settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
                settlementReference: wd.settlementReference ?? wd.id,
                status: wd.status,
                verifiableRecordHash: rec.recordHash,
                note: wd.note
              });
            }
            await refreshFirestoreSnapshots(auth.currentUser.uid);
          } catch {
            // Optional background Cloud Firestore backup must never disrupt live withdrawals
          }
        })();
      }

      if (payload.ownerPayouts) {
        onUpdated({
          ownerPayouts: payload.ownerPayouts,
          rewards: payload.rewards,
          revenueEngine: payload.revenueEngine,
          availableUsd: payload.ownerPayouts.balances.availableUsd
        });
      }

      const txnId = payload.data?.transactionId || 'Recorded';
      const txnStatus = payload.data?.status || 'processing';
      setApiPayoutFeedback({
        type: 'success',
        text: `${payload.message || 'Payout initiated successfully'} (${txnId} · ${txnStatus})`
      });
    } catch (err: unknown) {
      setApiPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete live payout request.'
      });
    } finally {
      setApiPayoutSubmitting(false);
    }
  };

  useEffect(() => {
    if (sampleJsonOpen && !sampleJsonPayload) {
      void wakeLivePayoutStartingServer();
    }
  }, [sampleJsonOpen, sampleJsonPayload, wakeLivePayoutStartingServer]);

  const handleCopySampleHttp200Json = async () => {
    if (!sampleJsonPayload) return;
    try {
      await navigator.clipboard.writeText(sampleJsonPayload);
      setCopiedSampleJson(true);
      window.setTimeout(() => setCopiedSampleJson(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const fetchVerifiableDatabase = useCallback(async () => {
    setLoadingVerifiableDb(true);
    try {
      const res = await apiFetch('/api/database/verify', { cache: 'no-store' });
      if (!res.ok) return;
      const report = await safeReadJson<VerifiableDatabaseReport>(res);
      setVerifiableDb(report);
      if (!hasInitializedMomoWalletRef.current && report.momoDefaultWallet) {
        hasInitializedMomoWalletRef.current = true;
        setMomoPhoneInput(report.momoDefaultWallet);
        if (report.momoDefaultNetwork) {
          setMomoNetworkInput(report.momoDefaultNetwork);
        }
      }
    } catch {
      // Non-fatal background fetch
    } finally {
      setLoadingVerifiableDb(false);
    }
  }, []);

  const refreshFirestoreSnapshots = useCallback(async (uid: string) => {
    try {
      const [cloudRows, cloudMomo] = await Promise.all([
        loadVerifiableRecordsFromFirestore(uid),
        loadMomoWithdrawalOrdersFromFirestore(uid)
      ]);
      setFirestoreSyncedCount(cloudRows.length);
      setFirestoreMomoOrders(cloudMomo);
    } catch (err: unknown) {
      setDbFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Cloud Firestore ledger records.'
      });
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        void refreshFirestoreSnapshots(nextUser.uid);
      } else {
        setFirestoreSyncedCount(null);
        setFirestoreMomoOrders([]);
      }
    });
    return () => unsub();
  }, [refreshFirestoreSnapshots]);

  const syncAutoPayoutFormFromPayload = useCallback((payload: AutoPayoutsApiPayload) => {
    setAutoPayoutsData(payload);
    setAutoEnabledInput(Boolean(payload.config.enabled));
    setAutoTriggerModeInput(payload.config.triggerMode);
    setAutoThresholdInput(payload.config.minimumThresholdUsd.toFixed(2));
    setAutoReserveFloorInput(payload.config.reserveFloorUsd.toFixed(2));
    setAutoScheduleInput(payload.config.scheduleInterval);
    setAutoTargetMethodIdInput(
      payload.config.targetMethodId ??
        payload.selectedMethod?.id ??
        payload.eligibleMethods[0]?.id ??
        ''
    );
    if (payload.paystackBalance) {
      setPaystackBalanceState(payload.paystackBalance);
    }
  }, []);

  const fetchAutoPayoutsAndPaystackData = useCallback(async () => {
    try {
      const [autoRes, banksRes, transfersRes] = await Promise.all([
        apiFetch('/api/owner/auto-payouts', { cache: 'no-store' }),
        apiFetch('/api/paystack/banks?country=ghana&type=all', { cache: 'no-store' }),
        apiFetch('/api/paystack/transfers', { cache: 'no-store' })
      ]);
      const [autoPayload, banksPayload, transfersPayload] = await Promise.all([
        safeReadJson(autoRes),
        safeReadJson(banksRes),
        safeReadJson(transfersRes)
      ]);
      if (autoRes.ok && autoPayload.config) {
        syncAutoPayoutFormFromPayload(autoPayload as unknown as AutoPayoutsApiPayload);
      }
      if (banksRes.ok) {
        if (Array.isArray(banksPayload.ghanaBanks)) {
          setPaystackGhanaBanks(banksPayload.ghanaBanks as PaystackBankEntry[]);
        }
        if (Array.isArray(banksPayload.mobileMoneyNetworks)) {
          setPaystackMomoNetworks(banksPayload.mobileMoneyNetworks as PaystackBankEntry[]);
        }
      }
      if (transfersRes.ok) {
        if (Array.isArray(transfersPayload.transfers)) {
          setPaystackTransfers(transfersPayload.transfers as PaystackBeneficiaryTransferRecord[]);
        }
        if (transfersPayload.paystackBalance) {
          setPaystackBalanceState(
            transfersPayload.paystackBalance as {
              configured: boolean;
              availableLocal: number;
              currency: string;
              message?: string;
            }
          );
        }
      }
    } catch {
      // Non-fatal background dashboard sync
    }
  }, [syncAutoPayoutFormFromPayload]);

  useEffect(() => {
    void fetchVerifiableDatabase();
    void fetchAutoPayoutsAndPaystackData();
  }, [fetchVerifiableDatabase, fetchAutoPayoutsAndPaystackData, externalRefreshKey]);

  useEffect(() => {
    if (!hasInitializedMomoAmountRef.current && availableUsd > 0) {
      hasInitializedMomoAmountRef.current = true;
      if (momoCurrencyMode === 'GHS') {
        setMomoAmountInput((Math.floor(availableUsd * ghsRate * 100) / 100).toFixed(2));
      } else {
        setMomoAmountInput((Math.floor(availableUsd * 100) / 100).toFixed(2));
      }
    }
  }, [availableUsd, ghsRate, momoCurrencyMode]);

  useEffect(() => {
    const def = methods.find((m) => m.isDefault) ?? methods[0];
    if (def && (!selectedMethodId || !methods.some((m) => m.id === selectedMethodId))) {
      setSelectedMethodId(def.id);
    }
  }, [methods, selectedMethodId]);

  useEffect(() => {
    if (availableUsd > 0 && (!hasInitializedAmountRef.current || !amountInput || Number(amountInput) === 0)) {
      hasInitializedAmountRef.current = true;
      const safeMax = Math.floor(availableUsd * 100 + 0.0001) / 100;
      setAmountInput(safeMax.toFixed(2));
    }
  }, [availableUsd, amountInput]);

  useEffect(() => {
    if (newRail === 'solana') {
      setNewCurrency('SOL');
      setCountry('Solana Mainnet');
      setRoutingOrCode('');
    } else if (newRail === 'ghana_momo') {
      setNewCurrency('GHS');
      setCountry('Ghana');
      setRoutingOrCode('MTN');
    } else if (newRail === 'mobile_money') {
      setNewCurrency('GHS');
      setCountry('Ghana / Pan-Africa');
      setRoutingOrCode('MTN');
    } else if (newRail === 'ghanapay_transfer') {
      setNewCurrency('GHS');
      setCountry('Ghana');
      setRoutingOrCode('GCB');
    } else if (newRail === 'paystack_merchant') {
      setNewCurrency('GHS');
      setCountry('Ghana');
      setRoutingOrCode('MTN');
    } else if (newRail === 'flutterwave_payout') {
      setNewCurrency('GHS');
      setCountry('Ghana / Africa');
      setRoutingOrCode('MTN');
    } else {
      setNewCurrency((prev) => (prev === 'SOL' ? 'USD' : prev));
      setCountry((prev) => (prev === 'Solana Mainnet' ? 'United States' : prev));
    }
  }, [newRail]);

  const activeRailMeta = supportedRails.find((r) => r.rail === newRail);
  const selectedMethodObj = methods.find((m) => m.id === selectedMethodId);

  // Compute live preview for custom batch conversion
  const parsedBatchClicks = Math.max(0, Math.round(Number(batchClicks) || 0));
  const parsedBatchMinutes = Math.max(0, Number(batchWatchMinutes) || 0);
  const parsedBatchHours = Math.max(0, Number(batchWatchHours) || 0);
  const totalCustomHours = parsedBatchHours + parsedBatchMinutes / 60;
  const customClickRateNet =
    batchPlatform === 'website'
      ? rewardsData?.rates.webClickNetUsd ?? 0.126
      : rewardsData?.rates.appClickNetUsd ?? 0.154;
  const customWatchHourNet = rewardsData?.rates.watchHourNetUsd ?? 1.26;
  const customPreviewUsd = Number(
    (parsedBatchClicks * customClickRateNet + totalCustomHours * customWatchHourNet).toFixed(2)
  );
  const customPreviewSol = Number((customPreviewUsd / solRate).toFixed(4));

  const unconverted = rewardsData?.unconverted;
  const parsedAmount = Number(amountInput);
  const previewAmountUsd = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const estimatedFeeUsd = selectedMethodObj
    ? computeEstimatedWithdrawalFeeUsd(selectedMethodObj.rail, previewAmountUsd)
    : 0;
  const estimatedNetUsd = Math.max(0, Number((previewAmountUsd - estimatedFeeUsd).toFixed(2)));
  const previewAmountSol = Number((estimatedNetUsd / solRate).toFixed(4));
  const selectedLocalCur = selectedMethodObj?.currency?.toUpperCase() ?? 'USD';
  const fxRatesObj = data?.fxRates;
  const fallbackRatesMap: Record<string, number> = {
    USD: 1,
    GHS: fxRatesObj?.GHS ?? ghsRate,
    NGN: fxRatesObj?.NGN ?? 1550,
    KES: fxRatesObj?.KES ?? 129,
    ZAR: fxRatesObj?.ZAR ?? 18.2,
    EUR: 0.92,
    GBP: 0.79,
    CAD: 1.37
  };
  const selectedLocalRate =
    fxRatesObj?.rates?.[selectedLocalCur] ?? fallbackRatesMap[selectedLocalCur] ?? 1;
  const showsLocalCurrencyEstimate = selectedLocalCur !== 'USD' && selectedLocalCur !== 'SOL';
  const estimatedNetLocal = Number((estimatedNetUsd * selectedLocalRate).toFixed(2));
  const isAmountInvalid =
    !Number.isFinite(parsedAmount) || parsedAmount < 0.01 || parsedAmount > availableUsd + 0.001;

  const handleConvertRewards = async (modeOverride?: 'accrued' | 'custom') => {
    const mode = modeOverride ?? converterMode;
    setConvertFeedback(null);
    setConvertingRewards(true);
    try {
      const bodyPayload =
        mode === 'custom'
          ? {
              mode: 'custom',
              platform: batchPlatform,
              clicks: parsedBatchClicks,
              watchMinutes: parsedBatchMinutes,
              watchHours: parsedBatchHours
            }
          : { mode: 'accrued', platform: 'website' };

      const res = await apiFetch('/api/rewards/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not convert rewards right now.');
      }
      const freshOwner = payload.ownerPayouts as OwnerPayoutsResponse;
      onUpdated({
        ownerPayouts: freshOwner,
        rewards: payload.rewards as RewardsSummaryResponse,
        revenueEngine: payload.revenueEngine as RevenueEngineResponse,
        availableUsd: freshOwner.balances.availableUsd
      });
      setAmountInput(freshOwner.balances.availableUsd.toFixed(2));
      setConvertFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setConvertFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to convert engagement rewards.'
      });
    } finally {
      setConvertingRewards(false);
    }
  };

  const handleConvertAllAndTransfer = async (transferNow: boolean) => {
    setConvertFeedback(null);
    setWithdrawFeedback(null);
    setSweepingAndTransferring(true);
    try {
      const res = await apiFetch('/api/dashboard/convert-all-and-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transferNow,
          methodId: selectedMethodId || undefined,
          platform: batchPlatform,
          note: withdrawNote.trim() || undefined
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not convert all watch hours and clicks right now.');
      }
      const freshOwner = payload.ownerPayouts as OwnerPayoutsResponse;
      onUpdated({
        ownerPayouts: freshOwner,
        rewards: payload.rewards as RewardsSummaryResponse,
        revenueEngine: payload.revenueEngine as RevenueEngineResponse,
        platformThresholds: payload.platformThresholds,
        availableUsd: freshOwner.balances.availableUsd
      });
      setAmountInput(freshOwner.balances.availableUsd.toFixed(2));
      const msg = payload.message as string;
      if (transferNow) {
        setWithdrawFeedback({ type: 'success', text: msg });
      }
      setConvertFeedback({ type: 'success', text: msg });
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : 'Unable to complete watch-hours conversion and transfer.';
      if (transferNow) {
        setWithdrawFeedback({ type: 'error', text: errMsg });
      }
      setConvertFeedback({ type: 'error', text: errMsg });
    } finally {
      setSweepingAndTransferring(false);
    }
  };

  const handleAddMethod = async (e: FormEvent) => {
    e.preventDefault();
    setMethodFeedback(null);

    if (accountHolderName.trim().length < 2 || destinationLabel.trim().length < 2 || accountNumberOrHandle.trim().length < 4) {
      setMethodFeedback({
        type: 'error',
        text: 'Please fill in the owner name, bank/wallet name, and account, Solana address, email, or phone.'
      });
      return;
    }

    const cleanInput = (raw: string) =>
      raw
        .normalize('NFKC')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
        .replace(/[\u2013\u2014\u2212]/g, '-')
        .trim();

    setAddingMethod(true);
    try {
      const shouldVerifyPaystack =
        newRail === 'paystack_merchant' ||
        newRail === 'ghanapay_transfer' ||
        newRail === 'ghana_momo' ||
        newRail === 'mobile_money';
      const res = await apiFetch('/api/owner/withdrawal-methods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rail: newRail,
          accountHolderName: cleanInput(accountHolderName),
          destinationLabel: cleanInput(destinationLabel),
          accountNumberOrHandle: cleanInput(accountNumberOrHandle),
          routingOrCode: cleanInput(routingOrCode),
          currency: newRail === 'solana' ? 'SOL' : newCurrency,
          country: cleanInput(country) || 'Global',
          setAsDefault,
          verifyPaystackRecipient: shouldVerifyPaystack
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not save withdrawal method.');
      }

      onUpdated({
        ownerPayouts: payload.ownerPayouts as OwnerPayoutsResponse,
        payoutConfig: payload.payoutConfig as PayoutConfig
      });
      void fetchAutoPayoutsAndPaystackData();
      setSelectedMethodId(payload.method.id);
      setDestinationLabel('');
      setAccountNumberOrHandle('');
      setAddMethodVerifyFeedback(null);
      setRoutingOrCode(
        newRail === 'ghanapay_transfer'
          ? 'GCB'
          : newRail === 'ghana_momo' ||
              newRail === 'mobile_money' ||
              newRail === 'paystack_merchant' ||
              newRail === 'flutterwave_payout'
            ? 'MTN'
            : ''
      );
      setShowAddForm(false);
      setMethodFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setMethodFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save owner withdrawal method.'
      });
    } finally {
      setAddingMethod(false);
    }
  };

  const handleResolveAddMethodAccount = async () => {
    setAddMethodVerifyFeedback(null);
    const cleanAcct = accountNumberOrHandle.trim();
    if (cleanAcct.length < 6) {
      setAddMethodVerifyFeedback({
        type: 'error',
        text: 'Enter a valid Ghana MoMo number or bank account number first.'
      });
      return;
    }
    const inferredCode = (routingOrCode || (newRail === 'ghanapay_transfer' ? 'GCB' : 'MTN')).trim();
    const momoCodes = new Set(['MTN', 'VOD', 'ATL', 'TELECEL', 'AIRTELTIGO', 'VODAFONE']);
    const looksLikeMomo =
      newRail === 'ghana_momo' ||
      newRail === 'mobile_money' ||
      momoCodes.has(inferredCode.toUpperCase()) ||
      /^0[235]\d{8}$/.test(cleanAcct.replace(/[\s-]/g, ''));

    setResolvingAddMethodAccount(true);
    try {
      const res = await apiFetch('/api/paystack/resolve-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber: cleanAcct,
          bankCode: inferredCode,
          type: looksLikeMomo ? 'mobile_money' : 'ghipss',
          currency: newCurrency || 'GHS'
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(String(payload.error || payload.message || 'Account verification failed.'));
      }
      if (typeof payload.accountName === 'string' && payload.accountName.trim()) {
        setAccountHolderName(payload.accountName.trim());
      }
      setAddMethodVerifyFeedback({
        type: 'success',
        text: String(payload.message || 'Verified via Paystack.')
      });
    } catch (err: unknown) {
      setAddMethodVerifyFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to verify account via Paystack.'
      });
    } finally {
      setResolvingAddMethodAccount(false);
    }
  };

  const handleSaveAutoPayouts = async (overrideEnabled?: boolean) => {
    setAutoPayoutFeedback(null);
    const thresholdNum = Number(autoThresholdInput);
    const reserveNum = Number(autoReserveFloorInput);
    if (!Number.isFinite(thresholdNum) || thresholdNum < 1) {
      setAutoPayoutFeedback({
        type: 'error',
        text: 'Minimum auto-payout threshold must be at least $1.00 USD.'
      });
      return;
    }
    if (!Number.isFinite(reserveNum) || reserveNum < 0) {
      setAutoPayoutFeedback({
        type: 'error',
        text: 'Reserve floor must be $0.00 or higher.'
      });
      return;
    }

    const nextEnabled =
      typeof overrideEnabled === 'boolean' ? overrideEnabled : autoEnabledInput;

    setSavingAutoPayouts(true);
    try {
      const res = await apiFetch('/api/owner/auto-payouts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nextEnabled,
          triggerMode: autoTriggerModeInput,
          minimumThresholdUsd: thresholdNum,
          reserveFloorUsd: reserveNum,
          scheduleInterval: autoScheduleInput,
          targetMethodId: autoTargetMethodIdInput || undefined
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(String(payload.error || 'Could not save auto-payout rules.'));
      }
      syncAutoPayoutFormFromPayload(payload as unknown as AutoPayoutsApiPayload);
      if (payload.ownerPayouts) {
        onUpdated({ ownerPayouts: payload.ownerPayouts as OwnerPayoutsResponse });
      }
      setAutoPayoutFeedback({
        type: 'success',
        text: String(payload.message || 'Automatic Paystack payout rules saved.')
      });
    } catch (err: unknown) {
      setAutoPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save automatic payout configuration.'
      });
    } finally {
      setSavingAutoPayouts(false);
    }
  };

  const handlePreviewAutoPayouts = async () => {
    setAutoPayoutFeedback(null);
    setPreviewingAutoPayouts(true);
    try {
      const res = await apiFetch('/api/owner/auto-payouts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(String(payload.error || 'Unable to preview automatic payout eligibility.'));
      }
      syncAutoPayoutFormFromPayload(payload as unknown as AutoPayoutsApiPayload);
      setAutoPayoutFeedback({
        type: 'success',
        text: `Dry-Run Preview: ${String(payload.message || '')}`
      });
    } catch (err: unknown) {
      setAutoPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to preview eligibility.'
      });
    } finally {
      setPreviewingAutoPayouts(false);
    }
  };

  const handleRunAutoPayoutSweepNow = async () => {
    setAutoPayoutFeedback(null);
    setRunningAutoSweep(true);
    try {
      const res = await apiFetch('/api/owner/auto-payouts/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceWhenDisabled: false })
      });
      const payload = await safeReadJson(res);
      if (payload.autoPayouts) {
        syncAutoPayoutFormFromPayload(payload.autoPayouts as AutoPayoutsApiPayload);
      }
      if (payload.ownerPayouts) {
        onUpdated({
          ownerPayouts: payload.ownerPayouts as OwnerPayoutsResponse,
          availableUsd: (payload.ownerPayouts as OwnerPayoutsResponse).balances.availableUsd
        });
      }
      void fetchAutoPayoutsAndPaystackData();
      void fetchVerifiableDatabase();
      if (!res.ok) {
        throw new Error(String(payload.error || payload.message || 'Auto-payout sweep failed.'));
      }
      setAutoPayoutFeedback({
        type: payload.executed ? 'success' : 'error',
        text: String(payload.message || 'Auto-payout sweep completed.')
      });
    } catch (err: unknown) {
      setAutoPayoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to execute automatic Paystack sweep.'
      });
    } finally {
      setRunningAutoSweep(false);
    }
  };

  const handleResolveUserTransferAccount = async () => {
    setUserTransferFeedback(null);
    setUserAccountResolutionInfo(null);
    const cleanAcc = userTransferAccount.trim();
    if (cleanAcc.length < 6) {
      setUserTransferFeedback({
        type: 'error',
        text:
          userTransferType === 'mobile_money'
            ? 'Enter a valid 10-digit Ghana Mobile Money number.'
            : 'Enter a valid Ghana bank account number.'
      });
      return;
    }

    setResolvingUserAccount(true);
    try {
      const res = await apiFetch('/api/paystack/resolve-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber: cleanAcc,
          bankCode: userTransferBankCode,
          type: userTransferType,
          currency: 'GHS'
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(String(payload.error || payload.message || 'Account resolution failed.'));
      }
      if (typeof payload.accountName === 'string' && payload.accountName.trim()) {
        setUserTransferRecipientName(payload.accountName.trim());
      }
      setUserAccountResolutionInfo(String(payload.message || 'Account format verified.'));
    } catch (err: unknown) {
      setUserTransferFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to resolve account via Paystack.'
      });
    } finally {
      setResolvingUserAccount(false);
    }
  };

  const handleSendPaystackBeneficiaryTransfer = async (e: FormEvent) => {
    e.preventDefault();
    setUserTransferFeedback(null);
    const amt = Number(userTransferAmountGhs);
    if (!userTransferRecipientName.trim() || !userTransferAccount.trim() || !Number.isFinite(amt) || amt < 1) {
      setUserTransferFeedback({
        type: 'error',
        text: 'Enter recipient name, account/MoMo number, bank/network, and amount >= GH₵ 1.00.'
      });
      return;
    }

    const bankList =
      userTransferType === 'mobile_money'
        ? paystackMomoNetworks.length > 0
          ? paystackMomoNetworks
          : GHANA_MOMO_NETWORK_OPTIONS.map((m) => ({
              name: m.label,
              code: m.code,
              type: 'mobile_money',
              currency: 'GHS',
              country: 'Ghana'
            }))
        : paystackGhanaBanks.length > 0
          ? paystackGhanaBanks
          : GHANA_BANK_OPTIONS.map((b) => ({
              name: b.label,
              code: b.code,
              type: 'ghipss',
              currency: 'GHS',
              country: 'Ghana'
            }));

    const matchedBank = bankList.find((b) => b.code === userTransferBankCode);
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `PST-${crypto.randomUUID()}`
        : `PST-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setSendingUserTransfer(true);
    try {
      const res = await apiFetch('/api/paystack/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientName: userTransferRecipientName.trim(),
          accountNumber: userTransferAccount.trim(),
          bankCode: userTransferBankCode,
          bankOrNetworkName: matchedBank?.name ?? userTransferBankCode,
          type: userTransferType,
          currency: 'GHS',
          amountLocal: amt,
          fundingSource: userTransferFundingSource,
          reason: userTransferReason.trim() || 'News Hub 24+ Paystack Payout',
          idempotencyKey
        })
      });
      const payload = await safeReadJson(res);
      if (Array.isArray(payload.transfers)) {
        setPaystackTransfers(payload.transfers as PaystackBeneficiaryTransferRecord[]);
      }
      if (payload.paystackBalance) {
        setPaystackBalanceState(
          payload.paystackBalance as {
            configured: boolean;
            availableLocal: number;
            currency: string;
            message?: string;
          }
        );
      }
      if (payload.ownerPayouts) {
        const freshOwner = payload.ownerPayouts as OwnerPayoutsResponse;
        onUpdated({
          ownerPayouts: freshOwner,
          availableUsd: freshOwner.balances.availableUsd
        });
      }
      if (!res.ok) {
        throw new Error(String(payload.error || 'Paystack transfer could not be initiated.'));
      }
      setUserTransferAccount('');
      setUserTransferRecipientName('');
      setUserAccountResolutionInfo(null);
      setUserTransferFeedback({
        type: 'success',
        text: String(payload.message || 'Paystack transfer initiated.')
      });
    } catch (err: unknown) {
      setUserTransferFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send Paystack transfer.'
      });
    } finally {
      setSendingUserTransfer(false);
    }
  };

  const handleFinalizeBeneficiaryOtp = async (transferCode: string) => {
    const otpCode = (otpInputsByTransfer[transferCode] ?? '').trim();
    if (!otpCode) {
      setUserTransferFeedback({ type: 'error', text: 'Enter the Paystack OTP code first.' });
      return;
    }
    setUserTransferFeedback(null);
    setFinalizingTransferCode(transferCode);
    try {
      const res = await apiFetch('/api/paystack/transfer/finalize-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transferCode, otp: otpCode })
      });
      const payload = await safeReadJson(res);
      if (Array.isArray(payload.transfers)) {
        setPaystackTransfers(payload.transfers as PaystackBeneficiaryTransferRecord[]);
      }
      if (!res.ok) {
        throw new Error(String(payload.error || 'Unable to finalize transfer OTP.'));
      }
      setOtpInputsByTransfer((prev) => {
        const next = { ...prev };
        delete next[transferCode];
        return next;
      });
      setUserTransferFeedback({
        type: 'success',
        text: String(payload.message || 'Transfer OTP finalized.')
      });
    } catch (err: unknown) {
      setUserTransferFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'OTP finalization failed.'
      });
    } finally {
      setFinalizingTransferCode(null);
    }
  };

  const handleVerifyBeneficiaryTransferStatus = async (reference: string) => {
    setUserTransferFeedback(null);
    setVerifyingTransferRef(reference);
    try {
      const res = await apiFetch(`/api/paystack/transfer/verify/${encodeURIComponent(reference)}`, {
        cache: 'no-store'
      });
      const payload = await safeReadJson(res);
      if (Array.isArray(payload.transfers)) {
        setPaystackTransfers(payload.transfers as PaystackBeneficiaryTransferRecord[]);
      }
      if (!res.ok) {
        throw new Error(String(payload.error || 'Could not verify transfer status.'));
      }
      setUserTransferFeedback({
        type: 'success',
        text: `Transfer ${reference}: gateway status is ${String(payload.gatewayStatus || 'checked')}${payload.reason ? ` (${String(payload.reason)})` : ''}.`
      });
    } catch (err: unknown) {
      setUserTransferFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to verify Paystack transfer status.'
      });
    } finally {
      setVerifyingTransferRef(null);
    }
  };

  const handleSetDefaultMethod = async (methodId: string) => {
    if (mutatingMethodId) return;
    setMethodFeedback(null);
    setMutatingMethodId(methodId);
    try {
      const res = await apiFetch(`/api/owner/withdrawal-methods/${encodeURIComponent(methodId)}/default`, {
        method: 'PATCH'
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to set default method.');
      }
      onUpdated({
        ownerPayouts: payload.ownerPayouts as OwnerPayoutsResponse,
        payoutConfig: payload.payoutConfig as PayoutConfig
      });
      setSelectedMethodId(methodId);
      setMethodFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setMethodFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update default withdrawal method.'
      });
    } finally {
      setMutatingMethodId(null);
    }
  };

  const handleDeleteMethod = async (methodId: string) => {
    if (mutatingMethodId) return;
    setMethodFeedback(null);
    setMutatingMethodId(methodId);
    try {
      const res = await apiFetch(`/api/owner/withdrawal-methods/${encodeURIComponent(methodId)}`, {
        method: 'DELETE'
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to remove withdrawal method.');
      }
      onUpdated({
        ownerPayouts: payload.ownerPayouts as OwnerPayoutsResponse,
        payoutConfig: payload.payoutConfig as PayoutConfig
      });
      setMethodFeedback({ type: 'success', text: 'Withdrawal method removed.' });
    } catch (err: unknown) {
      setMethodFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete withdrawal method.'
      });
    } finally {
      setMutatingMethodId(null);
    }
  };

  const handleOwnerWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    if (withdrawing) return;
    setWithdrawFeedback(null);

    if (!selectedMethodId || methods.length === 0) {
      setWithdrawFeedback({ type: 'error', text: 'Select or add a withdrawal destination method first.' });
      return;
    }

    const amountToSubmit = Number(amountInput);

    if (!Number.isFinite(amountToSubmit) || amountToSubmit < 0.01) {
      setWithdrawFeedback({ type: 'error', text: 'Enter a withdrawal amount of at least $0.01.' });
      return;
    }
    if (amountToSubmit > availableUsd + 0.001) {
      setWithdrawFeedback({
        type: 'error',
        text: `Amount ($${amountToSubmit.toFixed(2)}) exceeds available owner balance ($${availableUsd.toFixed(2)}).`
      });
      return;
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `own-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setWithdrawing(true);
    try {
      const cleanNote = withdrawNote
        .normalize('NFKC')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
        .replace(/[\u2013\u2014\u2212]/g, '-')
        .trim();
      const payload = await safeWithdrawalPost<Record<string, any>>(
        '/api/payouts/live',
        {
          mode: 'execute',
          methodId: selectedMethodId,
          amountUsd: amountToSubmit,
          sourceScope,
          note: cleanNote,
          idempotencyKey
        },
        'Owner withdrawal could not be processed.'
      );

      const freshPayouts = payload.ownerPayouts as OwnerPayoutsResponse;
      if (payload.verifiableDatabase) {
        setVerifiableDb(payload.verifiableDatabase as VerifiableDatabaseReport);
      } else {
        void fetchVerifiableDatabase();
      }
      if (auth.currentUser?.emailVerified && payload.verifiableRecord) {
        const rec = payload.verifiableRecord as VerifiableLedgerRecord;
        const wd = payload.withdrawal as OwnerWithdrawalRecord | undefined;
        void (async () => {
          try {
            if (!auth.currentUser) return;
            await syncVerifiableRecordToFirestore(auth.currentUser, rec);
            if (
              wd &&
              (rec.rail === 'ghana_momo' ||
                rec.rail === 'mobile_money' ||
                rec.rail === 'paystack_merchant' ||
                rec.rail === 'ghanapay_transfer')
            ) {
              await syncMomoWithdrawalOrderToFirestore(auth.currentUser, {
                id: wd.id,
                destinationLabel: wd.destinationLabel,
                maskedAccount: wd.maskedAccount,
                networkCode: rec.networkCode || 'MTN',
                currency: wd.currencyLocal || wd.currency || 'GHS',
                amountUsd: wd.amountUsd,
                feeUsd: wd.processorFeeUsd ?? 0,
                netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
                amountGhs: wd.amountLocal ?? 0,
                settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
                settlementReference: wd.settlementReference ?? wd.id,
                status: wd.status,
                verifiableRecordHash: rec.recordHash,
                note: wd.note
              });
            }
            await refreshFirestoreSnapshots(auth.currentUser.uid);
          } catch {
            // Optional background Cloud Firestore backup must never block or disrupt withdrawals
          }
        })();
      }
      onUpdated({
        ownerPayouts: freshPayouts,
        rewards: payload.rewards as RewardsSummaryResponse | undefined,
        revenueEngine: payload.revenueEngine as RevenueEngineResponse,
        availableUsd: freshPayouts.balances.availableUsd
      });
      setAmountInput(
        freshPayouts.balances.availableUsd > 0 ? freshPayouts.balances.availableUsd.toFixed(2) : '0.00'
      );
      setWithdrawNote('');
      setWithdrawFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setWithdrawFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process owner withdrawal.'
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const handleDispatchLiveWithdrawal = async (withdrawalId: string) => {
    if (dispatchingWithdrawalId) return;
    setDispatchFeedback(null);
    setDispatchingWithdrawalId(withdrawalId);
    try {
      const res = await apiFetch(`/api/owner/withdrawals/${encodeURIComponent(withdrawalId)}/dispatch-live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not dispatch withdrawal to external payment rail.');
      }
      const freshPayouts = payload.ownerPayouts as OwnerPayoutsResponse;
      onUpdated({
        ownerPayouts: freshPayouts,
        availableUsd: freshPayouts.balances.availableUsd
      });
      setDispatchFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setDispatchFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to dispatch withdrawal live right now.'
      });
    } finally {
      setDispatchingWithdrawalId(null);
    }
  };

  const handleVerifyGatewayStatus = async (withdrawalId: string) => {
    if (verifyingWithdrawalId) return;
    setVerifyFeedback(null);
    setVerifyingWithdrawalId(withdrawalId);
    try {
      const res = await apiFetch(`/api/owner/withdrawals/${encodeURIComponent(withdrawalId)}/verify-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not query external gateway transfer status.');
      }
      if (payload.ownerPayouts) {
        const freshPayouts = payload.ownerPayouts as OwnerPayoutsResponse;
        onUpdated({
          ownerPayouts: freshPayouts,
          availableUsd: freshPayouts.balances.availableUsd
        });
      }
      void fetchVerifiableDatabase();
      setVerifyFeedback({
        type: payload.gatewayStatus === 'FAILED' || payload.gatewayStatus === 'REVERSED' ? 'error' : 'success',
        text: payload.message as string
      });
    } catch (err: unknown) {
      setVerifyFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to verify external gateway transfer status right now.'
      });
    } finally {
      setVerifyingWithdrawalId(null);
    }
  };

  const handleReverseWithdrawal = async (withdrawalId: string) => {
    setReversalFeedback(null);
    setSubmittingReversal(true);
    try {
      const res = await apiFetch(`/api/owner/withdrawals/${encodeURIComponent(withdrawalId)}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reversalReason.trim() || 'Wrong withdrawal transaction reversed by owner'
        })
      });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not reverse withdrawal transaction.');
      }
      const freshPayouts = payload.ownerPayouts as OwnerPayoutsResponse;
      if (payload.verifiableDatabase) {
        setVerifiableDb(payload.verifiableDatabase as VerifiableDatabaseReport);
      } else {
        void fetchVerifiableDatabase();
      }
      if (auth.currentUser?.emailVerified && payload.verifiableRecord) {
        const rec = payload.verifiableRecord as VerifiableLedgerRecord;
        void syncVerifiableRecordToFirestore(auth.currentUser, rec)
          .then(async () => {
            if (auth.currentUser) {
              await refreshFirestoreSnapshots(auth.currentUser.uid);
            }
          })
          .catch(() => {
            // Optional background Cloud Firestore backup
          });
      }
      onUpdated({
        ownerPayouts: freshPayouts,
        rewards: payload.rewards as RewardsSummaryResponse | undefined,
        revenueEngine: payload.revenueEngine as RevenueEngineResponse,
        availableUsd: freshPayouts.balances.availableUsd
      });
      setAmountInput(freshPayouts.balances.availableUsd.toFixed(2));
      setReversingWithdrawalId(null);
      setReversalFeedback({ type: 'success', text: payload.message as string });
    } catch (err: unknown) {
      setReversalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reverse withdrawal.'
      });
    } finally {
      setSubmittingReversal(false);
    }
  };

  const handleReVerifyDatabase = async () => {
    if (reVerifyingDb) return;
    setDbFeedback(null);
    setReVerifyingDb(true);
    try {
      const res = await apiFetch('/api/database/verify', { method: 'POST' });
      const payload = await safeReadJson(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to re-verify SHA-256 database.');
      }
      setVerifiableDb(payload as VerifiableDatabaseReport);
      setDbFeedback({
        type: payload.status === 'verified' ? 'success' : 'error',
        text: payload.message as string
      });
    } catch (err: unknown) {
      setDbFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to verify SHA-256 ledger database.'
      });
    } finally {
      setReVerifyingDb(false);
    }
  };

  const handleExportDatabaseProof = async () => {
    if (exportingProof) return;
    setDbFeedback(null);
    setExportingProof(true);
    try {
      const res = await apiFetch('/api/database/export');
      if (!res.ok) {
        throw new Error('Could not export verifiable database proof.');
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'newshub24-verifiable-database-proof.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDbFeedback({
        type: 'success',
        text: 'Downloaded full SHA-256 hash-chained database proof JSON.'
      });
    } catch (err: unknown) {
      setDbFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to export proof.'
      });
    } finally {
      setExportingProof(false);
    }
  };

  const handleSyncDatabaseToFirestore = async () => {
    if (syncingFirestore) return;
    setDbFeedback(null);
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified) {
      setDbFeedback({
        type: 'error',
        text: 'Sign in with a verified Google account using the top header Account menu to mirror SHA-256 ledger records and MoMo withdrawals to Cloud Firestore.'
      });
      return;
    }
    setSyncingFirestore(true);
    try {
      const recordsToPush = verifiableDb?.records ?? [];
      for (const rec of recordsToPush) {
        await syncVerifiableRecordToFirestore(currentUser, rec);
      }
      for (const wd of withdrawals) {
        const linkedRec = recordsToPush.find(
          (r) =>
            r.referenceId === (wd.settlementReference ?? wd.id) ||
            (wd.id && r.note.includes(wd.id))
        );
        if (
          linkedRec &&
          (linkedRec.rail === 'ghana_momo' ||
            linkedRec.rail === 'mobile_money' ||
            wd.destinationLabel.toLowerCase().includes('momo'))
        ) {
          await syncMomoWithdrawalOrderToFirestore(currentUser, {
            id: wd.id,
            destinationLabel: wd.destinationLabel,
            maskedAccount: wd.maskedAccount,
            networkCode: linkedRec.networkCode || 'MTN',
            currency: wd.currencyLocal || wd.currency || 'GHS',
            amountUsd: wd.amountUsd,
            feeUsd: wd.processorFeeUsd ?? 0,
            netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
            amountGhs: wd.amountLocal ?? 0,
            settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
            settlementReference: wd.settlementReference ?? wd.id,
            status: wd.status,
            verifiableRecordHash: linkedRec.recordHash,
            note: wd.note
          });
        }
      }
      const [cloudRows, cloudMomo] = await Promise.all([
        loadVerifiableRecordsFromFirestore(currentUser.uid),
        loadMomoWithdrawalOrdersFromFirestore(currentUser.uid)
      ]);
      setFirestoreSyncedCount(cloudRows.length);
      setFirestoreMomoOrders(cloudMomo);
      setDbFeedback({
        type: 'success',
        text: `Synced ${recordsToPush.length} local SHA-256 ledger record(s) to Cloud Firestore (${cloudRows.length} ledger record(s) & ${cloudMomo.length} MoMo withdrawal order(s) verified in Firestore).`
      });
    } catch (err: unknown) {
      setDbFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync verifiable database to Cloud Firestore.'
      });
    } finally {
      setSyncingFirestore(false);
    }
  };

  const parsedMomoRaw = Number(momoAmountInput);
  const momoEquivalentUsd =
    Number.isFinite(parsedMomoRaw) && parsedMomoRaw > 0
      ? momoCurrencyMode === 'GHS'
        ? Number((parsedMomoRaw / Math.max(1, ghsRate)).toFixed(2))
        : Number(parsedMomoRaw.toFixed(2))
      : 0;
  const momoEstimatedFeeUsd = computeEstimatedWithdrawalFeeUsd('ghana_momo', momoEquivalentUsd);
  const momoEstimatedNetUsd = Math.max(0, Number((momoEquivalentUsd - momoEstimatedFeeUsd).toFixed(2)));
  const momoEstimatedNetGhs = Number((momoEstimatedNetUsd * ghsRate).toFixed(2));
  const momoExceedsAvailable = momoEquivalentUsd > availableUsd + 0.02;

  const handleExpressMomoWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    if (withdrawingMomo) return;
    setMomoFeedback(null);

    if (!Number.isFinite(parsedMomoRaw) || parsedMomoRaw <= 0 || momoEquivalentUsd < 0.01) {
      setMomoFeedback({
        type: 'error',
        text: 'Enter a valid MTN MoMo withdrawal amount of at least $0.01 USD (or GH₵ 0.20).'
      });
      return;
    }
    if (momoExceedsAvailable) {
      setMomoFeedback({
        type: 'error',
        text: `Requested amount ($${momoEquivalentUsd.toFixed(2)}) exceeds verified available balance ($${availableUsd.toFixed(2)}).`
      });
      return;
    }
    if (momoPhoneInput.trim().length < 9) {
      setMomoFeedback({
        type: 'error',
        text: 'Enter your 10-digit MTN Mobile Money wallet number (e.g. 0557711975).'
      });
      return;
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `momo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setWithdrawingMomo(true);
    try {
      const cleanMomoField = (raw: string) =>
        raw
          .normalize('NFKC')
          .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00A0]/g, '')
          .replace(/[\u2013\u2014\u2212]/g, '-')
          .trim();
      const cleanMomoNote = cleanMomoField(momoNoteInput);
      const payload = await safeWithdrawalPost<Record<string, any>>(
        '/api/database/momo-withdraw',
        {
          ...(momoCurrencyMode === 'GHS'
            ? { amountGhs: Number(parsedMomoRaw.toFixed(2)) }
            : { amountUsd: Number(parsedMomoRaw.toFixed(2)) }),
          momoPhone: cleanMomoField(momoPhoneInput),
          networkCode: momoNetworkInput,
          accountHolderName: cleanMomoField(momoHolderInput) || 'Amewornu Derrick',
          note: cleanMomoNote || undefined,
          idempotencyKey
        },
        'Express MTN MoMo withdrawal could not be processed.'
      );

      const freshPayouts = payload.ownerPayouts as OwnerPayoutsResponse;
      const freshDb = payload.verifiableDatabase as VerifiableDatabaseReport | undefined;
      const wd = payload.withdrawal as OwnerWithdrawalRecord | undefined;
      const vRec = payload.verifiableRecord as VerifiableLedgerRecord | undefined;

      if (freshDb) {
        setVerifiableDb(freshDb);
      } else {
        void fetchVerifiableDatabase();
      }

      if (auth.currentUser?.emailVerified && vRec) {
        void (async () => {
          try {
            if (!auth.currentUser) return;
            await syncVerifiableRecordToFirestore(auth.currentUser, vRec);
            if (wd) {
              await syncMomoWithdrawalOrderToFirestore(auth.currentUser, {
                id: wd.id,
                destinationLabel: wd.destinationLabel,
                maskedAccount: wd.maskedAccount,
                networkCode: momoNetworkInput,
                currency: wd.currencyLocal || 'GHS',
                amountUsd: wd.amountUsd,
                feeUsd: wd.processorFeeUsd ?? 0,
                netSettledUsd: wd.netSettledUsd ?? wd.amountUsd,
                amountGhs: wd.amountLocal ?? momoEstimatedNetGhs,
                settlementMode: wd.settlementMode ?? 'live_treasury_ledger',
                settlementReference: wd.settlementReference ?? wd.id,
                status: wd.status,
                verifiableRecordHash: vRec.recordHash,
                note: wd.note
              });
            }
            await refreshFirestoreSnapshots(auth.currentUser.uid);
          } catch {
            // Optional background Cloud Firestore backup must never interrupt MoMo cashout
          }
        })();
      }

      onUpdated({
        ownerPayouts: freshPayouts,
        rewards: payload.rewards as RewardsSummaryResponse | undefined,
        revenueEngine: payload.revenueEngine as RevenueEngineResponse,
        availableUsd: freshPayouts.balances.availableUsd
      });

      const nextAvailUsd = freshPayouts.balances.availableUsd;
      setAmountInput(nextAvailUsd > 0 ? nextAvailUsd.toFixed(2) : '0.00');
      setMomoAmountInput(
        nextAvailUsd > 0
          ? (momoCurrencyMode === 'GHS' ? nextAvailUsd * ghsRate : nextAvailUsd).toFixed(2)
          : '0.00'
      );
      setMomoNoteInput('');

      setMomoFeedback({
        type: 'success',
        text: payload.message as string
      });
    } catch (err: unknown) {
      setMomoFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to execute Express MTN MoMo withdrawal.'
      });
    } finally {
      setWithdrawingMomo(false);
    }
  };

  return (
    <section
      id="owner-withdrawals"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#10100F]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-10">
        {/* Section Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1.5 flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5" />
              <span>Owner Treasury &amp; SOL Rewards · {data?.owner.domain ?? 'newshub24plus.com'} &amp; {data?.owner.packageId ?? 'com.newshub24plus.android'}</span>
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-2">
              Click &amp; Watch-Time Cash Converter · Owner Withdrawals (USD &amp; SOL)
            </h2>
            <p className="text-sm sm:text-base text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
              Convert reader clicks, video watch minutes, and watch hours into withdrawable cash (USD &amp; Solana SOL) for{' '}
              <span className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                {data?.owner.email ?? 'newshub24plus@gmail.com'}
              </span>{' '}
              and disburse directly to Bank Wire, PayPal, Wise, Mobile Money, Debit Card, or a Solana Web3 wallet.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] transition-colors whitespace-nowrap shrink-0 self-start"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddForm ? 'Close Method Form' : 'Add Withdrawal Method (Bank / SOL)'}</span>
          </button>
        </div>

        {/* Unlimited Withdrawal Expiration Policy & Settlement Transparency Strip */}
        <div className="space-y-3">
          <div className="p-4 bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <InfinityIcon className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
              <p className="text-[#14532D] dark:text-[#DCFCE7] leading-relaxed">
                <span className="font-semibold">Unlimited Withdrawal Expiration Active: </span>
                {data?.withdrawalPolicy?.label ??
                  'Creator & owner withdrawal balances, payout methods, and treasury receipts never expire (Zero Forfeiture).'}
                {' '}Wrong disbursements can also be reversed anytime to restore available treasury funds.
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-[#14532D] dark:text-[#4ADE80] shrink-0">
              Expires: Never (Unlimited)
            </span>
          </div>

          <div className="p-4 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-3 text-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {settlementStatus?.anyFiatGatewayLive ? (
                  <CheckCircle2 className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-[#991B1B] dark:text-[#F87171] shrink-0 mt-0.5" />
                )}
                <p className="text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                  <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    {settlementStatus?.anyFiatGatewayLive
                      ? 'Live Preferred-Account Settlement Active: '
                      : 'Preferred-Account Payout Queue Ready (Provider Keys Needed for External MoMo): '}
                  </span>
                  {settlementStatus?.note ??
                    'Withdrawals route directly to your selected preferred account without SHA-256 ledger or Firestore gates. Configure MTN MoMo, Paystack/GhanaPay, Flutterwave, or PayPal credentials in AI Studio Settings → Secrets to settle externally.'}
                </p>
              </div>
              <div className="font-mono text-xs shrink-0 text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                1 SOL = ${solRate.toFixed(2)} USD{' '}
                <span className="text-[#57534E] dark:text-[#A8A29E]">
                  ({solRateSource === 'live' ? 'Live CoinGecko' : solRateSource === 'cached' ? 'Cached Spot' : 'Ref Rate'})
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#ECE9E2] dark:border-[#242320] flex flex-wrap items-center justify-between gap-2 text-xs text-[#44403C] dark:text-[#D6D3CD]">
              <span>
                <strong className="text-[#141413] dark:text-[#F5F3EE]">Primary Preferred Account:</strong>{' '}
                {methods.find((m) => m.isDefault)?.destinationLabel ?? 'MTN MoMo Ghana'}{' '}
                <span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  ({methods.find((m) => m.isDefault)?.maskedAccount ?? '•••• 1975'})
                </span>{' '}
                · Direct Preferred-Account Routing (No Ledger Blocking)
              </span>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  settlementStatus?.anyFiatGatewayLive
                    ? 'text-[#14532D] dark:text-[#4ADE80]'
                    : 'text-[#92400E] dark:text-[#FCD34D]'
                }`}
              >
                {settlementStatus?.anyFiatGatewayLive
                  ? `Live External Rails: ${(settlementStatus.configuredRails ?? []).join(' · ')}`
                  : 'Waiting on Provider Secrets (AI Studio Settings → Secrets)'}
              </span>
            </div>
          </div>
        </div>

        {/* 4-Column Owner Balance Strip (with SOL equivalent) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-8 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Available to Withdraw (Cleared)</p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
              ${availableUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              ≈ {availableSol.toFixed(4)} SOL · ≈ GH₵ {availableGhs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              {(balances?.pendingClearingUsd ?? 0) > 0
                ? ` · Pending Hold: $${(balances?.pendingClearingUsd ?? 0).toFixed(2)}`
                : ' · Never Expires'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Total Withdrawn by Owner</p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
              ${(balances?.totalWithdrawnUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              ≈ {(balances?.totalWithdrawnSol ?? Number(((balances?.totalWithdrawnUsd ?? 0) / solRate).toFixed(4))).toFixed(4)} SOL · Reversible
            </p>
          </div>
          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Converted from Rewards</p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
              ${(rewardsData?.totals.lifetimeConvertedUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              {(rewardsData?.totals.totalWatchHoursTracked ?? 0).toFixed(1)}h watch · {(rewardsData?.totals.totalClicksTracked ?? 0).toLocaleString()} clicks
            </p>
          </div>
          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">Withdrawal Expiration Policy</p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
              Unlimited
            </p>
            <p className="font-mono text-xs text-[#14532D] dark:text-[#4ADE80] mt-0.5">
              {methods.length} Preferred Accounts · Zero Expiry
            </p>
          </div>
        </div>

        {/* DIRECT EXPRESS MTN MOMO WITHDRAWAL & EXTERNAL RAIL STATUS */}
        <div className="bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg overflow-hidden">
          <div className="px-6 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0 mt-1" />
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-serif text-lg sm:text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Direct Express Mobile Money Withdrawal
                  </h3>
                  <span
                    className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-sm border ${
                      settlementStatus?.anyFiatGatewayLive
                        ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#4ADE80] border-[#BBF7D0] dark:border-[#166534]'
                        : 'bg-[#FFFBEB] dark:bg-[#271F0E] text-[#92400E] dark:text-[#FCD34D] border-[#FDE68A] dark:border-[#78350F]'
                    }`}
                  >
                    {settlementStatus?.anyFiatGatewayLive
                      ? 'LIVE GATEWAY DISBURSEMENT READY'
                      : 'QUEUE MODE · ADD PROVIDER KEYS FOR LIVE TRANSFER'}
                  </span>
                </div>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Cash out straight to MTN MoMo, Telecel Cash, or AT Money without ledger verification locks or Firestore sign-in requirements.
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left 5 Cols: Live Provider Connection Checklist */}
            <div className="lg:col-span-5 space-y-4">
              <div className="p-4 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    External Disbursement Rail Readiness
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activatingPayoutServer || processingQueuedLive}
                      onClick={() => void handleActivatePayoutServer(false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-sm disabled:opacity-50"
                    >
                      <ShieldCheck className={`w-3 h-3 ${activatingPayoutServer ? 'animate-pulse' : ''}`} />
                      <span>{activatingPayoutServer ? 'Activating…' : 'Activate Live Payout Server & Balance'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={checkingPaystackDiag}
                      onClick={() => void handleCheckPaystackDiagnostics()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${checkingPaystackDiag ? 'animate-spin' : ''}`} />
                      <span>{checkingPaystackDiag ? 'Checking…' : 'Verify Paystack Key & Patterns'}</span>
                    </button>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#44403C] dark:text-[#D6D3CD]">MTN MoMo OpenAPI</span>
                    <span className={`font-mono text-[11px] font-semibold ${settlementStatus?.mtnMomoConfigured ? 'text-[#14532D] dark:text-[#4ADE80]' : 'text-[#92400E] dark:text-[#FCD34D]'}`}>
                      {settlementStatus?.mtnMomoConfigured ? 'Live Connected' : 'Keys Not Set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#44403C] dark:text-[#D6D3CD]">Paystack / GhanaPay GhIPSS</span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        settlementStatus?.paystackDiagnostics?.keyMode === 'live'
                          ? 'text-[#14532D] dark:text-[#4ADE80]'
                          : 'text-[#92400E] dark:text-[#FCD34D]'
                      }`}
                    >
                      {settlementStatus?.paystackDiagnostics?.keyMode === 'live'
                        ? 'Live Connected (sk_live_)'
                        : settlementStatus?.paystackDiagnostics?.keyMode === 'test'
                          ? 'Test Mode Only (sk_test_)'
                          : settlementStatus?.paystackDiagnostics?.keyMode === 'public_key_error'
                            ? 'Wrong Key Type (pk_)'
                            : settlementStatus?.paystackDiagnostics?.keyMode === 'invalid_pattern'
                              ? 'Invalid Key Pattern'
                              : settlementStatus?.ghanaPayConfigured
                                ? 'Live Connected'
                                : 'Keys Not Set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#44403C] dark:text-[#D6D3CD]">Flutterwave Transfers</span>
                    <span className={`font-mono text-[11px] font-semibold ${settlementStatus?.flutterwaveConfigured ? 'text-[#14532D] dark:text-[#4ADE80]' : 'text-[#92400E] dark:text-[#FCD34D]'}`}>
                      {settlementStatus?.flutterwaveConfigured ? 'Live Connected' : 'Keys Not Set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#44403C] dark:text-[#D6D3CD]">PayPal Payouts</span>
                    <span className={`font-mono text-[11px] font-semibold ${settlementStatus?.paypalConfigured ? 'text-[#14532D] dark:text-[#4ADE80]' : 'text-[#92400E] dark:text-[#FCD34D]'}`}>
                      {settlementStatus?.paypalConfigured ? 'Live Connected' : 'Keys Not Set'}
                    </span>
                  </div>
                </div>
                {payoutServerActivation && (
                  <div
                    role="status"
                    className={`p-3 rounded-sm border space-y-2 text-[11px] ${
                      payoutServerActivation.activated && payoutServerActivation.ok
                        ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                        : 'text-[#92400E] dark:text-[#FCD34D] bg-[#FFFBEB] dark:bg-[#271F0E] border-[#FDE68A] dark:border-[#78350F]'
                    }`}
                  >
                    <p className="font-semibold">{payoutServerActivation.message}</p>
                    <div className="font-mono space-y-1">
                      {payoutServerActivation.paystackBalance && (
                        <p>
                          Paystack Transfer Balance:{' '}
                          {payoutServerActivation.paystackBalance.connected
                            ? payoutServerActivation.paystackBalance.balances.length > 0
                              ? payoutServerActivation.paystackBalance.balances
                                  .map((b) => `${b.currency} ${b.balanceLocal.toFixed(2)}`)
                                  .join(' · ')
                              : 'GHS 0.00'
                            : payoutServerActivation.paystackBalance.error || 'Unavailable'}
                        </p>
                      )}
                      {payoutServerActivation.recipientActivation && (
                        <p>
                          Recipient Pre-Check:{' '}
                          {payoutServerActivation.recipientActivation.ok
                            ? `${payoutServerActivation.recipientActivation.recipientCode ?? 'Active'}${
                                payoutServerActivation.recipientActivation.accountName
                                  ? ` (${payoutServerActivation.recipientActivation.accountName})`
                                  : ''
                              }`
                            : payoutServerActivation.recipientActivation.message}
                        </p>
                      )}
                      {payoutServerActivation.characterValidation && payoutServerActivation.kycGate && (
                        <p>
                          Preflight: {payoutServerActivation.characterValidation.ok ? 'Characters OK' : payoutServerActivation.characterValidation.error} · KYC {payoutServerActivation.kycGate.status.toUpperCase()}
                        </p>
                      )}
                    </div>
                    {payoutServerActivation.queuedWithdrawalsCount > 0 && (
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={processingQueuedLive || activatingPayoutServer}
                          onClick={() => void handleActivatePayoutServer(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-sm disabled:opacity-50"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {processingQueuedLive
                              ? 'Processing Queued…'
                              : `Process Queued Withdrawals Live (${payoutServerActivation.queuedWithdrawalsCount})`}
                          </span>
                        </button>
                      </div>
                    )}
                    {payoutServerActivation.otpPendingWithdrawals &&
                      payoutServerActivation.otpPendingWithdrawals.length > 0 && (
                        <div className="pt-2 border-t border-[#BBF7D0] dark:border-[#166534] space-y-2">
                          <p className="font-semibold">
                            Paystack Transfer OTP Required ({payoutServerActivation.otpPendingWithdrawals.length})
                          </p>
                          {payoutServerActivation.otpPendingWithdrawals.map((pendingOtp) => (
                            <div
                              key={pendingOtp.id}
                              className="flex flex-wrap items-center gap-2 bg-white dark:bg-[#171715] p-2 rounded-sm border border-[#D6D1C7] dark:border-[#3A3732]"
                            >
                              <span className="font-mono text-[11px] text-[#141413] dark:text-[#F5F3EE] flex-1 min-w-[140px]">
                                {pendingOtp.id} · ${pendingOtp.amountUsd.toFixed(2)} ({pendingOtp.transferCode})
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={10}
                                value={otpInputs[pendingOtp.id] ?? ''}
                                onChange={(e) =>
                                  setOtpInputs((prev) => ({ ...prev, [pendingOtp.id]: e.target.value }))
                                }
                                placeholder="Paystack OTP"
                                className="w-28 px-2 py-1 text-[11px] font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                              />
                              <button
                                type="button"
                                disabled={finalizingOtpId !== null}
                                onClick={() =>
                                  void handleFinalizeTransferOtp(pendingOtp.id, pendingOtp.transferCode)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-sm disabled:opacity-50"
                              >
                                <Lock className="w-3 h-3" />
                                <span>
                                  {finalizingOtpId === pendingOtp.id
                                    ? 'Finalizing…'
                                    : 'Finalize & Activate Payout'}
                                </span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                )}
                {paystackDiagResult && (
                  <p
                    role="status"
                    className={`text-[11px] font-mono px-2.5 py-2 rounded-sm border ${
                      paystackDiagResult.connected && paystackDiagResult.diagnostics.keyMode === 'live' && !paystackDiagResult.diagnostics.modeMismatch
                        ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                        : 'text-[#92400E] dark:text-[#FCD34D] bg-[#FFFBEB] dark:bg-[#271F0E] border-[#FDE68A] dark:border-[#78350F]'
                    }`}
                  >
                    {paystackDiagResult.message}
                    {paystackDiagResult.diagnostics.modeMismatch || !paystackDiagResult.diagnostics.publicKeyPatternValid
                      ? ` · ${paystackDiagResult.diagnostics.hint}`
                      : ''}
                    {paystackDiagResult.connected && typeof paystackDiagResult.ghanaBanksCount === 'number'
                      ? ` · Active Paystack Ghana MoMo/GhIPSS rails: ${paystackDiagResult.ghanaBanksCount}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="p-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-2 text-xs text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Why is cash not hitting an external MoMo wallet yet?
                </p>
                <p>
                  {settlementStatus?.anyFiatGatewayLive
                    ? settlementStatus?.paystackDiagnostics?.keyMode === 'test'
                      ? 'Your PAYSTACK_SECRET_KEY is a Test Key (sk_test_...). Test keys never move real cedis or match live Paystack references — replace PAYSTACK_SECRET_KEY with your sk_live_... key in AI Studio Settings → Secrets.'
                      : 'Live disbursement credentials are active. Submitting a withdrawal now sends an external transfer request directly to your chosen provider.'
                    : 'No external payment provider API keys are configured in AI Studio Settings → Secrets yet. Withdrawals submitted now queue safely as "Processing" so you can transmit them live with one click ("Dispatch Live") as soon as you add MTN MoMo, Paystack, or Flutterwave secrets.'}
                </p>
              </div>
            </div>

            {/* Right 7 Cols: Express MTN MoMo Direct Withdrawal */}
            <form
              onSubmit={handleExpressMomoWithdraw}
              noValidate
              className="lg:col-span-7 p-5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                  <h4 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Express MTN MoMo Withdrawal
                  </h4>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  Direct to Wallet
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="express-momo-phone" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    MTN MoMo Number
                  </label>
                  <input
                    id="express-momo-phone"
                    type="tel"
                    value={momoPhoneInput}
                    onChange={(e) => setMomoPhoneInput(e.target.value)}
                    placeholder="0557711975"
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label htmlFor="express-momo-network" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Mobile Money Network
                  </label>
                  <select
                    id="express-momo-network"
                    value={momoNetworkInput}
                    onChange={(e) => setMomoNetworkInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    {PAN_AFRICA_MOMO_NETWORK_OPTIONS.map((net) => (
                      <option key={net.code} value={net.code}>
                        {net.code} — {net.label.split(' (')[0]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="express-momo-amount" className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD]">
                    Amount ({momoCurrencyMode === 'GHS' ? 'GH₵ Cedis' : 'USD $'})
                  </label>
                  <div className="inline-flex border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm overflow-hidden text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => {
                        if (momoCurrencyMode !== 'GHS') {
                          setMomoCurrencyMode('GHS');
                          const usdVal = Number(momoAmountInput);
                          if (Number.isFinite(usdVal) && usdVal > 0) {
                            setMomoAmountInput((usdVal * ghsRate).toFixed(2));
                          }
                        }
                      }}
                      className={`px-2 py-0.5 ${
                        momoCurrencyMode === 'GHS'
                          ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                          : 'bg-white dark:bg-[#171715] text-[#57534E] dark:text-[#A8A29E]'
                      }`}
                    >
                      GH₵
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (momoCurrencyMode !== 'USD') {
                          setMomoCurrencyMode('USD');
                          const ghsVal = Number(momoAmountInput);
                          if (Number.isFinite(ghsVal) && ghsVal > 0) {
                            setMomoAmountInput((ghsVal / Math.max(1, ghsRate)).toFixed(2));
                          }
                        }
                      }}
                      className={`px-2 py-0.5 ${
                        momoCurrencyMode === 'USD'
                          ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                          : 'bg-white dark:bg-[#171715] text-[#57534E] dark:text-[#A8A29E]'
                      }`}
                    >
                      USD $
                    </button>
                  </div>
                </div>

                <input
                  id="express-momo-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={momoAmountInput}
                  onChange={(e) => setMomoAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />

                <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-mono">
                  {[
                    { label: '$1', usd: Math.min(1, availableUsd) },
                    { label: '$5', usd: Math.min(5, availableUsd) },
                    { label: '$10', usd: Math.min(10, availableUsd) },
                    { label: '50%', usd: availableUsd * 0.5 },
                    { label: 'Max', usd: availableUsd }
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={availableUsd < 0.01}
                      onClick={() => {
                        const targetUsd = Math.floor(preset.usd * 100 + 0.0001) / 100;
                        if (momoCurrencyMode === 'GHS') {
                          setMomoAmountInput((Math.floor(targetUsd * ghsRate * 100) / 100).toFixed(2));
                        } else {
                          setMomoAmountInput(targetUsd.toFixed(2));
                        }
                      }}
                      className="px-2 py-0.5 border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm bg-white dark:bg-[#171715] text-[#991B1B] dark:text-[#F87171] hover:border-[#991B1B] disabled:opacity-40 font-semibold"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="express-momo-holder" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Recipient Account Name
                  </label>
                  <input
                    id="express-momo-holder"
                    type="text"
                    value={momoHolderInput}
                    onChange={(e) => setMomoHolderInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label htmlFor="express-momo-note" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Reference Note (Optional)
                  </label>
                  <input
                    id="express-momo-note"
                    type="text"
                    value={momoNoteInput}
                    onChange={(e) => setMomoNoteInput(e.target.value)}
                    placeholder="e.g. Owner MoMo Cashout"
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
              </div>

              <div className="p-3 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-1 font-mono text-[11px] tabular-nums">
                <div className="flex justify-between text-[#57534E] dark:text-[#A8A29E]">
                  <span>USD Equivalent (1% MoMo fee max $3):</span>
                  <span>${momoEquivalentUsd.toFixed(2)} (-${momoEstimatedFeeUsd.toFixed(2)} fee)</span>
                </div>
                <div className="flex justify-between font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  <span>Estimated Net MoMo Settlement:</span>
                  <span>
                    GH₵ {momoEstimatedNetGhs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${momoEstimatedNetUsd.toFixed(2)})
                  </span>
                </div>
              </div>

              {momoFeedback && (
                <p
                  role="status"
                  className={`text-xs font-medium px-3 py-2 rounded-md border ${
                    momoFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {momoFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={
                  withdrawingMomo ||
                  availableUsd < 0.01 ||
                  momoEquivalentUsd < 0.01 ||
                  momoExceedsAvailable
                }
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50 transition-colors"
              >
                <ArrowDownToLine className="w-4 h-4" />
                <span>
                  {withdrawingMomo
                    ? 'Sending MoMo Withdrawal…'
                    : settlementStatus?.anyFiatGatewayLive
                      ? `Send to MTN MoMo Live (GH₵ ${momoEstimatedNetGhs.toFixed(2)})`
                      : `Queue MTN MoMo Withdrawal (GH₵ ${momoEstimatedNetGhs.toFixed(2)})`}
                </span>
              </button>
            </form>
          </div>
        </div>

        {/* AUTOMATIC PAYSTACK PAYOUTS (LINKED GHANAIAN BANK ACCOUNT & MOBILE MONEY) */}
        <div className="bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg overflow-hidden">
          <div className="px-6 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Landmark className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Automatic Paystack Payouts — Linked Ghanaian Bank &amp; Mobile Money
                  </h3>
                  <span
                    className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border rounded-sm ${
                      autoPayoutsData?.config.enabled
                        ? 'text-[#14532D] dark:text-[#4ADE80] border-[#BBF7D0] dark:border-[#14532D] bg-[#F0FDF4] dark:bg-[#0B2213]'
                        : 'text-[#57534E] dark:text-[#A8A29E] border-[#DFDBD2] dark:border-[#3A3732] bg-white dark:bg-[#141413]'
                    }`}
                  >
                    {autoPayoutsData?.config.autoPausedDueToFailures
                      ? 'Paused (Failure Guard)'
                      : autoPayoutsData?.config.enabled
                        ? 'Auto-Settlement Active'
                        : 'Manual / Off'}
                  </span>
                </div>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Automatically settle your cleared balance into your linked Ghanaian Bank (GhIPSS) or Mobile Money wallet via Paystack Transfers API.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <div className="px-3 py-1.5 bg-white dark:bg-[#141413] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md">
                <span className="text-[#78716C] mr-1.5">Paystack Balance:</span>
                <strong className="text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                  {paystackBalanceState?.configured
                    ? `${paystackBalanceState.currency} ${paystackBalanceState.availableLocal.toFixed(2)}`
                    : 'Not Connected'}
                </strong>
              </div>
              <div className="px-3 py-1.5 bg-white dark:bg-[#141413] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md">
                <span className="text-[#78716C] mr-1.5">Auto-Settled Total:</span>
                <strong className="text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                  ${(autoPayoutsData?.config.totalAutoSettledUsd ?? 0).toFixed(2)}
                </strong>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="flex flex-col justify-between p-3.5 bg-[#FBF9F5] dark:bg-[#121210] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                <span className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Auto-Settlement Status
                </span>
                <label className="mt-2 inline-flex items-center gap-2.5 text-xs text-[#292524] dark:text-[#D6D3CD] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoEnabledInput}
                    onChange={(e) => setAutoEnabledInput(e.target.checked)}
                    className="rounded border-[#D6D1C7] text-[#14532D] focus:ring-[#14532D]"
                  />
                  <span>
                    {autoEnabledInput
                      ? 'Enabled — auto-sweep when rules pass'
                      : 'Paused — settle only on manual action'}
                  </span>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="auto-payout-target"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD]"
                  >
                    Linked Ghana Bank / MoMo Destination
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewRail('paystack_merchant');
                      setNewCurrency('GHS');
                      setCountry('Ghana');
                      setRoutingOrCode(paystackGhanaBanks[0]?.code ?? '040100');
                      setShowAddForm(true);
                    }}
                    className="text-[11px] font-medium text-[#991B1B] dark:text-[#F87171] hover:underline"
                  >
                    + Link Ghana Bank
                  </button>
                </div>
                <select
                  id="auto-payout-target"
                  value={autoTargetMethodIdInput}
                  onChange={(e) => setAutoTargetMethodIdInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                >
                  {(autoPayoutsData?.eligibleMethods ?? []).length === 0 ? (
                    <option value="">No eligible Ghana Bank or MoMo linked yet</option>
                  ) : (
                    (autoPayoutsData?.eligibleMethods ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.destinationLabel} · {m.maskedAccount} ({m.routingOrCode})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="auto-payout-trigger"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Trigger Mode
                </label>
                <select
                  id="auto-payout-trigger"
                  value={autoTriggerModeInput}
                  onChange={(e) => setAutoTriggerModeInput(e.target.value as AutoPayoutTriggerMode)}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                >
                  <option value="threshold_sweep">Threshold Sweep (60s check when cleared &ge; min)</option>
                  <option value="scheduled_interval">Scheduled Interval (Hourly / Daily / Weekly)</option>
                  <option value="on_credit">Instant on Verified Credit (Checkout / Webhook)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="auto-payout-threshold"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Minimum Sweep Threshold ($ USD)
                </label>
                <input
                  id="auto-payout-threshold"
                  type="number"
                  step="0.50"
                  min="1.00"
                  value={autoThresholdInput}
                  onChange={(e) => setAutoThresholdInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />
              </div>

              <div>
                <label
                  htmlFor="auto-payout-reserve"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Wallet Reserve Floor ($ USD kept in wallet)
                </label>
                <input
                  id="auto-payout-reserve"
                  type="number"
                  step="0.50"
                  min="0.00"
                  value={autoReserveFloorInput}
                  onChange={(e) => setAutoReserveFloorInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />
              </div>

              <div>
                <label
                  htmlFor="auto-payout-schedule"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Schedule Cadence
                </label>
                <select
                  id="auto-payout-schedule"
                  value={autoScheduleInput}
                  onChange={(e) => setAutoScheduleInput(e.target.value as AutoPayoutScheduleInterval)}
                  disabled={autoTriggerModeInput !== 'scheduled_interval'}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] disabled:opacity-50 focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                >
                  <option value="hourly">Hourly</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </div>
            </div>

            {autoPayoutsData?.preview && (
              <div className="p-3.5 bg-[#FBF9F5] dark:bg-[#121210] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    Eligibility Preview ({autoPayoutsData.preview.code}):{' '}
                    <span className="font-normal text-[#57534E] dark:text-[#A8A29E]">
                      {autoPayoutsData.preview.reason}
                    </span>
                  </p>
                  <p className="text-[11px] font-mono text-[#78716C] tabular-nums">
                    Cleared ${autoPayoutsData.preview.clearedAvailableUsd.toFixed(2)} · Sweepable $
                    {autoPayoutsData.preview.sweepableUsd.toFixed(2)} · Est. Net GH₵{' '}
                    {autoPayoutsData.preview.estimatedNetGhs.toFixed(2)}
                    {autoPayoutsData.config.nextSweepAt
                      ? ` · Next Scheduled: ${new Date(autoPayoutsData.config.nextSweepAt).toLocaleString()}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePreviewAutoPayouts}
                    disabled={previewingAutoPayouts}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE] rounded-md hover:bg-[#F5F2EB] dark:hover:bg-[#1F1E1B] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${previewingAutoPayouts ? 'animate-spin' : ''}`} />
                    <span>Dry-Run Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAutoPayouts()}
                    disabled={savingAutoPayouts}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#F5F3EE] dark:text-[#141413] dark:hover:bg-[#E7E5E4] rounded-md disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingAutoPayouts ? 'Saving Rules…' : 'Save Auto-Payout Rules'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRunAutoPayoutSweepNow}
                    disabled={runningAutoSweep || !autoPayoutsData.config.enabled}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{runningAutoSweep ? 'Sweeping Live…' : 'Run Auto-Sweep Now'}</span>
                  </button>
                </div>
              </div>
            )}

            {autoPayoutFeedback && (
              <p
                role="status"
                className={`text-xs px-3 py-2 rounded-md border ${
                  autoPayoutFeedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0B2213] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#14532D]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1212] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {autoPayoutFeedback.text}
              </p>
            )}

            {(autoPayoutsData?.config.history ?? []).length > 0 && (
              <div className="border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
                <div className="px-4 py-2 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] text-[11px] font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#A8A29E]">
                  Recent Automatic Paystack Sweep History
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-56 overflow-y-auto">
                  {(autoPayoutsData?.config.history ?? []).slice(0, 8).map((run) => (
                    <div
                      key={run.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            {run.id}
                          </span>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 border border-[#DFDBD2] dark:border-[#3A3732] rounded-sm text-[#57534E] dark:text-[#A8A29E]">
                            {run.triggeredBy}
                          </span>
                          <span
                            className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm ${
                              run.status === 'settled'
                                ? 'bg-[#F0FDF4] text-[#14532D] dark:bg-[#0B2213] dark:text-[#4ADE80]'
                                : run.status === 'failed'
                                  ? 'bg-[#FEF2F2] text-[#991B1B] dark:bg-[#2A1212] dark:text-[#FCA5A5]'
                                  : 'bg-[#F5F2EB] text-[#57534E] dark:bg-[#1C1B19] dark:text-[#A8A29E]'
                            }`}
                          >
                            {run.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">{run.reason}</p>
                      </div>
                      <div className="text-right font-mono tabular-nums text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        <div className="text-[#141413] dark:text-[#F5F3EE] font-semibold">
                          ${run.amountUsd.toFixed(2)}
                          {run.amountLocal ? ` · GH₵ ${run.amountLocal.toFixed(2)}` : ''}
                        </div>
                        <div>{new Date(run.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* PAYSTACK TRANSFERS API — SEND PAYOUTS TO USER MOBILE MONEY OR GHANAIAN BANK ACCOUNTS */}
        <div className="bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg overflow-hidden">
          <div className="px-6 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Send className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
              <div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Paystack Transfers API — Send User Payouts (Mobile Money &amp; Ghanaian Banks)
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                  Verify recipient accounts via Paystack, create transfer recipients, send GHS payouts to user MoMo wallets or GhIPSS bank accounts, finalize OTPs, and track live status.
                </p>
              </div>
            </div>

            <div className="inline-flex border border-[#D6D1C7] dark:border-[#3A3732] rounded-md overflow-hidden bg-white dark:bg-[#141413] text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setUserTransferType('mobile_money');
                  setUserTransferBankCode(paystackMomoNetworks[0]?.code ?? 'MTN');
                  setUserAccountResolutionInfo(null);
                }}
                className={`px-3 py-1.5 transition-colors ${
                  userTransferType === 'mobile_money'
                    ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413]'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F2EB] dark:hover:bg-[#1C1B19]'
                }`}
              >
                Ghana Mobile Money
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserTransferType('ghipss');
                  setUserTransferBankCode(paystackGhanaBanks[0]?.code ?? '040100');
                  setUserAccountResolutionInfo(null);
                }}
                className={`px-3 py-1.5 border-l border-[#D6D1C7] dark:border-[#3A3732] transition-colors ${
                  userTransferType === 'ghipss'
                    ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413]'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:bg-[#F5F2EB] dark:hover:bg-[#1C1B19]'
                }`}
              >
                Ghana Bank Account (GhIPSS)
              </button>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <form onSubmit={handleSendPaystackBeneficiaryTransfer} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="user-transfer-bank"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    {userTransferType === 'mobile_money'
                      ? 'Mobile Money Network'
                      : 'Ghanaian Bank (Paystack GhIPSS Directory)'}
                  </label>
                  <select
                    id="user-transfer-bank"
                    value={userTransferBankCode}
                    onChange={(e) => setUserTransferBankCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    {userTransferType === 'mobile_money'
                      ? (paystackMomoNetworks.length > 0
                          ? paystackMomoNetworks
                          : GHANA_MOMO_NETWORK_OPTIONS.map((m) => ({
                              name: m.label,
                              code: m.code
                            }))
                        ).map((net) => (
                          <option key={net.code} value={net.code}>
                            {net.name} ({net.code})
                          </option>
                        ))
                      : (paystackGhanaBanks.length > 0
                          ? paystackGhanaBanks
                          : GHANA_BANK_OPTIONS.map((b) => ({
                              name: b.label,
                              code: b.code
                            }))
                        ).map((bank) => (
                          <option key={bank.code} value={bank.code}>
                            {bank.name} ({bank.code})
                          </option>
                        ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="user-transfer-account"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    {userTransferType === 'mobile_money'
                      ? 'User MoMo Phone Number'
                      : 'User Bank Account Number'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="user-transfer-account"
                      type="text"
                      required
                      value={userTransferAccount}
                      onChange={(e) => setUserTransferAccount(e.target.value)}
                      placeholder={
                        userTransferType === 'mobile_money' ? '0557711975' : '0123456789012'
                      }
                      className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                    <button
                      type="button"
                      onClick={handleResolveUserTransferAccount}
                      disabled={resolvingUserAccount}
                      className="px-3 py-2 text-xs font-semibold bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE] rounded-md hover:bg-[#EAE5DC] dark:hover:bg-[#262420] disabled:opacity-50 whitespace-nowrap"
                    >
                      {resolvingUserAccount ? 'Verifying…' : 'Verify Name'}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="user-transfer-name"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Recipient Full Legal Name
                  </label>
                  <input
                    id="user-transfer-name"
                    type="text"
                    required
                    value={userTransferRecipientName}
                    onChange={(e) => setUserTransferRecipientName(e.target.value)}
                    placeholder="Verified account holder name"
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="user-transfer-amount"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Payout Amount (GHS GH₵)
                  </label>
                  <input
                    id="user-transfer-amount"
                    type="number"
                    step="0.50"
                    min="1.00"
                    required
                    value={userTransferAmountGhs}
                    onChange={(e) => setUserTransferAmountGhs(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="user-transfer-funding"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Funding Source
                  </label>
                  <select
                    id="user-transfer-funding"
                    value={userTransferFundingSource}
                    onChange={(e) =>
                      setUserTransferFundingSource(
                        e.target.value as 'paystack_balance' | 'creator_wallet'
                      )
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    <option value="paystack_balance">
                      Paystack Merchant Balance ({paystackBalanceState?.currency ?? 'GHS'}{' '}
                      {(paystackBalanceState?.availableLocal ?? 0).toFixed(2)})
                    </option>
                    <option value="creator_wallet">
                      Creator Wallet Balance (${availableUsd.toFixed(2)} USD cleared)
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="user-transfer-reason"
                    className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Transfer Narration / Reference
                  </label>
                  <input
                    id="user-transfer-reason"
                    type="text"
                    value={userTransferReason}
                    onChange={(e) => setUserTransferReason(e.target.value)}
                    placeholder="Creator / User payout"
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                </div>
              </div>

              {userAccountResolutionInfo && (
                <p className="text-xs text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0B2213] border border-[#BBF7D0] dark:border-[#14532D] px-3 py-2 rounded-md">
                  {userAccountResolutionInfo}
                </p>
              )}

              {userTransferFeedback && (
                <p
                  role="status"
                  className={`text-xs px-3 py-2 rounded-md border ${
                    userTransferFeedback.type === 'success'
                      ? 'bg-[#F0FDF4] dark:bg-[#0B2213] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#14532D]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1212] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {userTransferFeedback.text}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#78716C]">
                  Uses live Paystack <span className="font-mono">/transferrecipient</span> +{' '}
                  <span className="font-mono">/transfer</span> endpoints with idempotency protection.
                </p>
                <button
                  type="submit"
                  disabled={sendingUserTransfer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-50 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {sendingUserTransfer
                      ? 'Sending Paystack Transfer…'
                      : `Send GH₵ ${(Number(userTransferAmountGhs) || 0).toFixed(2)} via Paystack`}
                  </span>
                </button>
              </div>
            </form>

            {paystackTransfers.length > 0 && (
              <div className="border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
                <div className="px-4 py-2 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#A8A29E]">
                  <span>Paystack User &amp; Beneficiary Transfers ({paystackTransfers.length})</span>
                  <button
                    type="button"
                    onClick={() => void fetchAutoPayoutsAndPaystackData()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium normal-case text-[#141413] dark:text-[#F5F3EE] hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-72 overflow-y-auto">
                  {paystackTransfers.slice(0, 12).map((tr) => (
                    <div
                      key={tr.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            {tr.recipientName}
                          </span>
                          <span className="font-mono text-[#57534E] dark:text-[#A8A29E]">
                            {tr.bankOrNetworkName} · {tr.accountMasked}
                          </span>
                          <span
                            className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm ${
                              tr.status === 'success'
                                ? 'bg-[#F0FDF4] text-[#14532D] dark:bg-[#0B2213] dark:text-[#4ADE80]'
                                : tr.status === 'failed' || tr.status === 'reversed'
                                  ? 'bg-[#FEF2F2] text-[#991B1B] dark:bg-[#2A1212] dark:text-[#FCA5A5]'
                                  : 'bg-[#FFFBEB] text-[#92400E] dark:bg-[#271F09] dark:text-[#FCD34D]'
                            }`}
                          >
                            {tr.status}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-[#78716C]">
                          {tr.transferCode} · Ref {tr.reference} · {tr.fundingSource}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums mr-1">
                          {tr.currency} {tr.amountLocal.toFixed(2)}
                        </span>

                        {tr.requiresOtp && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={otpInputsByTransfer[tr.transferCode] ?? ''}
                              onChange={(e) =>
                                setOtpInputsByTransfer((prev) => ({
                                  ...prev,
                                  [tr.transferCode]: e.target.value
                                }))
                              }
                              placeholder="OTP"
                              className="w-20 px-2 py-1 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                            />
                            <button
                              type="button"
                              onClick={() => void handleFinalizeBeneficiaryOtp(tr.transferCode)}
                              disabled={finalizingTransferCode === tr.transferCode}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md disabled:opacity-50"
                            >
                              {finalizingTransferCode === tr.transferCode ? 'Sending…' : 'Confirm OTP'}
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleVerifyBeneficiaryTransferStatus(tr.reference)}
                          disabled={verifyingTransferRef === tr.reference}
                          className="px-2.5 py-1 text-[11px] font-medium border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:bg-[#F5F2EB] dark:hover:bg-[#1C1B19] disabled:opacity-50"
                        >
                          {verifyingTransferRef === tr.reference ? 'Checking…' : 'Verify Status'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ENGAGEMENT REWARDS -> REAL MONEY (USD & SOL) CONVERTER */}
        <div className="bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg overflow-hidden">
          <div className="px-6 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
              <div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Clicks, Watch Time &amp; Watch Hours → Cash &amp; SOL Converter
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Rates (70% owner share): ${(rewardsData?.rates.webClickNetUsd ?? 0.126).toFixed(3)}/web click · ${(rewardsData?.rates.appClickNetUsd ?? 0.154).toFixed(3)}/app click · ${(rewardsData?.rates.watchHourNetUsd ?? 1.26).toFixed(2)}/watch hour · ${(rewardsData?.rates.articleReadHourNetUsd ?? 0.63).toFixed(2)}/article read hour
                </p>
              </div>
            </div>

            <div className="inline-flex border border-[#D6D1C7] dark:border-[#3A3732] rounded-md overflow-hidden bg-white dark:bg-[#141413] text-xs font-medium">
              <button
                type="button"
                onClick={() => setConverterMode('accrued')}
                className={`px-3 py-1.5 transition-colors ${
                  converterMode === 'accrued'
                    ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                    : 'text-[#44403C] dark:text-[#D6D3CD]'
                }`}
              >
                Pending Accrued Pool
              </button>
              <button
                type="button"
                onClick={() => setConverterMode('custom')}
                className={`px-3 py-1.5 transition-colors ${
                  converterMode === 'custom'
                    ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                    : 'text-[#44403C] dark:text-[#D6D3CD]'
                }`}
              >
                Custom Batch Calculator
              </button>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left 7 Cols: Accrued Metrics or Custom Batch Calculator */}
            <div className="lg:col-span-7 space-y-5">
              {converterMode === 'accrued' ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="p-3.5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mb-1">Pending Clicks</p>
                      <p className="font-mono text-lg font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                        {(unconverted?.clicks ?? 0).toLocaleString()}
                      </p>
                      <p className="font-mono text-[11px] text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        +${(unconverted?.breakdown.clicksNetUsd ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <div className="p-3.5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mb-1">Video Watch Time</p>
                      <p className="font-mono text-lg font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                        {(unconverted?.watchHours ?? 0).toFixed(2)} hrs
                      </p>
                      <p className="font-mono text-[11px] text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        {(unconverted?.watchMinutes ?? 0).toFixed(0)}m · +${(unconverted?.breakdown.watchTimeNetUsd ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <div className="p-3.5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mb-1">Article Read Time</p>
                      <p className="font-mono text-lg font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                        {(unconverted?.articleReadMinutes ?? 0).toFixed(0)} mins
                      </p>
                      <p className="font-mono text-[11px] text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        +${(unconverted?.breakdown.articleReadNetUsd ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <div className="p-3.5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mb-1">3s+ Qualified Views</p>
                      <p className="font-mono text-lg font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                        {(unconverted?.qualifiedViews ?? 0).toLocaleString()}
                      </p>
                      <p className="font-mono text-[11px] text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        +${(unconverted?.breakdown.qualifiedViewsNetUsd ?? 0).toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[#14532D] dark:text-[#4ADE80]">
                          All Watch Hours &amp; Per-Clicks Sweep + Instant Dashboard Transfer
                        </p>
                        <p className="text-xs text-[#14532D]/90 dark:text-[#DCFCE7] tabular-nums mt-0.5">
                          Pending Pool: <strong>${(unconverted?.creatorNetUsd ?? 0).toFixed(2)}</strong> ({((unconverted?.watchHours ?? 0)).toFixed(2)}h, {(unconverted?.clicks ?? 0).toLocaleString()} clicks) · Connected Platforms Uncollected: <strong>${platformUncollectedUsd.toFixed(2)}</strong> ({platformTotalWatchHours.toFixed(1)}h, {platformTotalClicks.toLocaleString()} clicks)
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="text-[11px] text-[#14532D] dark:text-[#86EFAC]">Withdrawable + Pending</p>
                        <p className="text-base font-bold text-[#14532D] dark:text-[#4ADE80]">
                          ${(availableUsd + (unconverted?.creatorNetUsd ?? 0) + platformUncollectedUsd).toFixed(2)} USD
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={sweepingAndTransferring || convertingRewards}
                        onClick={() => void handleConvertAllAndTransfer(false)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#141413] bg-white border border-[#14532D] rounded-md hover:bg-[#DCFCE7] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Coins className="w-3.5 h-3.5 text-[#14532D]" />
                        <span>
                          {sweepingAndTransferring ? 'Sweeping…' : 'Convert All Watch Hours & Clicks to Balance'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          sweepingAndTransferring ||
                          convertingRewards ||
                          availableUsd + (unconverted?.creatorNetUsd ?? 0) + platformUncollectedUsd < 0.01
                        }
                        onClick={() => void handleConvertAllAndTransfer(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        <span>
                          {sweepingAndTransferring
                            ? 'Converting & Transferring…'
                            : `Convert All & Transfer to ${selectedMethodObj?.destinationLabel ?? 'Primary Account'}`}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="p-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">Ready to Convert into Withdrawable Cash</p>
                      <p className="font-serif text-2xl font-bold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        ${(unconverted?.creatorNetUsd ?? 0).toFixed(2)} USD{' '}
                        <span className="font-mono text-sm font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          (≈ {(unconverted?.equivalentSol ?? 0).toFixed(4)} SOL)
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={convertingRewards || (unconverted?.creatorNetUsd ?? 0) < 0.01}
                      onClick={() => void handleConvertRewards('accrued')}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Coins className="w-4 h-4" />
                      <span>
                        {convertingRewards ? 'Converting…' : 'Convert Pending Activity to Cash'}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label htmlFor="conv-clicks" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Reader Clicks
                      </label>
                      <input
                        id="conv-clicks"
                        type="number"
                        min="0"
                        value={batchClicks}
                        onChange={(e) => setBatchClicks(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>
                    <div>
                      <label htmlFor="conv-mins" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Watch Minutes
                      </label>
                      <input
                        id="conv-mins"
                        type="number"
                        min="0"
                        value={batchWatchMinutes}
                        onChange={(e) => setBatchWatchMinutes(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>
                    <div>
                      <label htmlFor="conv-hours" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Watch Hours
                      </label>
                      <input
                        id="conv-hours"
                        type="number"
                        min="0"
                        step="0.5"
                        value={batchWatchHours}
                        onChange={(e) => setBatchWatchHours(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>
                    <div>
                      <label htmlFor="conv-platform" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Source Channel
                      </label>
                      <select
                        id="conv-platform"
                        value={batchPlatform}
                        onChange={(e) =>
                          setBatchPlatform(e.target.value as 'website' | 'android_apk' | 'base44_app')
                        }
                        className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      >
                        <option value="website">Official Website</option>
                        <option value="android_apk">Android APK App</option>
                        <option value="base44_app">Base44 App</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                        {parsedBatchClicks.toLocaleString()} clicks + {totalCustomHours.toFixed(2)}h total watch time =
                      </p>
                      <p className="font-serif text-2xl font-bold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                        ${customPreviewUsd.toFixed(2)} USD{' '}
                        <span className="font-mono text-sm font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          (≈ {customPreviewSol.toFixed(4)} SOL)
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={convertingRewards || customPreviewUsd < 0.01}
                      onClick={() => void handleConvertRewards('custom')}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Coins className="w-4 h-4" />
                      <span>
                        {convertingRewards
                          ? 'Converting…'
                          : `Convert Batch ($${customPreviewUsd.toFixed(2)})`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {convertFeedback && (
                <p
                  role="status"
                  className={`text-xs font-medium px-3.5 py-2.5 rounded-md border ${
                    convertFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {convertFeedback.text}
                </p>
              )}
            </div>

            {/* Right 5 Cols: Recent Conversion Ledger */}
            <div className="lg:col-span-5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
              <div className="px-4 py-3 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between text-xs">
                <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Recent Reward Conversions → Balance
                </span>
                <span className="font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                  {rewardsData?.conversions.length ?? 0} settled
                </span>
              </div>
              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-56 overflow-y-auto">
                {(rewardsData?.conversions ?? []).map((conv) => (
                  <div key={conv.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-[#141413] dark:text-[#F5F3EE] truncate">
                        {conv.clicksConverted.toLocaleString()} clicks · {conv.watchHoursConverted.toFixed(2)}h watch
                      </p>
                      <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] truncate">
                        {conv.id} · {conv.platform} · ${conv.solUsdRate.toFixed(2)}/SOL
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <p className="font-semibold text-[#14532D] dark:text-[#4ADE80]">
                        +${conv.creatorNetUsd.toFixed(2)}
                      </p>
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        {conv.equivalentSol.toFixed(4)} SOL
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Add New Owner Withdrawal Method Form (Collapsible) */}
        {showAddForm && (
          <form
            onSubmit={handleAddMethod}
            noValidate
            className="p-6 sm:p-7 bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
              <div>
                <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Register Owner Withdrawal Account (Bank, Wallet, or Solana SOL)
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Account numbers, emails, and Solana public addresses are masked cleanly on the treasury ledger.
                </p>
              </div>
              {activeRailMeta && (
                <span className="font-mono text-xs text-[#14532D] dark:text-[#4ADE80]">
                  ETA: {activeRailMeta.settlementEta}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="owner-rail" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  Withdrawal Method Type
                </label>
                <select
                  id="owner-rail"
                  value={newRail}
                  onChange={(e) => setNewRail(e.target.value as OwnerWithdrawalRail)}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                >
                  {supportedRails.map((r) => (
                    <option key={r.rail} value={r.rail}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="owner-holder" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  Beneficiary / Owner Full Name
                </label>
                <input
                  id="owner-holder"
                  type="text"
                  required
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="News Hub 24+ Owner"
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />
              </div>

              <div>
                <label htmlFor="owner-bank-label" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  Bank, Wallet, or Provider Name
                </label>
                <input
                  id="owner-bank-label"
                  type="text"
                  required
                  value={destinationLabel}
                  onChange={(e) => setDestinationLabel(e.target.value)}
                  placeholder={activeRailMeta?.placeholderDestination ?? 'Phantom / Bank Name'}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />
              </div>

              <div>
                <label htmlFor="owner-account-num" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  {newRail === 'solana'
                    ? 'Solana Public Key (Base58) or .sol Domain'
                    : 'Account Number / IBAN / Email / Phone'}
                </label>
                <div className="flex gap-2">
                  <input
                    id="owner-account-num"
                    type="text"
                    required
                    value={accountNumberOrHandle}
                    onChange={(e) => setAccountNumberOrHandle(e.target.value)}
                    placeholder={activeRailMeta?.placeholderAccount ?? 'Account identifier'}
                    className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                  {(newRail === 'paystack_merchant' ||
                    newRail === 'ghanapay_transfer' ||
                    newRail === 'ghana_momo' ||
                    newRail === 'mobile_money') && (
                    <button
                      type="button"
                      onClick={handleResolveAddMethodAccount}
                      disabled={resolvingAddMethodAccount}
                      className="px-3 py-2 text-xs font-semibold bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE] rounded-md hover:bg-[#EAE5DC] dark:hover:bg-[#262420] disabled:opacity-50 whitespace-nowrap"
                    >
                      {resolvingAddMethodAccount ? 'Verifying…' : 'Verify Account'}
                    </button>
                  )}
                </div>
                {addMethodVerifyFeedback && (
                  <p
                    className={`mt-1 text-[11px] ${
                      addMethodVerifyFeedback.type === 'success'
                        ? 'text-[#14532D] dark:text-[#86EFAC]'
                        : 'text-[#991B1B] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {addMethodVerifyFeedback.text}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="owner-routing" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  {newRail === 'ghana_momo'
                    ? 'Ghana Mobile Money Network'
                    : newRail === 'mobile_money'
                      ? 'Mobile Money Network'
                      : newRail === 'ghanapay_transfer'
                        ? 'Ghana Bank Institution (GhIPSS)'
                        : newRail === 'paystack_merchant'
                          ? 'Paystack Destination (MoMo Network or Bank)'
                          : 'Routing / SWIFT / Network Code (Optional)'}
                </label>
                {newRail === 'ghana_momo' ? (
                  <select
                    id="owner-routing"
                    value={routingOrCode || 'MTN'}
                    onChange={(e) => setRoutingOrCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    {GHANA_MOMO_NETWORK_OPTIONS.map((net) => (
                      <option key={net.code} value={net.code}>
                        {net.label}
                      </option>
                    ))}
                  </select>
                ) : newRail === 'mobile_money' ? (
                  <select
                    id="owner-routing"
                    value={routingOrCode || 'MTN'}
                    onChange={(e) => setRoutingOrCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    {PAN_AFRICA_MOMO_NETWORK_OPTIONS.map((net) => (
                      <option key={net.code} value={net.code}>
                        {net.label}
                      </option>
                    ))}
                  </select>
                ) : newRail === 'ghanapay_transfer' ? (
                  <select
                    id="owner-routing"
                    value={routingOrCode || 'GCB'}
                    onChange={(e) => setRoutingOrCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    {(paystackGhanaBanks.length > 0
                      ? paystackGhanaBanks.map((b) => ({ code: b.code, label: `${b.name} (${b.code})` }))
                      : GHANA_BANK_OPTIONS
                    ).map((bank) => (
                      <option key={bank.code} value={bank.code}>
                        {bank.label}
                      </option>
                    ))}
                  </select>
                ) : newRail === 'paystack_merchant' && newCurrency === 'GHS' ? (
                  <select
                    id="owner-routing"
                    value={routingOrCode || 'MTN'}
                    onChange={(e) => setRoutingOrCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    <optgroup label="Ghana Mobile Money (Paystack MoMo)">
                      {(paystackMomoNetworks.length > 0
                        ? paystackMomoNetworks.map((n) => ({ code: n.code, label: n.name }))
                        : GHANA_MOMO_NETWORK_OPTIONS
                      ).map((net) => (
                        <option key={net.code} value={net.code}>
                          {net.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Ghana Banks (Paystack GhIPSS)">
                      {(paystackGhanaBanks.length > 0
                        ? paystackGhanaBanks.map((b) => ({ code: b.code, label: `${b.name} (${b.code})` }))
                        : GHANA_BANK_OPTIONS
                      ).map((bank) => (
                        <option key={bank.code} value={bank.code}>
                          {bank.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                ) : (
                  <input
                    id="owner-routing"
                    type="text"
                    value={routingOrCode}
                    onChange={(e) => setRoutingOrCode(e.target.value)}
                    placeholder={activeRailMeta?.placeholderRouting ?? 'Routing or Network'}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="owner-currency" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Currency
                  </label>
                  <select
                    id="owner-currency"
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    <option value="GHS">GHS (Ghana Cedi)</option>
                    <option value="KES">KES (Kenya Shilling)</option>
                    <option value="UGX">UGX (Uganda Shilling)</option>
                    <option value="RWF">RWF (Rwanda Franc)</option>
                    <option value="TZS">TZS (Tanzania Shilling)</option>
                    <option value="NGN">NGN (Nigeria Naira)</option>
                    <option value="ZAR">ZAR (South Africa Rand)</option>
                    <option value="SOL">SOL (Solana)</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="owner-country" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Country / Network
                  </label>
                  <input
                    id="owner-country"
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="United States"
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#292524] dark:text-[#D6D3CD] cursor-pointer">
                <input
                  type="checkbox"
                  checked={setAsDefault}
                  onChange={(e) => setSetAsDefault(e.target.checked)}
                  className="rounded border-[#D6D1C7] text-[#991B1B] focus:ring-[#991B1B]"
                />
                <span>Set as primary withdrawal destination across Website &amp; App</span>
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingMethod}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {addingMethod ? 'Saving Account…' : 'Save Owner Withdrawal Method'}
                </button>
              </div>
            </div>
          </form>
        )}

        {methodFeedback && (
          <p
            role="status"
            className={`text-xs font-medium px-4 py-3 rounded-md border ${
              methodFeedback.type === 'success'
                ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
            }`}
          >
            {methodFeedback.text}
          </p>
        )}

        {/* Two-Column Console: Saved Methods + Withdraw Form & History */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 6 Cols: Saved Withdrawal Methods + Channel Revenue Attribution */}
          <div className="lg:col-span-6 space-y-6">
            <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                  <h3 className="font-serif text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    Verified Owner Payout Destinations
                  </h3>
                </div>
                <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                  {methods.length} configured
                </span>
              </div>

              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                {methods.map((method) => (
                  <div key={method.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {method.destinationLabel}
                        </span>
                        <span aria-hidden="true" className="text-[#78716C]">·</span>
                        <span className="font-mono text-[#57534E] dark:text-[#A8A29E]">
                          {method.maskedAccount}
                        </span>
                        {method.isDefault && (
                          <>
                            <span aria-hidden="true" className="text-[#78716C]">·</span>
                            <span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">
                              Primary Default
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                        {method.railLabel} · {method.accountHolderName} · {method.currency} ({method.country})
                      </p>
                      <p className="font-mono text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                        {method.routingOrCode} · Validity: Unlimited (Never Expires)
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!method.isDefault && (
                        <button
                          type="button"
                          disabled={mutatingMethodId !== null}
                          onClick={() => handleSetDefaultMethod(method.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" />
                          <span>{mutatingMethodId === method.id ? 'Updating…' : 'Set Primary'}</span>
                        </button>
                      )}
                      {methods.length > 1 && (
                        <button
                          type="button"
                          disabled={mutatingMethodId !== null}
                          onClick={() => handleDeleteMethod(method.id)}
                          aria-label={`Remove ${method.destinationLabel}`}
                          className="p-1.5 text-[#78716C] hover:text-[#991B1B] dark:hover:text-[#F87171] disabled:opacity-40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Channel Balance Sources */}
            <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                  <h3 className="font-serif text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    Eligible Owner Revenue Sources
                  </h3>
                </div>
                <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Website + App Combined
                </span>
              </div>
              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] text-xs">
                <div className="px-5 py-3 flex items-center justify-between">
                  <span className="text-[#292524] dark:text-[#D6D3CD] font-medium">
                    Official Website ({data?.owner.domain ?? 'newshub24plus.com'})
                  </span>
                  <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                    ${(balances?.websiteNetUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} net
                  </span>
                </div>
                <div className="px-5 py-3 flex items-center justify-between">
                  <span className="text-[#292524] dark:text-[#D6D3CD] font-medium flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#57534E]" />
                    <span>Android APK App ({data?.owner.packageId ?? 'com.newshub24plus.android'})</span>
                  </span>
                  <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                    ${(balances?.androidApkNetUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} net
                  </span>
                </div>
                <div className="px-5 py-3 flex items-center justify-between">
                  <span className="text-[#292524] dark:text-[#D6D3CD] font-medium">
                    Base44 Official App Syndication
                  </span>
                  <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                    ${(balances?.base44AppNetUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} net
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right 6 Cols: Request Withdrawal Form + Receipts Ledger */}
          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={handleOwnerWithdraw}
              noValidate
              className="p-6 sm:p-7 bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div className="flex items-center gap-2">
                  <ArrowDownToLine className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                  <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Withdraw Converted Funds
                  </h3>
                </div>
                <span className="font-mono text-xs font-semibold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
                  ${availableUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {availableSol.toFixed(4)} SOL
                </span>
              </div>

              {data?.complianceGate && (
                <div className="px-3.5 py-2.5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span
                    className={
                      data.complianceGate.kycGate.allowed
                        ? 'font-semibold text-[#14532D] dark:text-[#4ADE80]'
                        : 'font-semibold text-[#991B1B] dark:text-[#F87171]'
                    }
                  >
                    KYC Gate ({data.complianceGate.kycGate.provider.toUpperCase()}):{' '}
                    {data.complianceGate.kycGate.allowed
                      ? 'Verified'
                      : `Locked (${data.complianceGate.kycGate.status})`}
                  </span>
                  <span className="text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    Tax: {data.complianceGate.taxProfile?.formType ?? 'GRA TIN'} ({data.complianceGate.taxProfile?.withholdingRatePercent ?? 0}% WHT) · Pending Hold: ${(data.complianceGate.clearingSummary.pendingClearingUsd ?? 0).toFixed(2)}
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="withdraw-destination" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  Destination Withdrawal Account
                </label>
                <select
                  id="withdraw-destination"
                  value={selectedMethodId}
                  onChange={(e) => setSelectedMethodId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                >
                  {methods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.destinationLabel} ({m.maskedAccount}) · {m.currency}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="withdraw-amount" className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD]">
                      Withdrawal Amount (USD)
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono">
                      {[
                        { label: '25%', factor: 0.25 },
                        { label: '50%', factor: 0.5 },
                        { label: 'Max', factor: 1 }
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            const floored = Math.floor(availableUsd * preset.factor * 100 + 0.0001) / 100;
                            setAmountInput(floored.toFixed(2));
                          }}
                          className="text-[#991B1B] dark:text-[#F87171] hover:underline font-semibold"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="withdraw-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={availableUsd}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  />
                  {previewAmountUsd > 0 && (
                    <div className="mt-1.5 space-y-0.5 font-mono text-[11px] tabular-nums">
                      <p className="text-[#57534E] dark:text-[#A8A29E]">
                        Fee: ${estimatedFeeUsd.toFixed(2)} · Net Settled:{' '}
                        <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          ${estimatedNetUsd.toFixed(2)} USD
                        </span>
                      </p>
                      {selectedMethodObj?.rail === 'solana' ? (
                        <p className="text-[#14532D] dark:text-[#4ADE80]">
                          Payout estimate: ≈ {previewAmountSol.toFixed(4)} SOL @ ${solRate.toFixed(2)}/SOL
                        </p>
                      ) : showsLocalCurrencyEstimate ? (
                        <p className="text-[#14532D] dark:text-[#4ADE80]">
                          Local payout estimate: ≈ {selectedLocalCur === 'GHS' ? 'GH₵' : selectedLocalCur}{' '}
                          {estimatedNetLocal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                          @ $1 = {selectedLocalRate.toFixed(2)} {selectedLocalCur}
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="withdraw-scope" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                    Revenue Attribution Scope
                  </label>
                  <select
                    id="withdraw-scope"
                    value={sourceScope}
                    onChange={(e) =>
                      setSourceScope(
                        e.target.value as 'all_channels' | 'website' | 'android_apk' | 'base44_app'
                      )
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                  >
                    <option value="all_channels">Website + Android APK + Base44</option>
                    <option value="website">Official Website Only</option>
                    <option value="android_apk">Android APK App Only</option>
                    <option value="base44_app">Base44 App Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="withdraw-note" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                  Treasury Reference Note (Optional)
                </label>
                <input
                  id="withdraw-note"
                  type="text"
                  value={withdrawNote}
                  onChange={(e) => setWithdrawNote(e.target.value)}
                  placeholder="e.g. Q4 News Hub 24+ Owner Settlement"
                  className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                />
              </div>

              {withdrawFeedback && (
                <p
                  role="status"
                  className={`text-xs font-medium px-3 py-2.5 rounded-md border ${
                    withdrawFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {withdrawFeedback.text}
                </p>
              )}

              <div className="px-3.5 py-2.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex items-center justify-between text-[11px]">
                <span className="text-[#57534E] dark:text-[#A8A29E] font-medium">
                  Withdrawal Expiration Duration
                </span>
                <span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">
                  Unlimited · Never Expires
                </span>
              </div>

              <button
                type="submit"
                disabled={withdrawing || availableUsd < 0.01 || methods.length === 0 || isAmountInvalid}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50 transition-colors"
              >
                {withdrawing
                  ? 'Initiating Owner Withdrawal…'
                  : selectedMethodObj?.rail === 'solana'
                    ? `Confirm Solana Withdrawal ($${estimatedNetUsd.toFixed(2)} net ≈ ${previewAmountSol.toFixed(4)} SOL)`
                    : showsLocalCurrencyEstimate
                      ? `Confirm ${selectedLocalCur} Withdrawal ($${estimatedNetUsd.toFixed(2)} net ≈ ${selectedLocalCur === 'GHS' ? 'GH₵' : selectedLocalCur} ${estimatedNetLocal.toFixed(2)})`
                      : `Confirm Owner Withdrawal ($${estimatedNetUsd.toFixed(2)} net)`}
              </button>
            </form>

            {/* Owner Withdrawal Receipts Table + Wrong Transaction Reversal */}
            <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#141413] dark:text-[#F5F3EE]">
                      Owner Withdrawal Receipts &amp; Reversal Ledger
                    </h3>
                    <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      Pattern: <span className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE]">{withdrawalPatternMeta.format}</span> (e.g. <span className="font-mono">{withdrawalPatternMeta.example}</span>) · Paystack Ref: <span className="font-mono">{withdrawalPatternMeta.paystackReferenceExample}</span>
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums shrink-0">
                  {filteredWithdrawals.length}/{withdrawals.length} records
                </span>
              </div>

              {/* Search Database by Prefix / Date / Transaction ID */}
              <div className="mx-5 mt-3 p-3 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={withdrawalSearchQuery}
                      onChange={(e) => setWithdrawalSearchQuery(e.target.value)}
                      placeholder={`Search by ID (${withdrawalPatternMeta.example}), prefix (WD-), date (20261204), Paystack ref, or account…`}
                      aria-label="Search withdrawals by Prefix Transaction ID, date, or reference"
                      className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <select
                    value={withdrawalStatusFilter}
                    onChange={(e) =>
                      setWithdrawalStatusFilter(
                        e.target.value as 'all' | 'wd_pattern' | 'disbursed' | 'queued' | 'reversed'
                      )
                    }
                    aria-label="Filter withdrawal receipts by pattern or status"
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="all">All Receipts</option>
                    <option value="wd_pattern">WD- Pattern Only</option>
                    <option value="disbursed">Disbursed</option>
                    <option value="queued">Queued</option>
                    <option value="reversed">Reversed</option>
                  </select>
                  {withdrawalSearchQuery.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setWithdrawalSearchQuery('')}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413]"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                  <span>
                    Prefix Schema: <span className="font-mono text-[#141413] dark:text-[#F5F3EE]">{withdrawalPatternMeta.regex}</span> · Paystack API: <span className="font-mono text-[#141413] dark:text-[#F5F3EE]">{withdrawalPatternMeta.paystackReferenceRegex}</span>
                  </span>
                  {withdrawalSearchQuery.trim().toUpperCase().startsWith('WD-') && (
                    <span
                      className={`font-mono font-semibold ${
                        isPrefixWithdrawalId(withdrawalSearchQuery)
                          ? 'text-[#14532D] dark:text-[#4ADE80]'
                          : 'text-[#92400E] dark:text-[#FCD34D]'
                      }`}
                    >
                      {isPrefixWithdrawalId(withdrawalSearchQuery)
                        ? `Matches ${withdrawalPatternMeta.format}`
                        : 'Partial WD- prefix search'}
                    </span>
                  )}
                </div>
              </div>

              <details
                open={sampleJsonOpen}
                onToggle={(e) => {
                  const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                  setSampleJsonOpen(nextOpen);
                  if (nextOpen && !sampleJsonPayload && !loadingSampleJson) {
                    void wakeLivePayoutStartingServer();
                  }
                  if (nextOpen && !startupConfigState) {
                    void fetchStartupConfigAndSteps(false);
                  }
                }}
                className="mx-5 mt-3 border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md bg-[#FBF9F5] dark:bg-[#10100F] overflow-hidden"
              >
                <summary className="px-3.5 py-2.5 cursor-pointer list-none flex items-center justify-between gap-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE]">
                  <span className="inline-flex items-center gap-2">
                    <FileJson className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                    <span>Live Payout Gateway &amp; HTTP 200 JSON Console</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                    POST /api/starting-server · POST /api/payout
                  </span>
                </summary>
                <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26] space-y-3">
                  {/* Live JSON Starting Server & Direct Gateway Transaction Dispatch Form */}
                  <form
                    onSubmit={handleSubmitDirectApiPayout}
                    noValidate
                    className="p-3 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-sm space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          Live Transaction Server Dispatch:
                        </span>
                        <select
                          aria-label="Live payout server endpoint"
                          value={apiPayoutEndpoint}
                          onChange={(e) =>
                            setApiPayoutEndpoint(
                              e.target.value as '/api/starting-server' | '/api/payout'
                            )
                          }
                          className="px-2 py-0.5 text-[11px] font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        >
                          <option value="/api/starting-server">POST /api/starting-server (Live JSON)</option>
                          <option value="/api/payout">POST /api/payout (Direct Gateway)</option>
                        </select>
                      </div>
                      <span className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                        Available: ${availableUsd.toFixed(2)} USD
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <div>
                        <label
                          htmlFor="direct-payout-amount"
                          className="block text-[11px] font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1"
                        >
                          Amount
                        </label>
                        <input
                          id="direct-payout-amount"
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={apiPayoutAmount}
                          onChange={(e) => setApiPayoutAmount(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="direct-payout-currency"
                          className="block text-[11px] font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1"
                        >
                          Currency
                        </label>
                        <select
                          id="direct-payout-currency"
                          value={apiPayoutCurrency}
                          onChange={(e) =>
                            setApiPayoutCurrency(
                              e.target.value as 'USD' | 'GHS' | 'NGN' | 'KES' | 'SOL'
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        >
                          <option value="USD">USD</option>
                          <option value="GHS">GHS</option>
                          <option value="NGN">NGN</option>
                          <option value="KES">KES</option>
                          <option value="SOL">SOL</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="direct-payout-destination"
                          className="block text-[11px] font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1"
                        >
                          Destination
                        </label>
                        <select
                          id="direct-payout-destination"
                          value={apiPayoutDestination}
                          onChange={(e) => setApiPayoutDestination(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        >
                          <option value="default">Primary Default Method</option>
                          {methods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.destinationLabel} ({m.maskedAccount})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="direct-payout-reference"
                          className="block text-[11px] font-medium text-[#44403C] dark:text-[#D6D3CD] mb-1"
                        >
                          Reference
                        </label>
                        <input
                          id="direct-payout-reference"
                          type="text"
                          value={apiPayoutReference}
                          onChange={(e) => setApiPayoutReference(e.target.value)}
                          placeholder="Live Payout"
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                    </div>

                    {apiPayoutFeedback && (
                      <p
                        role="status"
                        className={`text-[11px] font-medium px-2.5 py-1.5 rounded-sm border ${
                          apiPayoutFeedback.type === 'success'
                            ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                            : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                        }`}
                      >
                        {apiPayoutFeedback.text}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        Wakes <span className="font-mono">/api/starting-server</span> then returns strict HTTP 200 JSON <span className="font-mono">{'{ success, message, data }'}</span>.
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={apiPayoutSubmitting}
                          onClick={() => void handleStartingServerPreflight()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <ShieldCheck className="w-3 h-3 text-[#14532D] dark:text-[#86EFAC]" />
                          <span>Preflight Check</span>
                        </button>
                        <button
                          type="submit"
                          disabled={apiPayoutSubmitting || availableUsd < 0.01}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-sm disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3 h-3" />
                          <span>{apiPayoutSubmitting ? 'Processing Payout…' : 'Initiate Live Payout'}</span>
                        </button>
                      </div>
                    </div>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      Inspect live JSON endpoints (zero HTML):
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void fetchApiHealthHttp200Json()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FileJson className="w-3 h-3" />
                        <span>GET /api/health</span>
                      </button>
                      <button
                        type="button"
                        disabled={warmingPingRunning || loadingSampleJson}
                        onClick={() => void handleExecuteWarmPingWithBackoff()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${warmingPingRunning ? 'animate-spin' : ''}`} />
                        <span>{warmingPingRunning ? 'Warming…' : 'Warm Ping + Backoff'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void fetchStartupConfigAndSteps(true)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FileJson className="w-3 h-3" />
                        <span>GET /api/startup-config</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void fetchStartingServerHttp200Json()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FileJson className="w-3 h-3" />
                        <span>GET /api/starting-server (HTTP 200)</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void fetchApiPayoutReadinessJson()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <FileJson className="w-3 h-3" />
                        <span>GET /api/payouts/readiness (HTTP 200)</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void fastInitiateLivePayoutServer()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-sm disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3 h-3" />
                        <span>Fast API Initiate (/api/fast/initiate)</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void verifyStatusHeadersCurl()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verify cURL / Headers / No Splash</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void initiateLivePayoutHttpServer()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3 h-3" />
                        <span>Initiate Payout Server (HTTP 200)</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleJson}
                        onClick={() => void wakeLivePayoutStartingServer()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${loadingSampleJson ? 'animate-spin' : ''}`} />
                        <span>{loadingSampleJson ? 'Waking Server…' : 'Wake Payout Server (HTTP 200)'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!sampleJsonPayload}
                        onClick={() => void handleCopySampleHttp200Json()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#141413] dark:bg-[#991B1B] rounded-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {copiedSampleJson ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSampleJson ? 'Copied' : 'Copy JSON'}</span>
                      </button>
                    </div>
                  </div>
                  {retryStatusText && (
                    <p
                      role="status"
                      className="text-[11px] font-mono px-2.5 py-1.5 border border-[#FDE68A] dark:border-[#78350F] bg-[#FFFBEB] dark:bg-[#1F1809] text-[#92400E] dark:text-[#FCD34D] rounded-sm"
                    >
                      {retryStatusText}
                    </p>
                  )}
                  <pre className="max-h-72 overflow-auto p-3 text-[11px] leading-relaxed font-mono bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-sm text-[#141413] dark:text-[#F5F3EE]">
                    {sampleJsonPayload || (loadingSampleJson ? 'Waking live HTTP 200 payout server…' : '{}')}
                  </pre>

                  {startupConfigState && (
                    <div className="pt-3 border-t border-[#E5E2DC] dark:border-[#2C2A26] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            Keep-Warm, Fast Startup &amp; Exponential Backoff Configuration Steps
                          </p>
                          <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] font-mono tabular-nums mt-0.5">
                            Bind: {startupConfigState.metrics.bindHost ?? '0.0.0.0'}:
                            {startupConfigState.metrics.port ?? 3000} (
                            {startupConfigState.metrics.envPortConfigured
                              ? 'PORT env'
                              : 'fallback 3000'}
                            ) · Boot: {startupConfigState.metrics.startupDurationMs ?? '—'}ms ·
                            Keep-Warm:{' '}
                            {startupConfigState.metrics.keepWarmActive
                              ? `Active (${startupConfigState.metrics.intervalSeconds}s)`
                              : 'Manual'}{' '}
                            · Pings: {startupConfigState.metrics.successfulPings}/
                            {startupConfigState.metrics.totalPings} · Backoff:{' '}
                            {startupConfigState.metrics.backoffPolicy.sampleScheduleMs.join('ms → ')}ms
                          </p>
                        </div>
                      </div>
                      <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] border border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#171715]">
                        {startupConfigState.steps.map((step) => (
                          <div key={step.stepNumber} className="p-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                                0{step.stepNumber}. {step.title}
                              </div>
                              <span className="text-[11px] font-mono text-[#14532D] dark:text-[#4ADE80]">
                                {step.impact}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                              {step.description}
                            </p>
                            <div className="flex items-start justify-between gap-2 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] px-2.5 py-2">
                              <pre className="text-[11px] font-mono text-[#141413] dark:text-[#F5F3EE] overflow-x-auto whitespace-pre-wrap break-all flex-1">
                                {step.commandOrSnippet}
                              </pre>
                              <button
                                type="button"
                                onClick={() => {
                                  if (typeof navigator !== 'undefined' && navigator.clipboard) {
                                    void navigator.clipboard.writeText(step.commandOrSnippet);
                                    setCopiedStepNumber(step.stepNumber);
                                    window.setTimeout(() => setCopiedStepNumber(null), 1800);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono text-[#141413] dark:text-[#F5F3EE] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] whitespace-nowrap shrink-0"
                              >
                                {copiedStepNumber === step.stepNumber ? (
                                  <>
                                    <Check className="w-3 h-3 text-[#14532D] dark:text-[#4ADE80]" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="p-3 border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#10100F] space-y-2.5">
                        <div>
                          <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            Standalone Deploy Kit (<span className="font-mono">deploy/payout-server/</span>) &amp; Live HTTPS Verifier
                          </p>
                          <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                            Download or copy the minimal Express-only <span className="font-mono">server.js</span>, <span className="font-mono">package.json</span>, and host manifests, push to a private GitHub repo, deploy to Render, Railway, or Fly.io with <span className="font-mono">PAYMENT_SECRET_KEY</span> &amp; <span className="font-mono">PAYOUT_SERVER_AUTH_TOKEN</span>, then verify root <span className="font-mono">200 OK</span> JSON below.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(['server.js', 'package.json', 'render.yaml', 'fly.toml', 'railway.json'] as const).map(
                            (kitFile) => (
                              <div
                                key={kitFile}
                                className="inline-flex items-center border border-[#D6D1C7] dark:border-[#3A3732] bg-white dark:bg-[#171715] rounded-sm overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => void handleDeployKitFile(kitFile, 'download')}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono text-[#141413] dark:text-[#F5F3EE] hover:bg-[#F5F2EB] dark:hover:bg-[#23221F]"
                                  title={`Download ${kitFile}`}
                                >
                                  <Download className="w-3 h-3" />
                                  <span>{kitFile}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeployKitFile(kitFile, 'copy')}
                                  className="inline-flex items-center px-1.5 py-1 text-[10px] font-mono text-[#57534E] dark:text-[#A8A29E] border-l border-[#E5E2DC] dark:border-[#2C2A26] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                                  title={`Copy ${kitFile}`}
                                  aria-label={`Copy ${kitFile}`}
                                >
                                  {copiedDeployFile === kitFile ? (
                                    <Check className="w-3 h-3 text-[#14532D] dark:text-[#4ADE80]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            )
                          )}
                        </div>
                        {deployKitActionStatus && (
                          <p className="text-[11px] font-mono text-[#14532D] dark:text-[#86EFAC]">
                            {deployKitActionStatus}
                          </p>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="url"
                            value={externalHostUrl}
                            onChange={(e) => setExternalHostUrl(e.target.value)}
                            placeholder="https://nh24-live-payout-server.onrender.com"
                            className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                          />
                          <button
                            type="button"
                            disabled={externalHostVerifying}
                            onClick={() => void handleVerifyExternalHttpsHost()}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-sm disabled:opacity-50 whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{externalHostVerifying ? 'Checking HTTPS…' : 'Verify Live HTTPS (200 OK)'}</span>
                          </button>
                        </div>
                        {externalHostResult && (
                          <div
                            role="status"
                            className={`p-2.5 text-[11px] rounded-sm border space-y-1.5 ${
                              externalHostResult.ok
                                ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                                : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                            }`}
                          >
                            <p className="font-medium">{externalHostResult.message}</p>
                            {externalHostResult.webhookUrl && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-current/15 font-mono">
                                <span className="break-all">Webhook: {externalHostResult.webhookUrl}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (typeof navigator !== 'undefined' && navigator.clipboard && externalHostResult.webhookUrl) {
                                      void navigator.clipboard.writeText(externalHostResult.webhookUrl);
                                      setCopiedWebhookUrl(true);
                                      window.setTimeout(() => setCopiedWebhookUrl(false), 1800);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] border border-current/30 rounded-sm hover:opacity-80 whitespace-nowrap"
                                >
                                  {copiedWebhookUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                  <span>{copiedWebhookUrl ? 'Copied' : 'Copy Webhook URL'}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </details>

              <div className="mx-5 mt-3 p-3 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md text-[11px] text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                <p className="font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                  Why withdrawals can revoke back to your wallet &amp; how they stay locked:
                </p>
                <p>
                  Withdrawals only return to Creator Wallet when (1) gateway credentials are not yet configured and a queued payout is cancelled, or (2) an asynchronous MoMo/bank provider rejects or reverses the transfer (wallet limit, invalid number, or low merchant float). Confirmed live transfers (<span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">Live Sent · Disbursed</span>) are locked against accidental manual reversal.
                </p>
              </div>

              {reversalFeedback && (
                <p
                  role="status"
                  className={`mx-5 mt-3 text-xs font-medium px-3 py-2 rounded-md border ${
                    reversalFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {reversalFeedback.text}
                </p>
              )}

              {dispatchFeedback && (
                <p
                  role="status"
                  className={`mx-5 mt-3 text-xs font-medium px-3 py-2 rounded-md border ${
                    dispatchFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {dispatchFeedback.text}
                </p>
              )}

              {verifyFeedback && (
                <p
                  role="status"
                  className={`mx-5 mt-3 text-xs font-medium px-3 py-2 rounded-md border ${
                    verifyFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {verifyFeedback.text}
                </p>
              )}

              {otpFeedback && (
                <p
                  role="status"
                  className={`mx-5 mt-3 text-xs font-medium px-3 py-2 rounded-md border ${
                    otpFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {otpFeedback.text}
                </p>
              )}

              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-96 overflow-y-auto">
                {filteredWithdrawals.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-center text-[#57534E] dark:text-[#A8A29E]">
                    {withdrawals.length === 0
                      ? `No withdrawals recorded yet. New withdrawals generate IDs like ${withdrawalPatternMeta.example}.`
                      : 'No withdrawal receipts match your current WD- ID / date / reference search.'}
                  </p>
                ) : (
                  filteredWithdrawals.map((wd) => {
                  const isReversed = wd.status === 'Reversed';
                  const isEditingReversal = reversingWithdrawalId === wd.id;
                  const feeUsd = wd.processorFeeUsd ?? 0;
                  const netUsd = wd.netSettledUsd ?? wd.amountUsd;
                  const isExternalSettled = wd.externalGatewaySettled === true;
                  const parsedId = parseWithdrawalIdParts(wd.id);

                  return (
                    <div key={wd.id} className="px-5 py-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-[#141413] dark:text-[#F5F3EE] truncate">
                              {wd.destinationLabel} ({wd.maskedAccount})
                            </p>
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                isReversed
                                  ? 'text-[#991B1B] dark:text-[#F87171]'
                                  : isExternalSettled
                                    ? 'text-[#14532D] dark:text-[#4ADE80]'
                                    : 'text-[#92400E] dark:text-[#FCD34D]'
                              }`}
                            >
                              {wd.status}
                            </span>
                            {!isReversed && (
                              <span
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded-sm border ${
                                  isExternalSettled
                                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#4ADE80] border-[#BBF7D0] dark:border-[#166534]'
                                    : 'bg-[#FFFBEB] dark:bg-[#271F0E] text-[#92400E] dark:text-[#FCD34D] border-[#FDE68A] dark:border-[#78350F]'
                                }`}
                              >
                                {isExternalSettled
                                  ? 'Live Sent'
                                  : wd.requiresOtp && wd.paystackTransferCode
                                    ? 'OTP Confirmation Needed'
                                    : 'Queued · Pending Keys'}
                              </span>
                            )}
                            {parsedId.isCanonical && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-sm border bg-[#F5F2EB] dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] border-[#D6D1C7] dark:border-[#3A3732]">
                                WD · {parsedId.formattedDate} · {parsedId.codeSegment}
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] break-all">
                            {wd.id} · Ref {wd.settlementReference ?? wd.id} · {wd.expirationLabel ?? 'Unlimited · Never Expires'}
                          </p>
                          <p className="font-mono text-[11px] text-[#44403C] dark:text-[#D6D3CD] tabular-nums">
                            Gross ${wd.amountUsd.toFixed(2)} · Fee ${feeUsd.toFixed(2)} · Net Settled ${netUsd.toFixed(2)}
                            {typeof wd.amountLocal === 'number' && wd.currencyLocal
                              ? ` (${wd.currencyLocal} ${wd.amountLocal.toFixed(2)})`
                              : ''}
                            {typeof wd.amountSol === 'number' ? ` (${wd.amountSol.toFixed(4)} SOL)` : ''}
                          </p>
                          <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">{wd.note}</p>
                          {wd.gatewayFallbackNote && (
                            <p className="text-[11px] text-[#92400E] dark:text-[#FCD34D]">
                              {wd.gatewayFallbackNote}
                            </p>
                          )}
                          {isReversed && (
                            <p className="font-mono text-[11px] text-[#991B1B] dark:text-[#FCA5A5] pt-0.5">
                              Reversed ({wd.reversalId ?? 'REV'}): {wd.reversalReason ?? 'Wrong transaction'} · +${wd.amountUsd.toFixed(2)} restored
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="text-right font-mono tabular-nums mr-1">
                            <p
                              className={`font-semibold ${
                                isReversed
                                  ? 'line-through text-[#78716C] dark:text-[#A8A29E]'
                                  : 'text-[#14532D] dark:text-[#4ADE80]'
                              }`}
                            >
                              -${wd.amountUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                            {isReversed && (
                              <p className="text-[11px] font-semibold text-[#14532D] dark:text-[#4ADE80]">
                                +${wd.amountUsd.toFixed(2)} Restored
                              </p>
                            )}
                          </div>

                          {!isReversed && !isExternalSettled && !(wd.requiresOtp && wd.paystackTransferCode) && (
                            <button
                              type="button"
                              disabled={dispatchingWithdrawalId !== null}
                              onClick={() => void handleDispatchLiveWithdrawal(wd.id)}
                              title="Send queued withdrawal live via configured payment secrets"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-sm disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" />
                              <span>{dispatchingWithdrawalId === wd.id ? 'Sending…' : 'Dispatch Live'}</span>
                            </button>
                          )}

                          {!isReversed && wd.requiresOtp && wd.paystackTransferCode && (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={10}
                                value={otpInputs[wd.id] ?? ''}
                                onChange={(e) =>
                                  setOtpInputs((prev) => ({ ...prev, [wd.id]: e.target.value }))
                                }
                                placeholder="Paystack OTP"
                                aria-label={`Paystack transfer OTP for ${wd.id}`}
                                className="w-24 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                              />
                              <button
                                type="button"
                                disabled={finalizingOtpId !== null}
                                onClick={() => void handleFinalizeTransferOtp(wd.id, wd.paystackTransferCode)}
                                title="Confirm Paystack Transfer OTP to complete disbursement"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-sm disabled:opacity-50"
                              >
                                <Lock className="w-3 h-3" />
                                <span>
                                  {finalizingOtpId === wd.id
                                    ? 'Finalizing…'
                                    : 'Finalize & Activate Payout'}
                                </span>
                              </button>
                            </div>
                          )}

                          {!isReversed && (
                            <button
                              type="button"
                              disabled={verifyingWithdrawalId !== null}
                              onClick={() => void handleVerifyGatewayStatus(wd.id)}
                              title="Verify real-time disbursement status from MTN MoMo, Paystack, or Flutterwave"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${verifyingWithdrawalId === wd.id ? 'animate-spin' : ''}`} />
                              <span>{verifyingWithdrawalId === wd.id ? 'Checking…' : 'Verify Gateway'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => downloadReceiptText(wd)}
                            title="Download Withdrawal Receipt"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413] dark:hover:border-[#F5F3EE]"
                          >
                            <Download className="w-3 h-3" />
                            <span>Receipt</span>
                          </button>

                          {!isReversed && !(isExternalSettled && wd.status === 'Disbursed') && (
                            <button
                              type="button"
                              onClick={() => {
                                setReversingWithdrawalId(isEditingReversal ? null : wd.id);
                                setReversalReason('Wrong Destination Account');
                                setReversalFeedback(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] rounded-sm hover:bg-[#FEE2E2] dark:hover:bg-[#3B1B1B]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reverse</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingReversal && !isReversed && (
                        <div className="p-3 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {REVERSAL_PRESET_REASONS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setReversalReason(preset)}
                                className={`px-2 py-1 text-[11px] rounded-sm border transition-colors ${
                                  reversalReason === preset
                                    ? 'bg-[#991B1B] text-white border-[#991B1B]'
                                    : 'bg-white dark:bg-[#171715] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732]'
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={reversalReason}
                              onChange={(e) => setReversalReason(e.target.value)}
                              placeholder="Reason for reversing this withdrawal"
                              className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setReversingWithdrawalId(null)}
                                className="px-2.5 py-1.5 text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={submittingReversal}
                                onClick={() => void handleReverseWithdrawal(wd.id)}
                                className="px-3 py-1.5 text-[11px] font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] rounded-sm disabled:opacity-50"
                              >
                                {submittingReversal ? 'Reversing…' : `Confirm Reversal (+$${wd.amountUsd.toFixed(2)})`}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* OPTIONAL COLLAPSED AUDIT LOG & CLOUD FIRESTORE BACKUP (NON-BLOCKING) */}
        <details
          id="verifiable-momo-database"
          className="bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg overflow-hidden"
        >
          <summary className="px-6 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] cursor-pointer list-none flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[#57534E] dark:text-[#A8A29E] shrink-0" />
              <div>
                <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Optional SHA-256 Audit Log &amp; Cloud Firestore Backup (Non-Blocking)
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                  Withdrawals go straight to your preferred accounts without requiring ledger verification or Firestore login. Expand only to inspect audit hashes or mirror records.
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] font-semibold text-[#14532D] dark:text-[#4ADE80] shrink-0">
              {verifiableDb?.totalRecords ?? 0} Log Record(s) · Click to Expand
            </span>
          </summary>

          <div className="p-6 border-t border-[#E5E2DC] dark:border-[#2C2A26] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded-sm bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#4ADE80] border border-[#BBF7D0] dark:border-[#166534]">
                  {verifiableDb?.checksPassed ?? 5}/{verifiableDb?.checksTotal ?? 5} Checks Passed
                </span>
                <span className="text-[#57534E] dark:text-[#A8A29E]">
                  {firebaseUser?.emailVerified
                    ? `Firestore Connected (${firebaseUser.email}) · ${firestoreMomoOrders.length} MoMo order(s)`
                    : 'Firestore Optional (Not Signed In)'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={reVerifyingDb || loadingVerifiableDb}
                  onClick={() => void handleReVerifyDatabase()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reVerifyingDb || loadingVerifiableDb ? 'animate-spin' : ''}`} />
                  <span>{reVerifyingDb ? 'Verifying…' : 'Re-Verify Chain'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportingProof}
                  onClick={() => void handleExportDatabaseProof()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>{exportingProof ? 'Exporting…' : 'Export Proof JSON'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncingFirestore}
                  onClick={() => void handleSyncDatabaseToFirestore()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] dark:bg-[#15803D] dark:hover:bg-[#16A34A] rounded-md disabled:opacity-50"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {syncingFirestore
                      ? 'Syncing Cloud…'
                      : firestoreSyncedCount !== null
                        ? `Firestore Synced (${firestoreSyncedCount})`
                        : 'Backup to Firestore'}
                  </span>
                </button>
              </div>
            </div>

            {dbFeedback && (
              <p
                role="status"
                className={`text-xs font-medium px-3.5 py-2.5 rounded-md border ${
                  dbFeedback.type === 'success'
                    ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                    : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {dbFeedback.text}
              </p>
            )}

            <div className="border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#141413] dark:text-[#F5F3EE] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
                  <span>Background Audit Log</span>
                </span>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3 h-3 text-[#78716C] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={auditSearchQuery}
                      onChange={(e) => setAuditSearchQuery(e.target.value)}
                      placeholder="Search WD-, ref, or note…"
                      aria-label="Search verifiable database audit log"
                      className="pl-6 pr-2 py-1 text-[11px] font-mono bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE] w-48"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums shrink-0">
                    {filteredAuditRecords.length}/{(verifiableDb?.records ?? []).length} entries
                  </span>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto overflow-x-auto divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] bg-[#FBF9F5] dark:bg-[#10100F]">
                {filteredAuditRecords.length === 0 ? (
                  <p className="p-4 text-xs text-[#57534E] dark:text-[#A8A29E]">
                    No audit records match your search.
                  </p>
                ) : (
                  filteredAuditRecords.map((rec) => {
                    const isPositive = rec.deltaUsd >= 0;
                    return (
                      <div key={rec.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#141413] dark:text-[#F5F3EE]">
                              #{rec.seq}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-[#991B1B] dark:text-[#F87171]">
                              {rec.recordType}
                            </span>
                            <span className="font-mono text-[11px] text-[#141413] dark:text-[#F5F3EE]">
                              Ref: {rec.referenceId}
                            </span>
                            <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                              {rec.networkCode} · {rec.accountMasked}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#44403C] dark:text-[#D6D3CD] truncate">{rec.note}</p>
                        </div>
                        <div className="sm:text-right font-mono tabular-nums shrink-0">
                          <p
                            className={`font-semibold ${
                              isPositive
                                ? 'text-[#14532D] dark:text-[#4ADE80]'
                                : 'text-[#991B1B] dark:text-[#F87171]'
                            }`}
                          >
                            {isPositive ? '+' : '-'}${Math.abs(rec.deltaUsd).toFixed(2)} USD
                          </p>
                          <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                            Bal: ${rec.balanceAfterUsd.toFixed(2)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
