import fs from 'node:fs';
import path from 'node:path';
import type { CommunityFollowerRecord } from './communityAndSyndication.ts';

export type TargetContinent = 'Europe' | 'Africa' | 'America' | 'Asia';

export const TARGET_CONTINENTS: readonly TargetContinent[] = [
  'Europe',
  'Africa',
  'America',
  'Asia'
];

export type ContinentalSlug = 'europe' | 'africa' | 'america' | 'asia';

export const CONTINENT_BY_SLUG: Record<ContinentalSlug, TargetContinent> = {
  europe: 'Europe',
  africa: 'Africa',
  america: 'America',
  asia: 'Asia'
};

export const SLUG_BY_CONTINENT: Record<TargetContinent, ContinentalSlug> = {
  Europe: 'europe',
  Africa: 'africa',
  America: 'america',
  Asia: 'asia'
};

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

export interface ContinentalMetricsBucket {
  feedImpressions: number;
  storyClicks: number;
  storyShares: number;
  trendUpvotes: number;
  lastActivityAt: string | null;
}

export interface ContinentalNetworkState {
  followers: ContinentalFollowerProfile[];
  trendWaves: ContinentalTrendWaveRecord[];
  articleBoostsByContinent: Record<string, Partial<Record<TargetContinent, number>>>;
  metricsByContinent: Record<TargetContinent, ContinentalMetricsBucket>;
  recentActivity: ContinentalFeedActivityItem[];
  updatedAt: string;
}

export interface NetworkStorySource {
  id: string;
  slug: string;
  title: string;
  deck: string;
  category: string;
  tier: 'lead' | 'featured' | 'wire';
  breaking?: boolean;
  views: number;
  kicker: string;
  author: string;
  bureau: string;
  publishedAt: string;
  displayDate: string;
  readTime: string;
  regionFocus?: string;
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

export const CONTINENTAL_HUBS: ContinentalRegionalHub[] = [
  {
    id: 'hub-europe-london-geneva',
    continent: 'Europe',
    city: 'London & Geneva',
    country: 'United Kingdom & Switzerland',
    timezoneUtc: 'UTC+0 / UTC+1',
    primaryLanguages: ['EN', 'FR', 'DE', 'PL'],
    priorityDesks: ['World', 'Economy', 'Climate', 'Technology', 'Investigations'],
    feedUrl: '/api/continental-network/feed/europe',
    rssUrl: '/rss/europe.xml'
  },
  {
    id: 'hub-europe-rotterdam-warsaw',
    continent: 'Europe',
    city: 'Rotterdam, Zurich & Warsaw',
    country: 'Netherlands, Switzerland & Poland',
    timezoneUtc: 'UTC+1',
    primaryLanguages: ['EN', 'NL', 'DE', 'PL'],
    priorityDesks: ['Economy', 'Technology', 'World', 'Climate'],
    feedUrl: '/api/continental-network/feed/europe',
    rssUrl: '/rss/europe.xml'
  },
  {
    id: 'hub-africa-accra-lagos',
    continent: 'Africa',
    city: 'Accra & Lagos',
    country: 'Ghana & Nigeria',
    timezoneUtc: 'UTC+0 / UTC+1',
    primaryLanguages: ['EN', 'FR', 'TW', 'YO'],
    priorityDesks: ['World', 'Economy', 'Black History', 'Politics', 'Sports'],
    feedUrl: '/api/continental-network/feed/africa',
    rssUrl: '/rss/africa.xml'
  },
  {
    id: 'hub-africa-nairobi-joburg',
    continent: 'Africa',
    city: 'Nairobi & Johannesburg',
    country: 'Kenya & South Africa',
    timezoneUtc: 'UTC+2 / UTC+3',
    primaryLanguages: ['EN', 'SW', 'ZU'],
    priorityDesks: ['Economy', 'Climate', 'Technology', 'Black History'],
    feedUrl: '/api/continental-network/feed/africa',
    rssUrl: '/rss/africa.xml'
  },
  {
    id: 'hub-america-ny-toronto',
    continent: 'America',
    city: 'New York & Toronto',
    country: 'United States & Canada',
    timezoneUtc: 'UTC-5 / UTC-4',
    primaryLanguages: ['EN', 'ES', 'FR'],
    priorityDesks: ['Economy', 'Technology', 'Politics', 'Commercials & Ads', 'Entertainment'],
    feedUrl: '/api/continental-network/feed/america',
    rssUrl: '/rss/america.xml'
  },
  {
    id: 'hub-america-saopaulo-mexico',
    continent: 'America',
    city: 'São Paulo & Mexico City',
    country: 'Brazil & Mexico',
    timezoneUtc: 'UTC-6 / UTC-3',
    primaryLanguages: ['PT', 'ES', 'EN'],
    priorityDesks: ['World', 'Climate', 'Sports', 'Economy'],
    feedUrl: '/api/continental-network/feed/america',
    rssUrl: '/rss/america.xml'
  },
  {
    id: 'hub-asia-singapore-tokyo',
    continent: 'Asia',
    city: 'Singapore & Tokyo',
    country: 'Singapore & Japan',
    timezoneUtc: 'UTC+8 / UTC+9',
    primaryLanguages: ['EN', 'JA', 'ZH', 'MS'],
    priorityDesks: ['Technology', 'Economy', 'World', 'Climate'],
    feedUrl: '/api/continental-network/feed/asia',
    rssUrl: '/rss/asia.xml'
  },
  {
    id: 'hub-asia-dubai-mumbai',
    continent: 'Asia',
    city: 'Dubai & Mumbai',
    country: 'United Arab Emirates & India',
    timezoneUtc: 'UTC+4 / UTC+5:30',
    primaryLanguages: ['EN', 'AR', 'HI'],
    priorityDesks: ['Economy', 'World', 'Sports', 'Movie Snippets'],
    feedUrl: '/api/continental-network/feed/asia',
    rssUrl: '/rss/asia.xml'
  }
];

export const CONTINENTAL_FEED_CHANNELS = [
  'Front-Page Story Feed',
  'Breaking Email Alerts',
  'Regional RSS & Google Discover',
  'Meta Social & WhatsApp Wire',
  'Android APK & Base44 App Push'
] as const;

const STATE_FILE = path.join(process.cwd(), 'server', 'continental-network.json');

function createEmptyBuckets(): Record<TargetContinent, ContinentalMetricsBucket> {
  return {
    Europe: { feedImpressions: 0, storyClicks: 0, storyShares: 0, trendUpvotes: 0, lastActivityAt: null },
    Africa: { feedImpressions: 0, storyClicks: 0, storyShares: 0, trendUpvotes: 0, lastActivityAt: null },
    America: { feedImpressions: 0, storyClicks: 0, storyShares: 0, trendUpvotes: 0, lastActivityAt: null },
    Asia: { feedImpressions: 0, storyClicks: 0, storyShares: 0, trendUpvotes: 0, lastActivityAt: null }
  };
}

export function normalizeTargetContinent(raw: unknown): TargetContinent {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'europe' || s.includes('europ')) return 'Europe';
  if (s === 'africa' || s.includes('afric')) return 'Africa';
  if (s === 'america' || s.includes('americ') || s.includes('usa') || s.includes('canada') || s.includes('latin')) {
    return 'America';
  }
  if (s === 'asia' || s.includes('asia') || s.includes('middle east') || s.includes('mena')) return 'Asia';
  return 'Africa';
}

