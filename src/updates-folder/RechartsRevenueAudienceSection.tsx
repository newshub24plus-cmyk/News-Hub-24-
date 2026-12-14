import { Eye, RefreshCw, TrendingUp, Users, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { CreatorProfileDashboardResponse } from './CreatorProfileDashboardSection';
import { apiFetch, safeReadJsonOrNull } from '../lib/safeJson';

export interface RechartsDailyTrendPoint {
  date: string;
  label: string;
  verifiedRevenueUsd: number;
  walletInflowUsd: number;
  commercialRevenueUsd: number;
  totalDailyRevenueUsd: number;
  cumulativeRevenueUsd: number;
  revenueGrowthPct: number;
  verifiedTxCount: number;
  watchSeconds: number;
  watchHours: number;
  creatorSupportUsd: number;
  dailyViews: number;
  audienceReached: number;
  cumulativeAudienceReached: number;
}

export interface RechartsRevenueAudienceResponse {
  generatedAt: string;
  windowDays: number;
  days: RechartsDailyTrendPoint[];
  totals: {
    totalVerifiedRevenueUsd: number;
    totalRevenue30dUsd: number;
    openingBaselineUsd: number;
    cumulativeEndUsd: number;
    revenueGrowth30dPct: number;
    walletBalanceUsd: number;
    totalWatchHours: number;
    totalWatchMinutes: number;
    activeVerifiedDays: number;
    creatorSharePercent: number;
    totalDailyViews30d: number;
    totalAudienceReached30d: number;
    allTimeAudienceReached: number;
    totalViewsAllTime: number;
    totalFollowers: number;
    emailSubscribersCount: number;
    engagementRatePct: number;
    healthyScorePct: number;
  };
}

type RechartsViewMode = 'growth_audience' | 'cumulative_pct' | 'daily_views';

interface RechartsRevenueAudienceSectionProps {
  creatorProfile?: CreatorProfileDashboardResponse | null;
  externalRefreshKey?: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    dataKey?: string;
    payload?: RechartsDailyTrendPoint;
  }>;
  label?: string;
  viewMode: RechartsViewMode;
}

