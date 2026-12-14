import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizePayoutText, writeJsonAtomic } from './realMonetization.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AUTO_PAYOUTS_FILE = path.join(__dirname, 'auto-payouts.json');
const PAYSTACK_TRANSFERS_FILE = path.join(__dirname, 'paystack-transfers.json');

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

export function computeNextSweepTimestamp(
  interval: AutoPayoutScheduleInterval,
  fromMs = Date.now()
): string {
  const deltaMs =
    interval === 'hourly'
      ? 60 * 60 * 1000
      : interval === 'weekly'
        ? 7 * 24 * 60 * 60 * 1000
        : 24 * 60 * 60 * 1000;
  return new Date(fromMs + deltaMs).toISOString();
}

export function createDefaultAutoPayoutState(): AutoPayoutConfigState {
  const nowIso = new Date().toISOString();
  return {
    enabled: false,
    triggerMode: 'threshold_sweep',
    minimumThresholdUsd: 5.0,
    reserveFloorUsd: 0,
    scheduleInterval: 'daily',
    targetMethodId: null,
    sourceScope: 'all_channels',
    lastSweepAt: null,
    nextSweepAt: null,
    lastStatus: 'idle',
    lastMessage:
      'Automatic Paystack settlements are currently off. Select your linked Ghanaian Bank or Mobile Money wallet, set your minimum threshold, and save to activate auto-payouts.',
    consecutiveFailures: 0,
    autoPausedDueToFailures: false,
    totalAutoSettledUsd: 0,
    totalAutoRunsCount: 0,
    updatedAt: nowIso,
    history: []
  };
}

export function loadAutoPayoutState(): AutoPayoutConfigState {
  const fallback = createDefaultAutoPayoutState();
  try {
    if (fs.existsSync(AUTO_PAYOUTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUTO_PAYOUTS_FILE, 'utf8')) as Partial<AutoPayoutConfigState>;
      if (parsed && typeof parsed === 'object') {
        return {
          ...fallback,
          ...parsed,
          enabled: Boolean(parsed.enabled),
          triggerMode:
            parsed.triggerMode === 'scheduled_interval' ||
            parsed.triggerMode === 'on_credit' ||
            parsed.triggerMode === 'threshold_sweep'
              ? parsed.triggerMode
              : fallback.triggerMode,
          scheduleInterval:
            parsed.scheduleInterval === 'hourly' ||
            parsed.scheduleInterval === 'daily' ||
            parsed.scheduleInterval === 'weekly'
              ? parsed.scheduleInterval
              : fallback.scheduleInterval,
          minimumThresholdUsd:
            typeof parsed.minimumThresholdUsd === 'number' &&
            Number.isFinite(parsed.minimumThresholdUsd) &&
            parsed.minimumThresholdUsd >= 1
              ? Number(parsed.minimumThresholdUsd.toFixed(2))
              : fallback.minimumThresholdUsd,
          reserveFloorUsd:
            typeof parsed.reserveFloorUsd === 'number' &&
            Number.isFinite(parsed.reserveFloorUsd) &&
            parsed.reserveFloorUsd >= 0
              ? Number(parsed.reserveFloorUsd.toFixed(2))
              : 0,
          history: Array.isArray(parsed.history) ? parsed.history.slice(0, 50) : []
        };
      }
    }
  } catch {
    // Fallback cleanly to default disabled state
  }
  return fallback;
}

export function saveAutoPayoutState(state: AutoPayoutConfigState): void {
  state.updatedAt = new Date().toISOString();
  state.history = state.history.slice(0, 50);
  writeJsonAtomic(AUTO_PAYOUTS_FILE, state);
}

export function loadPaystackBeneficiaryTransfers(): PaystackBeneficiaryTransferRecord[] {
  try {
    if (fs.existsSync(PAYSTACK_TRANSFERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PAYSTACK_TRANSFERS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        return parsed.slice(0, 120) as PaystackBeneficiaryTransferRecord[];
      }
    }
  } catch {
    // Fallback cleanly
  }
  return [];
}

