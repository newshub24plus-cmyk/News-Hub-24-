import { Bell, CheckCircle2, Globe2, Mail, Rss, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ARTICLE_CATALOGS } from '../data/newsData';
import {
  auth,
  syncContinentalFollowerToFirestore,
  syncFollowerEmailSubscriptionToFirestore,
  type TargetContinentFirestore
} from '../lib/firebase';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export interface AlertStatusSummary {
  subscriberCount: number;
  directFollowerCount: number;
  configuredTransport: boolean;
  transportMode: 'live_resend' | 'live_smtp' | 'queued_smtp_unconfigured';
  transportLabel: string;
  senderAddress: string;
  catalogBreakdown: Record<string, number>;
}

interface FollowerAlertsSectionProps {
  alertStatus: AlertStatusSummary | null;
  onSubscribed?: (nextStatus?: AlertStatusSummary) => void;
  onNetworkFollowed?: () => void;
  defaultCatalog?: string;
}

const CONTINENT_OPTIONS: Array<{ value: TargetContinentFirestore; defaultCity: string; defaultCountry: string }> = [
  { value: 'Europe', defaultCity: 'London', defaultCountry: 'United Kingdom' },
  { value: 'Africa', defaultCity: 'Accra', defaultCountry: 'Ghana' },
  { value: 'America', defaultCity: 'New York', defaultCountry: 'United States' },
  { value: 'Asia', defaultCity: 'Singapore', defaultCountry: 'Singapore' }
];

