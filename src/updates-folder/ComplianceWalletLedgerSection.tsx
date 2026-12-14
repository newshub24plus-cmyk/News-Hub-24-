import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserCheck,
  Wallet
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export type ComplianceWorkspaceTab = 'ledger' | 'kyc' | 'tax';

export interface KycCheckItem {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface KycVerificationSessionItem {
  id: string;
  provider: 'persona' | 'veriff';
  executionMode: 'persona_live_api' | 'veriff_live_api' | 'live_compliance_engine';
  externalInquiryOrSessionId: string;
  providerSessionUrl: string | null;
  creatorUid: string;
  fullName: string;
  email: string;
  phone: string;
  countryCode: string;
  dateOfBirth: string;
  documentType: 'ghana_card' | 'passport' | 'drivers_license' | 'national_id';
  documentNumberMasked: string;
  livenessSelfieConfirmed: boolean;
  sanctionsScreening: {
    status: 'clear' | 'flagged';
    matchScore: number;
    screenedLists: string[];
    watchlistCheckedAt: string;
  };
  checks: KycCheckItem[];
  status:
    | 'unverified'
    | 'in_progress'
    | 'pending_review'
    | 'verified'
    | 'rejected'
    | 'requires_resubmission';
  verificationTier: 'tier_1_standard' | 'tier_2_enhanced';
  dailyWithdrawalLimitUsd: number;
  riskScore: number;
  decisionReason: string;
  attestationHash: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
}

export interface TaxProfileItem {
  id: string;
  creatorUid: string;
  legalName: string;
  businessName: string;
  entityType: string;
  formType: 'W-9' | 'W-8BEN' | 'W-8BEN-E' | 'GHANA_GRA_TIN';
  taxCountry: string;
  taxIdMasked: string;
  taxIdLast4: string;
  taxIdValid: boolean;
  treatyCountry: string;
  treatyArticle: string;
  treatyClaimRatePercent: number;
  applyStatutoryWithholding: boolean;
  withholdingRatePercent: number;
  vatRegistered: boolean;
  vatNumberMasked: string;
  addressLine: string;
  eSignedBy: string;
  eSignedAt: string;
  avalaraMode: 'avalara_live_api' | 'avalara_compliance_engine';
  avalaraValidationStatus: string;
  status: 'verified' | 'pending_validation' | 'withholding_active';
  updatedAt: string;
}

export interface GeneratedTaxDocumentItem {
  id: string;
  documentType:
    | '1099-NEC'
    | 'W-9-CERT'
    | 'W-8BEN-CERT'
    | 'GRA-WHT-CERT'
    | 'ANNUAL-TAX-STATEMENT';
  taxYear: number;
  recipientLegalName: string;
  recipientTaxIdMasked: string;
  formUsed: string;
  jurisdiction: string;
  grossCompensationUsd: number;
  taxWithheldUsd: number;
  netDisbursedUsd: number;
  withholdingRatePercent: number;
  threshold1099Usd: number;
  isAbove1099Threshold: boolean;
  avalaraTransactionCode: string;
  digestSha256: string;
  issuedAt: string;
  status: string;
}

export interface WalletClearingEntryItem {
  id: string;
  entryType: string;
  sourceKey: string;
  sourceLabel: string;
  grossUsd: number;
  taxWithheldUsd: number;
  netUsd: number;
  amountCents: number;
  status: 'pending_clearing' | 'cleared' | 'held_compliance' | 'withdrawn' | 'reversed';
  clearingPeriodHours: number;
  createdAt: string;
  clearsAt: string;
  clearedAt: string | null;
  referenceId: string;
  note: string;
}

export interface ComplianceOverviewResponse {
  ok: boolean;
  httpStatus: number;
  accountMode: 'live_production';
  providers: {
    persona: { configured: boolean; mode: string; templateIdConfigured: boolean };
    veriff: { configured: boolean; mode: string };
    avalara: { configured: boolean; mode: string; companyCode: string };
  };
  kycGate: {
    allowed: boolean;
    status: string;
    sessionId: string;
    provider: 'persona' | 'veriff';
    requireVerifiedKycBeforePayout: boolean;
    reason: string;
  };
  kycPolicy: {
    requireVerifiedKycBeforePayout: boolean;
    requireLivenessSelfie: boolean;
    requireSanctionsClear: boolean;
    preferredProvider: 'persona' | 'veriff';
    activeOwnerKycStatus: string;
    activeSessionId: string;
    updatedAt: string;
  };
  kycSessions: KycVerificationSessionItem[];
  taxProfiles: TaxProfileItem[];
  taxYtdTotals: {
    taxYear: number;
    grossPaidOutUsd: number;
    taxWithheldUsd: number;
    netDisbursedUsd: number;
    filingThresholdUsd: number;
  };
  taxDocuments: GeneratedTaxDocumentItem[];
  clearingLedger: {
    availableCents: number;
    availableUsd: number;
    withdrawableAfterReserveCents: number;
    withdrawableAfterReserveUsd: number;
    pendingCents: number;
    pendingUsd: number;
    totalLedgerCents: number;
    totalLedgerUsd: number;
    taxWithheldYtdUsd: number;
    pendingCount: number;
    clearedCount: number;
    withdrawnCount: number;
    nextClearingAt: string | null;
    nextClearingAmountUsd: number;
    policy: {
      defaultClearingHours: number;
      instantSweepForVerifiedSources: boolean;
      minimumClearedReserveUsd: number;
      updatedAt: string;
    };
    entries: WalletClearingEntryItem[];
  };
}

interface ComplianceWalletLedgerSectionProps {
  externalRefreshKey?: number;
  onComplianceUpdated?: (payload: { ownerPayouts?: unknown }) => void;
}

function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}

