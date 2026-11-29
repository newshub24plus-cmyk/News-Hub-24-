import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from './realMonetization.ts';

export type ConnectedSourceKey =
  | 'base44_app'
  | 'creator_studio'
  | 'airtime_bundles'
  | 'rewards_ledger'
  | 'website'
  | 'android_apk'
  | 'meta_facebook'
  | 'meta_instagram'
  | 'meta_threads'
  | 'meta_whatsapp'
  | 'youtube'
  | 'direct_checkout'
  | 'opening_balance';

export interface CreatorWalletSourceBucket {
  sourceKey: string;
  sourceLabel: string;
  totalTransferredUsd: number;
  transferCount: number;
  lastTransferredAt: string | null;
}

export interface CreatorWalletTransferRecord {
  id: string;
  direction: 'inbound_connected' | 'inbound_checkout' | 'outbound_external' | 'reversal_restore' | 'boost_spend';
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

export interface CreatorWalletState {
  schemaVersion: string;
  accountMode: 'live_production';
  openingProtectedCents: number;
  totalTransferredFromConnectedCents: number;
  totalDirectSettlementCents: number;
  totalReversedBackCents: number;
  totalExternalWithdrawnCents: number;
  totalBoostSpentCents: number;
  recordedRefIds: string[];
  sourceBuckets: Record<string, CreatorWalletSourceBucket>;
  recentTransfers: CreatorWalletTransferRecord[];
  updatedAt: string;
}

const creatorWalletPath = path.join(process.cwd(), 'server', 'creator-wallet.json');

export function walletToCents(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function walletFromCents(c: number): number {
  return Number((Math.round(c) / 100).toFixed(2));
}

export function getCreatorWalletBalanceCents(state: CreatorWalletState): number {
  const grossCents =
    Math.max(0, Math.round(state.openingProtectedCents)) +
    Math.max(0, Math.round(state.totalTransferredFromConnectedCents)) +
    Math.max(0, Math.round(state.totalDirectSettlementCents)) +
    Math.max(0, Math.round(state.totalReversedBackCents));
  const debitsCents =
    Math.max(0, Math.round(state.totalExternalWithdrawnCents)) +
    Math.max(0, Math.round(state.totalBoostSpentCents));
  return Math.max(0, grossCents - debitsCents);
}

export function getCreatorWalletBalanceUsd(state: CreatorWalletState): number {
  return walletFromCents(getCreatorWalletBalanceCents(state));
}

export function loadCreatorWalletState(initialPendingPayoutUsd: number): CreatorWalletState {
  const nowIso = new Date().toISOString();
  const initialCents = Math.max(0, walletToCents(initialPendingPayoutUsd));
  const defaults: CreatorWalletState = {
    schemaVersion: '1.0.0',
    accountMode: 'live_production',
    openingProtectedCents: initialCents,
    totalTransferredFromConnectedCents: 0,
    totalDirectSettlementCents: 0,
    totalReversedBackCents: 0,
    totalExternalWithdrawnCents: 0,
    totalBoostSpentCents: 0,
    recordedRefIds: [],
    sourceBuckets: {},
    recentTransfers:
      initialCents > 0
        ? [
            {
              id: 'CW-OPEN-0001',
              direction: 'inbound_connected',
              sourceKey: 'opening_balance',
              sourceLabel: 'Protected Live Creator Wallet Opening Balance',
              amountUsd: walletFromCents(initialCents),
              balanceBeforeUsd: 0,
              balanceAfterUsd: walletFromCents(initialCents),
              referenceId: 'NH24-WALLET-OPENING',
              externalReadyAfter: true,
              note: 'Protected live owner balance ready for external payout.',
              createdAt: nowIso
            }
          ]
        : [],
    updatedAt: nowIso
  };

  try {
    if (fs.existsSync(creatorWalletPath)) {
      const parsed = JSON.parse(fs.readFileSync(creatorWalletPath, 'utf8')) as Partial<CreatorWalletState>;
      if (parsed && typeof parsed.openingProtectedCents === 'number') {
        return {
          ...defaults,
          ...parsed,
          accountMode: 'live_production',
          recordedRefIds: Array.isArray(parsed.recordedRefIds) ? parsed.recordedRefIds : [],
          sourceBuckets:
            parsed.sourceBuckets && typeof parsed.sourceBuckets === 'object'
              ? parsed.sourceBuckets
              : {},
          recentTransfers: Array.isArray(parsed.recentTransfers) ? parsed.recentTransfers : []
        };
      }
    }
  } catch {
    // Fallback cleanly to defaults
  }

  writeJsonAtomic(creatorWalletPath, defaults);
  return defaults;
}

export function saveCreatorWalletState(state: CreatorWalletState): void {
  state.updatedAt = new Date().toISOString();
  writeJsonAtomic(creatorWalletPath, state);
}

function trackRefId(state: CreatorWalletState, refId: string): boolean {
  const clean = refId.trim();
  if (!clean) return false;
  if (state.recordedRefIds.includes(clean)) return true;
  state.recordedRefIds.push(clean);
  if (state.recordedRefIds.length > 500) {
    state.recordedRefIds = state.recordedRefIds.slice(-500);
  }
  return false;
}

export function creditCreatorWalletFromConnectedAccount(
  state: CreatorWalletState,
  params: {
    sourceKey: string;
    sourceLabel: string;
    amountUsd: number;
    referenceId: string;
    note?: string;
    isDirectCheckout?: boolean;
  }
): { credited: boolean; balanceAfterUsd: number; transfer: CreatorWalletTransferRecord | null } {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { credited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state), transfer: null };
  }
  const uniqueKey = `in:${params.sourceKey}:${params.referenceId}`;
  if (trackRefId(state, uniqueKey)) {
    return { credited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state), transfer: null };
  }

  const beforeUsd = getCreatorWalletBalanceUsd(state);
  if (params.isDirectCheckout) {
    state.totalDirectSettlementCents += amountCents;
  } else {
    state.totalTransferredFromConnectedCents += amountCents;
  }
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();

  const existingBucket = state.sourceBuckets[params.sourceKey] ?? {
    sourceKey: params.sourceKey,
    sourceLabel: params.sourceLabel,
    totalTransferredUsd: 0,
    transferCount: 0,
    lastTransferredAt: null
  };
  existingBucket.sourceLabel = params.sourceLabel;
  existingBucket.totalTransferredUsd = walletFromCents(
    walletToCents(existingBucket.totalTransferredUsd) + amountCents
  );
  existingBucket.transferCount += 1;
  existingBucket.lastTransferredAt = nowIso;
  state.sourceBuckets[params.sourceKey] = existingBucket;

  const transfer: CreatorWalletTransferRecord = {
    id: `CW-IN-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
    direction: params.isDirectCheckout ? 'inbound_checkout' : 'inbound_connected',
    sourceKey: params.sourceKey,
    sourceLabel: params.sourceLabel,
    amountUsd: walletFromCents(amountCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: params.referenceId,
    externalReadyAfter: afterUsd >= 0.01,
    note:
      (params.note || `Transferred $${walletFromCents(amountCents).toFixed(2)} from ${params.sourceLabel} to Creator Wallet.`).slice(0, 200),
    createdAt: nowIso
  };

  state.recentTransfers.unshift(transfer);
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { credited: true, balanceAfterUsd: afterUsd, transfer };
}

export function debitCreatorWalletForWithdrawal(
  state: CreatorWalletState,
  params: {
    withdrawalId: string;
    destinationLabel: string;
    amountUsd: number;
    note?: string;
  }
): { debited: boolean; balanceAfterUsd: number } {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { debited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }
  const uniqueKey = `out:${params.withdrawalId}`;
  if (trackRefId(state, uniqueKey)) {
    return { debited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }

  const beforeCents = getCreatorWalletBalanceCents(state);
  const safeDebitCents = Math.min(beforeCents, amountCents);
  const beforeUsd = walletFromCents(beforeCents);
  state.totalExternalWithdrawnCents += safeDebitCents;
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();

  state.recentTransfers.unshift({
    id: `CW-OUT-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    direction: 'outbound_external',
    sourceKey: 'external_payout',
    sourceLabel: params.destinationLabel,
    amountUsd: walletFromCents(safeDebitCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: params.withdrawalId,
    externalReadyAfter: afterUsd >= 0.01,
    note: (params.note || `External withdrawal to ${params.destinationLabel} (${params.withdrawalId})`).slice(0, 200),
    createdAt: nowIso
  });
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { debited: true, balanceAfterUsd: afterUsd };
}

