import {
  CheckCircle2,
  ExternalLink,
  Film,
  Megaphone,
  Play,
  ShieldCheck,
  Wallet
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  classifyReelDurationBracket,
  type NewsArticle,
  type VideoReelItem
} from '../data/newsData';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export interface PublicCommercialPackage {
  id: string;
  name: string;
  priceUsd: number;
  targetBracket: 'all' | 'beneath_1m' | 'above_1m_to_2m';
  placementLabel: string;
  guaranteedImpressions: number;
  cpmUsd: number;
  cpcUsd: number;
  cpcvUsd: number;
  summary: string;
  deliverables: string[];
}

export interface PublicActiveCampaign {
  id: string;
  advertiserName: string;
  headline: string;
  adCopy: string;
  ctaLabel: string;
  targetUrl: string;
  targetBracket: string;
  targetCategory: string;
  packageName: string;
  impressions: number;
  preRollCompletions: number;
  midRollCompletions: number;
  clicks: number;
  escrowTotalUsd: number;
  escrowRemainingUsd: number;
  escrowReleasedUsd: number;
  createdAt: string;
}

export interface PublicCommercialData {
  generatedAt: string;
  businessModel: {
    brandName: string;
    domain: string;
    revenueSplit: {
      creatorSharePercent: number;
      platformSharePercent: number;
      upfrontSettlementPercentOfCreatorShare: number;
      performanceEscrowPercentOfCreatorShare: number;
    };
    pillars: Array<{
      id: string;
      title: string;
      shareLabel: string;
      description: string;
    }>;
  };
  packages: PublicCommercialPackage[];
  reelInventory: {
    totalReels: number;
    coveredArticlesCount: number;
    beneath1mCount: number;
    above1mTo2mCount: number;
    maxDurationSec: number;
  };
  activeCampaigns: PublicActiveCampaign[];
  fxRates: {
    GHS: number;
    NGN: number;
    KES: number;
    EUR: number;
    GBP: number;
  };
  withdrawalTransparency: {
    mtnMomoConfigured: boolean;
    paystackConfigured: boolean;
    flutterwaveConfigured: boolean;
    paypalConfigured: boolean;
    stripeConfigured: boolean;
    solanaConfigured: boolean;
    defaultMomoMasked: string;
    revocationCauses: string[];
  };
}

interface PublicCommercialPortalProps {
  data: PublicCommercialData | null;
  reels: VideoReelItem[];
  articles: NewsArticle[];
  onPlayReel: (reel: VideoReelItem, article?: NewsArticle) => void;
  onRefreshCommercials: () => Promise<void> | void;
}