export function resolveContinentFromCommunityContinent(
  continent: CommunityFollowerRecord['continent'] | string
): TargetContinent {
  if (continent === 'Europe') return 'Europe';
  if (continent === 'North America') return 'America';
  if (continent === 'Asia & Middle East') return 'Asia';
  if (continent === 'Africa') return 'Africa';
  return normalizeTargetContinent(continent);
}

export function toCommunityContinent(
  continent: TargetContinent
): CommunityFollowerRecord['continent'] {
  if (continent === 'Europe') return 'Europe';
  if (continent === 'America') return 'North America';
  if (continent === 'Asia') return 'Asia & Middle East';
  return 'Africa';
}

export function loadContinentalNetworkState(): ContinentalNetworkState {
  const defaults: ContinentalNetworkState = {
    followers: [],
    trendWaves: [],
    articleBoostsByContinent: {},
    metricsByContinent: createEmptyBuckets(),
    recentActivity: [],
    updatedAt: new Date().toISOString()
  };

  try {
    if (!fs.existsSync(STATE_FILE)) {
      return defaults;
    }
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<ContinentalNetworkState>;
    const buckets = createEmptyBuckets();
    if (parsed.metricsByContinent && typeof parsed.metricsByContinent === 'object') {
      for (const c of TARGET_CONTINENTS) {
        const src = parsed.metricsByContinent[c];
        if (src && typeof src === 'object') {
          buckets[c] = {
            feedImpressions: Math.max(0, Number(src.feedImpressions) || 0),
            storyClicks: Math.max(0, Number(src.storyClicks) || 0),
            storyShares: Math.max(0, Number(src.storyShares) || 0),
            trendUpvotes: Math.max(0, Number(src.trendUpvotes) || 0),
            lastActivityAt: typeof src.lastActivityAt === 'string' ? src.lastActivityAt : null
          };
        }
      }
    }

    return {
      followers: Array.isArray(parsed.followers) ? parsed.followers : [],
      trendWaves: Array.isArray(parsed.trendWaves) ? parsed.trendWaves : [],
      articleBoostsByContinent:
        parsed.articleBoostsByContinent && typeof parsed.articleBoostsByContinent === 'object'
          ? parsed.articleBoostsByContinent
          : {},
      metricsByContinent: buckets,
      recentActivity: Array.isArray(parsed.recentActivity) ? parsed.recentActivity : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : defaults.updatedAt
    };
  } catch {
    return defaults;
  }
}

