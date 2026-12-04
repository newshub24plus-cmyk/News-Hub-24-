export const WITHDRAWAL_ID_REGEX = /^WD-\d{8}-[A-Z0-9]{4,8}$/;
export const PAYSTACK_TRANSFER_REF_REGEX = /^[a-z0-9_-]{16,50}$/;

export interface WithdrawalPatternMetadata {
  format: string;
  prefix: string;
  regex: string;
  paystackReferenceFormat: string;
  paystackReferenceRegex: string;
  example: string;
  paystackReferenceExample: string;
  description: string;
}

export const DEFAULT_WITHDRAWAL_PATTERN_META: WithdrawalPatternMetadata = {
  format: 'WD-YYYYMMDD-XXXX',
  prefix: 'WD',
  regex: '^WD-\\d{8}-[A-Z0-9]{4,8}$',
  paystackReferenceFormat: 'wd-yyyymmdd-xxxx-rrrr',
  paystackReferenceRegex: '^[a-z0-9_-]{16,50}$',
  example: 'WD-20261204-XQRT',
  paystackReferenceExample: 'wd-20261204-xqrt-a9f2',
  description:
    'Prefix-Based Transaction ID (WD = Withdrawal, YYYYMMDD = Date, XXXX = 4-char random code).'
};

export function isPrefixWithdrawalId(id: string | undefined | null): boolean {
  if (!id) return false;
  return WITHDRAWAL_ID_REGEX.test(id.trim().toUpperCase());
}

export function parseWithdrawalIdParts(id: string | undefined | null): {
  isCanonical: boolean;
  prefix: string | null;
  dateSegment: string | null;
  formattedDate: string | null;
  codeSegment: string | null;
} {
  const clean = (id || '').trim().toUpperCase();
  const match = /^WD-(\d{8})-([A-Z0-9]{4,8})$/.exec(clean);
  if (!match) {
    return {
      isCanonical: false,
      prefix: null,
      dateSegment: null,
      formattedDate: null,
      codeSegment: null
    };
  }
  const d = match[1];
  return {
    isCanonical: true,
    prefix: 'WD',
    dateSegment: d,
    formattedDate: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
    codeSegment: match[2]
  };
}

export function matchesWithdrawalSearch<
  T extends {
    id?: string;
    settlementReference?: string;
    referenceId?: string;
    destinationLabel?: string;
    maskedAccount?: string;
    accountMasked?: string;
    railLabel?: string;
    rail?: string;
    status?: string;
    currency?: string;
    note?: string;
    reversalId?: string;
    createdAt?: string;
    timestamp?: string;
  }
>(item: T, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const compactDateQuery = q.replace(/-/g, '');
  const haystack = [
    item.id,
    item.settlementReference,
    item.referenceId,
    item.destinationLabel,
    item.maskedAccount,
    item.accountMasked,
    item.railLabel,
    item.rail,
    item.status,
    item.currency,
    item.note,
    item.reversalId,
    item.createdAt,
    item.timestamp
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join(' ')
    .toLowerCase();

  if (haystack.includes(q)) return true;
  if (/^\d{8}$/.test(compactDateQuery) && haystack.replace(/-/g, '').includes(compactDateQuery)) {
    return true;
  }
  return false;
}
