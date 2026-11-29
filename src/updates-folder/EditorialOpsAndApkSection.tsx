import { Check, Copy, Download, ExternalLink, Lock, ShieldAlert, Smartphone, Settings } from 'lucide-react';
import type { FormEvent } from 'react';
import { EditorialImage } from '../components/EditorialImage';
import { AGENCY_CAPABILITIES, AGENCY_METRICS } from '../data/newsData';
import { OfficialDomainSection, type DomainConfigResponse, type DomainConfigState } from './OfficialDomainSection';
import {
  SearchVisibilityDiagnostics,
  type SearchVisibilityAuditResponse
} from './SearchVisibilityDiagnostics';

export interface ApkInfoState {
  filename: string;
  version: string;
  versionCode: number;
  packageId: string;
  minAndroid: string;
  sizeBytes: number;
  sizeFormatted: string;
  sha256: string;
  downloadUrl: string;
  releasedAt: string;
  downloadsCount: number;
}

export interface SearchIndexStatusState {
  canonicalOrigin: string;
  base44AppUrl?: string;
  indexNowKey?: string;
  indexNowKeyUrl?: string;
  sitemapIndexUrl?: string;
  indexedEngines: Array<{
    engine: string;
    bot: string;
    policy: string;
    sitemap: string;
  }>;
  endpoints: Array<{
    label: string;
    path: string;
    url: string;
  }>;
  structuredDataSchemas: string[];
}

export interface SearchSubmitState {
  submittedAt: string;
  canonicalOrigin: string;
  urlsSubmitted: number;
  indexNow: {
    attempted: boolean;
    status: number | null;
    accepted: boolean;
    detail: string;
  };
  webmasterConsoles: Array<{
    name: string;
    url: string;
    sitemapToSubmit: string;
  }>;
}

interface EditorialOpsAndApkSectionProps {
  apkInfo: ApkInfoState;
  apkInfoLoading: boolean;
  hashCopied: boolean;
  onCopyChecksum: () => void;
  onApkDownloadClick: () => void;
  onOpenApkInspection: () => void;
  domainConfig: DomainConfigResponse | null;
  onDomainUpdated: (nextConfig: DomainConfigState) => void;
  onInspectEndpoint: (target: { path: string; label: string }) => void;
  onOpenSeoSettings: () => void;
  submittingSearchEngines: boolean;
  onSubmitToSearchEngines: () => void;
  searchSubmitError: string | null;
  searchSubmitResult: SearchSubmitState | null;
  searchVisibilityAudit: SearchVisibilityAuditResponse | null;
  onRefreshSearchVisibilityAudit: () => Promise<void>;
  onSearchVisibilityAuditUpdated: (next: SearchVisibilityAuditResponse) => void;
  searchStatus: SearchIndexStatusState | null;
  onOpenTipBot: () => void;
  formName: string;
  onFormNameChange: (val: string) => void;
  formEmail: string;
  onFormEmailChange: (val: string) => void;
  formOrg: string;
  onFormOrgChange: (val: string) => void;
  formType: string;
  onFormTypeChange: (val: string) => void;
  formMessage: string;
  onFormMessageChange: (val: string) => void;
  formSubmitting: boolean;
  formError: string | null;
  formReceipt: { referenceId: string; message: string } | null;
  onPressSubmit: (e: FormEvent) => void;
}