function BroadsheetTrendTooltip({ active, payload, label, viewMode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="bg-[#FBF9F5] dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md px-3.5 py-2.5 shadow-lg text-xs min-w-[215px]">
      <div className="font-mono font-semibold text-[#141413] dark:text-[#F5F3EE] pb-1.5 mb-1.5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-4">
        <span>{label}</span>
        <span className="text-[11px] text-[#57534E] dark:text-[#A8A29E]">{row.date}</span>
      </div>

      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#57534E] dark:text-[#A8A29E]">Cumulative Rev:</span>
          <span className="font-semibold text-[#14532D] dark:text-[#4ADE80]">
            ${row.cumulativeRevenueUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#57534E] dark:text-[#A8A29E]">Daily Inflow:</span>
          <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">
            +${row.totalDailyRevenueUsd.toFixed(2)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#57534E] dark:text-[#A8A29E]">Growth Rate:</span>
          <span className="font-semibold text-[#14532D] dark:text-[#4ADE80]">
            +{row.revenueGrowthPct.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
          <span className="text-[#57534E] dark:text-[#A8A29E]">
            {viewMode === 'cumulative_pct' ? '30d Cumul. Reach:' : 'Audience Reached:'}
          </span>
          <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
            {(viewMode === 'cumulative_pct'
              ? row.cumulativeAudienceReached
              : row.audienceReached
            ).toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#57534E] dark:text-[#A8A29E]">Daily Views:</span>
          <span className="text-[#44403C] dark:text-[#D6D3CD]">{row.dailyViews.toLocaleString()}</span>
        </div>
      </div>
    </div>
  );
}

export function RechartsRevenueAudienceSection({
  creatorProfile = null,
  externalRefreshKey = 0
}: RechartsRevenueAudienceSectionProps) {
  const [data, setData] = useState<RechartsRevenueAudienceResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<RechartsViewMode>('growth_audience');

  const fetchTrends = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/analytics/revenue-watch-trends', { cache: 'no-store' });
      const json = await safeReadJsonOrNull<RechartsRevenueAudienceResponse>(res);
      if (json) {
        setData(json);
      }
    } catch {
      // Keep existing state safely on network hiccup
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTrends();
  }, [fetchTrends, externalRefreshKey]);

  const days = useMemo(() => data?.days ?? [], [data]);
  const totals = data?.totals;

  const audienceReachedMetric =
    creatorProfile?.audienceStats.audienceReached ?? totals?.allTimeAudienceReached ?? 0;
  const totalViewsMetric =
    creatorProfile?.audienceStats.totalViews ?? totals?.totalViewsAllTime ?? 0;
  const totalFollowersMetric =
    creatorProfile?.audienceStats.totalFollowers ?? totals?.totalFollowers ?? 0;
  const emailSubscribersMetric =
    creatorProfile?.audienceStats.emailSubscribersCount ?? totals?.emailSubscribersCount ?? 0;
  const engagementRateMetric =
    creatorProfile?.audienceStats.engagementRatePct ?? totals?.engagementRatePct ?? 0;

  return (
    <div
      id="recharts-revenue-audience"
      className="p-6 sm:p-8 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-lg mb-8 space-y-6"
    >
      {/* Header & Mode Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
        <div>
          <p className="text-xs font-semibold text-[#14532D] dark:text-[#4ADE80] mb-1 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Recharts 30-Day Revenue Growth &amp; Audience Reached</span>
          </p>
          <h3 className="font-serif text-xl sm:text-2xl font-bold text-[#141413] dark:text-[#F5F3EE]">
            30-Day Revenue Growth Trends vs. Audience Reached
          </h3>
          <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1 max-w-2xl">
            Rolling 30-day verified revenue accumulation and growth trajectory charted directly alongside total audience reach, story/reel views, and follower alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Select Recharts revenue growth view"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
          >
            {(
              [
                { key: 'growth_audience', label: 'Revenue Growth & Reach' },
                { key: 'cumulative_pct', label: 'Growth % Curve' },
                { key: 'daily_views', label: 'Daily Inflow & Views' }
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(tab.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#242320] text-[#141413] dark:text-[#F5F3EE] shadow-xs font-semibold'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void fetchTrends()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Strip: Revenue Growth + Existing Audience Reached Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-[#FBF9F5] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <div className="flex items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
            <span>30d Cumulative Revenue</span>
            <Wallet className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" />
          </div>
          <div className="font-serif text-xl sm:text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] font-mono tabular-nums">
            ${(totals?.cumulativeEndUsd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#14532D] dark:text-[#4ADE80] mt-0.5">
            +${(totals?.totalRevenue30dUsd ?? 0).toFixed(2)} in 30d ({(totals?.revenueGrowth30dPct ?? 0).toFixed(1)}% growth)
          </div>
        </div>

        <div className="p-4 bg-[#FBF9F5] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <div className="flex items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
            <span>Audience Reached</span>
            <Eye className="w-3.5 h-3.5 text-[#991B1B] dark:text-[#F87171]" />
          </div>
          <div className="font-serif text-xl sm:text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] font-mono tabular-nums">
            {audienceReachedMetric.toLocaleString()}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E] mt-0.5">
            {(totals?.totalAudienceReached30d ?? 0).toLocaleString()} reached in 30d window
          </div>
        </div>

        <div className="p-4 bg-[#FBF9F5] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <div className="flex items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
            <span>Total Views &amp; Engagement</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#92400E] dark:text-[#FBBF24]" />
          </div>
          <div className="font-serif text-xl sm:text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] font-mono tabular-nums">
            {totalViewsMetric.toLocaleString()}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E] mt-0.5">
            {engagementRateMetric.toFixed(2)}% engagement · {(totals?.totalDailyViews30d ?? 0).toLocaleString()} 30d views
          </div>
        </div>

        <div className="p-4 bg-[#FBF9F5] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md">
          <div className="flex items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#A8A29E] mb-1">
            <span>Followers &amp; Subscribers</span>
            <Users className="w-3.5 h-3.5 text-[#141413] dark:text-[#F5F3EE]" />
          </div>
          <div className="font-serif text-xl sm:text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] font-mono tabular-nums">
            {totalFollowersMetric.toLocaleString()}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#57534E] dark:text-[#A8A29E] mt-0.5">
            {emailSubscribersMetric.toLocaleString()} email alerts · {totals?.activeVerifiedDays ?? 0} active rev days
          </div>
        </div>
      </div>

      {/* Recharts Interactive Chart */}
      <div className="w-full min-w-0">
        {loading && !data ? (
          <div className="h-80 w-full bg-[#F5F2EB] dark:bg-[#1C1B19] rounded-md animate-pulse" />
        ) : (
          <div className="h-80 sm:h-96 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'growth_audience' ? (
                <ComposedChart data={days} margin={{ top: 12, right: 16, left: 6, bottom: 8 }}>
                  <defs>
                    <linearGradient id="nh24CumRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14532D" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#14532D" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" opacity={0.6} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    interval={4}
                    axisLine={{ stroke: '#D6D1C7' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 11, fill: '#14532D' }}
                    tickFormatter={(v: number) => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 11, fill: '#991B1B' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip content={<BroadsheetTrendTooltip viewMode={viewMode} />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="cumulativeRevenueUsd"
                    name="Cumulative Revenue (USD)"
                    stroke="#14532D"
                    strokeWidth={2.2}
                    fill="url(#nh24CumRevGrad)"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="totalDailyRevenueUsd"
                    name="Daily Inflow (USD)"
                    fill="#991B1B"
                    radius={[2, 2, 0, 0]}
                    barSize={10}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="audienceReached"
                    name="Daily Audience Reached"
                    stroke="#D97706"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </ComposedChart>
              ) : viewMode === 'cumulative_pct' ? (
                <ComposedChart data={days} margin={{ top: 12, right: 16, left: 6, bottom: 8 }}>
                  <defs>
                    <linearGradient id="nh24GrowthPctGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#991B1B" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#991B1B" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" opacity={0.6} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    interval={4}
                    axisLine={{ stroke: '#D6D1C7' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 11, fill: '#991B1B' }}
                    tickFormatter={(v: number) => `${v}%`}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 11, fill: '#14532D' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`)}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip content={<BroadsheetTrendTooltip viewMode={viewMode} />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="revenueGrowthPct"
                    name="Revenue Growth (% vs. Opening)"
                    stroke="#991B1B"
                    strokeWidth={2.2}
                    fill="url(#nh24GrowthPctGrad)"
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="cumulativeAudienceReached"
                    name="30d Cumulative Audience Reached"
                    stroke="#14532D"
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </ComposedChart>
              ) : (
                <ComposedChart data={days} margin={{ top: 12, right: 16, left: 6, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E2DC" opacity={0.6} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    interval={4}
                    axisLine={{ stroke: '#D6D1C7' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 11, fill: '#14532D' }}
                    tickFormatter={(v: number) => `$${v}`}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 11, fill: '#44403C' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip content={<BroadsheetTrendTooltip viewMode={viewMode} />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="totalDailyRevenueUsd"
                    name="Daily Revenue Inflow (USD)"
                    fill="#14532D"
                    radius={[2, 2, 0, 0]}
                    barSize={12}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="dailyViews"
                    name="Daily Story & Reel Views"
                    stroke="#991B1B"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="audienceReached"
                    name="Audience Reached"
                    stroke="#D97706"
                    strokeWidth={1.8}
                    strokeDasharray="4 2"
                    dot={false}
                  />
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
