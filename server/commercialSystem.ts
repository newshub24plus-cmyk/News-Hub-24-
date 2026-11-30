import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from './realMonetization.ts';

export type CommercialTargetBracket = 'all' | 'beneath_1m' | 'above_1m_to_2m';

export type CommercialPackageId =
  | 'reel_preroll_6s'
  | 'reel_midroll_sponsor'
  | 'frontpage_commercial_slot'
  | 'email_dispatch_sponsor'
  | 'full_network_bundle';

export interface CommercialPackageConfig {
  id: CommercialPackageId;
  name: string;
  priceUsd: number;
  targetBracket: CommercialTargetBracket;
  placementLabel: string;
  guaranteedImpressions: number;
  cpmUsd: number;
  cpcUsd: number;
  cpcvUsd: number;
  summary: string;
  deliverables: string[];
}

export const COMMERCIAL_PACKAGES: CommercialPackageConfig[] = [
  {
    id: 'reel_preroll_6s',
    name: 'Reel Pre-Roll 6s Commercial',
    priceUsd: 25,
    targetBracket: 'beneath_1m',
    placementLabel: '6s Pre-Roll across Story Reels (<1m & 1m–2m)',
    guaranteedImpressions: 1800,
    cpmUsd: 14.0,
    cpcUsd: 0.25,
    cpcvUsd: 0.04,
    summary: 'Non-skippable 6-second clean-frame commercial card before rapid (<60s) story reels.',
    deliverables: [
      '6s pre-roll card inside every <1m story reel',
      'Clickable verified https:// CTA button',
      'Live per-impression & per-click escrow metering'
    ]
  },
  {
    id: 'reel_midroll_sponsor',
    name: '1m–2m Story Reel Mid-Roll Sponsor',
    priceUsd: 60,
    targetBracket: 'above_1m_to_2m',
    placementLabel: 'Pre-Roll + 8s Mid-Roll inside 1m–2m Deep Reels',
    guaranteedImpressions: 3200,
    cpmUsd: 18.5,
    cpcUsd: 0.35,
    cpcvUsd: 0.06,
    summary: 'High-retention pre-roll plus mid-roll broadcast sponsor break inside 60s–120s story reels.',
    deliverables: [
      'Pre-roll + mid-roll break across all 1m–2m story reels',
      'Brand voice/headline callout in player overlay',
      '70% creator share / 30% platform unit split'
    ]
  },
  {
    id: 'email_dispatch_sponsor',
    name: 'Follower Email Dispatch Commercial',
    priceUsd: 45,
    targetBracket: 'all',
    placementLabel: 'Follower Story Alert Emails + Reel Footer CTA',
    guaranteedImpressions: 2400,
    cpmUsd: 16.5,
    cpcUsd: 0.3,
    cpcvUsd: 0.05,
    summary: 'Direct sponsorship strip inside outbound follower story email dispatches and reel footers.',
    deliverables: [
      'Featured commercial line inside new story alert emails',
      'Synced story reel CTA attribution',
      'Zero pop-up, broadsheet-labelled disclosure'
    ]
  },
  {
    id: 'frontpage_commercial_slot',
    name: 'Front Page & Reel Commercial Slot',
    priceUsd: 120,
    targetBracket: 'all',
    placementLabel: 'Front Page Commercial Feature + All Story Reels (<=2m)',
    guaranteedImpressions: 6500,
    cpmUsd: 18.5,
    cpcUsd: 0.4,
    cpcvUsd: 0.06,
    summary: 'Full broadsheet storefront placement paired with rotating pre-roll/mid-roll reel delivery.',
    deliverables: [
      'Public broadsheet partner slot visible on front page',
      'Active rotation across both <1m and 1m–2m story reels',
      'Direct verified gateway receipt (Stripe, Paystack, Flutterwave, PayPal, Solana)'
    ]
  },
  {
    id: 'full_network_bundle',
    name: 'Full Network Broadsheet + Reel + Mother App Bundle',
    priceUsd: 220,
    targetBracket: 'all',
    placementLabel: 'Web + Android APK + All Reels (<=2m) + Email Alerts + Mother App',
    guaranteedImpressions: 14000,
    cpmUsd: 15.7,
    cpcUsd: 0.45,
    cpcvUsd: 0.07,
    summary: 'Flagship global commercial syndication across News Hub 24+ web, Android APK, Base44 Mother App, and all reels.',
    deliverables: [
      'Priority commercial playback across every story reel (<=2m)',
      'Cross-platform Base44 Mother App & RSS sponsorship tag',
      'Full transparent escrow delivery & settlement ledger'
    ]
  }
];