export function FollowerAlertsSection({
  alertStatus,
  onSubscribed,
  onNetworkFollowed,
  defaultCatalog = 'All Dispatches'
}: FollowerAlertsSectionProps) {
  const [followerName, setFollowerName] = useState('');
  const [email, setEmail] = useState('');
  const [continent, setContinent] = useState<TargetContinentFirestore>('Africa');
  const [selectedCatalogs, setSelectedCatalogs] = useState<string[]>([
    defaultCatalog === 'All' || defaultCatalog === 'Saved' ? 'All Dispatches' : defaultCatalog
  ]);
  const [frequency, setFrequency] = useState<'instant' | 'daily_digest'>('instant');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const toggleCatalog = (cat: string) => {
    setSelectedCatalogs((prev) => {
      if (cat === 'All Dispatches') {
        return ['All Dispatches'];
      }
      const withoutAll = prev.filter((item) => item !== 'All Dispatches');
      if (withoutAll.includes(cat)) {
        const next = withoutAll.filter((item) => item !== cat);
        return next.length > 0 ? next : ['All Dispatches'];
      }
      return [...withoutAll, cat];
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFeedback({ type: 'error', text: 'Enter a valid email address to receive new story alerts.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/alerts/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          followerName: followerName.trim() || undefined,
          catalogs: selectedCatalogs,
          catalog: selectedCatalogs[0] || 'All Dispatches',
          frequency
        })
      });
      const payload = await safeReadJson<{
        message?: string;
        error?: string;
        subscription?: {
          id: string;
          followerName: string;
          catalogs: string[];
          frequency: 'instant' | 'daily_digest';
          status: 'active' | 'unsubscribed';
        };
        status?: AlertStatusSummary;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not save story alert subscription.');
      }

      if (auth.currentUser?.emailVerified && payload.subscription) {
        void syncFollowerEmailSubscriptionToFirestore(auth.currentUser, {
          id: payload.subscription.id,
          email: email.trim().toLowerCase(),
          followerName: payload.subscription.followerName,
          catalogs: payload.subscription.catalogs,
          frequency: payload.subscription.frequency,
          status: payload.subscription.status
        }).catch(() => {});
      }

      // Register reader into the selected Continental Follower Network (Europe, Africa, America, Asia)
      const chosenContinentMeta =
        CONTINENT_OPTIONS.find((item) => item.value === continent) ?? CONTINENT_OPTIONS[1];
      const safeFollowerName =
        followerName.trim().length >= 2
          ? followerName.trim()
          : email.trim().split('@')[0] || 'News Hub Reader';
      const preferredDesks =
        selectedCatalogs.filter((c) => c !== 'All Dispatches').length > 0
          ? selectedCatalogs.filter((c) => c !== 'All Dispatches').slice(0, 6)
          : ['World', 'Economy'];

      try {
        const netRes = await apiFetch('/api/continental-network/follow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerUid: auth.currentUser?.uid,
            displayName: safeFollowerName,
            continent: chosenContinentMeta.value,
            city: chosenContinentMeta.defaultCity,
            country: chosenContinentMeta.defaultCountry,
            preferredDesks,
            feedChannels: ['Front-Page Story Feed', 'Breaking Email Alerts', 'Regional RSS & Google Discover'],
            verifiedMember: Boolean(auth.currentUser?.emailVerified)
          })
        });
        if (netRes.ok) {
          const netPayload = await safeReadJson<{
            follower?: {
              id: string;
              displayName: string;
              handle: string;
              continent: TargetContinentFirestore;
              country: string;
              city: string;
              preferredDesks: string[];
              feedChannels: string[];
              status: 'following' | 'paused';
              verifiedMember: boolean;
            };
          }>(netRes);
          if (auth.currentUser?.emailVerified && netPayload.follower) {
            void syncContinentalFollowerToFirestore(auth.currentUser, netPayload.follower).catch(() => {});
          }
          onNetworkFollowed?.();
        }
      } catch {
        // Non-fatal continental network follow sync
      }

      setEmail('');
      setFollowerName('');
      setFeedback({
        type: 'success',
        text: payload.message || `Subscribed to News Hub 24+ story alerts (${continent} follower feed).`
      });
      onSubscribed?.(payload.status);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to activate story email alerts right now.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="follow-alerts"
      aria-labelledby="follow-alerts-heading"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#141413]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-6 sm:p-8 shadow-xs">
          <div className="lg:col-span-5 space-y-3">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991B1B] dark:text-[#F87171]">
              <Bell className="w-3.5 h-3.5" />
              <span>Follower Access &amp; Story Email Wire</span>
            </div>
            <h2
              id="follow-alerts-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE] leading-tight"
            >
              Follow News Hub 24+ &amp; Get New Story Alerts by Email
            </h2>
            <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
              Followers can read every front-page story freely here and receive automatic email alerts with direct story links whenever a new dispatch or breaking report is published.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#57534E] dark:text-[#A8A29E] font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[#141413] dark:text-[#F5F3EE] font-semibold">
                <Mail className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                <span>{(alertStatus?.subscriberCount ?? 1280).toLocaleString()} followers alerted</span>
              </span>
              <a
                href="/rss.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4"
              >
                <Rss className="w-3.5 h-3.5" />
                <span>RSS 2.0 Feed</span>
              </a>
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="follower-alert-email"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Follower Email Address *
                </label>
                <input
                  id="follower-alert-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="follower@domain.com"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#991B1B] dark:focus:border-[#F87171]"
                />
              </div>
              <div>
                <label
                  htmlFor="follower-alert-name"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Your Name (optional)
                </label>
                <input
                  id="follower-alert-name"
                  type="text"
                  value={followerName}
                  onChange={(e) => setFollowerName(e.target.value)}
                  placeholder="e.g. Ama Mensah"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#991B1B] dark:focus:border-[#F87171]"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-2 inline-flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
                <span>Your Continental Story Feed Region</span>
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CONTINENT_OPTIONS.map((opt) => {
                  const active = continent === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setContinent(opt.value)}
                      aria-pressed={active}
                      className={`px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#991B1B] text-white border-[#991B1B] dark:bg-[#DC2626] dark:border-[#DC2626] font-semibold'
                          : 'bg-white dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#991B1B]'
                      }`}
                    >
                      {opt.value}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-2">
                Select Story Catalogs to Follow
              </p>
              <div className="flex flex-wrap gap-1.5">
                {['All Dispatches', ...ARTICLE_CATALOGS].map((cat) => {
                  const active = selectedCatalogs.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCatalog(cat)}
                      aria-pressed={active}
                      className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#141413] text-white border-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] dark:border-[#F5F3EE] font-semibold'
                          : 'bg-white dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#991B1B] dark:hover:border-[#F87171]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 text-xs text-[#44403C] dark:text-[#D6D3CD]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="follower-frequency"
                    checked={frequency === 'instant'}
                    onChange={() => setFrequency('instant')}
                    className="accent-[#991B1B]"
                  />
                  <span>Instant Story Alerts</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="follower-frequency"
                    checked={frequency === 'daily_digest'}
                    onChange={() => setFrequency('daily_digest')}
                    className="accent-[#991B1B]"
                  />
                  <span>Daily Digest</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{submitting ? 'Activating Email Alerts…' : 'Follow & Activate Email Alerts'}</span>
              </button>
            </div>

            {feedback && (
              <div
                role="status"
                className={`flex items-start gap-2 px-3 py-2.5 rounded-md text-xs font-medium border ${
                  feedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#166534]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1515] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                <span>{feedback.text}</span>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