export function savePaystackBeneficiaryTransfers(items: PaystackBeneficiaryTransferRecord[]): void {
  writeJsonAtomic(PAYSTACK_TRANSFERS_FILE, items.slice(0, 120));
}

export function upsertPaystackBeneficiaryTransfer(
  items: PaystackBeneficiaryTransferRecord[],
  record: PaystackBeneficiaryTransferRecord
): PaystackBeneficiaryTransferRecord {
  const idx = items.findIndex(
    (item) =>
      item.id === record.id ||
      (record.reference && item.reference === record.reference) ||
      (record.transferCode && item.transferCode === record.transferCode)
  );
  if (idx >= 0) {
    const updated: PaystackBeneficiaryTransferRecord = {
      ...items[idx],
      ...record,
      updatedAt: new Date().toISOString()
    };
    items[idx] = updated;
    savePaystackBeneficiaryTransfers(items);
    return updated;
  }
  items.unshift(record);
  savePaystackBeneficiaryTransfers(items);
  return record;
}

export function syncBeneficiaryTransferStatusByRef(
  items: PaystackBeneficiaryTransferRecord[],
  refOrCode: string,
  nextStatus: PaystackBeneficiaryTransferRecord['status'],
  message?: string
): PaystackBeneficiaryTransferRecord | null {
  const cleanRef = refOrCode.trim();
  if (!cleanRef) return null;
  const target = items.find(
    (t) => t.reference === cleanRef || t.transferCode === cleanRef || t.id === cleanRef
  );
  if (!target) return null;
  target.status = nextStatus;
  target.requiresOtp = nextStatus === 'otp';
  if (message) {
    target.gatewayMessage = sanitizePayoutText(message, 160);
  }
  target.updatedAt = new Date().toISOString();
  savePaystackBeneficiaryTransfers(items);
  return target;
}

export interface AutoPayoutMethodSummary {
  id: string;
  rail: string;
  railLabel: string;
  accountHolderName: string;
  destinationLabel: string;
  maskedAccount: string;
  routingOrCode: string;
  currency: string;
  isDefault: boolean;
  momoPhoneOrAccount?: string;
  bankOrNetworkCode?: string;
  payoutType?: 'mobile_money' | 'ghipss' | 'nuban';
  paystackRecipientCode?: string;
}

export function isPaystackAutoPayoutMethodEligible(method: AutoPayoutMethodSummary | null | undefined): boolean {
  if (!method) return false;
  const eligibleRail =
    method.rail === 'paystack_merchant' ||
    method.rail === 'ghanapay_transfer' ||
    method.rail === 'ghana_momo' ||
    method.rail === 'mobile_money';
  if (!eligibleRail) return false;
  const acct = (method.momoPhoneOrAccount || '').trim();
  return acct.length >= 6;
}

export function resolveAutoPayoutTargetMethod(
  config: AutoPayoutConfigState,
  methods: AutoPayoutMethodSummary[]
): AutoPayoutMethodSummary | null {
  if (config.targetMethodId) {
    const exact = methods.find((m) => m.id === config.targetMethodId);
    if (isPaystackAutoPayoutMethodEligible(exact)) {
      return exact ?? null;
    }
  }
  const def = methods.find((m) => m.isDefault && isPaystackAutoPayoutMethodEligible(m));
  if (def) return def;
  return methods.find((m) => isPaystackAutoPayoutMethodEligible(m)) ?? null;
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
  targetMethod: AutoPayoutMethodSummary | null;
}