function formatReelClock(sec: number): string {
  const whole = Math.max(0, Math.min(120, Math.round(sec)));
  const mins = Math.floor(whole / 60);
  const rem = whole % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function PublicCommercialPortal({
  data,
  reels,
  articles,
  onPlayReel,
  onRefreshCommercials
}: PublicCommercialPortalProps) {
  const [reelFilter, setReelFilter] = useState<'all' | 'beneath_1m' | 'above_1m_to_2m'>('all');
  const [selectedPkgId, setSelectedPkgId] = useState<string>('reel_preroll_6s');
  const [advertiserName, setAdvertiserName] = useState('');
  const [advertiserEmail, setAdvertiserEmail] = useState('');
  const [headline, setHeadline] = useState('');
  const [adCopy, setAdCopy] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Visit Website');
  const [targetUrl, setTargetUrl] = useState('https://');
  const [targetBracket, setTargetBracket] = useState<'all' | 'beneath_1m' | 'above_1m_to_2m'>('all');
  const [paymentMethod, setPaymentMethod] = useState<'paystack' | 'stripe' | 'flutterwave' | 'paypal' | 'solana'>('paystack');

  const [submitting, setSubmitting] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingSolanaOrder, setPendingSolanaOrder] = useState<{
    orderId: string;
    recipientAddress: string;
    amountSol: number;
    amountUsd: number;
  } | null>(null);
  const [solanaSigInput, setSolanaSigInput] = useState('');
  const [verifyingSolana, setVerifyingSolana] = useState(false);

  const filteredReels = useMemo(() => {
    return reels.filter((r) => {
      const bracket = r.durationBracket ?? classifyReelDurationBracket(r.durationSec);
      if (reelFilter === 'beneath_1m') return bracket === 'beneath_1m';
      if (reelFilter === 'above_1m_to_2m') return bracket === 'above_1m_to_2m';
      return true;
    });
  }, [reels, reelFilter]);

  const beneathCount = useMemo(
    () => reels.filter((r) => (r.durationBracket ?? classifyReelDurationBracket(r.durationSec)) === 'beneath_1m').length,
    [reels]
  );
  const aboveCount = useMemo(
    () => reels.filter((r) => (r.durationBracket ?? classifyReelDurationBracket(r.durationSec)) === 'above_1m_to_2m').length,
    [reels]
  );

  const packages = data?.packages ?? [];
  const selectedPkg = packages.find((p) => p.id === selectedPkgId) ?? packages[0] ?? null;

  const handleBookCommercial = async (e: FormEvent) => {
    e.preventDefault();
    setOrderFeedback(null);
    setPendingSolanaOrder(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/commercials/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          advertiserName,
          advertiserEmail,
          headline,
          adCopy,
          ctaLabel,
          targetUrl,
          targetBracket,
          packageId: selectedPkg?.id || selectedPkgId,
          paymentMethod
        })
      });
      const json = await safeReadJson<{
        error?: string;
        requiresRedirect?: boolean;
        checkoutUrl?: string;
        requiresSolanaVerification?: boolean;
        solanaPay?: { recipientAddress: string; amountSol: number; amountUsd: number };
        order?: { id: string };
      }>(res);
      if (!res.ok) {
        setOrderFeedback({ type: 'error', text: json.error || 'Unable to launch commercial checkout.' });
        return;
      }

      if (json.requiresRedirect && json.checkoutUrl) {
        window.location.assign(json.checkoutUrl);
        return;
      }

      if (json.requiresSolanaVerification && json.solanaPay && json.order) {
        setPendingSolanaOrder({
          orderId: json.order.id,
          recipientAddress: json.solanaPay.recipientAddress,
          amountSol: json.solanaPay.amountSol,
          amountUsd: json.solanaPay.amountUsd
        });
        setOrderFeedback({
          type: 'success',
          text: `Send ${json.solanaPay.amountSol.toFixed(4)} SOL ($${json.solanaPay.amountUsd.toFixed(2)}) to ${json.solanaPay.recipientAddress}, then submit your confirmed Solana transaction signature below.`
        });
      }
    } catch {
      setOrderFeedback({ type: 'error', text: 'Network error while connecting to live commercial checkout.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySolanaCommercial = async () => {
    if (!pendingSolanaOrder || !solanaSigInput.trim()) return;
    setVerifyingSolana(true);
    setOrderFeedback(null);
    try {
      const res = await apiFetch('/api/commercials/orders/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: pendingSolanaOrder.orderId,
          provider: 'solana',
          solanaSignature: solanaSigInput.trim()
        })
      });
      const json = await safeReadJson<{ error?: string; message?: string }>(res);
      if (!res.ok) {
        setOrderFeedback({ type: 'error', text: json.error || 'Solana transaction could not be verified yet.' });
        return;
      }
      setPendingSolanaOrder(null);
      setSolanaSigInput('');
      setOrderFeedback({ type: 'success', text: json.message || 'Commercial campaign is now live across reels.' });
      await onRefreshCommercials();
    } catch {
      setOrderFeedback({ type: 'error', text: 'Failed to verify Solana transaction on-chain.' });
    } finally {
      setVerifyingSolana(false);
    }
  };

  return (
    <div className="bg-[#FBF9F5] dark:bg-[#0D0D0C]">
      {/* SECTION A: ALL-POSTS STORY REELS STRIP (<1m and 1m–2m Max) */}
      <section id="story-reels" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
            <div>
              <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1.5 flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5" />
                <span>Every Post Has a Monetized Reel (Under 1 Min &amp; 1m–2m Max)</span>
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Story Broadcast Reels ({reels.length} Dispatches)
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Filter story reels by duration"
              className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
            >
              <button
                type="button"
                role="tab"
                aria-selected={reelFilter === 'all'}
                onClick={() => setReelFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap ${
                  reelFilter === 'all'
                    ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] font-semibold'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                All Reels ({reels.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={reelFilter === 'beneath_1m'}
                onClick={() => setReelFilter('beneath_1m')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap ${
                  reelFilter === 'beneath_1m'
                    ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] font-semibold'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                Beneath 1 Min ({beneathCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={reelFilter === 'above_1m_to_2m'}
                onClick={() => setReelFilter('above_1m_to_2m')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap ${
                  reelFilter === 'above_1m_to_2m'
                    ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] font-semibold'
                    : 'text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                1m–2m Max ({aboveCount})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-8">
            {filteredReels.map((reel) => {
              const linked = articles.find((a) => a.id === reel.linkedArticleId);
              const bracket = reel.durationBracket ?? classifyReelDurationBracket(reel.durationSec);
              return (
                <article
                  key={reel.id}
                  className="bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-2">
                      <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">
                        {bracket === 'beneath_1m' ? 'BENEATH 1 MIN' : '1M–2M FEATURE'}
                      </span>
                      <span className="text-[#44403C] dark:text-[#D6D3CD] tabular-nums">
                        {formatReelClock(reel.durationSec)} · {reel.category}
                      </span>
                    </div>
                    <h3 className="font-serif text-lg font-semibold text-[#141413] dark:text-[#F5F3EE] leading-snug mb-2">
                      {reel.title}
                    </h3>
                    <p className="text-xs text-[#44403C] dark:text-[#D6D3CD] leading-relaxed line-clamp-2">
                      {reel.caption}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
                    <span className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] truncate">
                      {reel.commercialSlot?.midRollSec
                        ? 'Pre-Roll + 8s Mid-Roll'
                        : '6s Pre-Roll Commercial'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onPlayReel(reel, linked)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Play ({formatReelClock(reel.durationSec)})</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION B: PUBLIC COMMERCIAL & ADVERTISING SYSTEM + REAL-WORLD BUSINESS MODEL */}
      <section id="business-model" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-18 space-y-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1.5 flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5" />
                <span>Public Business Model &amp; Commercial Exchange ({data?.businessModel.domain ?? 'newshub24plus.com'})</span>
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Advertise Across Every Story &amp; Reel — Live Revenue Split
              </h2>
              <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] mt-2 leading-relaxed">
                Real-world sustainable media economics: 70% of net verified commercial spend routes to creators &amp; bureaus (half upfront on payment clearance, half metered live as viewers complete Story Reel pre-rolls, mid-rolls, and clicks), while 30% funds platform infrastructure and wire bureaus.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 shrink-0 font-mono">
              <div className="px-4 py-3 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">CREATOR SHARE</p>
                <p className="text-xl font-bold text-[#14532D] dark:text-[#4ADE80] tabular-nums">70%</p>
              </div>
              <div className="px-4 py-3 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
                <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">REEL CAP</p>
                <p className="text-xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">&le; 2m</p>
              </div>
            </div>
          </div>

          {/* 3-Pillar Visible Business Model */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {(data?.businessModel.pillars ?? []).map((pillar, idx) => (
              <div
                key={pillar.id}
                className="bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-6 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#991B1B] dark:text-[#F87171] font-semibold">0{idx + 1}. REVENUE PILLAR</span>
                  <span className="text-[#44403C] dark:text-[#D6D3CD]">{pillar.shareLabel}</span>
                </div>
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  {pillar.title}
                </h3>
                <p className="text-xs text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                  {pillar.description}
                </p>
              </div>
            ))}
          </div>

          {/* Commercial Rate Card + Interactive Live Order Checkout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Commercial Inventory Packages
              </h3>
              <div className="space-y-3">
                {packages.map((pkg) => {
                  const active = selectedPkg?.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => {
                        setSelectedPkgId(pkg.id);
                        setTargetBracket(pkg.targetBracket);
                      }}
                      className={`w-full text-left p-4 rounded-md border transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#141413] border-[#991B1B] dark:border-[#DC2626]'
                          : 'bg-white dark:bg-[#141413] border-[#E5E2DC] dark:border-[#2C2A26] hover:border-[#141413] dark:hover:border-[#D6D3CD]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                          {pkg.name}
                        </span>
                        <span className="font-mono text-base font-bold text-[#991B1B] dark:text-[#F87171] tabular-nums">
                          ${pkg.priceUsd.toFixed(0)}
                        </span>
                      </div>
                      <p className="text-xs text-[#44403C] dark:text-[#D6D3CD] mb-2">{pkg.summary}</p>
                      <p className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                        {pkg.guaranteedImpressions.toLocaleString()} est. impressions · ${pkg.cpmUsd.toFixed(2)} CPM · ${pkg.cpcUsd.toFixed(2)}/Click
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div>
                  <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                    Book &amp; Pay Live Commercial Spot
                  </h3>
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                    Verified gateway clearance activates your ad across matching reels immediately.
                  </p>
                </div>
                {selectedPkg && (
                  <span className="font-mono text-xs font-bold text-[#991B1B] dark:text-[#F87171] tabular-nums">
                    ${selectedPkg.priceUsd.toFixed(2)} USD ({data ? `≈ GH₵ ${(selectedPkg.priceUsd * data.fxRates.GHS).toFixed(2)}` : ''})
                  </span>
                )}
              </div>

              <form noValidate onSubmit={handleBookCommercial} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                      Brand / Advertiser Name
                    </label>
                    <input
                      type="text"
                      required
                      value={advertiserName}
                      onChange={(e) => setAdvertiserName(e.target.value)}
                      placeholder="e.g. Accra Solar Grid Ltd"
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                      Business Receipt Email
                    </label>
                    <input
                      type="email"
                      required
                      value={advertiserEmail}
                      onChange={(e) => setAdvertiserEmail(e.target.value)}
                      placeholder="media@company.com"
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                    Commercial Headline
                  </label>
                  <input
                    type="text"
                    required
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="Clean Commercial Energy for West African Factories"
                    className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                    Commercial Script / Offer Summary
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={adCopy}
                    onChange={(e) => setAdCopy(e.target.value)}
                    placeholder="Zero upfront installation fee on 50kW industrial solar roofs this quarter."
                    className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                      Destination URL (https://)
                    </label>
                    <input
                      type="url"
                      required
                      value={targetUrl}
                      onChange={(e) => setTargetUrl(e.target.value)}
                      placeholder="https://company.com/offer"
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                      Reel Duration Target
                    </label>
                    <select
                      value={targetBracket}
                      onChange={(e) => setTargetBracket(e.target.value as 'all' | 'beneath_1m' | 'above_1m_to_2m')}
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    >
                      <option value="all">All Story Reels (&le; 2m)</option>
                      <option value="beneath_1m">Beneath 1 Min Reels (&lt; 60s)</option>
                      <option value="above_1m_to_2m">1m–2m Feature Reels (60s–120s)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] mb-1">
                      Live Payment Rail
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as 'paystack' | 'stripe' | 'flutterwave' | 'paypal' | 'solana'
                        )
                      }
                      className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    >
                      <option value="paystack">Paystack / GhanaPay MoMo (GH₵)</option>
                      <option value="stripe">Stripe Live Card (USD)</option>
                      <option value="flutterwave">Flutterwave Pan-Africa</option>
                      <option value="paypal">PayPal Live Checkout (USD)</option>
                      <option value="solana">Solana Mainnet (SOL On-Chain)</option>
                    </select>
                  </div>
                </div>

                {/* Live Spot Preview */}
                <div className="p-3.5 bg-[#141413] text-[#F5F3EE] rounded-md border border-[#2C2A26] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono text-[#FCA5A5]">LIVE REEL OVERLAY PREVIEW</p>
                    <p className="font-serif text-sm font-bold truncate">
                      {advertiserName || 'Your Brand'} — {headline || 'Your Commercial Headline'}
                    </p>
                    <p className="text-xs text-[#D6D3CD] truncate">
                      {adCopy || 'Your commercial message will appear cleanly inside pre-roll & mid-roll breaks.'}
                    </p>
                  </div>
                  <span className="px-3 py-1.5 text-[11px] font-semibold bg-[#991B1B] text-white rounded-sm whitespace-nowrap shrink-0">
                    {ctaLabel || 'Visit Website'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <label className="text-[#57534E] dark:text-[#A8A29E]">CTA Label:</label>
                    <input
                      type="text"
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      className="w-36 px-2.5 py-1 text-xs bg-[#FBF9F5] dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60"
                  >
                    {submitting
                      ? 'Opening Live Gateway…'
                      : `Pay $${selectedPkg?.priceUsd ?? 25} & Launch Commercial`}
                  </button>
                </div>
              </form>

              {orderFeedback && (
                <p
                  role="status"
                  className={`text-xs font-medium px-3.5 py-2.5 rounded-md border ${
                    orderFeedback.type === 'success'
                      ? 'text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534]'
                      : 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D]'
                  }`}
                >
                  {orderFeedback.text}
                </p>
              )}

              {pendingSolanaOrder && (
                <div className="p-4 bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md space-y-2.5">
                  <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    Verify On-Chain Solana Commercial Payment ({pendingSolanaOrder.orderId})
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={solanaSigInput}
                      onChange={(e) => setSolanaSigInput(e.target.value)}
                      placeholder="Paste confirmed Solana Mainnet transaction signature"
                      className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0D0D0C] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md"
                    />
                    <button
                      type="button"
                      disabled={verifyingSolana}
                      onClick={() => void handleVerifySolanaCommercial()}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md disabled:opacity-60 shrink-0"
                    >
                      {verifyingSolana ? 'Verifying…' : 'Verify & Activate'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Active Paid Commercials + Live Withdrawal & Gateway Transparency */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Active Paid Advertiser Campaigns
                </h3>
                <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                  {data?.activeCampaigns.length ?? 0} live
                </span>
              </div>
              {!data || data.activeCampaigns.length === 0 ? (
                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
                  No external paid advertiser campaigns are active yet. Book any commercial package above using Stripe, Paystack/GhanaPay MoMo, Flutterwave, PayPal, or Solana Mainnet—funds enter verified delivery escrow immediately upon payment confirmation.
                </p>
              ) : (
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {data.activeCampaigns.map((camp) => (
                    <div key={camp.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                          {camp.advertiserName} · {camp.headline}
                        </p>
                        <p className="text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                          {camp.impressions} imp · {camp.preRollCompletions} pre-rolls · {camp.clicks} clicks · Escrow Left ${camp.escrowRemainingUsd.toFixed(2)}
                        </p>
                      </div>
                      <a
                        href={camp.targetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline shrink-0"
                      >
                        <span>{camp.ctaLabel}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-6 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                  Live Gateway Settlement &amp; Withdrawal Protection
                </h3>
              </div>
              <ul className="space-y-1.5 text-xs text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                {(data?.withdrawalTransparency.revocationCauses ?? []).map((cause, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171] shrink-0 mt-0.5" />
                    <span>{cause}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-2 flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E]">
                <span className="inline-flex items-center gap-1">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Default Destination: MoMo {data?.withdrawalTransparency.defaultMomoMasked ?? '•••• 1975'}</span>
                </span>
                <span>·</span>
                <span>
                  Live Rails Configured: {[
                    data?.withdrawalTransparency.mtnMomoConfigured && 'MTN MoMo',
                    data?.withdrawalTransparency.paystackConfigured && 'Paystack/GhanaPay',
                    data?.withdrawalTransparency.flutterwaveConfigured && 'Flutterwave',
                    data?.withdrawalTransparency.stripeConfigured && 'Stripe',
                    data?.withdrawalTransparency.paypalConfigured && 'PayPal',
                    data?.withdrawalTransparency.solanaConfigured && 'Solana'
                  ].filter(Boolean).join(', ') || 'Pending Live Gateway Secrets'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
