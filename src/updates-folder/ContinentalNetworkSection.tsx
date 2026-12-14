import {
  CheckCircle2,
  ExternalLink,
  Flame,
  Globe2,
  Rss,
  Share2,
  TrendingUp,
  UserPlus,
  Users
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ARTICLE_CATALOGS, type NewsArticle } from '../data/newsData';
import {
  auth,
  isAgencyAdminUser,
  loadContinentalFollowersFromFirestore,
  loadContinentalTrendWavesFromFirestore,
  syncContinentalFollowerToFirestore,
  syncContinentalTrendWaveToFirestore,
  type ContinentalFollowerFirestore,
  type ContinentalTrendWaveFirestore
} from '../lib/firebase';
import { apiFetch, safeReadJson, safeReadJsonOrNull } from '../lib/safeJson';

export type TargetContinent = 'Europe' | 'Africa' | 'America' | 'Asia';
export type ContinentalSlug = 'europe' | 'africa' | 'america' | 'asia';

export interface ContinentalRegionalHub {
  id: string;
  continent: TargetContinent;
  city: string;
  country: string;
  timezoneUtc: string;
  primaryLanguages: string[];
  priorityDesks: string[];
  feedUrl: string;
  rssUrl: string;
}

export interface ContinentalRankedStory {
  id: string;
  slug: string;
  title: string;
  deck: string;
  category: string;
  kicker: string;
  author: string;
  bureau: string;
  publishedAt: string;
  displayDate: string;
  readTime: string;
  breaking: boolean;
  views: number;
  reactionsCount: number;
  continent: TargetContinent;
  trendScore: number;
  waveBoost: number;
  regionalAffinity: number;
  feedRank: number;
  trackedUrl: string;
  activeChannels: string[];
}

export interface ContinentalSummaryCard {
  continent: TargetContinent;
  slug: ContinentalSlug;
  hubCount: number;
  hubs: ContinentalRegionalHub[];
  followerCount: number;
  verifiedFollowersCount: number;
  feedImpressions: number;
  storyClicks: number;
  storyShares: number;
  trendUpvotes: number;
  lastActivityAt: string | null;
  activeWaveCount: number;
  feedUrl: string;
  rssUrl: string;
  topStories: ContinentalRankedStory[];
}

export interface ContinentalFollowerProfile {
  id: string;
  ownerUid: string;
  displayName: string;
  handle: string;
  continent: TargetContinent;
  country: string;
  city: string;
  preferredDesks: string[];
  feedChannels: string[];
  emailSubscribed: boolean;
  status: 'following' | 'paused';
  verifiedMember: boolean;
  joinedAt: string;
  updatedAt: string;
}

export interface ContinentalTrendWaveRecord {
  id: string;
  ownerUid: string;
  articleId: string;
  articleSlug: string;
  articleTitle: string;
  category: string;
  continents: TargetContinent[];
  channels: string[];
  trendScoreBoost: number;
  targetReachEstimate: number;
  summaryNote: string;
  emailAlertsDispatched: number;
  crossPlatformSyndicated: boolean;
  status: 'trending_live' | 'scheduled';
  createdAt: string;
}

export interface ContinentalFeedActivityItem {
  id: string;
  continent: TargetContinent;
  articleId: string;
  articleTitle: string;
  action: 'impression' | 'click' | 'share' | 'trend_upvote' | 'trend_wave';
  channel: string;
  actorHandle: string;
  createdAt: string;
}

export interface ContinentalNetworkStatusResponse {
  continents: ContinentalSummaryCard[];
  totals: {
    totalFollowers: number;
    totalVerifiedFollowers: number;
    totalImpressions: number;
    totalClicks: number;
    totalShares: number;
    totalTrendUpvotes: number;
    totalTrendWaves: number;
    activeContinents: number;
    regionalHubsCount: number;
  };
  hubs: ContinentalRegionalHub[];
  channels: string[];
  followers: ContinentalFollowerProfile[];
  trendWaves: ContinentalTrendWaveRecord[];
  recentActivity: ContinentalFeedActivityItem[];
  generatedAt: string;
}

interface ContinentalNetworkSectionProps {
  data: ContinentalNetworkStatusResponse | null;
  articles: NewsArticle[];
  onNetworkUpdated: (next: ContinentalNetworkStatusResponse) => void;
  onOpenArticle: (article: NewsArticle) => void;
}

