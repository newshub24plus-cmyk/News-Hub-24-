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

export type WalletClearingStatus =
  | 'pending_clearing'
  | 'cleared'
  | 'held_compliance'
  | 'withdrawn'
  | 'reversed';

export interface WalletClearingEntry {
  id: string;
  entryType:
    | 'opening_balance'
    | 'connected_transfer'
    | 'direct_checkout'
    | 'pending_earning'
    | 'reversal_restore'
    | 'withdrawal_debit'
    | 'boost_spend'
    | 'tax_withholding';
  sourceKey: string;
  sourceLabel: string;
  grossUsd: number;
  taxWithheldUsd: number;
  netUsd: number;
  amountCents: number;
  status: WalletClearingStatus;
  clearingPeriodHours: number;
  createdAt: string;
  clearsAt: string;
  clearedAt: string | null;
  referenceId: string;
  note: string;
}

export interface WalletClearingPolicy {
  defaultClearingHours: number;
  instantSweepForVerifiedSources: boolean;
  minimumClearedReserveUsd: number;
  updatedAt: string;
}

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
    | 'inbound_pending'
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
  clearingStatus?: WalletClearingStatus;
  clearsAt?: string | null;
  taxWithheldUsd?: number;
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
  totalTaxWithheldCents: number;
  recordedRefIds: string[];
  sourceBuckets: Record<string, CreatorWalletSourceBucket>;
  recentTransfers: CreatorWalletTransferRecord[];
  clearingPolicy: WalletClearingPolicy;
  clearingEntries: WalletClearingEntry[];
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

export function getCreatorWalletPendingCents(state: CreatorWalletState): number {
  if (!Array.isArray(state.clearingEntries)) return 0;
  return state.clearingEntries
    .filter((entry) => entry.status === 'pending_clearing' || entry.status === 'held_compliance')
    .reduce((sum, entry) => sum + Math.max(0, Math.round(entry.amountCents)), 0);
}

export function getCreatorWalletPendingUsd(state: CreatorWalletState): number {
  return walletFromCents(getCreatorWalletPendingCents(state));
}

function buildSeededClearingEntriesFromTransfers(
  transfers: CreatorWalletTransferRecord[],
  openingCents: number,
  nowIso: string
): WalletClearingEntry[] {
  const mapped: WalletClearingEntry[] = transfers.slice(0, 80).map((tx) => {
    const absCents = Math.max(0, walletToCents(Math.abs(tx.amountUsd)));
    const isDebit = tx.direction === 'outbound_external' || tx.direction === 'boost_spend';
    return {
      id: `CLR-${tx.id}`,
      entryType:
        tx.sourceKey === 'opening_balance'
          ? 'opening_balance'
          : tx.direction === 'outbound_external'
            ? 'withdrawal_debit'
            : tx.direction === 'boost_spend'
              ? 'boost_spend'
              : tx.direction === 'reversal_restore'
                ? 'reversal_restore'
                : tx.direction === 'inbound_checkout'
                  ? 'direct_checkout'
                  : 'connected_transfer',
      sourceKey: tx.sourceKey,
      sourceLabel: tx.sourceLabel,
      grossUsd: Number(Math.abs(tx.amountUsd).toFixed(2)),
      taxWithheldUsd: Number((tx.taxWithheldUsd ?? 0).toFixed(2)),
      netUsd: Number(Math.abs(tx.amountUsd).toFixed(2)),
      amountCents: absCents,
      status: isDebit ? 'withdrawn' : 'cleared',
      clearingPeriodHours: 0,
      createdAt: tx.createdAt || nowIso,
      clearsAt: tx.createdAt || nowIso,
      clearedAt: isDebit ? null : tx.createdAt || nowIso,
      referenceId: tx.referenceId,
      note: tx.note
    };
  });

  if (mapped.length === 0 && openingCents > 0) {
    mapped.push({
      id: 'CLR-OPEN-0001',
      entryType: 'opening_balance',
      sourceKey: 'opening_balance',
      sourceLabel: 'Protected Live Creator Wallet Opening Balance',
      grossUsd: walletFromCents(openingCents),
      taxWithheldUsd: 0,
      netUsd: walletFromCents(openingCents),
      amountCents: openingCents,
      status: 'cleared',
      clearingPeriodHours: 0,
      createdAt: nowIso,
      clearsAt: nowIso,
      clearedAt: nowIso,
      referenceId: 'NH24-WALLET-OPENING',
      note: 'Cleared opening wallet balance ready for withdrawal.'
    });
  }

  return mapped;
}

