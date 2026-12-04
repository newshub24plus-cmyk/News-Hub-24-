import crypto from 'node:crypto';

export const WITHDRAWAL_ID_PREFIX = 'WD';
export const WITHDRAWAL_ID_REGEX = /^WD-\d{8}-[A-Z0-9]{4,8}$/;
export const WITHDRAWAL_REVERSAL_ID_REGEX = /^WD-REV-\d{8}-[A-Z0-9]{4,8}$/;
export const PAYSTACK_TRANSFER_REF_REGEX = /^[a-z0-9_-]{16,50}$/;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface WithdrawalPatternSpec {
  format: string;
  prefix: string;
  regex: string;
  paystackReferenceFormat: string;
  paystackReferenceRegex: string;
  example: string;
  paystackReferenceExample: string;
  description: string;
}

export const WITHDRAWAL_PATTERN_SPEC: WithdrawalPatternSpec = {
  format: 'WD-YYYYMMDD-XXXX',
  prefix: 'WD',
  regex: '^WD-\\d{8}-[A-Z0-9]{4,8}$',
  paystackReferenceFormat: 'wd-yyyymmdd-xxxx-rrrr',
  paystackReferenceRegex: '^[a-z0-9_-]{16,50}$',
  example: 'WD-20261204-XQRT',
  paystackReferenceExample: 'wd-20261204-xqrt-a9f2',
  description:
    'Prefix-Based Transaction ID (WD = Withdrawal, YYYYMMDD = Date, XXXX = 4-char random code). Lowercased with unique nonce when transmitted to Paystack Transfer API.'
};

function formatUtcYyyyMmDd(date = new Date()): string {
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function randomCodeChars(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateWithdrawalTransactionId(
  existingIds?: Iterable<string>,
  date = new Date()
): string {
  const existingSet = new Set<string>();
  if (existingIds) {
    for (const item of existingIds) {
      if (typeof item === 'string') existingSet.add(item.trim().toUpperCase());
    }
  }
  const yyyymmdd = formatUtcYyyyMmDd(date);
  for (let attempt = 0; attempt < 32; attempt++) {
    const codeLen = attempt < 24 ? 4 : 6;
    const candidate = `${WITHDRAWAL_ID_PREFIX}-${yyyymmdd}-${randomCodeChars(codeLen)}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `${WITHDRAWAL_ID_PREFIX}-${yyyymmdd}-${randomCodeChars(8)}`;
}

export function generateWithdrawalReversalId(date = new Date()): string {
  const yyyymmdd = formatUtcYyyyMmDd(date);
  return `WD-REV-${yyyymmdd}-${randomCodeChars(4)}`;
}

export function isValidWithdrawalTransactionId(value: string): boolean {
  return WITHDRAWAL_ID_REGEX.test(value.trim().toUpperCase());
}

export function parseWithdrawalTransactionId(value: string): {
  valid: boolean;
  normalizedId: string;
  prefix: string | null;
  dateSegment: string | null;
  formattedDate: string | null;
  randomCode: string | null;
} {
  const normalized = value.trim().toUpperCase();
  const match = /^WD-(\d{8})-([A-Z0-9]{4,8})$/.exec(normalized);
  if (!match) {
    return {
      valid: false,
      normalizedId: normalized,
      prefix: null,
      dateSegment: null,
      formattedDate: null,
      randomCode: null
    };
  }
  const dateSegment = match[1];
  const formattedDate = `${dateSegment.slice(0, 4)}-${dateSegment.slice(4, 6)}-${dateSegment.slice(6, 8)}`;
  return {
    valid: true,
    normalizedId: normalized,
    prefix: 'WD',
    dateSegment,
    formattedDate,
    randomCode: match[2]
  };
}

/**
 * Paystack POST /transfer requires `reference`: 16-50 characters, ONLY [a-z0-9_-].
 * Derives a strictly compliant lowercase reference directly anchored to the canonical WD-YYYYMMDD-XXXX ID.
 */
export function toPaystackTransferReference(withdrawalId?: string): string {
  const nonce = crypto.randomBytes(2).toString('hex'); // 4 lowercase hex chars
  const baseSource =
    typeof withdrawalId === 'string' && withdrawalId.trim().length > 0
      ? withdrawalId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
      : `wd-${formatUtcYyyyMmDd()}-${randomCodeChars(4).toLowerCase()}`;

  let candidate = `${baseSource}-${nonce}`.replace(/-+/g, '-').slice(0, 50);
  if (candidate.length < 16) {
    candidate = `${candidate}-${crypto.randomBytes(4).toString('hex')}`.slice(0, 50);
  }
  return candidate;
}

export function isValidPaystackTransferReference(ref: string): boolean {
  return PAYSTACK_TRANSFER_REF_REGEX.test(ref.trim());
}

export function formatUnifiedSettlementReference(rail: string, withdrawalId: string): string {
  const suffixMap: Record<string, string> = {
    solana: 'SOL',
    paypal: 'PP',
    paystack_merchant: 'PSK',
    ghana_momo: 'MOMO',
    ghanapay_transfer: 'GHP',
    flutterwave_payout: 'FLW',
    bank_wire: 'ACH',
    mobile_money: 'MM',
    debit_card: 'CARD',
    wise: 'WISE'
  };
  const suffix = suffixMap[rail] ?? 'TXN';
  return `${withdrawalId}-${suffix}`;
}

export function extractPaystackCheckableReference(refOrId: string): boolean {
  const trimmed = refOrId.trim();
  return (
    trimmed.startsWith('NH24-GHPTR') ||
    trimmed.toLowerCase().startsWith('wd-') ||
    PAYSTACK_TRANSFER_REF_REGEX.test(trimmed)
  );
}