export function restoreCreatorWalletFromReversal(
  state: CreatorWalletState,
  params: {
    reversalId: string;
    originalWithdrawalId: string;
    destinationLabel: string;
    amountUsd: number;
    note?: string;
  }
): { restored: boolean; balanceAfterUsd: number } {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { restored: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }
  const uniqueKey = `rev:${params.originalWithdrawalId}`;
  if (trackRefId(state, uniqueKey)) {
    return { restored: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }

  const beforeUsd = getCreatorWalletBalanceUsd(state);
  state.totalReversedBackCents += amountCents;
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();

  state.recentTransfers.unshift({
    id: `CW-REV-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    direction: 'reversal_restore',
    sourceKey: 'withdrawal_reversal',
    sourceLabel: `Reversed: ${params.destinationLabel}`,
    amountUsd: walletFromCents(amountCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: params.reversalId,
    externalReadyAfter: afterUsd >= 0.01,
    note: (params.note || `Restored $${walletFromCents(amountCents).toFixed(2)} to Creator Wallet from ${params.originalWithdrawalId}`).slice(0, 200),
    createdAt: nowIso
  });
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { restored: true, balanceAfterUsd: afterUsd };
}

export function debitCreatorWalletForBoost(
  state: CreatorWalletState,
  params: {
    boostId: string;
    amountUsd: number;
    note?: string;
  }
): { debited: boolean; balanceAfterUsd: number } {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { debited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }
  const uniqueKey = `boost:${params.boostId}`;
  if (trackRefId(state, uniqueKey)) {
    return { debited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }

  const beforeCents = getCreatorWalletBalanceCents(state);
  const safeDebitCents = Math.min(beforeCents, amountCents);
  const beforeUsd = walletFromCents(beforeCents);
  state.totalBoostSpentCents += safeDebitCents;
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();

  state.recentTransfers.unshift({
    id: `CW-BST-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    direction: 'boost_spend',
    sourceKey: 'trending_boost',
    sourceLabel: 'Trending Dispatch Boost',
    amountUsd: walletFromCents(safeDebitCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: params.boostId,
    externalReadyAfter: afterUsd >= 0.01,
    note: (params.note || `Promoted story boost ${params.boostId}`).slice(0, 200),
    createdAt: nowIso
  });
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { debited: true, balanceAfterUsd: afterUsd };
}

export function reverseInboundCreditFromWallet(
  state: CreatorWalletState,
  params: {
    reversalId: string;
    originalTxId: string;
    amountUsd: number;
    note?: string;
  }
): { reversed: boolean; balanceAfterUsd: number } {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { reversed: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }
  const uniqueKey = `txrev:${params.originalTxId}`;
  if (trackRefId(state, uniqueKey)) {
    return { reversed: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state) };
  }

  const beforeCents = getCreatorWalletBalanceCents(state);
  const safeDebitCents = Math.min(beforeCents, amountCents);
  const beforeUsd = walletFromCents(beforeCents);

  let remaining = safeDebitCents;
  const fromDirect = Math.min(state.totalDirectSettlementCents, remaining);
  state.totalDirectSettlementCents -= fromDirect;
  remaining -= fromDirect;
  if (remaining > 0) {
    const fromConnected = Math.min(state.totalTransferredFromConnectedCents, remaining);
    state.totalTransferredFromConnectedCents -= fromConnected;
    remaining -= fromConnected;
  }
  if (remaining > 0) {
    state.openingProtectedCents = Math.max(0, state.openingProtectedCents - remaining);
  }

  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();

  state.recentTransfers.unshift({
    id: `CW-TXREV-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    direction: 'reversal_restore',
    sourceKey: 'tx_reversal',
    sourceLabel: `Inbound Reversal (${params.originalTxId})`,
    amountUsd: -walletFromCents(safeDebitCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: params.reversalId,
    externalReadyAfter: afterUsd >= 0.01,
    note: (params.note || `Inbound transaction ${params.originalTxId} reversed.`).slice(0, 200),
    createdAt: nowIso
  });
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { reversed: true, balanceAfterUsd: afterUsd };
}