export function evaluateAutoPayoutEligibility(params: {
  config: AutoPayoutConfigState;
  methods: AutoPayoutMethodSummary[];
  clearedAvailableUsd: number;
  ghsRate: number;
  kycAllowed: boolean;
  kycReason: string;
  paystackLiveConfigured: boolean;
  ignoreEnabledFlag?: boolean;
  ignoreScheduleWindow?: boolean;
}): AutoPayoutEligibilityEvaluation {
  const availableCents = Math.max(0, Math.round(params.clearedAvailableUsd * 100));
  const reserveCents = Math.max(0, Math.round(params.config.reserveFloorUsd * 100));
  const sweepableCents = Math.max(0, availableCents - reserveCents);
  const thresholdCents = Math.max(100, Math.round(params.config.minimumThresholdUsd * 100));

  const sweepableUsd = Number((sweepableCents / 100).toFixed(2));
  const feeCents =
    sweepableCents > 1 ? Math.min(300, Math.round(sweepableCents * 0.01)) : 0;
  const netCents = Math.max(0, sweepableCents - feeCents);
  const estimatedFeeUsd = Number((feeCents / 100).toFixed(2));
  const estimatedNetUsd = Number((netCents / 100).toFixed(2));
  const estimatedNetGhs = Number((estimatedNetUsd * Math.max(1, params.ghsRate)).toFixed(2));

  const targetMethod = resolveAutoPayoutTargetMethod(params.config, params.methods);

  const nowMs = Date.now();
  const nextMs = params.config.nextSweepAt ? Date.parse(params.config.nextSweepAt) : NaN;
  const scheduleDue =
    params.config.triggerMode !== 'scheduled_interval' ||
    Boolean(params.ignoreScheduleWindow) ||
    !Number.isFinite(nextMs) ||
    nowMs >= nextMs;

  const base = {
    clearedAvailableUsd: Number((availableCents / 100).toFixed(2)),
    reserveFloorUsd: Number((reserveCents / 100).toFixed(2)),
    sweepableUsd,
    minimumThresholdUsd: Number((thresholdCents / 100).toFixed(2)),
    estimatedFeeUsd,
    estimatedNetUsd,
    estimatedNetGhs,
    scheduleDue,
    nextSweepAt: params.config.nextSweepAt,
    targetMethod
  };

  if (!params.ignoreEnabledFlag && !params.config.enabled) {
    return {
      ...base,
      eligible: false,
      code: 'DISABLED',
      reason: 'Automatic Paystack payouts are turned off.'
    };
  }
  if (!params.ignoreEnabledFlag && params.config.autoPausedDueToFailures) {
    return {
      ...base,
      eligible: false,
      code: 'AUTO_PAUSED_FAILURES',
      reason:
        'Auto-payouts were paused after repeated gateway failures. Fund your Paystack Transfers balance or clear the error and re-save rules to resume.'
    };
  }
  if (!params.kycAllowed) {
    return {
      ...base,
      eligible: false,
      code: 'KYC_LOCKED',
      reason: params.kycReason
    };
  }
  if (!params.paystackLiveConfigured) {
    return {
      ...base,
      eligible: false,
      code: 'GATEWAY_NOT_LIVE',
      reason: 'Live PAYSTACK_SECRET_KEY (sk_live_...) is required for Paystack automatic payouts.'
    };
  }
  if (!targetMethod) {
    return {
      ...base,
      eligible: false,
      code: 'NO_ELIGIBLE_METHOD',
      reason:
        'Link a Ghanaian bank account (GhIPSS) or Mobile Money wallet under Owner Withdrawal Methods.'
    };
  }
  if (sweepableCents < thresholdCents || sweepableCents < 100) {
    return {
      ...base,
      eligible: false,
      code: 'BELOW_RESERVE_OR_THRESHOLD',
      reason: `Sweepable balance ($${sweepableUsd.toFixed(2)} after $${base.reserveFloorUsd.toFixed(2)} reserve) is below the $${base.minimumThresholdUsd.toFixed(2)} auto-payout threshold.`
    };
  }
  if (!scheduleDue) {
    return {
      ...base,
      eligible: false,
      code: 'SCHEDULE_NOT_DUE',
      reason: `Next ${params.config.scheduleInterval} sweep is scheduled for ${params.config.nextSweepAt}.`
    };
  }

  return {
    ...base,
    eligible: true,
    code: 'READY_TO_SETTLE',
    reason: `Ready to sweep $${sweepableUsd.toFixed(2)} USD (≈ GH₵ ${estimatedNetGhs.toFixed(2)} net) to ${targetMethod.destinationLabel} (${targetMethod.maskedAccount}).`
  };
}