export function loadCreatorWalletState(initialPendingPayoutUsd: number): CreatorWalletState {
  const nowIso = new Date().toISOString();
  const initialCents = Math.max(0, walletToCents(initialPendingPayoutUsd));
  const defaultPolicy: WalletClearingPolicy = {
    defaultClearingHours: 48,
    instantSweepForVerifiedSources: true,
    minimumClearedReserveUsd: 0,
    updatedAt: nowIso
  };
  const initialTransfers: CreatorWalletTransferRecord[] =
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
            clearingStatus: 'cleared',
            clearsAt: nowIso,
            note: 'Protected live owner balance cleared and ready for external payout.',
            createdAt: nowIso
          }
        ]
      : [];

  const defaults: CreatorWalletState = {
    schemaVersion: '1.1.0',
    accountMode: 'live_production',
    openingProtectedCents: initialCents,
    totalTransferredFromConnectedCents: 0,
    totalDirectSettlementCents: 0,
    totalReversedBackCents: 0,
    totalExternalWithdrawnCents: 0,
    totalBoostSpentCents: 0,
    totalTaxWithheldCents: 0,
    recordedRefIds: [],
    sourceBuckets: {},
    recentTransfers: initialTransfers,
    clearingPolicy: defaultPolicy,
    clearingEntries: buildSeededClearingEntriesFromTransfers(initialTransfers, initialCents, nowIso),
    updatedAt: nowIso
  };

  try {
    if (fs.existsSync(creatorWalletPath)) {
      const parsed = JSON.parse(fs.readFileSync(creatorWalletPath, 'utf8')) as Partial<CreatorWalletState>;
      if (parsed && typeof parsed.openingProtectedCents === 'number') {
        const recentTransfers = Array.isArray(parsed.recentTransfers) ? parsed.recentTransfers : [];
        const loadedPolicy: WalletClearingPolicy =
          parsed.clearingPolicy && typeof parsed.clearingPolicy.defaultClearingHours === 'number'
            ? {
                defaultClearingHours: Math.max(0, Math.min(336, Math.round(parsed.clearingPolicy.defaultClearingHours))),
                instantSweepForVerifiedSources:
                  typeof parsed.clearingPolicy.instantSweepForVerifiedSources === 'boolean'
                    ? parsed.clearingPolicy.instantSweepForVerifiedSources
                    : true,
                minimumClearedReserveUsd:
                  typeof parsed.clearingPolicy.minimumClearedReserveUsd === 'number'
                    ? Math.max(0, parsed.clearingPolicy.minimumClearedReserveUsd)
                    : 0,
                updatedAt: parsed.clearingPolicy.updatedAt || nowIso
              }
            : defaultPolicy;

        const clearingEntries =
          Array.isArray(parsed.clearingEntries) && parsed.clearingEntries.length > 0
            ? parsed.clearingEntries
            : buildSeededClearingEntriesFromTransfers(
                recentTransfers,
                parsed.openingProtectedCents,
                parsed.updatedAt || nowIso
              );

        const state: CreatorWalletState = {
          ...defaults,
          ...parsed,
          schemaVersion: '1.1.0',
          accountMode: 'live_production',
          totalTaxWithheldCents:
            typeof parsed.totalTaxWithheldCents === 'number' ? Math.max(0, parsed.totalTaxWithheldCents) : 0,
          recordedRefIds: Array.isArray(parsed.recordedRefIds) ? parsed.recordedRefIds : [],
          sourceBuckets:
            parsed.sourceBuckets && typeof parsed.sourceBuckets === 'object'
              ? parsed.sourceBuckets
              : {},
          recentTransfers,
          clearingPolicy: loadedPolicy,
          clearingEntries
        };
        promoteMaturedPendingEntries(state);
        return state;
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

function recordBucketCredit(
  state: CreatorWalletState,
  sourceKey: string,
  sourceLabel: string,
  amountCents: number,
  nowIso: string
): void {
  const existingBucket = state.sourceBuckets[sourceKey] ?? {
    sourceKey,
    sourceLabel,
    totalTransferredUsd: 0,
    transferCount: 0,
    lastTransferredAt: null
  };
  existingBucket.sourceLabel = sourceLabel;
  existingBucket.totalTransferredUsd = walletFromCents(
    walletToCents(existingBucket.totalTransferredUsd) + amountCents
  );
  existingBucket.transferCount += 1;
  existingBucket.lastTransferredAt = nowIso;
  state.sourceBuckets[sourceKey] = existingBucket;
}

export function promoteMaturedPendingEntries(
  state: CreatorWalletState,
  nowMs: number = Date.now()
): { promotedCount: number; promotedUsd: number } {
  if (!Array.isArray(state.clearingEntries) || state.clearingEntries.length === 0) {
    return { promotedCount: 0, promotedUsd: 0 };
  }
  const nowIso = new Date(nowMs).toISOString();
  let promotedCount = 0;
  let promotedCents = 0;

  for (const entry of state.clearingEntries) {
    if (entry.status !== 'pending_clearing') continue;
    const clearsMs = Date.parse(entry.clearsAt);
    if (!Number.isFinite(clearsMs) || clearsMs > nowMs) continue;

    const beforeUsd = getCreatorWalletBalanceUsd(state);
    if (entry.entryType === 'direct_checkout') {
      state.totalDirectSettlementCents += entry.amountCents;
    } else {
      state.totalTransferredFromConnectedCents += entry.amountCents;
    }
    const afterUsd = getCreatorWalletBalanceUsd(state);

    entry.status = 'cleared';
    entry.clearedAt = nowIso;
    promotedCount += 1;
    promotedCents += entry.amountCents;

    recordBucketCredit(state, entry.sourceKey, entry.sourceLabel, entry.amountCents, nowIso);
    state.recentTransfers.unshift({
      id: `CW-CLR-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
      direction: entry.entryType === 'direct_checkout' ? 'inbound_checkout' : 'inbound_connected',
      sourceKey: entry.sourceKey,
      sourceLabel: entry.sourceLabel,
      amountUsd: walletFromCents(entry.amountCents),
      balanceBeforeUsd: beforeUsd,
      balanceAfterUsd: afterUsd,
      referenceId: entry.referenceId,
      externalReadyAfter: afterUsd >= 0.01,
      clearingStatus: 'cleared',
      clearsAt: entry.clearsAt,
      taxWithheldUsd: entry.taxWithheldUsd,
      note: `Cleared into available balance after ${entry.clearingPeriodHours}h holding period (${entry.referenceId}).`,
      createdAt: nowIso
    });
  }

  if (promotedCount > 0) {
    if (state.recentTransfers.length > 100) {
      state.recentTransfers.length = 100;
    }
    saveCreatorWalletState(state);
  }

  return {
    promotedCount,
    promotedUsd: walletFromCents(promotedCents)
  };
}

export function creditPendingClearingEntry(
  state: CreatorWalletState,
  params: {
    sourceKey: string;
    sourceLabel: string;
    grossAmountUsd: number;
    taxWithheldUsd?: number;
    clearingPeriodHours?: number;
    referenceId: string;
    entryType?: 'pending_earning' | 'direct_checkout' | 'connected_transfer';
    note?: string;
    holdCompliance?: boolean;
  }
): {
  recorded: boolean;
  entry: WalletClearingEntry | null;
  availableUsd: number;
  pendingUsd: number;
} {
  const grossCents = Math.max(0, walletToCents(params.grossAmountUsd));
  const withheldCents = Math.min(grossCents, Math.max(0, walletToCents(params.taxWithheldUsd ?? 0)));
  const netCents = Math.max(0, grossCents - withheldCents);
  if (netCents < 1) {
    return {
      recorded: false,
      entry: null,
      availableUsd: getCreatorWalletBalanceUsd(state),
      pendingUsd: getCreatorWalletPendingUsd(state)
    };
  }

  const uniqueKey = `clr:${params.sourceKey}:${params.referenceId}`;
  if (trackRefId(state, uniqueKey)) {
    return {
      recorded: false,
      entry: null,
      availableUsd: getCreatorWalletBalanceUsd(state),
      pendingUsd: getCreatorWalletPendingUsd(state)
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const periodHours =
    typeof params.clearingPeriodHours === 'number' && Number.isFinite(params.clearingPeriodHours)
      ? Math.max(0, Math.min(336, Math.round(params.clearingPeriodHours)))
      : state.clearingPolicy.defaultClearingHours;

  const clearsAtIso =
    periodHours > 0 ? new Date(nowMs + periodHours * 60 * 60 * 1000).toISOString() : nowIso;

  const isImmediateClear = periodHours === 0 && !params.holdCompliance;
  const status: WalletClearingStatus = params.holdCompliance
    ? 'held_compliance'
    : isImmediateClear
      ? 'cleared'
      : 'pending_clearing';

  const entry: WalletClearingEntry = {
    id: `CLR-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    entryType: params.entryType ?? 'pending_earning',
    sourceKey: params.sourceKey,
    sourceLabel: params.sourceLabel,
    grossUsd: walletFromCents(grossCents),
    taxWithheldUsd: walletFromCents(withheldCents),
    netUsd: walletFromCents(netCents),
    amountCents: netCents,
    status,
    clearingPeriodHours: periodHours,
    createdAt: nowIso,
    clearsAt: clearsAtIso,
    clearedAt: isImmediateClear ? nowIso : null,
    referenceId: params.referenceId,
    note:
      (
        params.note ||
        (isImmediateClear
          ? `Cleared deposit $${walletFromCents(netCents).toFixed(2)} from ${params.sourceLabel}.`
          : `Pending settlement hold (${periodHours}h clearing period) from ${params.sourceLabel}.`)
      ).slice(0, 220)
  };

  if (withheldCents > 0) {
    state.totalTaxWithheldCents += withheldCents;
  }

  if (isImmediateClear) {
    const beforeUsd = getCreatorWalletBalanceUsd(state);
    if (entry.entryType === 'direct_checkout') {
      state.totalDirectSettlementCents += netCents;
    } else {
      state.totalTransferredFromConnectedCents += netCents;
    }
    const afterUsd = getCreatorWalletBalanceUsd(state);
    recordBucketCredit(state, params.sourceKey, params.sourceLabel, netCents, nowIso);
    state.recentTransfers.unshift({
      id: `CW-IN-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
      direction: entry.entryType === 'direct_checkout' ? 'inbound_checkout' : 'inbound_connected',
      sourceKey: params.sourceKey,
      sourceLabel: params.sourceLabel,
      amountUsd: walletFromCents(netCents),
      balanceBeforeUsd: beforeUsd,
      balanceAfterUsd: afterUsd,
      referenceId: params.referenceId,
      externalReadyAfter: afterUsd >= 0.01,
      clearingStatus: 'cleared',
      clearsAt: clearsAtIso,
      taxWithheldUsd: walletFromCents(withheldCents),
      note: entry.note,
      createdAt: nowIso
    });
  } else {
    const currentAvail = getCreatorWalletBalanceUsd(state);
    state.recentTransfers.unshift({
      id: `CW-PND-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
      direction: 'inbound_pending',
      sourceKey: params.sourceKey,
      sourceLabel: params.sourceLabel,
      amountUsd: walletFromCents(netCents),
      balanceBeforeUsd: currentAvail,
      balanceAfterUsd: currentAvail,
      referenceId: params.referenceId,
      externalReadyAfter: false,
      clearingStatus: status,
      clearsAt: clearsAtIso,
      taxWithheldUsd: walletFromCents(withheldCents),
      note: entry.note,
      createdAt: nowIso
    });
  }

  state.clearingEntries.unshift(entry);
  if (state.clearingEntries.length > 150) {
    state.clearingEntries.length = 150;
  }
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }

  saveCreatorWalletState(state);
  return {
    recorded: true,
    entry,
    availableUsd: getCreatorWalletBalanceUsd(state),
    pendingUsd: getCreatorWalletPendingUsd(state)
  };
}

export function releasePendingClearingEntryNow(
  state: CreatorWalletState,
  entryId: string,
  releaseNote?: string
): {
  released: boolean;
  entry: WalletClearingEntry | null;
  availableUsd: number;
  pendingUsd: number;
  reason?: string;
} {
  const target = state.clearingEntries.find((e) => e.id === entryId);
  if (!target) {
    return {
      released: false,
      entry: null,
      availableUsd: getCreatorWalletBalanceUsd(state),
      pendingUsd: getCreatorWalletPendingUsd(state),
      reason: 'Clearing ledger entry not found.'
    };
  }
  if (target.status !== 'pending_clearing' && target.status !== 'held_compliance') {
    return {
      released: false,
      entry: target,
      availableUsd: getCreatorWalletBalanceUsd(state),
      pendingUsd: getCreatorWalletPendingUsd(state),
      reason: `Entry is already ${target.status}.`
    };
  }

  const nowIso = new Date().toISOString();
  const beforeUsd = getCreatorWalletBalanceUsd(state);
  if (target.entryType === 'direct_checkout') {
    state.totalDirectSettlementCents += target.amountCents;
  } else {
    state.totalTransferredFromConnectedCents += target.amountCents;
  }
  const afterUsd = getCreatorWalletBalanceUsd(state);

  target.status = 'cleared';
  target.clearedAt = nowIso;
  target.clearsAt = nowIso;
  if (releaseNote && releaseNote.trim()) {
    target.note = `${target.note} · ${releaseNote.trim().slice(0, 80)}`.slice(0, 220);
  }

  recordBucketCredit(state, target.sourceKey, target.sourceLabel, target.amountCents, nowIso);
  state.recentTransfers.unshift({
    id: `CW-REL-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    direction: target.entryType === 'direct_checkout' ? 'inbound_checkout' : 'inbound_connected',
    sourceKey: target.sourceKey,
    sourceLabel: target.sourceLabel,
    amountUsd: walletFromCents(target.amountCents),
    balanceBeforeUsd: beforeUsd,
    balanceAfterUsd: afterUsd,
    referenceId: target.referenceId,
    externalReadyAfter: afterUsd >= 0.01,
    clearingStatus: 'cleared',
    clearsAt: nowIso,
    taxWithheldUsd: target.taxWithheldUsd,
    note: releaseNote?.trim() || `Released clearing hold (${target.id}) to available balance.`,
    createdAt: nowIso
  });

  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);
  return {
    released: true,
    entry: target,
    availableUsd: afterUsd,
    pendingUsd: getCreatorWalletPendingUsd(state)
  };
}

export function updateWalletClearingPolicy(
  state: CreatorWalletState,
  patch: Partial<Pick<WalletClearingPolicy, 'defaultClearingHours' | 'instantSweepForVerifiedSources' | 'minimumClearedReserveUsd'>>
): WalletClearingPolicy {
  const nowIso = new Date().toISOString();
  if (typeof patch.defaultClearingHours === 'number' && Number.isFinite(patch.defaultClearingHours)) {
    state.clearingPolicy.defaultClearingHours = Math.max(0, Math.min(336, Math.round(patch.defaultClearingHours)));
  }
  if (typeof patch.instantSweepForVerifiedSources === 'boolean') {
    state.clearingPolicy.instantSweepForVerifiedSources = patch.instantSweepForVerifiedSources;
  }
  if (typeof patch.minimumClearedReserveUsd === 'number' && Number.isFinite(patch.minimumClearedReserveUsd)) {
    state.clearingPolicy.minimumClearedReserveUsd = Math.max(0, Number(patch.minimumClearedReserveUsd.toFixed(2)));
  }
  state.clearingPolicy.updatedAt = nowIso;
  saveCreatorWalletState(state);
  return state.clearingPolicy;
}

export function getCreatorWalletClearingSummary(state: CreatorWalletState) {
  promoteMaturedPendingEntries(state);
  const availableCents = getCreatorWalletBalanceCents(state);
  const pendingCents = getCreatorWalletPendingCents(state);
  const reserveCents = walletToCents(state.clearingPolicy.minimumClearedReserveUsd);
  const withdrawableAfterReserveCents = Math.max(0, availableCents - reserveCents);

  const pendingItems = state.clearingEntries.filter(
    (e) => e.status === 'pending_clearing' || e.status === 'held_compliance'
  );
  const nextClearingItem = [...pendingItems]
    .filter((e) => e.status === 'pending_clearing')
    .sort((a, b) => Date.parse(a.clearsAt) - Date.parse(b.clearsAt))[0];

  return {
    availableCents,
    availableUsd: walletFromCents(availableCents),
    withdrawableAfterReserveCents,
    withdrawableAfterReserveUsd: walletFromCents(withdrawableAfterReserveCents),
    pendingCents,
    pendingUsd: walletFromCents(pendingCents),
    totalLedgerCents: availableCents + pendingCents,
    totalLedgerUsd: walletFromCents(availableCents + pendingCents),
    taxWithheldYtdUsd: walletFromCents(state.totalTaxWithheldCents),
    pendingCount: pendingItems.length,
    clearedCount: state.clearingEntries.filter((e) => e.status === 'cleared').length,
    withdrawnCount: state.clearingEntries.filter((e) => e.status === 'withdrawn').length,
    nextClearingAt: nextClearingItem?.clearsAt ?? null,
    nextClearingAmountUsd: nextClearingItem?.netUsd ?? 0,
    policy: state.clearingPolicy,
    entries: state.clearingEntries.slice(0, 80)
  };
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
    clearingPeriodHours?: number;
  }
): {
  credited: boolean;
  isPendingClearing?: boolean;
  balanceAfterUsd: number;
  transfer: CreatorWalletTransferRecord | null;
} {
  const amountCents = Math.max(0, walletToCents(params.amountUsd));
  if (amountCents < 1) {
    return { credited: false, balanceAfterUsd: getCreatorWalletBalanceUsd(state), transfer: null };
  }

  // Optional explicit clearing hold on inbound funds
  if (typeof params.clearingPeriodHours === 'number' && params.clearingPeriodHours > 0) {
    const pnd = creditPendingClearingEntry(state, {
      sourceKey: params.sourceKey,
      sourceLabel: params.sourceLabel,
      grossAmountUsd: params.amountUsd,
      clearingPeriodHours: params.clearingPeriodHours,
      referenceId: params.referenceId,
      entryType: params.isDirectCheckout ? 'direct_checkout' : 'connected_transfer',
      note: params.note
    });
    return {
      credited: pnd.recorded,
      isPendingClearing: true,
      balanceAfterUsd: pnd.availableUsd,
      transfer: state.recentTransfers[0] ?? null
    };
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

  recordBucketCredit(state, params.sourceKey, params.sourceLabel, amountCents, nowIso);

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
    clearingStatus: 'cleared',
    clearsAt: nowIso,
    note:
      (params.note || `Transferred $${walletFromCents(amountCents).toFixed(2)} from ${params.sourceLabel} to Creator Wallet.`).slice(0, 200),
    createdAt: nowIso
  };

  state.clearingEntries.unshift({
    id: `CLR-${transfer.id}`,
    entryType: params.isDirectCheckout ? 'direct_checkout' : 'connected_transfer',
    sourceKey: params.sourceKey,
    sourceLabel: params.sourceLabel,
    grossUsd: walletFromCents(amountCents),
    taxWithheldUsd: 0,
    netUsd: walletFromCents(amountCents),
    amountCents,
    status: 'cleared',
    clearingPeriodHours: 0,
    createdAt: nowIso,
    clearsAt: nowIso,
    clearedAt: nowIso,
    referenceId: params.referenceId,
    note: transfer.note
  });
  if (state.clearingEntries.length > 150) {
    state.clearingEntries.length = 150;
  }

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
    taxWithheldUsd?: number;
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
  const taxWithheldCents = Math.min(
    safeDebitCents,
    Math.max(0, walletToCents(params.taxWithheldUsd ?? 0))
  );
  state.totalExternalWithdrawnCents += safeDebitCents;
  if (taxWithheldCents > 0) {
    state.totalTaxWithheldCents += taxWithheldCents;
  }
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();
  const noteText = (
    params.note ||
    `External withdrawal to ${params.destinationLabel} (${params.withdrawalId})`
  ).slice(0, 200);

  state.clearingEntries.unshift({
    id: `CLR-WD-${params.withdrawalId}`,
    entryType: 'withdrawal_debit',
    sourceKey: 'external_payout',
    sourceLabel: params.destinationLabel,
    grossUsd: walletFromCents(safeDebitCents),
    taxWithheldUsd: walletFromCents(taxWithheldCents),
    netUsd: walletFromCents(Math.max(0, safeDebitCents - taxWithheldCents)),
    amountCents: safeDebitCents,
    status: 'withdrawn',
    clearingPeriodHours: 0,
    createdAt: nowIso,
    clearsAt: nowIso,
    clearedAt: nowIso,
    referenceId: params.withdrawalId,
    note: noteText
  });
  if (state.clearingEntries.length > 150) {
    state.clearingEntries.length = 150;
  }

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
    clearingStatus: 'withdrawn',
    clearsAt: nowIso,
    taxWithheldUsd: walletFromCents(taxWithheldCents),
    note: noteText,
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
    taxWithheldReversedUsd?: number;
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
  const taxReversedCents = Math.max(0, walletToCents(params.taxWithheldReversedUsd ?? 0));
  if (taxReversedCents > 0) {
    state.totalTaxWithheldCents = Math.max(0, state.totalTaxWithheldCents - taxReversedCents);
  }
  const afterUsd = getCreatorWalletBalanceUsd(state);
  const nowIso = new Date().toISOString();
  const noteText = (
    params.note ||
    `Restored $${walletFromCents(amountCents).toFixed(2)} to Creator Wallet from ${params.originalWithdrawalId}`
  ).slice(0, 200);

  state.clearingEntries.unshift({
    id: `CLR-REV-${params.reversalId}`,
    entryType: 'reversal_restore',
    sourceKey: 'withdrawal_reversal',
    sourceLabel: `Reversed: ${params.destinationLabel}`,
    grossUsd: walletFromCents(amountCents),
    taxWithheldUsd: 0,
    netUsd: walletFromCents(amountCents),
    amountCents,
    status: 'cleared',
    clearingPeriodHours: 0,
    createdAt: nowIso,
    clearsAt: nowIso,
    clearedAt: nowIso,
    referenceId: params.reversalId,
    note: noteText
  });
  if (state.clearingEntries.length > 150) {
    state.clearingEntries.length = 150;
  }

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
    clearingStatus: 'cleared',
    clearsAt: nowIso,
    note: noteText,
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
    clearingStatus: 'withdrawn',
    clearsAt: nowIso,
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
    clearingStatus: 'reversed',
    clearsAt: nowIso,
    note: (params.note || `Inbound transaction ${params.originalTxId} reversed.`).slice(0, 200),
    createdAt: nowIso
  });
  if (state.recentTransfers.length > 100) {
    state.recentTransfers.length = 100;
  }
  saveCreatorWalletState(state);

  return { reversed: true, balanceAfterUsd: afterUsd };
}