export function ComplianceWalletLedgerSection({
  externalRefreshKey,
  onComplianceUpdated
}: ComplianceWalletLedgerSectionProps) {
  const [overview, setOverview] = useState<ComplianceOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<ComplianceWorkspaceTab>('ledger');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Clearing Ledger State
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState<
    'all' | 'pending_clearing' | 'cleared' | 'withdrawn'
  >('all');
  const [showPendingForm, setShowPendingForm] = useState(false);
  const [pendingSourceLabel, setPendingSourceLabel] = useState('Sponsor Invoice / Card Checkout');
  const [pendingAmountInput, setPendingAmountInput] = useState('45.00');
  const [pendingHoldHours, setPendingHoldHours] = useState('48');
  const [pendingNote, setPendingNote] = useState('');
  const [submittingPending, setSubmittingPending] = useState(false);
  const [sweepingLedger, setSweepingLedger] = useState(false);
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [policyHoldHours, setPolicyHoldHours] = useState('48');
  const [policyReserveUsd, setPolicyReserveUsd] = useState('0');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // KYC State
  const [kycProvider, setKycProvider] = useState<'persona' | 'veriff'>('persona');
  const [kycFullName, setKycFullName] = useState('News Hub 24+ Treasury Desk');
  const [kycEmail, setKycEmail] = useState('newshub24plus@gmail.com');
  const [kycPhone, setKycPhone] = useState('+233557711975');
  const [kycCountryCode, setKycCountryCode] = useState('GH');
  const [kycDob, setKycDob] = useState('1992-04-12');
  const [kycDocType, setKycDocType] = useState<
    'ghana_card' | 'passport' | 'drivers_license' | 'national_id'
  >('ghana_card');
  const [kycDocNumber, setKycDocNumber] = useState('GHA-712345678-9');
  const [kycLivenessConfirmed, setKycLivenessConfirmed] = useState(true);
  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [updatingKycGate, setUpdatingKycGate] = useState(false);

  // Tax Compliance State
  const [taxFormType, setTaxFormType] = useState<'W-9' | 'W-8BEN' | 'W-8BEN-E' | 'GHANA_GRA_TIN'>(
    'GHANA_GRA_TIN'
  );
  const [taxEntityType, setTaxEntityType] = useState('non_us_entity');
  const [taxLegalName, setTaxLegalName] = useState('News Hub 24+ Media Treasury');
  const [taxBusinessName, setTaxBusinessName] = useState('News Hub 24+ Network');
  const [taxCountry, setTaxCountry] = useState('Ghana');
  const [taxIdNumber, setTaxIdNumber] = useState('C0044198842');
  const [taxTreatyRate, setTaxTreatyRate] = useState('0');
  const [taxApplyWithholding, setTaxApplyWithholding] = useState(false);
  const [taxVatRegistered, setTaxVatRegistered] = useState(true);
  const [taxVatNumber, setTaxVatNumber] = useState('GH-VAT-8842');
  const [taxAddress, setTaxAddress] = useState('14 Independence Avenue, Ridge, Accra, Ghana');
  const [taxSignedBy, setTaxSignedBy] = useState('News Hub 24+ Owner');
  const [submittingTax, setSubmittingTax] = useState(false);
  const [docTypeToGenerate, setDocTypeToGenerate] = useState<
    '1099-NEC' | 'W-9-CERT' | 'W-8BEN-CERT' | 'GRA-WHT-CERT' | 'ANNUAL-TAX-STATEMENT'
  >('1099-NEC');
  const [generatingDoc, setGeneratingDoc] = useState(false);

  const loadComplianceOverview = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await apiFetch('/api/compliance/overview', { cache: 'no-store' });
      const payload = await safeReadJson<ComplianceOverviewResponse & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to load compliance and clearing ledger.');
      }
      setOverview(payload);
      setPolicyHoldHours(String(payload.clearingLedger.policy.defaultClearingHours));
      setPolicyReserveUsd(String(payload.clearingLedger.policy.minimumClearedReserveUsd));
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load compliance and clearing ledger.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadComplianceOverview();
  }, [loadComplianceOverview, externalRefreshKey]);

  const activeTaxProfile = overview?.taxProfiles[0] ?? null;
  useEffect(() => {
    if (!activeTaxProfile) return;
    setTaxFormType(activeTaxProfile.formType);
    setTaxEntityType(activeTaxProfile.entityType);
    setTaxLegalName(activeTaxProfile.legalName);
    setTaxBusinessName(activeTaxProfile.businessName);
    setTaxCountry(activeTaxProfile.taxCountry);
    setTaxApplyWithholding(activeTaxProfile.applyStatutoryWithholding);
    setTaxTreatyRate(String(activeTaxProfile.treatyClaimRatePercent));
    setTaxVatRegistered(activeTaxProfile.vatRegistered);
    setTaxAddress(activeTaxProfile.addressLine);
    setTaxSignedBy(activeTaxProfile.eSignedBy);
  }, [activeTaxProfile]);

  const filteredLedgerEntries = useMemo(() => {
    const entries = overview?.clearingLedger.entries ?? [];
    const q = ledgerSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      if (ledgerStatusFilter !== 'all' && entry.status !== ledgerStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.id.toLowerCase().includes(q) ||
        entry.referenceId.toLowerCase().includes(q) ||
        entry.sourceLabel.toLowerCase().includes(q) ||
        entry.note.toLowerCase().includes(q)
      );
    });
  }, [overview?.clearingLedger.entries, ledgerSearch, ledgerStatusFilter]);

  const handleLogPendingDeposit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amt = Number(pendingAmountInput);
    if (!Number.isFinite(amt) || amt < 0.01) {
      setFeedback({ type: 'error', text: 'Enter a valid deposit amount of at least $0.01 USD.' });
      return;
    }
    setSubmittingPending(true);
    try {
      const res = await apiFetch('/api/wallet/pending-deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceKey: 'direct_checkout',
          sourceLabel: pendingSourceLabel.trim() || 'Creator Card / Subscription Settlement',
          amountUsd: amt,
          clearingPeriodHours: Number(pendingHoldHours),
          note: pendingNote.trim()
        })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not log pending clearing deposit.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setPendingNote('');
      setShowPendingForm(false);
      setFeedback({ type: 'success', text: payload.message || 'Clearing ledger entry recorded.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to record pending clearing deposit.'
      });
    } finally {
      setSubmittingPending(false);
    }
  };

  const handleSweepMatured = async () => {
    setFeedback(null);
    setSweepingLedger(true);
    try {
      const res = await apiFetch('/api/wallet/clearing/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to sweep clearing entries.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'Clearing sweep complete.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to sweep matured clearing funds.'
      });
    } finally {
      setSweepingLedger(false);
    }
  };

  const handleReleaseEntry = async (entryId: string) => {
    setFeedback(null);
    setReleasingId(entryId);
    try {
      const res = await apiFetch(`/api/wallet/clearing/${encodeURIComponent(entryId)}/release`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: 'Settlement verified and released to Available Balance' })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to release clearing hold.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'Funds released to Available Balance.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not release clearing hold.'
      });
    } finally {
      setReleasingId(null);
    }
  };

  const handleSaveClearingPolicy = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingPolicy(true);
    try {
      const res = await apiFetch('/api/wallet/clearing/policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultClearingHours: Number(policyHoldHours) || 0,
          minimumClearedReserveUsd: Number(policyReserveUsd) || 0
        })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to save clearing policy.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'Clearing policy updated.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save clearing policy.'
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSubmitKycSession = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmittingKyc(true);
    try {
      const res = await apiFetch('/api/compliance/kyc/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: kycProvider,
          creatorUid: 'owner',
          fullName: kycFullName,
          email: kycEmail,
          phone: kycPhone,
          countryCode: kycCountryCode,
          dateOfBirth: kycDob,
          documentType: kycDocType,
          documentNumber: kycDocNumber,
          livenessSelfieConfirmed: kycLivenessConfirmed,
          setAsActiveOwnerGate: true
        })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to execute KYC verification.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'KYC check completed.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to execute KYC check.'
      });
    } finally {
      setSubmittingKyc(false);
    }
  };

  const handleUpdateKycGatePolicy = async (patch: {
    requireVerifiedKycBeforePayout?: boolean;
    activeOwnerKycStatus?: string;
  }) => {
    setFeedback(null);
    setUpdatingKycGate(true);
    try {
      const res = await apiFetch('/api/compliance/kyc/policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to update KYC gate policy.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'KYC gate policy updated.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update KYC gate policy.'
      });
    } finally {
      setUpdatingKycGate(false);
    }
  };

  const handleSaveTaxProfile = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmittingTax(true);
    try {
      const res = await apiFetch('/api/compliance/tax/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legalName: taxLegalName,
          businessName: taxBusinessName,
          entityType: taxEntityType,
          formType: taxFormType,
          taxCountry,
          taxIdNumber,
          treatyClaimRatePercent: Number(taxTreatyRate) || 0,
          applyStatutoryWithholding: taxApplyWithholding,
          vatRegistered: taxVatRegistered,
          vatNumber: taxVatNumber,
          addressLine: taxAddress,
          eSignedBy: taxSignedBy
        })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
        ownerPayouts?: unknown;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to save tax compliance profile.');
      }
      if (payload.overview) setOverview(payload.overview);
      onComplianceUpdated?.({ ownerPayouts: payload.ownerPayouts });
      setFeedback({ type: 'success', text: payload.message || 'Tax profile saved.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save tax profile.'
      });
    } finally {
      setSubmittingTax(false);
    }
  };

  const handleGenerateTaxDocument = async () => {
    setFeedback(null);
    setGeneratingDoc(true);
    try {
      const res = await apiFetch('/api/compliance/tax/documents/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: docTypeToGenerate,
          taxYear: new Date().getFullYear(),
          profileId: activeTaxProfile?.id
        })
      });
      const payload = await safeReadJson<{
        error?: string;
        message?: string;
        overview?: ComplianceOverviewResponse;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to generate tax document.');
      }
      if (payload.overview) setOverview(payload.overview);
      setFeedback({ type: 'success', text: payload.message || 'Tax document generated.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate tax document.'
      });
    } finally {
      setGeneratingDoc(false);
    }
  };

  const clearing = overview?.clearingLedger;
  const kycGate = overview?.kycGate;
  const latestKycSession = overview?.kycSessions[0] ?? null;

  return (
    <section
      id="compliance-ledger"
      aria-labelledby="compliance-ledger-heading"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#10100F]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-8">
        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#141413] dark:border-[#F5F3EE] pb-5">
          <div className="space-y-1.5">
            <p className="text-xs font-mono uppercase tracking-[0.14em] text-[#991B1B] dark:text-[#F87171]">
              Compliance, Tax &amp; Clearing Ledger · Live Production
            </p>
            <h2
              id="compliance-ledger-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]"
            >
              KYC Gate, Tax Automation &amp; Pending vs. Available Wallet Ledger
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] max-w-3xl">
              Enforces Persona / Veriff identity checks before funds leave, automates W-9 / W-8BEN / GRA tax IDs and 1099-NEC filings, and isolates pending clearing holds from withdrawable cash.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadComplianceOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Compliance</span>
            </button>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md"
          >
            {loadError}
          </div>
        )}

        {/* 4-Column Financial & Compliance KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
              Cleared Available Balance
            </p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#14532D] dark:text-[#4ADE80] tabular-nums">
              ${(clearing?.availableUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              Withdrawable now · {clearing?.clearedCount ?? 0} cleared entries
            </p>
          </div>

          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
              Pending Clearing Hold
            </p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#92400E] dark:text-[#FCD34D] tabular-nums">
              ${(clearing?.pendingUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              {clearing?.pendingCount ?? 0} pending · Policy {clearing?.policy.defaultClearingHours ?? 48}h hold
            </p>
          </div>

          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
              Automated KYC Payout Gate
            </p>
            <p
              className={`font-serif text-2xl sm:text-3xl font-bold ${
                kycGate?.allowed
                  ? 'text-[#14532D] dark:text-[#4ADE80]'
                  : 'text-[#991B1B] dark:text-[#F87171]'
              }`}
            >
              {kycGate?.allowed ? 'Verified' : 'Blocked'}
            </p>
            <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
              {(kycGate?.provider ?? 'persona').toUpperCase()} · Status: {kycGate?.status ?? 'verified'}
            </p>
          </div>

          <div>
            <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
              Tax Compliance ({activeTaxProfile?.formType ?? 'GRA TIN'})
            </p>
            <p className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
              {(activeTaxProfile?.withholdingRatePercent ?? 0).toFixed(1)}% WHT
            </p>
            <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums mt-0.5">
              YTD Withheld ${(overview?.taxYtdTotals.taxWithheldUsd ?? 0).toFixed(2)} · {(overview?.taxDocuments.length ?? 0)} docs
            </p>
          </div>
        </div>

        {/* Workspace Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Compliance and Clearing Ledger Modules"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
        >
          {[
            { id: 'ledger' as const, label: 'Pending vs. Available Ledger', icon: Wallet },
            { id: 'kyc' as const, label: 'Automated KYC (Persona / Veriff)', icon: UserCheck },
            { id: 'tax' as const, label: 'Tax Automation & 1099-NEC (Avalara)', icon: Scale }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeWorkspace === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveWorkspace(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                    : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE] font-medium'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <p
            role="status"
            className={`text-xs font-medium px-4 py-3 rounded-md border ${
              feedback.type === 'success'
                ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
            }`}
          >
            {feedback.text}
          </p>
        )}

        {/* TAB 1: SECURE WALLET & CLEARING LEDGER */}
        {activeWorkspace === 'ledger' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 4 Cols: Policy & Pending Earning Controls */}
              <div className="lg:col-span-4 space-y-5">
                <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                      <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                        Clearing Hold Policy
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      Server-Enforced
                    </span>
                  </div>

                  <form onSubmit={handleSaveClearingPolicy} className="space-y-3">
                    <div>
                      <label
                        htmlFor="policy-hold-hours"
                        className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                      >
                        Default Internal Clearing Period (Hours)
                      </label>
                      <select
                        id="policy-hold-hours"
                        value={policyHoldHours}
                        onChange={(e) => setPolicyHoldHours(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      >
                        <option value="0">0 Hours (Immediate Cleared Settlement)</option>
                        <option value="24">24 Hours (1-Day Settlement Hold)</option>
                        <option value="48">48 Hours (Standard 2-Day Clearing Hold)</option>
                        <option value="72">72 Hours (3-Day Card Chargeback Window)</option>
                        <option value="168">168 Hours (7-Day Extended Hold)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="policy-reserve-usd"
                        className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                      >
                        Minimum Cleared Reserve (USD)
                      </label>
                      <input
                        id="policy-reserve-usd"
                        type="number"
                        min="0"
                        step="0.01"
                        value={policyReserveUsd}
                        onChange={(e) => setPolicyReserveUsd(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={savingPolicy}
                      className="w-full px-3.5 py-2 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:opacity-90 disabled:opacity-50"
                    >
                      {savingPolicy ? 'Saving Policy…' : 'Save Clearing Rules'}
                    </button>
                  </form>

                  <div className="pt-3 border-t border-[#E5E2DC] dark:border-[#2C2A26] space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowPendingForm((v) => !v)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showPendingForm ? 'Close Deposit Form' : 'Log Pending Earning (With Hold)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={sweepingLedger}
                      onClick={() => void handleSweepMatured()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#14532D] dark:text-[#4ADE80] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md hover:opacity-90 disabled:opacity-50"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>{sweepingLedger ? 'Sweeping…' : 'Sweep Matured Pending Funds'}</span>
                    </button>
                  </div>
                </div>

                {showPendingForm && (
                  <form
                    onSubmit={handleLogPendingDeposit}
                    className="p-5 bg-white dark:bg-[#171715] border border-[#141413] dark:border-[#F5F3EE] rounded-lg space-y-3"
                  >
                    <h4 className="font-serif text-sm font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Record Incoming Revenue Into Clearing Hold
                    </h4>
                    <div>
                      <label
                        htmlFor="pending-source-label"
                        className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                      >
                        Revenue Source
                      </label>
                      <input
                        id="pending-source-label"
                        type="text"
                        required
                        value={pendingSourceLabel}
                        onChange={(e) => setPendingSourceLabel(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="pending-amount-usd"
                          className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          Amount (USD)
                        </label>
                        <input
                          id="pending-amount-usd"
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                          value={pendingAmountInput}
                          onChange={(e) => setPendingAmountInput(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="pending-hold-select"
                          className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          Hold Duration
                        </label>
                        <select
                          id="pending-hold-select"
                          value={pendingHoldHours}
                          onChange={(e) => setPendingHoldHours(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                        >
                          <option value="24">24 Hours</option>
                          <option value="48">48 Hours</option>
                          <option value="72">72 Hours</option>
                          <option value="168">7 Days</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="pending-note"
                        className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                      >
                        Ledger Memo (Optional)
                      </label>
                      <input
                        id="pending-note"
                        type="text"
                        value={pendingNote}
                        onChange={(e) => setPendingNote(e.target.value)}
                        placeholder="e.g. Stripe invoice clearing window"
                        className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submittingPending}
                      className="w-full px-3.5 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] rounded-md disabled:opacity-50"
                    >
                      {submittingPending ? 'Recording Hold…' : 'Record into Pending Clearing'}
                    </button>
                  </form>
                )}
              </div>

              {/* Right 8 Cols: Wallet Clearing Entries Table */}
              <div className="lg:col-span-8 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
                <div className="px-5 py-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Wallet Clearing &amp; Settlement Ledger
                    </h3>
                    <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                      Only entries marked <span className="font-mono font-semibold text-[#14532D] dark:text-[#4ADE80]">cleared</span> contribute to withdrawable cash. Pending holds remain locked until maturity.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums shrink-0">
                    {filteredLedgerEntries.length} entries
                  </span>
                </div>

                <div className="p-4 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder="Filter by entry ID, reference, source, or memo…"
                      aria-label="Search clearing ledger"
                      className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <select
                    value={ledgerStatusFilter}
                    onChange={(e) =>
                      setLedgerStatusFilter(
                        e.target.value as 'all' | 'pending_clearing' | 'cleared' | 'withdrawn'
                      )
                    }
                    aria-label="Filter ledger by clearing status"
                    className="px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending_clearing">Pending Clearing Hold</option>
                    <option value="cleared">Cleared Available</option>
                    <option value="withdrawn">Withdrawn</option>
                  </select>
                </div>

                {loading && !overview ? (
                  <div className="p-8 text-center text-xs font-mono text-[#57534E] dark:text-[#A8A29E]">
                    Loading clearing ledger…
                  </div>
                ) : filteredLedgerEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                    No clearing ledger entries match your current filter.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-[460px] overflow-y-auto">
                    {filteredLedgerEntries.map((entry) => {
                      const isPending =
                        entry.status === 'pending_clearing' || entry.status === 'held_compliance';
                      const isWithdrawn = entry.status === 'withdrawn';
                      return (
                        <div
                          key={entry.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                                {entry.sourceLabel}
                              </span>
                              <span aria-hidden="true" className="text-[#78716C]">·</span>
                              <span
                                className={`font-mono text-[11px] font-semibold ${
                                  isPending
                                    ? 'text-[#92400E] dark:text-[#FCD34D]'
                                    : isWithdrawn
                                      ? 'text-[#57534E] dark:text-[#A8A29E]'
                                      : 'text-[#14532D] dark:text-[#4ADE80]'
                                }`}
                              >
                                {isPending
                                  ? `Pending Hold (${entry.clearingPeriodHours}h)`
                                  : isWithdrawn
                                    ? 'Withdrawn'
                                    : 'Cleared Available'}
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] break-all">
                              {entry.id} · Ref {entry.referenceId} ·{' '}
                              {isPending
                                ? `Releases ${formatUtcTimestamp(entry.clearsAt)}`
                                : `Settled ${formatUtcTimestamp(entry.clearedAt || entry.createdAt)}`}
                            </p>
                            <p className="text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                              {entry.note}
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right font-mono tabular-nums">
                              <p
                                className={`text-sm font-bold ${
                                  isPending
                                    ? 'text-[#92400E] dark:text-[#FCD34D]'
                                    : isWithdrawn
                                      ? 'text-[#991B1B] dark:text-[#F87171]'
                                      : 'text-[#14532D] dark:text-[#4ADE80]'
                                }`}
                              >
                                {isWithdrawn ? '-' : '+'}${entry.netUsd.toFixed(2)}
                              </p>
                              {entry.taxWithheldUsd > 0 && (
                                <p className="text-[10px] text-[#57534E] dark:text-[#A8A29E]">
                                  Tax withheld: ${entry.taxWithheldUsd.toFixed(2)}
                                </p>
                              )}
                            </div>

                            {isPending && (
                              <button
                                type="button"
                                disabled={releasingId === entry.id}
                                onClick={() => void handleReleaseEntry(entry.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-sm disabled:opacity-50 whitespace-nowrap"
                              >
                                <Unlock className="w-3 h-3" />
                                <span>{releasingId === entry.id ? 'Clearing…' : 'Release Now'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: AUTOMATED KYC VERIFICATION (PERSONA / VERIFF GATE) */}
        {activeWorkspace === 'kyc' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 5 Cols: Payout Gate & Run Verification Form */}
            <div className="lg:col-span-5 space-y-5">
              <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                  <div className="flex items-center gap-2">
                    {kycGate?.allowed ? (
                      <ShieldCheck className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                    )}
                    <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Payout KYC Enforcement Gate
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                    {overview?.providers.persona.configured
                      ? 'Persona API Live'
                      : overview?.providers.veriff.configured
                        ? 'Veriff API Live'
                        : 'Built-in Compliance Engine'}
                  </span>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[#292524] dark:text-[#D6D3CD] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(overview?.kycPolicy.requireVerifiedKycBeforePayout)}
                    disabled={updatingKycGate}
                    onChange={(e) =>
                      void handleUpdateKycGatePolicy({
                        requireVerifiedKycBeforePayout: e.target.checked
                      })
                    }
                    className="mt-0.5 rounded border-[#D6D1C7] text-[#14532D]"
                  />
                  <span>
                    <strong className="text-[#141413] dark:text-[#F5F3EE]">
                      Block all withdrawals unless KYC status is verified
                    </strong>
                    <span className="block text-[11px] text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                      Enforced on the server before moving any funds from Creator Wallet.
                    </span>
                  </span>
                </label>

                <div className="pt-2 border-t border-[#E5E2DC] dark:border-[#2C2A26] space-y-2">
                  <p className="text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E]">
                    Active Owner Verification State
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { status: 'verified', label: 'Verified (Unlock Payouts)' },
                      { status: 'pending_review', label: 'Pending Review (Lock Payouts)' },
                      { status: 'requires_resubmission', label: 'Require Resubmission (Lock)' }
                    ].map((opt) => {
                      const active = overview?.kycPolicy.activeOwnerKycStatus === opt.status;
                      return (
                        <button
                          key={opt.status}
                          type="button"
                          disabled={updatingKycGate}
                          onClick={() =>
                            void handleUpdateKycGatePolicy({ activeOwnerKycStatus: opt.status })
                          }
                          className={`px-2.5 py-1.5 text-[11px] font-medium rounded-sm border transition-colors ${
                            active
                              ? opt.status === 'verified'
                                ? 'bg-[#14532D] text-white border-[#14532D]'
                                : 'bg-[#991B1B] text-white border-[#991B1B]'
                              : 'bg-[#FBF9F5] dark:bg-[#10100F] text-[#292524] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleSubmitKycSession}
                className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-3"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                  <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Run Automated Identity Check
                  </h3>
                  <div className="inline-flex border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm overflow-hidden text-[11px] font-mono">
                    {(['persona', 'veriff'] as const).map((prov) => (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => setKycProvider(prov)}
                        className={`px-2.5 py-1 uppercase ${
                          kycProvider === prov
                            ? 'bg-[#141413] text-white dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                            : 'bg-white dark:bg-[#171715] text-[#57534E] dark:text-[#A8A29E]'
                        }`}
                      >
                        {prov}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="kyc-full-name"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Full Legal Name
                    </label>
                    <input
                      id="kyc-full-name"
                      type="text"
                      required
                      value={kycFullName}
                      onChange={(e) => setKycFullName(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="kyc-email"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Verified Email
                    </label>
                    <input
                      id="kyc-email"
                      type="email"
                      required
                      value={kycEmail}
                      onChange={(e) => setKycEmail(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="kyc-country"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Country Code
                    </label>
                    <input
                      id="kyc-country"
                      type="text"
                      maxLength={3}
                      value={kycCountryCode}
                      onChange={(e) => setKycCountryCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="kyc-dob"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Date of Birth
                    </label>
                    <input
                      id="kyc-dob"
                      type="date"
                      value={kycDob}
                      onChange={(e) => setKycDob(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label
                      htmlFor="kyc-phone"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Phone Number
                    </label>
                    <input
                      id="kyc-phone"
                      type="tel"
                      value={kycPhone}
                      onChange={(e) => setKycPhone(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="kyc-doc-type"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Government ID Document
                    </label>
                    <select
                      id="kyc-doc-type"
                      value={kycDocType}
                      onChange={(e) =>
                        setKycDocType(
                          e.target.value as
                            | 'ghana_card'
                            | 'passport'
                            | 'drivers_license'
                            | 'national_id'
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    >
                      <option value="ghana_card">GhanaCard (NIA)</option>
                      <option value="passport">International Passport</option>
                      <option value="drivers_license">Driver&apos;s License</option>
                      <option value="national_id">National ID</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="kyc-doc-number"
                      className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                    >
                      Document Number
                    </label>
                    <input
                      id="kyc-doc-number"
                      type="text"
                      required
                      value={kycDocNumber}
                      onChange={(e) => setKycDocNumber(e.target.value)}
                      placeholder="GHA-712345678-9"
                      className="w-full px-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#292524] dark:text-[#D6D3CD] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={kycLivenessConfirmed}
                    onChange={(e) => setKycLivenessConfirmed(e.target.checked)}
                    className="rounded border-[#D6D1C7] text-[#14532D]"
                  />
                  <span>Biometric selfie &amp; liveness capture confirmed</span>
                </label>

                <button
                  type="submit"
                  disabled={submittingKyc}
                  className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md disabled:opacity-50"
                >
                  {submittingKyc
                    ? `Running ${kycProvider === 'persona' ? 'Persona' : 'Veriff'} Check…`
                    : `Verify Identity via ${kycProvider === 'persona' ? 'Persona' : 'Veriff'}`}
                </button>
              </form>
            </div>

            {/* Right 7 Cols: Active Checks & KYC Session History */}
            <div className="lg:col-span-7 space-y-5">
              {latestKycSession && (
                <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <div>
                      <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                        Latest Verification Assessment · {latestKycSession.fullName}
                      </h3>
                      <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        {latestKycSession.id} · {latestKycSession.provider.toUpperCase()} ({latestKycSession.externalInquiryOrSessionId}) · Risk Score {latestKycSession.riskScore}/100
                      </p>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        latestKycSession.status === 'verified'
                          ? 'text-[#14532D] dark:text-[#4ADE80]'
                          : 'text-[#991B1B] dark:text-[#F87171]'
                      }`}
                    >
                      {latestKycSession.status.toUpperCase()}
                    </span>
                  </div>

                  <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                    {latestKycSession.checks.map((chk) => (
                      <div key={chk.code} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <div className="flex items-start gap-2">
                          {chk.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                          ) : (
                            <Lock className="w-4 h-4 text-[#991B1B] dark:text-[#F87171] shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                              {chk.label}
                            </p>
                            <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                              {chk.detail}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold shrink-0 ${
                            chk.passed
                              ? 'text-[#14532D] dark:text-[#4ADE80]'
                              : 'text-[#991B1B] dark:text-[#F87171]'
                          }`}
                        >
                          {chk.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between">
                  <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                    KYC Verification Audit History
                  </h3>
                  <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    {overview?.kycSessions.length ?? 0} sessions
                  </span>
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-72 overflow-y-auto">
                  {(overview?.kycSessions ?? []).map((ses) => (
                    <div key={ses.id} className="px-5 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {ses.fullName} · {ses.documentNumberMasked} ({ses.countryCode})
                        </p>
                        <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                          {ses.id} · {ses.provider.toUpperCase()} · {formatUtcTimestamp(ses.updatedAt)}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          ses.status === 'verified'
                            ? 'text-[#14532D] dark:text-[#4ADE80]'
                            : 'text-[#991B1B] dark:text-[#F87171]'
                        }`}
                      >
                        {ses.status} · Limit ${ses.dailyWithdrawalLimitUsd.toLocaleString()}/day
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TAX COMPLIANCE AUTOMATION (AVALARA & 1099-NEC / W-9 / W-8BEN / GRA) */}
        {activeWorkspace === 'tax' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 6 Cols: Tax ID & Form Collection */}
            <form
              onSubmit={handleSaveTaxProfile}
              className="lg:col-span-6 p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#991B1B] dark:text-[#F87171]" />
                  <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Tax ID &amp; Compliance Form (Avalara Engine)
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                  {overview?.providers.avalara.configured ? 'Avalara Live API' : 'Avalara Ruleset'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tax-form-type"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Tax Certificate / Form Type
                  </label>
                  <select
                    id="tax-form-type"
                    value={taxFormType}
                    onChange={(e) => {
                      const next = e.target.value as
                        | 'W-9'
                        | 'W-8BEN'
                        | 'W-8BEN-E'
                        | 'GHANA_GRA_TIN';
                      setTaxFormType(next);
                      if (next === 'W-9') {
                        setTaxCountry('United States');
                        setTaxEntityType('llc');
                      } else if (next === 'GHANA_GRA_TIN') {
                        setTaxCountry('Ghana');
                        setTaxEntityType('non_us_entity');
                      }
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="GHANA_GRA_TIN">Ghana GRA TIN / GhanaCard Tax Profile</option>
                    <option value="W-9">IRS Form W-9 (US Creator / Business)</option>
                    <option value="W-8BEN">IRS Form W-8BEN (Non-US Individual)</option>
                    <option value="W-8BEN-E">IRS Form W-8BEN-E (Non-US Entity)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="tax-entity-type"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Tax Classification
                  </label>
                  <select
                    id="tax-entity-type"
                    value={taxEntityType}
                    onChange={(e) => setTaxEntityType(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="non_us_entity">Non-US Media Entity / Publisher</option>
                    <option value="non_us_individual">Non-US Individual Creator</option>
                    <option value="individual_sole_prop">Individual / Sole Proprietor</option>
                    <option value="llc">Limited Liability Company (LLC)</option>
                    <option value="corporation">Corporation (C-Corp / S-Corp)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tax-legal-name"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Legal Taxpayer Name
                  </label>
                  <input
                    id="tax-legal-name"
                    type="text"
                    required
                    value={taxLegalName}
                    onChange={(e) => setTaxLegalName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tax-id-input"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    {taxFormType === 'W-9'
                      ? '9-Digit SSN or EIN'
                      : taxFormType === 'GHANA_GRA_TIN'
                        ? 'Ghana GRA TIN or GhanaCard'
                        : 'Foreign Tax ID (TIN)'}
                  </label>
                  <input
                    id="tax-id-input"
                    type="text"
                    required
                    value={taxIdNumber}
                    onChange={(e) => setTaxIdNumber(e.target.value)}
                    placeholder={
                      taxFormType === 'W-9'
                        ? '12-3456789'
                        : taxFormType === 'GHANA_GRA_TIN'
                          ? 'C0044198842'
                          : 'TIN-884209'
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tax-country"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Tax Residency Country
                  </label>
                  <input
                    id="tax-country"
                    type="text"
                    required
                    value={taxCountry}
                    onChange={(e) => setTaxCountry(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tax-signed-by"
                    className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                  >
                    Electronic Signature (Full Name)
                  </label>
                  <input
                    id="tax-signed-by"
                    type="text"
                    required
                    value={taxSignedBy}
                    onChange={(e) => setTaxSignedBy(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="tax-address"
                  className="block text-[11px] font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Registered Tax Address
                </label>
                <input
                  id="tax-address"
                  type="text"
                  required
                  value={taxAddress}
                  onChange={(e) => setTaxAddress(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2 text-[#292524] dark:text-[#D6D3CD] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxApplyWithholding}
                    onChange={(e) => setTaxApplyWithholding(e.target.checked)}
                    className="rounded border-[#D6D1C7] text-[#991B1B]"
                  />
                  <span>Withhold statutory WHT automatically on each withdrawal</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[#292524] dark:text-[#D6D3CD] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxVatRegistered}
                    onChange={(e) => setTaxVatRegistered(e.target.checked)}
                    className="rounded border-[#D6D1C7] text-[#141413]"
                  />
                  <span>VAT / GST Registered</span>
                </label>
              </div>

              {activeTaxProfile && (
                <p className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] px-3 py-2 rounded-sm">
                  Active on file: {activeTaxProfile.formType} · {activeTaxProfile.taxIdMasked} · Withholding {activeTaxProfile.withholdingRatePercent}% · Status: {activeTaxProfile.status.toUpperCase()}
                </p>
              )}

              <button
                type="submit"
                disabled={submittingTax}
                className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:opacity-90 disabled:opacity-50"
              >
                {submittingTax ? 'Validating & Saving Tax Form…' : 'Save & Certify Tax Profile'}
              </button>
            </form>

            {/* Right 6 Cols: Tax Document Generator & Archive */}
            <div className="lg:col-span-6 space-y-5">
              <div className="p-5 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                    <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Generate Official Tax Documents
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    Tax Year {overview?.taxYtdTotals.taxYear ?? new Date().getFullYear()}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs font-mono tabular-nums bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] p-3 rounded-sm">
                  <div>
                    <p className="text-[10px] text-[#57534E] dark:text-[#A8A29E] uppercase">Gross YTD</p>
                    <p className="font-bold text-[#141413] dark:text-[#F5F3EE]">
                      ${(overview?.taxYtdTotals.grossPaidOutUsd ?? 0).toFixed(2)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#57534E] dark:text-[#A8A29E] uppercase">Withheld YTD</p>
                    <p className="font-bold text-[#991B1B] dark:text-[#F87171]">
                      ${(overview?.taxYtdTotals.taxWithheldUsd ?? 0).toFixed(2)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#57534E] dark:text-[#A8A29E] uppercase">1099 Threshold</p>
                    <p className="font-bold text-[#14532D] dark:text-[#4ADE80]">
                      ${(overview?.taxYtdTotals.filingThresholdUsd ?? 600).toFixed(0)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <select
                    aria-label="Select tax document type to generate"
                    value={docTypeToGenerate}
                    onChange={(e) =>
                      setDocTypeToGenerate(
                        e.target.value as
                          | '1099-NEC'
                          | 'W-9-CERT'
                          | 'W-8BEN-CERT'
                          | 'GRA-WHT-CERT'
                          | 'ANNUAL-TAX-STATEMENT'
                      )
                    }
                    className="flex-1 px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                  >
                    <option value="1099-NEC">IRS Form 1099-NEC (Nonemployee Compensation)</option>
                    <option value="W-9-CERT">IRS Form W-9 Certificate Summary</option>
                    <option value="W-8BEN-CERT">IRS Form W-8BEN / W-8BEN-E Foreign Status</option>
                    <option value="GRA-WHT-CERT">Ghana GRA Withholding Tax Schedule</option>
                    <option value="ANNUAL-TAX-STATEMENT">Annual Creator Tax Compliance Statement</option>
                  </select>
                  <button
                    type="button"
                    disabled={generatingDoc}
                    onClick={() => void handleGenerateTaxDocument()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] rounded-md disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingDoc ? 'Generating…' : 'Generate Document'}
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between">
                  <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Issued Tax Documents Archive
                  </h3>
                  <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    {overview?.taxDocuments.length ?? 0} issued
                  </span>
                </div>

                {!overview || overview.taxDocuments.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#57534E] dark:text-[#A8A29E]">
                    No tax documents issued yet. Select a form type above and click Generate Document.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-80 overflow-y-auto">
                    {overview.taxDocuments.map((docItem) => (
                      <div
                        key={docItem.id}
                        className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                            {docItem.documentType} · Tax Year {docItem.taxYear}
                          </p>
                          <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                            {docItem.id} · {docItem.avalaraTransactionCode} · Gross ${docItem.grossCompensationUsd.toFixed(2)} · Tax ${docItem.taxWithheldUsd.toFixed(2)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={`/api/compliance/tax/documents/${encodeURIComponent(docItem.id)}/download?format=html`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413]"
                          >
                            <FileText className="w-3 h-3" />
                            <span>Print Form</span>
                          </a>
                          <a
                            href={`/api/compliance/tax/documents/${encodeURIComponent(docItem.id)}/download?format=json`}
                            download={`${docItem.id}.json`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#57534E] dark:text-[#A8A29E] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm hover:border-[#141413]"
                          >
                            <Download className="w-3 h-3" />
                            <span>JSON</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