export function EditorialOpsAndApkSection({
  apkInfo,
  apkInfoLoading,
  hashCopied,
  onCopyChecksum,
  onApkDownloadClick,
  onOpenApkInspection,
  domainConfig,
  onDomainUpdated,
  onInspectEndpoint,
  onOpenSeoSettings,
  submittingSearchEngines,
  onSubmitToSearchEngines,
  searchSubmitError,
  searchSubmitResult,
  searchVisibilityAudit,
  onRefreshSearchVisibilityAudit,
  onSearchVisibilityAuditUpdated,
  searchStatus,
  onOpenTipBot,
  formName,
  onFormNameChange,
  formEmail,
  onFormEmailChange,
  formOrg,
  onFormOrgChange,
  formType,
  onFormTypeChange,
  formMessage,
  onFormMessageChange,
  formSubmitting,
  formError,
  formReceipt,
  onPressSubmit
}: EditorialOpsAndApkSectionProps) {
  return (
    <>
      {/* VISIBLE ANDROID APK DOWNLOAD & VERIFICATION */}
      <section id="android-apk" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-white dark:bg-[#141413]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#991B1B] dark:text-[#F87171] font-semibold mb-2">
                  <Smartphone className="w-4 h-4" />
                  <span>Direct Android Package Distribution</span>
                </div>
                <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-4">
                  Download the Official News Hub 24+ APK
                </h2>
                <p className="text-sm sm:text-base text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-6">
                  Install the standalone Android newsreader directly from News Hub 24+ with zero third-party store tracking, instant breaking wire alerts, and offline morning edition caching.
                </p>
              </div>

              <figure>
                <div className="overflow-hidden rounded-md border border-[#E5E2DC] dark:border-[#2C2A26] bg-[#EFECE6] dark:bg-[#1F1E1B]">
                  <EditorialImage
                    imageKey="apk_mobile_showcase"
                    alt="News Hub 24+ Android mobile application alongside print broadsheet"
                    className="aspect-[4/3]"
                  />
                </div>
                <figcaption className="mt-2.5 text-xs font-serif italic text-[#57534E] dark:text-[#A8A29E]">
                  Fig. 5 — News Hub 24+ Android Edition ({apkInfo.filename}) engineered for rapid field reading.
                </figcaption>
              </figure>
            </div>

            <div className="lg:col-span-6 flex flex-col justify-between bg-[#FBF9F5] dark:bg-[#1C1B19] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg p-6 sm:p-8">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                  <div>
                    <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">Visible Package File</p>
                    <p className="font-mono text-base sm:text-lg font-semibold text-[#141413] dark:text-[#F5F3EE] break-all">
                      {apkInfo.filename}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#14532D] dark:text-[#4ADE80] font-semibold">
                    {apkInfoLoading ? 'Verifying…' : 'Verified Binary Ready'}
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-xs mb-6">
                  <div className="pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <dt className="text-[#57534E] dark:text-[#A8A29E] mb-0.5">Application Package ID</dt>
                    <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE]">{apkInfo.packageId}</dd>
                  </div>
                  <div className="pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <dt className="text-[#57534E] dark:text-[#A8A29E] mb-0.5">Release Version</dt>
                    <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                      v{apkInfo.version} (Build {apkInfo.versionCode})
                    </dd>
                  </div>
                  <div className="pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <dt className="text-[#57534E] dark:text-[#A8A29E] mb-0.5">Archive Size</dt>
                    <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                      {apkInfo.sizeFormatted} ({apkInfo.sizeBytes.toLocaleString()} bytes)
                    </dd>
                  </div>
                  <div className="pb-3 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <dt className="text-[#57534E] dark:text-[#A8A29E] mb-0.5">Minimum OS &amp; Downloads</dt>
                    <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                      {apkInfo.minAndroid} · {apkInfo.downloadsCount.toLocaleString()} installs
                    </dd>
                  </div>
                </dl>

                <div className="mb-6">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E]">SHA-256 Package Checksum</span>
                    <button
                      type="button"
                      onClick={onCopyChecksum}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                    >
                      {hashCopied ? <Check className="w-3.5 h-3.5 text-[#14532D] dark:text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{hashCopied ? 'Copied' : 'Copy Hash'}</span>
                    </button>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md font-mono text-[11px] text-[#292524] dark:text-[#D6D3CD] break-all select-all">
                    {apkInfo.sha256}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-3">
                  <a
                    href={apkInfo.downloadUrl}
                    download={apkInfo.filename}
                    onClick={onApkDownloadClick}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download {apkInfo.filename}</span>
                  </a>
                  <button
                    type="button"
                    onClick={onOpenApkInspection}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:bg-[#F5F2EB] dark:hover:bg-[#2E2C28] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Inspect Package &amp; Changelog</span>
                  </button>
                </div>

                <p className="text-xs text-[#57534E] dark:text-[#A8A29E] leading-relaxed">
                  Direct URL: <span className="font-mono text-[#141413] dark:text-[#F5F3EE]">{apkInfo.downloadUrl}</span> · View full{' '}
                  <button
                    type="button"
                    onClick={onOpenApkInspection}
                    className="underline text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171]"
                  >
                    release history &amp; archive entries
                  </button>
                  {' · '}
                  <a
                    href="#security-defense"
                    className="underline text-[#14532D] dark:text-[#4ADE80] hover:text-[#166534]"
                  >
                    Verify Virus &amp; APK Integrity Audit
                  </a>
                  .
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MEDIA AGENCY CAPABILITIES, SEARCH ENGINE HOSTING & PRESS DESK */}
      <section id="agency" className="border-t border-[#E5E2DC] dark:border-[#2C2A26] bg-[#FBF9F5] dark:bg-[#0D0D0C]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-16">
          {/* 4-Column Agency Proof Strip */}
          <div className="pb-10 border-b border-[#E5E2DC] dark:border-[#2C2A26] grid grid-cols-2 lg:grid-cols-4 gap-6">
            {AGENCY_METRICS.map((metric) => (
              <div key={metric.label}>
                <p className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] tabular-nums">
                  {metric.value}
                </p>
                <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] mt-1">{metric.label}</p>
              </div>
            ))}
          </div>

          {/* Agency Capabilities */}
          <div>
            <div className="max-w-2xl mb-10">
              <p className="text-xs font-semibold text-[#991B1B] dark:text-[#F87171] mb-2">News Hub 24+ Media Agency</p>
              <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-3">
                Editorial Services &amp; Search-Indexed Distribution
              </h2>
              <p className="text-sm sm:text-base text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                We combine independent field reporting with structured search-engine architecture so every dispatch, bureau dossier, and mobile release is discoverable across global search platforms.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {AGENCY_CAPABILITIES.map((cap) => (
                <div
                  key={cap.index}
                  className="p-6 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col justify-between"
                >
                  <div>
                    <p className="font-serif text-lg font-semibold text-[#141413] dark:text-[#F5F3EE] mb-2">
                      <span className="text-[#991B1B] dark:text-[#F87171] mr-2 font-mono text-sm">{cap.index}</span>
                      {cap.title}
                    </p>
                    <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed mb-4">
                      {cap.description}
                    </p>
                  </div>
                  <p className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] pt-3 border-t border-[#F0EDE6] dark:border-[#2C2A26]">
                    Deliverable: <span className="text-[#141413] dark:text-[#F5F3EE]">{cap.deliverable}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>

          <OfficialDomainSection
            data={domainConfig}
            onUpdated={onDomainUpdated}
            onInspectEndpoint={onInspectEndpoint}
          />

          {/* Search Engine Hosting & Crawler Endpoints + Press Contact Form */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-8 border-t border-[#E5E2DC] dark:border-[#2C2A26]">
            {/* Left: Search Engine Indexing Status */}
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                <div>
                  <h3 className="font-serif text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-2">
                    Global Search Engine Hosting &amp; Crawler Index
                  </h3>
                  <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed max-w-xl">
                    News Hub 24+.com exposes standards-compliant crawl directives, XML Sitemap Indexes, Google News sitemaps, OpenSearch XML, Schema.org <span className="font-mono text-xs">NewsMediaOrganization</span> JSON-LD, and IndexNow verification across all major search engines.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenSeoSettings}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#991B1B] dark:hover:border-[#F87171] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Configure Global SEO Meta Tags</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSubmitToSearchEngines}
                    disabled={submittingSearchEngines}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {submittingSearchEngines ? 'Submitting to IndexNow…' : 'Broadcast to Search Engines (IndexNow)'}
                    </span>
                  </button>
                </div>
              </div>

              {searchSubmitError && (
                <p role="alert" className="mb-6 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] px-4 py-3 rounded-md">
                  {searchSubmitError}
                </p>
              )}

              {searchSubmitResult && (
                <div className="mb-6 p-4 bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-md space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                    <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">
                      IndexNow Broadcast ({searchSubmitResult.urlsSubmitted} canonical URLs)
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        searchSubmitResult.indexNow.accepted
                          ? 'text-[#14532D] dark:text-[#4ADE80]'
                          : 'text-[#92400E] dark:text-[#FBBF24]'
                      }`}
                    >
                      {searchSubmitResult.indexNow.status
                        ? `HTTP ${searchSubmitResult.indexNow.status}`
                        : 'Verification Ready'}
                    </span>
                  </div>
                  <p className="text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">{searchSubmitResult.indexNow.detail}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {searchSubmitResult.webmasterConsoles.map((consoleItem) => (
                      <a
                        key={consoleItem.name}
                        href={consoleItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-sm hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors"
                      >
                        <span className="font-medium text-[#141413] dark:text-[#F5F3EE] truncate">{consoleItem.name}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#57534E] dark:text-[#A8A29E]" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <SearchVisibilityDiagnostics
                audit={searchVisibilityAudit}
                onRefreshAudit={onRefreshSearchVisibilityAudit}
                onAuditUpdated={onSearchVisibilityAuditUpdated}
              />

              <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden mb-6">
                <div className="px-4 py-3 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Search Engine Crawler Compatibility
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {(searchStatus?.indexedEngines || [
                    { engine: 'Google & Google News', bot: 'Googlebot / Googlebot-News', policy: 'Allow: /', sitemap: '/news-sitemap.xml' },
                    { engine: 'Microsoft Bing', bot: 'Bingbot + IndexNow', policy: 'Allow: /', sitemap: '/sitemap_index.xml' },
                    { engine: 'DuckDuckGo', bot: 'DuckDuckBot', policy: 'Allow: /', sitemap: '/sitemap_index.xml' },
                    { engine: 'Yahoo Search', bot: 'Slurp', policy: 'Allow: /', sitemap: '/sitemap_index.xml' },
                    { engine: 'Apple Spotlight / Siri', bot: 'Applebot', policy: 'Allow: /', sitemap: '/sitemap_index.xml' },
                    { engine: 'Yandex & Baidu', bot: 'Yandex / Baiduspider', policy: 'Allow: /', sitemap: '/sitemap_index.xml' },
                    { engine: 'Naver, Seznam & Qwant', bot: 'Yeti / SeznamBot / Qwantify', policy: 'Allow: /', sitemap: '/sitemap_index.xml' }
                  ]).map((row) => (
                    <div
                      key={row.engine}
                      className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs items-center"
                    >
                      <span className="font-semibold text-[#141413] dark:text-[#F5F3EE]">{row.engine}</span>
                      <span className="font-mono text-[#57534E] dark:text-[#A8A29E]">{row.bot}</span>
                      <span className="font-mono text-[#14532D] dark:text-[#4ADE80] sm:text-right">{row.policy} · Ready</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden">
                <div className="px-4 py-3 bg-[#F5F2EB] dark:bg-[#1C1B19] border-b border-[#E5E2DC] dark:border-[#2C2A26] text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                  Live Search Engine &amp; Syndication Endpoints
                </div>
                <div className="divide-y divide-[#E5E2DC] dark:divide-[#2C2A26]">
                  {[
                    { label: 'Crawler Rules (robots.txt)', path: '/robots.txt' },
                    { label: 'Master Sitemap Index', path: '/sitemap_index.xml' },
                    { label: 'Core XML Sitemap', path: '/sitemap.xml' },
                    { label: 'Google News XML Sitemap', path: '/news-sitemap.xml' },
                    { label: 'Google Video Search Sitemap', path: '/video-sitemap.xml' },
                    { label: 'Phoenix Browser & PHX News MRSS', path: '/phoenix-feed.xml' },
                    { label: 'Atom 1.0 + Google WebSub Feed', path: '/atom.xml' },
                    { label: 'JSON Feed 1.1 Syndication', path: '/feed.json' },
                    { label: 'IndexNow Verification Key', path: '/newshub24plusindexnowkey2026.txt' },
                    { label: 'OpenSearch Descriptor', path: '/opensearch.xml' },
                    { label: 'RSS 2.0 Breaking Wire Feed', path: '/rss.xml' },
                    { label: 'Web App Manifest', path: '/manifest.webmanifest' },
                    { label: 'Standalone .com CNAME', path: '/CNAME' },
                    { label: 'Publisher IAB ads.txt', path: '/ads.txt' },
                    { label: 'Bing Webmaster Auth XML', path: '/BingSiteAuth.xml' },
                    { label: 'Android App Links (.well-known)', path: '/.well-known/assetlinks.json' }
                  ].map((endpoint) => (
                    <div
                      key={endpoint.path}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#141413] dark:text-[#F5F3EE] block">{endpoint.label}</span>
                        <span className="font-mono text-[#57534E] dark:text-[#A8A29E]">{endpoint.path}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onInspectEndpoint(endpoint)}
                          className="px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-[#F5F2EB] dark:bg-[#242320] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:bg-[#EAE5DC] dark:hover:bg-[#2E2C28] transition-colors whitespace-nowrap"
                        >
                          Inspect Live
                        </button>
                        <a
                          href={endpoint.path}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Confidential Whistleblower Bot + Press & Syndication Inquiry Form */}
            <div className="lg:col-span-5 space-y-6">
              <div className="p-6 bg-[#141413] text-[#FBF9F5] border border-[#2C2A26] rounded-lg space-y-3">
                <div className="flex items-center gap-2 text-xs font-mono text-[#FCA5A5]">
                  <Lock className="w-3.5 h-3.5" />
                  <span>CONFIDENTIAL HIGH-PROFILE CASE DESK</span>
                </div>
                <h3 className="font-serif text-xl font-bold text-white">
                  Report Sensitive Cases Anonymously
                </h3>
                <p className="text-xs text-[#D6D3CD] leading-relaxed">
                  Sharing high-profile corruption, corporate fraud, or whistleblower evidence? Use our zero-identity chatbot instead of public email. Reports are scrubbed of PII and sealed with AES-256-GCM encryption + a one-time passkey.
                </p>
                <button
                  type="button"
                  onClick={onOpenTipBot}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>Launch Anonymous Tip Chatbot</span>
                </button>
              </div>

              <div className="p-6 sm:p-8 bg-white dark:bg-[#171715] border border-[#DFDBD2] dark:border-[#2E2C28] rounded-lg">
                <h3 className="font-serif text-2xl font-bold text-[#141413] dark:text-[#F5F3EE] mb-2">
                  Contact the Editorial &amp; Wire Desk
                </h3>
                <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#A8A29E] leading-relaxed mb-6">
                  Request wire syndication licensing, submit verified press tips, or reach our bureau coordinators at{' '}
                  <span className="font-medium text-[#141413] dark:text-[#F5F3EE]">newshub24plus@gmail.com</span>.
                </p>

                <form onSubmit={onPressSubmit} noValidate className="space-y-4">
                  <div>
                    <label htmlFor="press-name" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                      Full Name
                    </label>
                    <input
                      id="press-name"
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => onFormNameChange(e.target.value)}
                      placeholder="Jordan Alvarez"
                      className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  <div>
                    <label htmlFor="press-email" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                      Email Address
                    </label>
                    <input
                      id="press-email"
                      type="email"
                      required
                      value={formEmail}
                      onChange={(e) => onFormEmailChange(e.target.value)}
                      placeholder="editor@publication.org"
                      className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="press-org" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Organization
                      </label>
                      <input
                        id="press-org"
                        type="text"
                        value={formOrg}
                        onChange={(e) => onFormOrgChange(e.target.value)}
                        placeholder="Media Outlet / Bureau"
                        className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                      />
                    </div>

                    <div>
                      <label htmlFor="press-type" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                        Desk Routing
                      </label>
                      <select
                        id="press-type"
                        value={formType}
                        onChange={(e) => onFormTypeChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                      >
                        <option value="Syndication & Licensing">Syndication &amp; Licensing</option>
                        <option value="Investigative News Tip">Investigative News Tip</option>
                        <option value="Press Accreditation">Press Accreditation</option>
                        <option value="Android APK Enterprise Build">Android APK Enterprise Build</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="press-message" className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1">
                      Inquiry or Dispatch Note
                    </label>
                    <textarea
                      id="press-message"
                      rows={4}
                      required
                      value={formMessage}
                      onChange={(e) => onFormMessageChange(e.target.value)}
                      placeholder="Share details of your syndication request, press inquiry, or newsroom tip..."
                      className="w-full px-3 py-2 text-sm bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] placeholder:text-[#78716C] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  {formError && (
                    <p role="alert" className="text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#2A1515] border border-[#FECACA] dark:border-[#7F1D1D] px-3 py-2 rounded-md">
                      {formError}
                    </p>
                  )}

                  {formReceipt && (
                    <div
                      role="status"
                      className="text-xs text-[#14532D] dark:text-[#86EFAC] bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] px-3 py-2.5 rounded-md space-y-1"
                    >
                      <p className="font-semibold">{formReceipt.message}</p>
                      <p className="font-mono">Reference ID: {formReceipt.referenceId}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md hover:bg-[#292524] dark:hover:bg-[#E5E2DC] disabled:opacity-60 transition-colors"
                  >
                    {formSubmitting ? 'Transmitting to Desk…' : 'Submit to Editorial Desk'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
