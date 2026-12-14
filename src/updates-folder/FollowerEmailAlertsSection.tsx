import { CheckCircle2, Eye, Mail, Send, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { NewsArticle } from '../data/newsData';
import { auth, isAgencyAdminUser, syncStoryEmailDispatchToFirestore } from '../lib/firebase';
import { apiFetch, safeReadJson } from '../lib/safeJson';

export interface StoryEmailDispatchItem {
  id: string;
  storyId: string;
  storySlug: string;
  storyTitle: string;
  storyCategory: string;
  storyUrl: string;
  subject: string;
  trigger: 'auto_publish' | 'ai_newsroom' | 'manual_broadcast' | 'welcome_confirmation';
  transportMode: 'live_resend' | 'live_smtp' | 'queued_smtp_unconfigured';
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  queuedCount: number;
  previewHtml: string;
  previewText: string;
  note: string;
  createdAt: string;
}

export interface EmailAlertsOverview {
  subscriberCount: number;
  directFollowerCount: number;
  unsubscribedCount: number;
  configuredTransport: boolean;
  transportMode: 'live_resend' | 'live_smtp' | 'queued_smtp_unconfigured';
  transportLabel: string;
  senderAddress: string;
  catalogBreakdown: Record<string, number>;
  totalDispatchesLogged: number;
  recentDispatches: StoryEmailDispatchItem[];
}

interface FollowerEmailAlertsSectionProps {
  articles: NewsArticle[];
  alertOverview: EmailAlertsOverview | null;
  onRefreshOverview: () => void;
  onOpenArticle: (article: NewsArticle) => void;
}

export function FollowerEmailAlertsSection({
  articles,
  alertOverview,
  onRefreshOverview,
  onOpenArticle
}: FollowerEmailAlertsSectionProps) {
  const [selectedArticleId, setSelectedArticleId] = useState<string>(articles[0]?.id ?? '');
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [previewDispatch, setPreviewDispatch] = useState<StoryEmailDispatchItem | null>(null);

  useEffect(() => {
    if (!selectedArticleId && articles.length > 0) {
      setSelectedArticleId(articles[0].id);
    }
  }, [articles, selectedArticleId]);

  const handleBroadcastStoryAlert = async () => {
    const targetArticle = articles.find((a) => a.id === selectedArticleId) ?? articles[0];
    if (!targetArticle) return;

    setSending(true);
    setSendFeedback(null);
    try {
      const res = await apiFetch('/api/alerts/send-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleId: targetArticle.id,
          slug: targetArticle.slug
        })
      });
      const payload = await safeReadJson<{
        dispatch?: StoryEmailDispatchItem;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(payload.error || 'Could not dispatch story email alert.');
      }

      if (payload.dispatch && auth.currentUser && isAgencyAdminUser(auth.currentUser)) {
        void syncStoryEmailDispatchToFirestore(auth.currentUser, {
          id: payload.dispatch.id,
          storyId: payload.dispatch.storyId,
          storySlug: payload.dispatch.storySlug,
          storyTitle: payload.dispatch.storyTitle,
          storyCategory: payload.dispatch.storyCategory,
          storyUrl: payload.dispatch.storyUrl,
          trigger: payload.dispatch.trigger,
          transportMode: payload.dispatch.transportMode,
          recipientCount: payload.dispatch.recipientCount,
          sentCount: payload.dispatch.sentCount
        }).catch(() => {});
      }

      setSendFeedback({
        type: 'success',
        text: payload.message || 'Story email alert dispatched.'
      });
      onRefreshOverview();
    } catch (err: unknown) {
      setSendFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send story alert email right now.'
      });
    } finally {
      setSending(false);
    }
  };

  const catalogEntries = Object.entries(alertOverview?.catalogBreakdown ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <section
      id="follower-email-alerts"
      aria-labelledby="follower-email-alerts-heading"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div>
            <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" />
              <span>Follower Email Distribution &amp; New Story Alert Outbox</span>
            </p>
            <h2
              id="follower-email-alerts-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]"
            >
              Send New Story Email Alerts to Followers
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#D6D1C7] dark:border-[#3A3732] bg-white dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE]">
              <Users className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
              <span>{alertOverview?.directFollowerCount ?? 0} direct · {(alertOverview?.subscriberCount ?? 1280).toLocaleString()} total audience</span>
            </span>
            <span
              className={`px-3 py-1.5 rounded-md border font-sans font-medium ${
                alertOverview?.configuredTransport
                  ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#166534]'
                  : 'bg-[#FFFBEB] dark:bg-[#29200E] text-[#92400E] dark:text-[#FCD34D] border-[#FDE68A] dark:border-[#78350F]'
              }`}
            >
              {alertOverview?.configuredTransport ? 'Live Mailer Connected' : 'Mailer Keys Needed in Secrets'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Broadcast Form Card */}
          <div className="lg:col-span-5 p-5 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#141413] dark:text-[#F5F3EE]">
                Broadcast a Published Story by Email
              </h3>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-1 leading-relaxed">
                New stories published manually or by the AI Trending Desk automatically trigger follower alerts. Use this control to broadcast or resend any story immediately.
              </p>
            </div>

            <div className="p-3 rounded-md bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] text-xs space-y-1">
              <p className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                Transport Status: {alertOverview?.transportLabel ?? 'Checking mailer configuration…'}
              </p>
              <p className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                Sender: {alertOverview?.senderAddress ?? 'News Hub 24+ <alerts@newshub24plus.com>'}
              </p>
            </div>

            <div>
              <label
                htmlFor="broadcast-story-select"
                className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
              >
                Choose Published Story to Email Followers
              </label>
              <select
                id="broadcast-story-select"
                value={selectedArticleId}
                onChange={(e) => setSelectedArticleId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
              >
                {articles.slice(0, 25).map((art) => (
                  <option key={art.id} value={art.id}>
                    [{art.category}] {art.title}
                  </option>
                ))}
              </select>
            </div>

            {catalogEntries.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">
                  Active Follower Preferences by Catalog
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {catalogEntries.map(([cat, count]) => (
                    <span
                      key={cat}
                      className="px-2 py-1 text-[11px] font-mono bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#E5E2DC] dark:border-[#2C2A26] rounded text-[#141413] dark:text-[#F5F3EE]"
                    >
                      {cat}: {count}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleBroadcastStoryAlert()}
              disabled={sending || articles.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Dispatching Email Alerts…' : 'Send Story Email Alert to Followers'}</span>
            </button>

            {sendFeedback && (
              <div
                role="status"
                className={`flex items-start gap-2 px-3 py-2.5 rounded-md text-xs font-medium border ${
                  sendFeedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#166534]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1515] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {sendFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                <span>{sendFeedback.text}</span>
              </div>
            )}
          </div>

          {/* Dispatches Outbox Log */}
          <div className="lg:col-span-7 p-5 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-serif text-lg font-semibold text-[#141413] dark:text-[#F5F3EE]">
                Recent New Story Email Alert Dispatches ({alertOverview?.totalDispatchesLogged ?? 0})
              </h3>
              <button
                type="button"
                onClick={onRefreshOverview}
                className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE] underline underline-offset-4"
              >
                Refresh Log
              </button>
            </div>

            {!alertOverview?.recentDispatches || alertOverview.recentDispatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#57534E] dark:text-[#A8A29E] border border-dashed border-[#D6D1C7] dark:border-[#3A3732] rounded-md">
                No story alert email dispatches logged yet. Publish a new story or use the broadcast button on the left to generate and deliver an email alert.
              </div>
            ) : (
              <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26] max-h-[380px] overflow-y-auto pr-1">
                {alertOverview.recentDispatches.map((item) => {
                  const linkedArticle = articles.find((a) => a.id === item.storyId || a.slug === item.storySlug);
                  return (
                    <div key={item.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono text-[#991B1B] dark:text-[#F87171] font-semibold">
                            {item.id}
                          </span>
                          <span className="text-[#57534E] dark:text-[#A8A29E]">·</span>
                          <span className="font-medium text-[#141413] dark:text-[#F5F3EE]">
                            {item.storyCategory}
                          </span>
                          <span className="text-[#57534E] dark:text-[#A8A29E]">·</span>
                          <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                            {item.trigger.replace('_', ' ')}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <p className="font-serif text-sm font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        {item.storyTitle}
                      </p>
                      <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">{item.note}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="font-mono text-[11px] text-[#44403C] dark:text-[#D6D3CD] tabular-nums">
                          Matched: {item.recipientCount} · Sent: {item.sentCount} · Queued: {item.queuedCount}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewDispatch(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded hover:border-[#991B1B]"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Preview Email</span>
                          </button>
                          {linkedArticle && (
                            <button
                              type="button"
                              onClick={() => onOpenArticle(linkedArticle)}
                              className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] hover:underline"
                            >
                              Open Story →
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sandboxed Email Alert Preview Modal */}
      {previewDispatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Story email alert preview"
          onClick={() => setPreviewDispatch(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#FBF9F5] dark:bg-[#141413] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#E5E2DC] dark:border-[#2C2A26] bg-[#F5F2EB] dark:bg-[#1C1B19]">
              <div className="min-w-0">
                <p className="text-[11px] font-mono text-[#991B1B] dark:text-[#F87171]">
                  {previewDispatch.id} · Rendered Follower Email
                </p>
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] truncate">
                  Subject: {previewDispatch.subject}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDispatch(null)}
                aria-label="Close email preview"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-white dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title={`Preview of ${previewDispatch.subject}`}
              srcDoc={previewDispatch.previewHtml}
              sandbox=""
              className="w-full h-[520px] bg-white border-0"
            />
          </div>
        </div>
      )}
    </section>
  );
}