export function saveContinentalNetworkState(state: ContinentalNetworkState): void {
  try {
    state.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  } catch {
    // Ignore filesystem errors gracefully
  }
}

const EUROPE_KEYWORDS = /\b(geneva|rotterdam|aberdeen|zurich|london|marseille|frankfurt|warsaw|oslo|nordic|europe|european|north sea|brussels|berlin|paris|dresden)\b/i;
const AFRICA_KEYWORDS = /\b(accra|lagos|nairobi|cairo|johannesburg|dakar|ghana|nigeria|kenya|africa|african|ecowas|afcfta|black history|mtn|ghanapay)\b/i;
const AMERICA_KEYWORDS = /\b(new york|washington|toronto|halifax|sao paulo|mexico|america|americas|latin america|u\.s\.|united states|canada|brazil|atlantic)\b/i;
const ASIA_KEYWORDS = /\b(busan|singapore|tokyo|dubai|mumbai|seoul|asia|asian|east asia|asia-pacific|asean|india|japan|gulf|middle east)\b/i;

export function computeRegionalAffinityScore(
  article: NetworkStorySource,
  continent: TargetContinent
): number {
  const haystack = `${article.title} ${article.deck} ${article.kicker} ${article.bureau} ${article.category} ${article.regionFocus || ''}`;
  let score = 10;

  if (article.regionFocus === 'Global' || article.category === 'World' || article.category === 'Economy') {
    score += 8;
  }

  if (continent === 'Europe') {
    if (EUROPE_KEYWORDS.test(haystack) || article.regionFocus === 'Europe' || article.regionFocus === 'Europe & Asia') {
      score += 22;
    }
    if (article.category === 'Climate' || article.category === 'Technology') score += 6;
  } else if (continent === 'Africa') {
    if (AFRICA_KEYWORDS.test(haystack) || article.category === 'Black History') {
      score += 24;
    }
    if (article.category === 'Economy' || article.category === 'World') score += 7;
  } else if (continent === 'America') {
    if (AMERICA_KEYWORDS.test(haystack)) {
      score += 22;
    }
    if (article.category === 'Technology' || article.category === 'Politics' || article.category === 'Commercials & Ads') {
      score += 7;
    }
  } else if (continent === 'Asia') {
    if (ASIA_KEYWORDS.test(haystack) || article.regionFocus === 'Asia' || article.regionFocus === 'Europe & Asia') {
      score += 22;
    }
    if (article.category === 'Economy' || article.category === 'Technology') score += 7;
  }

  return score;
}

export function rankStoriesForContinent(params: {
  articles: NetworkStorySource[];
  continent: TargetContinent;
  state: ContinentalNetworkState;
  reactionsByArticle: Record<string, { total?: number } | undefined>;
  baseOrigin: string;
}): ContinentalRankedStory[] {
  const slug = SLUG_BY_CONTINENT[params.continent];
  const nowMs = Date.now();

  const scored = params.articles.map((article) => {
    const reactionsCount = params.reactionsByArticle[article.id]?.total ?? 0;
    const regionalAffinity = computeRegionalAffinityScore(article, params.continent);
    const waveBoost = Number(params.state.articleBoostsByContinent[article.id]?.[params.continent] ?? 0);

    const publishedMs = Date.parse(article.publishedAt || '') || nowMs;
    const ageHours = Math.max(1, (nowMs - publishedMs) / (1000 * 60 * 60));
    const recencyWeight = Math.max(2, Math.round(32 / Math.pow(ageHours / 24 + 1, 0.45)));
    const engagementWeight = Math.min(35, Math.round(Math.log10((article.views || 1) + 10) * 8) + reactionsCount * 2);
    const breakingBonus = article.breaking ? 12 : article.tier === 'lead' ? 10 : article.tier === 'featured' ? 6 : 0;

    const trendScore = Number((regionalAffinity + waveBoost + recencyWeight + engagementWeight + breakingBonus).toFixed(1));
    const matchingWaves = params.state.trendWaves.filter(
      (w) => w.articleId === article.id && w.continents.includes(params.continent)
    );
    const activeChannels =
      matchingWaves.length > 0
        ? Array.from(new Set(matchingWaves.flatMap((w) => w.channels))).slice(0, 5)
        : ['Front-Page Story Feed', 'Regional RSS & Google Discover'];

    return {
      id: article.id,
      slug: article.slug,
      title: article.title,
      deck: article.deck,
      category: article.category,
      kicker: article.kicker,
      author: article.author,
      bureau: article.bureau,
      publishedAt: article.publishedAt,
      displayDate: article.displayDate,
      readTime: article.readTime,
      breaking: Boolean(article.breaking),
      views: article.views || 0,
      reactionsCount,
      continent: params.continent,
      trendScore,
      waveBoost,
      regionalAffinity,
      feedRank: 0,
      trackedUrl: `${params.baseOrigin}/?story=${encodeURIComponent(article.slug)}&utm_continent=${slug}&utm_medium=continental_feed`,
      activeChannels
    };
  });

  scored.sort((a, b) => b.trendScore - a.trendScore || b.views - a.views);
  return scored.map((item, idx) => ({ ...item, feedRank: idx + 1 }));
}