export interface CommercialOrderRecord {
  id: string;
  advertiserName: string;
  advertiserEmail: string;
  headline: string;
  adCopy: string;
  ctaLabel: string;
  targetUrl: string;
  targetBracket: CommercialTargetBracket;
  targetCategory: string;
  packageId: CommercialPackageId;
  packageName: string;
  grossAmountUsd: number;
  processorFeeUsd: number;
  netAmountUsd: number;
  creatorAllocationUsd: number;
  upfrontCreatorUsd: number;
  escrowTotalUsd: number;
  escrowRemainingUsd: number;
  escrowReleasedUsd: number;
  platformMarginUsd: number;
  paymentMethodId: string;
  gatewayProvider: 'stripe' | 'paystack' | 'flutterwave' | 'paypal' | 'solana' | 'ghana_momo';
  paymentReference: string;
  status: 'Awaiting_Payment' | 'Active' | 'Completed' | 'Cancelled';
  verifiedRealFunds: boolean;
  impressions: number;
  preRollCompletions: number;
  midRollCompletions: number;
  clicks: number;
  createdAt: string;
  activatedAt?: string;
}

export interface CommercialDeliveryEvent {
  id: string;
  campaignId: string;
  advertiserName: string;
  reelId: string;
  eventKind: 'impression' | 'preroll_complete' | 'midroll_complete' | 'commercial_click';
  releasedCreatorUsd: number;
  isEscrowFunded: boolean;
  createdAt: string;
}

export interface CommercialSystemState {
  schemaVersion: string;
  orders: CommercialOrderRecord[];
  deliveryEvents: CommercialDeliveryEvent[];
  updatedAt: string;
}

const commercialSystemPath = path.join(process.cwd(), 'server', 'commercial-system.json');

export function loadCommercialSystemState(): CommercialSystemState {
  const defaults: CommercialSystemState = {
    schemaVersion: '1.0.0',
    orders: [],
    deliveryEvents: [],
    updatedAt: new Date().toISOString()
  };

  try {
    if (fs.existsSync(commercialSystemPath)) {
      const parsed = JSON.parse(fs.readFileSync(commercialSystemPath, 'utf8')) as Partial<CommercialSystemState>;
      if (parsed && Array.isArray(parsed.orders)) {
        return {
          schemaVersion: parsed.schemaVersion || '1.0.0',
          orders: parsed.orders,
          deliveryEvents: Array.isArray(parsed.deliveryEvents) ? parsed.deliveryEvents : [],
          updatedAt: parsed.updatedAt || new Date().toISOString()
        };
      }
    }
  } catch {
    // Fallback cleanly
  }

  writeJsonAtomic(commercialSystemPath, defaults);
  return defaults;
}

export function saveCommercialSystemState(state: CommercialSystemState): void {
  state.updatedAt = new Date().toISOString();
  writeJsonAtomic(commercialSystemPath, state);
}