const TARGET_CONTINENTS_LIST: TargetContinent[] = ['Europe', 'Africa', 'America', 'Asia'];

const DEFAULT_CITY_BY_CONTINENT: Record<TargetContinent, { city: string; country: string }> = {
  Europe: { city: 'London', country: 'United Kingdom' },
  Africa: { city: 'Accra', country: 'Ghana' },
  America: { city: 'New York', country: 'United States' },
  Asia: { city: 'Singapore', country: 'Singapore' }
};

const BOOST_OPTIONS = [15, 30, 50, 75] as const;

export function ContinentalNetworkSection({
  data,
  articles,
  onNetworkUpdated,
  onOpenArticle
}: ContinentalNetworkSectionProps) {
  const [previewContinent, setPreviewContinent] = useState<TargetContinent>('Europe');

  // Trend story wave form state
  const [selectedArticleId, setSelectedArticleId] = useState<string>(articles[0]?.id ?? '');
  const [waveContinents, setWaveContinents] = useState<TargetContinent[]>([...TARGET_CONTINENTS_LIST]);
  const [waveChannels, setWaveChannels] = useState<string[]>([
    'Front-Page Story Feed',
    'Regional RSS & Google Discover',
    'Breaking Email Alerts'
  ]);
  const [trendScoreBoost, setTrendScoreBoost] = useState<number>(30);
  const [waveSummaryNote, setWaveSummaryNote] = useState<string>('');
  const [triggerCrossPlatform, setTriggerCrossPlatform] = useState<boolean>(true);
  const [triggerEmailAlerts, setTriggerEmailAlerts] = useState<boolean>(false);
  const [launchingWave, setLaunchingWave] = useState<boolean>(false);
  const [waveFeedback, setWaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Join 4-continent follower network state
  const [followerName, setFollowerName] = useState<string>('');
  const [followerHandle, setFollowerHandle] = useState<string>('');
  const [followerContinent, setFollowerContinent] = useState<TargetContinent>('Europe');
  const [followerCountry, setFollowerCountry] = useState<string>('United Kingdom');
  const [followerCity, setFollowerCity] = useState<string>('London');
  const [followerEmail, setFollowerEmail] = useState<string>('');
  const [followerDesks, setFollowerDesks] = useState<string[]>(['World', 'Economy']);
  const [joiningNetwork, setJoiningNetwork] = useState<boolean>(false);
  const [joinFeedback, setJoinFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Engagement action status
  const [engagingStoryKey, setEngagingStoryKey] = useState<string | null>(null);

  // Cloud Firestore records
  const [cloudWaves, setCloudWaves] = useState<ContinentalTrendWaveFirestore[]>([]);
  const [cloudFollowers, setCloudFollowers] = useState<ContinentalFollowerFirestore[]>([]);

  useEffect(() => {
    if (!selectedArticleId && articles[0]?.id) {
      setSelectedArticleId(articles[0].id);
    }
  }, [articles, selectedArticleId]);

  useEffect(() => {
    void loadContinentalTrendWavesFromFirestore()
      .then((rows) => setCloudWaves(rows))
      .catch(() => {});
    void loadContinentalFollowersFromFirestore()
      .then((rows) => setCloudFollowers(rows))
      .catch(() => {});
  }, []);

  const availableChannels = data?.channels ?? [
    'Front-Page Story Feed',
    'Breaking Email Alerts',
    'Regional RSS & Google Discover',
    'Meta Social & WhatsApp Wire',
    'Android APK & Base44 App Push'
  ];

  const handleContinentChoiceChange = (nextContinent: TargetContinent) => {
    setFollowerContinent(nextContinent);
    const defaults = DEFAULT_CITY_BY_CONTINENT[nextContinent];
    setFollowerCountry(defaults.country);
    setFollowerCity(defaults.city);
  };

  const toggleWaveContinent = (c: TargetContinent) => {
    setWaveContinents((prev) => {
      if (prev.includes(c)) {
        return prev.length > 1 ? prev.filter((item) => item !== c) : prev;
      }
      return [...prev, c];
    });
  };

  const toggleWaveChannel = (channel: string) => {
    setWaveChannels((prev) => {
      if (prev.includes(channel)) {
        return prev.length > 1 ? prev.filter((item) => item !== channel) : prev;
      }
      return [...prev, channel].slice(0, 6);
    });
  };

  const toggleFollowerDesk = (desk: string) => {
    setFollowerDesks((prev) => {
      if (prev.includes(desk)) {
        return prev.length > 1 ? prev.filter((item) => item !== desk) : prev;
      }
      return [...prev, desk].slice(0, 6);
    });
  };

  const handleLaunchTrendWave = async (e: FormEvent) => {
    e.preventDefault();
    setWaveFeedback(null);
    if (!selectedArticleId) {
      setWaveFeedback({ type: 'error', text: 'Select a published story to trend.' });
      return;
    }

    setLaunchingWave(true);
    try {
      const res = await apiFetch('/api/continental-network/trend-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleId: selectedArticleId,
          continents: waveContinents,
          channels: waveChannels,
          trendScoreBoost,
          summaryNote: waveSummaryNote.trim() || undefined,
          triggerCrossPlatform,
          triggerEmailAlerts,
          ownerUid: auth.currentUser?.uid
        })
      });
      const payload = await safeReadJson<{
        wave?: ContinentalTrendWaveRecord;
        network?: ContinentalNetworkStatusResponse;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !payload.network || !payload.wave) {
        throw new Error(payload.error || 'Could not launch continental story wave.');
      }

      onNetworkUpdated(payload.network);
      setWaveSummaryNote('');
      setWaveFeedback({
        type: 'success',
        text: payload.message || 'Story trending wave launched across selected continents.'
      });

      if (auth.currentUser && isAgencyAdminUser(auth.currentUser)) {
        void syncContinentalTrendWaveToFirestore(auth.currentUser, {
          id: payload.wave.id,
          articleId: payload.wave.articleId,
          articleTitle: payload.wave.articleTitle,
          category: payload.wave.category,
          continents: payload.wave.continents,
          channels: payload.wave.channels,
          trendScoreBoost: payload.wave.trendScoreBoost,
          targetReachEstimate: payload.wave.targetReachEstimate,
          summaryNote: payload.wave.summaryNote,
          status: payload.wave.status
        })
          .then((ok) => {
            if (ok) {
              void loadContinentalTrendWavesFromFirestore()
                .then((rows) => setCloudWaves(rows))
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
    } catch (err: unknown) {
      setWaveFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to boost story across continental feeds.'
      });
    } finally {
      setLaunchingWave(false);
    }
  };

  const handleJoinNetwork = async (e: FormEvent) => {
    e.preventDefault();
    setJoinFeedback(null);
    if (followerName.trim().length < 2) {
      setJoinFeedback({ type: 'error', text: 'Enter a follower name (at least 2 characters).' });
      return;
    }

    setJoiningNetwork(true);
    try {
      const res = await apiFetch('/api/continental-network/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerUid: auth.currentUser?.uid,
          displayName: followerName.trim(),
          handle: followerHandle.trim() || undefined,
          continent: followerContinent,
          country: followerCountry.trim(),
          city: followerCity.trim(),
          preferredDesks: followerDesks,
          feedChannels: ['Front-Page Story Feed', 'Regional RSS & Google Discover', 'Breaking Email Alerts'],
          email: followerEmail.trim() || undefined,
          verifiedMember: Boolean(auth.currentUser?.emailVerified)
        })
      });
      const payload = await safeReadJson<{
        follower?: ContinentalFollowerProfile;
        network?: ContinentalNetworkStatusResponse;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !payload.network || !payload.follower) {
        throw new Error(payload.error || 'Could not join continental follower network.');
      }

      onNetworkUpdated(payload.network);
      setJoinFeedback({
        type: 'success',
        text: payload.message || `Joined ${followerContinent} follower network.`
      });
      setFollowerName('');
      setFollowerHandle('');
      setFollowerEmail('');

      if (auth.currentUser?.emailVerified) {
        void syncContinentalFollowerToFirestore(auth.currentUser, {
          id: payload.follower.id,
          displayName: payload.follower.displayName,
          handle: payload.follower.handle,
          continent: payload.follower.continent,
          country: payload.follower.country,
          city: payload.follower.city,
          preferredDesks: payload.follower.preferredDesks,
          feedChannels: payload.follower.feedChannels,
          status: payload.follower.status,
          verifiedMember: payload.follower.verifiedMember
        })
          .then((ok) => {
            if (ok) {
              void loadContinentalFollowersFromFirestore()
                .then((rows) => setCloudFollowers(rows))
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
    } catch (err: unknown) {
      setJoinFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add follower to network.'
      });
    } finally {
      setJoiningNetwork(false);
    }
  };

  const handleStoryEngage = async (
    story: ContinentalRankedStory,
    action: 'share' | 'trend_upvote'
  ) => {
    const key = `${story.id}:${action}`;
    setEngagingStoryKey(key);
    try {
      const res = await apiFetch('/api/continental-network/engage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleId: story.id,
          continent: previewContinent,
          action,
          channel: 'Front-Page Story Feed',
          actorHandle: auth.currentUser?.email ? `@${auth.currentUser.email.split('@')[0]}` : '@reader'
        })
      });
      const payload = await safeReadJsonOrNull<{
        network?: ContinentalNetworkStatusResponse;
      }>(res);
      if (res.ok && payload?.network) {
        onNetworkUpdated(payload.network);
      }
    } catch {
      // Non-fatal engagement error
    } finally {
      setEngagingStoryKey(null);
    }
  };

  const activeContinentCard =
    data?.continents.find((c) => c.continent === previewContinent) ?? data?.continents[0];

  const openArticleFromRanked = (ranked: ContinentalRankedStory) => {
    const found = articles.find((a) => a.id === ranked.id || a.slug === ranked.slug);
    if (found) {
      onOpenArticle(found);
      void apiFetch('/api/continental-network/engage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleId: ranked.id,
          continent: ranked.continent,
          action: 'click',
          channel: 'Updates Network Preview'
        })
      })
        .then((r) => (r.ok ? safeReadJsonOrNull<{ network?: ContinentalNetworkStatusResponse }>(r) : null))
        .then((p: { network?: ContinentalNetworkStatusResponse } | null) => {
          if (p?.network) onNetworkUpdated(p.network);
        })
        .catch(() => {});
    }
  };

  return (
    <section
      id="continental-network"
      aria-labelledby="continental-network-heading"
      className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-8">
        {/* Header & Key Metrics */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-1.5">
              <Globe2 className="w-3.5 h-3.5" />
              <span>Global Reader Distribution · Europe, Africa, America &amp; Asia</span>
            </div>
            <h2
              id="continental-network-heading"
              className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] dark:text-[#F5F3EE]"
            >
              4-Continent Follower Network &amp; Story Trending Wire
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1.5 leading-relaxed">
              Coordinate regional followers, trend priority dispatches into user feeds across Europe, Africa, America, and Asia, and syndicate regional RSS 2.0 &amp; Google Discover streams from every bureau.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0 font-mono tabular-nums">
            <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md px-3 py-2">
              <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">Followers</div>
              <div className="text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                {(data?.totals.totalFollowers ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md px-3 py-2">
              <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">Regional Hubs</div>
              <div className="text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                {data?.totals.regionalHubsCount ?? 8}
              </div>
            </div>
            <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md px-3 py-2">
              <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">Trend Waves</div>
              <div className="text-lg font-bold text-[#991B1B] dark:text-[#F87171]">
                {(data?.totals.totalTrendWaves ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md px-3 py-2">
              <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">Feed Shares</div>
              <div className="text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                {(data?.totals.totalShares ?? 0).toLocaleString()}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Continent Overview Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {(data?.continents ?? []).map((card) => {
            const leadStory = card.topStories[0];
            const isSelected = previewContinent === card.continent;
            return (
              <div
                key={card.continent}
                className={`flex flex-col justify-between bg-white dark:bg-[#1C1B19] border rounded-lg p-4 transition-colors ${
                  isSelected
                    ? 'border-[#991B1B] dark:border-[#F87171]'
                    : 'border-[#DFDBD2] dark:border-[#2E2C28]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                        {card.continent}
                      </h3>
                      <p className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        {card.hubs.map((h) => h.city).join(' · ')}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#991B1B] dark:text-[#F87171] tabular-nums">
                      {card.followerCount} followers
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    <span>{card.feedImpressions} impressions</span>
                    <span aria-hidden="true">·</span>
                    <span>{card.storyClicks} clicks</span>
                    <span aria-hidden="true">·</span>
                    <span>{card.storyShares} shares</span>
                  </div>

                  {leadStory && (
                    <div className="pt-2 border-t border-[#EFECE6] dark:border-[#2C2A26]">
                      <div className="text-[11px] font-mono text-[#991B1B] dark:text-[#F87171] mb-0.5 tabular-nums">
                        #1 Trending Feed · Score {leadStory.trendScore}
                      </div>
                      <button
                        type="button"
                        onClick={() => openArticleFromRanked(leadStory)}
                        className="text-left text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] line-clamp-2 transition-colors"
                      >
                        {leadStory.title}
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-[#EFECE6] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewContinent(card.continent)}
                    className={`font-semibold underline underline-offset-4 ${
                      isSelected
                        ? 'text-[#991B1B] dark:text-[#F87171]'
                        : 'text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B]'
                    }`}
                  >
                    {isSelected ? 'Viewing Feed' : `Inspect ${card.continent} Feed`}
                  </button>
                  <div className="flex items-center gap-2 font-mono">
                    <a
                      href={card.rssUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#57534E] dark:text-[#A8A29E] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                    >
                      <Rss className="w-3 h-3" />
                      <span>RSS</span>
                    </a>
                    <a
                      href={card.feedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#57534E] dark:text-[#A8A29E] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                    >
                      <span>JSON</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Two-Column Action Workspace: Launch Trend Wave + Join 4-Continent Network */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Trend a Story Into Continental Feeds */}
          <form
            noValidate
            onSubmit={handleLaunchTrendWave}
            className="lg:col-span-7 bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991B1B] dark:text-[#F87171]">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Push Story Into Continental User Feeds</span>
                </div>
                <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE] mt-0.5">
                  Launch Multi-Continent Story Trend Wave
                </h3>
              </div>
            </div>

            <div>
              <label
                htmlFor="trend-wave-article"
                className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
              >
                Select Dispatch to Trend *
              </label>
              <select
                id="trend-wave-article"
                value={selectedArticleId}
                onChange={(e) => setSelectedArticleId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
              >
                {articles.map((art) => (
                  <option key={art.id} value={art.id}>
                    [{art.category}] {art.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5">
                Target Continents
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TARGET_CONTINENTS_LIST.map((c) => {
                  const active = waveContinents.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleWaveContinent(c)}
                      aria-pressed={active}
                      className={`px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#141413] text-white border-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] dark:border-[#F5F3EE] font-semibold'
                          : 'bg-[#FBF9F5] dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732] hover:border-[#991B1B]'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5">
                Distribution Feed Channels
              </p>
              <div className="flex flex-wrap gap-1.5">
                {availableChannels.map((ch) => {
                  const active = waveChannels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => toggleWaveChannel(ch)}
                      aria-pressed={active}
                      className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#991B1B] text-white border-[#991B1B] dark:bg-[#DC2626] dark:border-[#DC2626] font-semibold'
                          : 'bg-[#FBF9F5] dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732]'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5">
                  Feed Priority Score Boost
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {BOOST_OPTIONS.map((val) => {
                    const active = trendScoreBoost === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setTrendScoreBoost(val)}
                        className={`px-2.5 py-1 text-xs font-mono rounded-md border tabular-nums ${
                          active
                            ? 'bg-[#141413] text-white border-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                            : 'bg-[#FBF9F5] dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732]'
                        }`}
                      >
                        +{val}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="trend-wave-note"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                >
                  Distribution Note (optional)
                </label>
                <input
                  id="trend-wave-note"
                  type="text"
                  value={waveSummaryNote}
                  onChange={(e) => setWaveSummaryNote(e.target.value)}
                  placeholder="e.g. Morning push across London, Accra, NY & Singapore"
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFECE6] dark:border-[#2C2A26]">
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#44403C] dark:text-[#D6D3CD]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triggerCrossPlatform}
                    onChange={(e) => setTriggerCrossPlatform(e.target.checked)}
                    className="accent-[#991B1B]"
                  />
                  <span>Syndicate to connected social feeds</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triggerEmailAlerts}
                    onChange={(e) => setTriggerEmailAlerts(e.target.checked)}
                    className="accent-[#991B1B]"
                  />
                  <span>Dispatch story email alerts</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={launchingWave}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>{launchingWave ? 'Trending Story…' : 'Trend Story Across Continents'}</span>
              </button>
            </div>

            {waveFeedback && (
              <div
                role="status"
                className={`flex items-start gap-2 px-3 py-2 rounded-md text-xs font-medium border ${
                  waveFeedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#166534]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1515] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {waveFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                <span>{waveFeedback.text}</span>
              </div>
            )}
          </form>

          {/* Right: Register / Onboard Follower into 4-Continent Network */}
          <form
            noValidate
            onSubmit={handleJoinNetwork}
            className="lg:col-span-5 bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-5 sm:p-6 space-y-3.5"
          >
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991B1B] dark:text-[#F87171]">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Grow Continental Reader Base</span>
              </div>
              <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE] mt-0.5">
                Register Follower in Regional Network
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cn-follower-name"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Follower Name *
                </label>
                <input
                  id="cn-follower-name"
                  type="text"
                  required
                  value={followerName}
                  onChange={(e) => setFollowerName(e.target.value)}
                  placeholder="e.g. Elena Rossi"
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>
              <div>
                <label
                  htmlFor="cn-follower-handle"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Reader Handle (optional)
                </label>
                <input
                  id="cn-follower-handle"
                  type="text"
                  value={followerHandle}
                  onChange={(e) => setFollowerHandle(e.target.value)}
                  placeholder="@elenarossi"
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5">
                Target Continent *
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {TARGET_CONTINENTS_LIST.map((c) => {
                  const active = followerContinent === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleContinentChoiceChange(c)}
                      aria-pressed={active}
                      className={`py-1.5 px-2 text-xs rounded-md border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#141413] text-white border-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] font-semibold'
                          : 'bg-[#FBF9F5] dark:bg-[#141413] text-[#44403C] dark:text-[#D6D3CD] border-[#D6D1C7] dark:border-[#3A3732]'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cn-follower-city"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  City Hub
                </label>
                <input
                  id="cn-follower-city"
                  type="text"
                  value={followerCity}
                  onChange={(e) => setFollowerCity(e.target.value)}
                  placeholder="London"
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>
              <div>
                <label
                  htmlFor="cn-follower-country"
                  className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                >
                  Country
                </label>
                <input
                  id="cn-follower-country"
                  type="text"
                  value={followerCountry}
                  onChange={(e) => setFollowerCountry(e.target.value)}
                  placeholder="United Kingdom"
                  className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cn-follower-email"
                className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
              >
                Email for Instant Story Alerts (optional)
              </label>
              <input
                id="cn-follower-email"
                type="email"
                value={followerEmail}
                onChange={(e) => setFollowerEmail(e.target.value)}
                placeholder="follower@domain.com"
                className="w-full px-3 py-1.5 text-xs bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                Followed News Desks
              </p>
              <div className="flex flex-wrap gap-1">
                {ARTICLE_CATALOGS.slice(0, 6).map((desk) => {
                  const active = followerDesks.includes(desk);
                  return (
                    <button
                      key={desk}
                      type="button"
                      onClick={() => toggleFollowerDesk(desk)}
                      className={`px-2 py-0.5 text-[11px] rounded-sm border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#141413] text-white border-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413]'
                          : 'bg-[#FBF9F5] dark:bg-[#141413] text-[#57534E] dark:text-[#A8A29E] border-[#D6D1C7] dark:border-[#3A3732]'
                      }`}
                    >
                      {desk}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={joiningNetwork}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#F5F3EE] dark:text-[#141413] dark:hover:bg-[#E5E2DC] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              <span>{joiningNetwork ? 'Joining Network…' : `Follow in ${followerContinent} Network`}</span>
            </button>

            {joinFeedback && (
              <div
                role="status"
                className={`flex items-start gap-2 px-3 py-2 rounded-md text-xs font-medium border ${
                  joinFeedback.type === 'success'
                    ? 'bg-[#F0FDF4] dark:bg-[#0E2416] text-[#14532D] dark:text-[#86EFAC] border-[#BBF7D0] dark:border-[#166534]'
                    : 'bg-[#FEF2F2] dark:bg-[#2A1515] text-[#991B1B] dark:text-[#FCA5A5] border-[#FECACA] dark:border-[#7F1D1D]'
                }`}
              >
                {joinFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                <span>{joinFeedback.text}</span>
              </div>
            )}
          </form>
        </div>

        {/* Live Continental Trending Feed Preview */}
        <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFECE6] dark:border-[#2C2A26]">
            <div>
              <h3 className="font-serif text-xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                Live {previewContinent} Reader Trending Feed
              </h3>
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E] mt-0.5">
                Stories ranked by regional relevance, active continental trend wave boosts, recency, and reader engagement.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Preview continental story feeds"
              className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#0D0D0C] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
            >
              {TARGET_CONTINENTS_LIST.map((c) => {
                const active = previewContinent === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPreviewContinent(c)}
                    className={`px-3 py-1 text-xs rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] shadow-xs font-semibold'
                        : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-[#EFECE6] dark:divide-[#2C2A26]">
            {(activeContinentCard?.topStories ?? []).slice(0, 6).map((story) => (
              <div
                key={`${story.continent}-${story.id}`}
                className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                    <span className="font-bold text-[#991B1B] dark:text-[#F87171]">
                      #{story.feedRank} in {story.continent}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Score {story.trendScore}</span>
                    {story.waveBoost > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#14532D] dark:text-[#4ADE80]">
                          Wave Boost +{story.waveBoost}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{story.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{story.bureau}</span>
                    <span aria-hidden="true">·</span>
                    <span>{story.views.toLocaleString()} views</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openArticleFromRanked(story)}
                    className="text-left font-serif text-base font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] transition-colors"
                  >
                    {story.title}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openArticleFromRanked(story)}
                    className="px-2.5 py-1 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] whitespace-nowrap"
                  >
                    Open Story
                  </button>
                  <button
                    type="button"
                    disabled={engagingStoryKey === `${story.id}:trend_upvote`}
                    onClick={() => void handleStoryEngage(story, 'trend_upvote')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#991B1B] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                  >
                    <TrendingUp className="w-3 h-3" />
                    <span>Upvote Trend</span>
                  </button>
                  <button
                    type="button"
                    disabled={engagingStoryKey === `${story.id}:share`}
                    onClick={() => void handleStoryEngage(story, 'share')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] disabled:opacity-60 whitespace-nowrap"
                  >
                    <Share2 className="w-3 h-3" />
                    <span>Share to Feed</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Follower Roster & Active Trend Waves Log */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                4-Continent Follower Roster
              </h3>
              <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                {(data?.followers.length ?? 0)} server · {cloudFollowers.length} cloud
              </span>
            </div>
            {(data?.followers.length ?? 0) === 0 ? (
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                No regional followers registered yet. Use the registration form above to add followers across Europe, Africa, America, and Asia.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE6] dark:divide-[#2C2A26] max-h-64 overflow-y-auto">
                {(data?.followers ?? []).slice(0, 15).map((flw) => (
                  <div key={flw.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                        {flw.displayName}{' '}
                        <span className="font-mono font-normal text-[#57534E] dark:text-[#A8A29E]">
                          {flw.handle}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                        {flw.continent} · {flw.city}, {flw.country} · {flw.preferredDesks.join(', ')}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[#14532D] dark:text-[#4ADE80] shrink-0">
                      {flw.emailSubscribed ? 'Feed + Email' : 'Feed Active'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-bold text-[#141413] dark:text-[#F5F3EE]">
                Recent Continental Trend Waves
              </h3>
              <span className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E] tabular-nums">
                {(data?.trendWaves.length ?? 0)} server · {cloudWaves.length} cloud
              </span>
            </div>
            {(data?.trendWaves.length ?? 0) === 0 ? (
              <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                No manual continental trend waves launched yet. Select any story on the left to promote it across Europe, Africa, America, and Asia feeds.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE6] dark:divide-[#2C2A26] max-h-64 overflow-y-auto">
                {(data?.trendWaves ?? []).slice(0, 12).map((wave) => (
                  <div key={wave.id} className="py-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#141413] dark:text-[#F5F3EE] line-clamp-1">
                        {wave.articleTitle}
                      </span>
                      <span className="font-mono text-[11px] text-[#991B1B] dark:text-[#F87171] shrink-0 tabular-nums">
                        +{wave.trendScoreBoost}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">
                      {wave.continents.join(', ')} · {wave.channels.slice(0, 2).join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