export function mergeFollowersAcrossContinents(params: {
  networkFollowers: ContinentalFollowerProfile[];
  communityFollowers: CommunityFollowerRecord[];
}): {
  mergedFollowers: ContinentalFollowerProfile[];
  countsByContinent: Record<TargetContinent, number>;
  verifiedByContinent: Record<TargetContinent, number>;
} {
  const seenKeys = new Set<string>();
  const merged: ContinentalFollowerProfile[] = [];

  for (const nf of params.networkFollowers) {
    const key = nf.handle.toLowerCase();
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      merged.push(nf);
    }
  }

  for (const cf of params.communityFollowers) {
    const key = cf.handle.toLowerCase();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const mappedContinent = resolveContinentFromCommunityContinent(cf.continent);
    const defaultCity =
      mappedContinent === 'Europe'
        ? 'London'
        : mappedContinent === 'America'
          ? 'New York'
          : mappedContinent === 'Asia'
            ? 'Singapore'
            : 'Accra';
    merged.push({
      id: cf.id,
      ownerUid: cf.ownerUid,
      displayName: cf.displayName,
      handle: cf.handle,
      continent: mappedContinent,
      country: cf.country,
      city: defaultCity,
      preferredDesks: cf.preferredDesks,
      feedChannels: ['Front-Page Story Feed', 'Breaking Email Alerts'],
      emailSubscribed: false,
      status: cf.status,
      verifiedMember: cf.verifiedMember,
      joinedAt: cf.joinedAt,
      updatedAt: cf.updatedAt
    });
  }

  const countsByContinent: Record<TargetContinent, number> = {
    Europe: 0,
    Africa: 0,
    America: 0,
    Asia: 0
  };
  const verifiedByContinent: Record<TargetContinent, number> = {
    Europe: 0,
    Africa: 0,
    America: 0,
    Asia: 0
  };

  for (const f of merged) {
    if (f.status !== 'following') continue;
    countsByContinent[f.continent] += 1;
    if (f.verifiedMember) {
      verifiedByContinent[f.continent] += 1;
    }
  }

  return { mergedFollowers: merged, countsByContinent, verifiedByContinent };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildContinentalRssXml(params: {
  continent: TargetContinent;
  rankedStories: ContinentalRankedStory[];
  baseOrigin: string;
  primaryDomain: string;
}): string {
  const slug = SLUG_BY_CONTINENT[params.continent];
  const channelLink = `${params.baseOrigin}/?region=${slug}`;
  const selfFeedUrl = `${params.baseOrigin}/rss/${slug}.xml`;

  const itemsXml = params.rankedStories
    .slice(0, 25)
    .map((story) => {
      const pubDate = new Date(story.publishedAt || Date.now()).toUTCString();
      return `    <item>
      <title>${escapeXml(`[#${story.feedRank} Trending in ${params.continent}] ${story.title}`)}</title>
      <link>${escapeXml(story.trackedUrl)}</link>
      <guid isPermaLink="true">${escapeXml(story.trackedUrl)}</guid>
      <category>${escapeXml(story.category)}</category>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(`${story.deck} (Trend Score: ${story.trendScore} · Bureau: ${story.bureau})`)}</description>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`News Hub 24+ — ${params.continent} Trending Feed`)}</title>
    <link>${escapeXml(channelLink)}</link>
    <atom:link href="${escapeXml(selfFeedUrl)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(`Verified trending stories ranked for followers across ${params.continent} from ${params.primaryDomain}.`)}</description>
    <language>en</language>
    <lastBuildDate>${escapeXml(new Date().toUTCString())}</lastBuildDate>
${itemsXml}
  </channel>
</rss>`;
}