export function validateSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function pickActiveCommercialForReel(
  state: CommercialSystemState,
  reelDurationSec: number,
  reelCategory?: string
): CommercialOrderRecord | null {
  const bracket: CommercialTargetBracket = reelDurationSec < 60 ? 'beneath_1m' : 'above_1m_to_2m';
  const activeOrders = state.orders.filter(
    (o) =>
      o.status === 'Active' &&
      o.verifiedRealFunds &&
      (o.targetBracket === 'all' || o.targetBracket === bracket)
  );
  if (activeOrders.length === 0) return null;

  // Prefer campaigns with remaining escrow & category match
  const scored = [...activeOrders].sort((a, b) => {
    const aHasEscrow = a.escrowRemainingUsd > 0 ? 1 : 0;
    const bHasEscrow = b.escrowRemainingUsd > 0 ? 1 : 0;
    if (aHasEscrow !== bHasEscrow) return bHasEscrow - aHasEscrow;
    const aCat = reelCategory && a.targetCategory.toLowerCase() === reelCategory.toLowerCase() ? 1 : 0;
    const bCat = reelCategory && b.targetCategory.toLowerCase() === reelCategory.toLowerCase() ? 1 : 0;
    if (aCat !== bCat) return bCat - aCat;
    return b.escrowRemainingUsd - a.escrowRemainingUsd;
  });

  return scored[0] ?? null;
}

export function meterCommercialReelDelivery(
  state: CommercialSystemState,
  params: {
    campaignId?: string;
    reelId: string;
    reelDurationSec: number;
    reelCategory?: string;
    eventKind: CommercialDeliveryEvent['eventKind'];
  }
): {
  campaign: CommercialOrderRecord | null;
  releasedCreatorUsd: number;
  isEscrowFunded: boolean;
  deliveryEvent: CommercialDeliveryEvent | null;
} {
  const targetCampaign =
    (params.campaignId
      ? state.orders.find((o) => o.id === params.campaignId && o.status === 'Active' && o.verifiedRealFunds)
      : undefined) ?? pickActiveCommercialForReel(state, params.reelDurationSec, params.reelCategory);

  if (!targetCampaign) {
    return {
      campaign: null,
      releasedCreatorUsd: 0,
      isEscrowFunded: false,
      deliveryEvent: null
    };
  }

  const pkg =
    COMMERCIAL_PACKAGES.find((p) => p.id === targetCampaign.packageId) ?? COMMERCIAL_PACKAGES[0];

  if (params.eventKind === 'impression') targetCampaign.impressions += 1;
  if (params.eventKind === 'preroll_complete') targetCampaign.preRollCompletions += 1;
  if (params.eventKind === 'midroll_complete') targetCampaign.midRollCompletions += 1;
  if (params.eventKind === 'commercial_click') targetCampaign.clicks += 1;

  const baseRateUsd =
    params.eventKind === 'commercial_click'
      ? Number((pkg.cpcUsd * 0.7).toFixed(2))
      : params.eventKind === 'midroll_complete'
        ? Number((pkg.cpcvUsd * 0.7).toFixed(2))
        : params.eventKind === 'preroll_complete'
          ? Number((Math.max(0.02, pkg.cpcvUsd * 0.5)).toFixed(2))
          : 0.01;

  const remainingCents = Math.max(0, Math.round(targetCampaign.escrowRemainingUsd * 100));
  const desiredCents = Math.max(0, Math.round(baseRateUsd * 100));
  const releaseCents = Math.min(remainingCents, desiredCents);
  const releasedCreatorUsd = Number((releaseCents / 100).toFixed(2));

  if (releaseCents > 0) {
    targetCampaign.escrowRemainingUsd = Number(((remainingCents - releaseCents) / 100).toFixed(2));
    targetCampaign.escrowReleasedUsd = Number(
      (targetCampaign.escrowReleasedUsd + releasedCreatorUsd).toFixed(2)
    );
    if (targetCampaign.escrowRemainingUsd <= 0.009) {
      targetCampaign.escrowRemainingUsd = 0;
    }
  }

  const evt: CommercialDeliveryEvent = {
    id: `CM-DLV-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
    campaignId: targetCampaign.id,
    advertiserName: targetCampaign.advertiserName,
    reelId: params.reelId,
    eventKind: params.eventKind,
    releasedCreatorUsd,
    isEscrowFunded: releaseCents > 0,
    createdAt: new Date().toISOString()
  };

  state.deliveryEvents.unshift(evt);
  if (state.deliveryEvents.length > 80) {
    state.deliveryEvents.length = 80;
  }
  saveCommercialSystemState(state);

  return {
    campaign: targetCampaign,
    releasedCreatorUsd,
    isEscrowFunded: releaseCents > 0,
    deliveryEvent: evt
  };
}
