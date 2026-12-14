import {
  ArrowUpRight,
  ExternalLink,
  Megaphone,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EDITORIAL_IMAGES } from '../data/clientAssets';
import {
  classifyReelDurationBracket,
  type ImageKey,
  type NewsArticle,
  type VideoReelItem
} from '../data/newsData';
import { apiFetch, safeReadJsonOrNull } from '../lib/safeJson';

export interface ActiveCommercialSlot {
  id?: string;
  campaignId?: string;
  advertiserName: string;
  headline: string;
  adCopy?: string;
  ctaLabel: string;
  targetUrl: string;
  targetBracket?: string;
  escrowRemainingUsd?: number;
}

interface ReelPlayerModalProps {
  reel: VideoReelItem | null;
  article?: NewsArticle;
  activeCommercial?: ActiveCommercialSlot | null;
  onClose: () => void;
  onReadArticle?: (article: NewsArticle) => void;
  onBookCommercial?: () => void;
  onCommercialMetered?: (payload: {
    reelId: string;
    releasedCreatorUsd: number;
    eventKind: string;
  }) => void;
}

function formatClock(sec: number): string {
  const whole = Math.max(0, Math.floor(sec));
  const mins = Math.floor(whole / 60);
  const rem = whole % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function ReelPlayerModal({
  reel,
  article,
  activeCommercial,
  onClose,
  onReadArticle,
  onBookCommercial,
  onCommercialMetered
}: ReelPlayerModalProps) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [adStatusNote, setAdStatusNote] = useState<string | null>(null);
  const [meteredEarnedUsd, setMeteredEarnedUsd] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imgCacheRef = useRef<Partial<Record<ImageKey, HTMLImageElement>>>({});
  const impressionFiredRef = useRef(false);
  const preRollFiredRef = useRef(false);
  const midRollFiredRef = useRef(false);
  const qualifiedWatchFiredRef = useRef(false);
  const instreamWatchFiredRef = useRef(false);

  const safeDuration = useMemo(() => {
    if (!reel) return 45;
    return Math.min(120, Math.max(15, Math.round(reel.durationSec)));
  }, [reel]);

  const bracket = reel
    ? reel.durationBracket ?? classifyReelDurationBracket(safeDuration)
    : 'beneath_1m';

  const isPreRollWindow = elapsedSec < 6;
  const midRollStart = bracket === 'above_1m_to_2m' ? Math.floor(safeDuration * 0.5) : -1;
  const isMidRollWindow =
    midRollStart > 0 && elapsedSec >= midRollStart && elapsedSec < midRollStart + 8;

  useEffect(() => {
    (Object.keys(EDITORIAL_IMAGES) as ImageKey[]).forEach((key) => {
      if (!imgCacheRef.current[key]) {
        const img = new Image();
        img.src = EDITORIAL_IMAGES[key];
        imgCacheRef.current[key] = img;
      }
    });
  }, []);

  useEffect(() => {
    if (!reel) return;
    setIsPlaying(true);
    setElapsedSec(0);
    setAdStatusNote(null);
    setMeteredEarnedUsd(0);
    impressionFiredRef.current = false;
    preRollFiredRef.current = false;
    midRollFiredRef.current = false;
    qualifiedWatchFiredRef.current = false;
    instreamWatchFiredRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }, [reel?.id]);

  useEffect(() => {
    if (!reel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reel, onClose]);

  const meterCommercial = useCallback(
    async (
      eventKind: 'impression' | 'preroll_complete' | 'midroll_complete' | 'commercial_click',
      watchSecondsDelta = 0
    ) => {
      if (!reel) return;
      try {
        const res = await apiFetch(`/api/reels/${encodeURIComponent(reel.id)}/monetize-commercial`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventKind,
            campaignId: activeCommercial?.campaignId || activeCommercial?.id,
            watchSecondsDelta
          })
        });
        const json = await safeReadJsonOrNull<{
          releasedCreatorUsd?: number;
          isEscrowFunded?: boolean;
        }>(res);
        if (!json) return;
        const released = Number(json.releasedCreatorUsd || 0);
        if (released > 0) {
          setMeteredEarnedUsd((prev) => Number((prev + released).toFixed(2)));
          setAdStatusNote(
            `Verified ${eventKind.replace('_', ' ')} released +$${released.toFixed(2)} USD from paid commercial escrow.`
          );
        } else if (eventKind === 'preroll_complete' || eventKind === 'midroll_complete') {
          setAdStatusNote(
            activeCommercial
              ? `Completed ${eventKind.replace('_', ' ')} (${activeCommercial.advertiserName}).`
              : 'Open Commercial Slot showcased — brands can reserve this slot live below.'
          );
        }
        onCommercialMetered?.({
          reelId: reel.id,
          releasedCreatorUsd: released,
          eventKind
        });
      } catch {
        // Ignore transient network failures cleanly
      }
    },
    [reel, activeCommercial, onCommercialMetered]
  );

  useEffect(() => {
    if (!reel || !isPlaying || reel.videoUrl) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = Number((prev + 0.25).toFixed(2));
        if (next >= safeDuration) {
          setIsPlaying(false);
          return safeDuration;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [reel, isPlaying, safeDuration]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !reel?.videoUrl) return;
    if (isPlaying) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, reel?.videoUrl]);

  useEffect(() => {
    if (!reel || !isPlaying) return;

    if (!impressionFiredRef.current && elapsedSec >= 1) {
      impressionFiredRef.current = true;
      void meterCommercial('impression', 1);
    }

    if (!qualifiedWatchFiredRef.current && elapsedSec >= 3) {
      qualifiedWatchFiredRef.current = true;
      void apiFetch('/api/revenue-engine/video-watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reelId: reel.id,
          platform: 'website',
          secondsDelta: 3,
          milestone: 'qualified_view'
        })
      }).catch(() => {});
    }

    if (!preRollFiredRef.current && elapsedSec >= 6) {
      preRollFiredRef.current = true;
      void meterCommercial('preroll_complete', 6);
    }

    if (!instreamWatchFiredRef.current && elapsedSec >= 12) {
      instreamWatchFiredRef.current = true;
      void apiFetch('/api/revenue-engine/video-watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reelId: reel.id,
          platform: 'website',
          secondsDelta: 6,
          milestone: 'instream_ad_complete'
        })
      }).catch(() => {});
    }

    if (midRollStart > 0 && !midRollFiredRef.current && elapsedSec >= midRollStart + 8) {
      midRollFiredRef.current = true;
      void meterCommercial('midroll_complete', 8);
    }
  }, [reel, isPlaying, elapsedSec, midRollStart, meterCommercial]);

  useEffect(() => {
    if (!reel || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!voiceEnabled || !isPlaying) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
      return;
    }

    const scriptParts = [
      article?.title || reel.title,
      article?.deck || reel.caption,
      ...(article?.paragraphs.slice(0, 2) ?? [])
    ].join('. ');

    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(scriptParts.slice(0, 900));
      utt.rate = 1.02;
      window.speechSynthesis.speak(utt);
    } catch {
      // Ignore speech failures
    }

    return () => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    };
  }, [voiceEnabled, isPlaying, reel, article]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !reel || reel.videoUrl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#141413';
    ctx.fillRect(0, 0, w, h);

    const progress = safeDuration > 0 ? elapsedSec / safeDuration : 0;
    const img = imgCacheRef.current[reel.imageKey];
    if (img && img.complete && img.naturalWidth > 0) {
      const zoom = 1.04 + progress * 0.14;
      const panX = (progress - 0.5) * 28;
      const imgAspect = img.naturalWidth / img.naturalHeight;
      const canvasAspect = w / h;
      let drawW = w * zoom;
      let drawH = h * zoom;
      if (imgAspect > canvasAspect) {
        drawH = h * zoom;
        drawW = drawH * imgAspect;
      } else {
        drawW = w * zoom;
        drawH = drawW / imgAspect;
      }
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.drawImage(img, (w - drawW) / 2 + panX, (h - drawH) / 2, drawW, drawH);
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(13,13,12,0.78)');
    grad.addColorStop(0.45, 'rgba(13,13,12,0.32)');
    grad.addColorStop(1, 'rgba(13,13,12,0.94)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#991B1B';
    ctx.fillRect(28, 24, 156, 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      bracket === 'beneath_1m' ? 'REEL · UNDER 1 MIN' : 'REEL · 1M–2M FEATURE',
      38,
      41
    );

    ctx.fillStyle = '#E5E2DC';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `NEWS HUB 24+ · ${reel.category.toUpperCase()} · ${formatClock(elapsedSec)} / ${formatClock(safeDuration)}`,
      200,
      41
    );

    const slideSegments = [
      article?.title || reel.title,
      article?.deck || reel.caption,
      article?.paragraphs[0] || reel.caption,
      article?.pullQuote || article?.paragraphs[1] || `${reel.bureau} · Verified Wire Dispatch`
    ];
    const slideIndex = Math.min(
      slideSegments.length - 1,
      Math.floor(progress * slideSegments.length)
    );
    const activeText = slideSegments[slideIndex];

    ctx.fillStyle = '#F5F3EE';
    ctx.font = slideIndex === 0 ? 'bold 26px Georgia, serif' : '500 20px Georgia, serif';

    const maxWidth = w - 64;
    const words = activeText.split(/\s+/);
    const lines: string[] = [];
    let currentLine = '';
    for (const word of words) {
      const test = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = test;
      }
    }
    if (currentLine) lines.push(currentLine);

    const visibleLines = lines.slice(0, 4);
    const baseY = h - 98 - visibleLines.length * 28;
    visibleLines.forEach((line, idx) => {
      ctx.fillText(line, 32, baseY + idx * 30);
    });

    const barCount = 24;
    for (let i = 0; i < barCount; i += 1) {
      const barH = isPlaying
        ? 6 + Math.abs(Math.sin(elapsedSec * 5 + i * 0.7)) * 18
        : 6;
      ctx.fillStyle = i % 3 === 0 ? '#DC2626' : '#A8A29E';
      ctx.fillRect(32 + i * 9, h - 42 - barH, 5, barH);
    }

    ctx.fillStyle = '#D6D3CD';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${reel.creator} · ${reel.bureau}`, 268, h - 46);
  }, [reel, article, elapsedSec, safeDuration, isPlaying, bracket]);

  if (!reel) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Story Reel Player: ${reel.title}`}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-[#FBF9F5] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#E5E2DC] dark:border-[#2C2A26] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#57534E] dark:text-[#A8A29E]">
              <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">
                {bracket === 'beneath_1m' ? 'BENEATH 1 MIN REEL' : '1M–2M MAX REEL'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatClock(safeDuration)} Total</span>
              <span aria-hidden="true">·</span>
              <span>{reel.category}</span>
            </div>
            <h2 className="font-serif text-base sm:text-lg font-bold text-[#141413] dark:text-[#F5F3EE] truncate">
              {reel.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reel player"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#D6D1C7] dark:border-[#3A3732] text-[#141413] dark:text-[#F5F3EE] hover:bg-[#F5F2EB] dark:hover:bg-[#242320] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative bg-[#0D0D0C]">
          {reel.videoUrl ? (
            <video
              ref={videoRef}
              src={reel.videoUrl}
              className="w-full aspect-video object-cover"
              muted={!voiceEnabled}
              onTimeUpdate={(e) => setElapsedSec(Math.min(safeDuration, e.currentTarget.currentTime))}
              onEnded={() => setIsPlaying(false)}
              playsInline
            />
          ) : (
            <canvas ref={canvasRef} width={960} height={540} className="w-full aspect-video block" />
          )}

          {(isPreRollWindow || isMidRollWindow) && (
            <div className="mx-4 sm:mx-6 mb-3 sm:mb-0 sm:absolute sm:bottom-4 sm:right-4 sm:left-4 bg-[#141413]/95 border border-[#991B1B] rounded-md p-3.5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 text-[11px] font-mono text-[#FCA5A5]">
                  <Megaphone className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isPreRollWindow ? 'SPONSORED PRE-ROLL (0:06)' : 'SPONSORED MID-ROLL BREAK (0:08)'}
                  </span>
                </div>
                {activeCommercial ? (
                  <>
                    <p className="font-serif text-sm font-bold text-white truncate">
                      {activeCommercial.advertiserName} — {activeCommercial.headline}
                    </p>
                    {activeCommercial.adCopy && (
                      <p className="text-xs text-[#D6D3CD] line-clamp-1">{activeCommercial.adCopy}</p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-serif text-sm font-bold text-white truncate">
                      Public Commercial Slot Available ($25 Pre-Roll · $60 1m–2m Mid-Roll)
                    </p>
                    <p className="text-xs text-[#D6D3CD]">
                      70% Creator Share · Verified Stripe, Paystack/MoMo, Flutterwave, PayPal &amp; Solana billing
                    </p>
                  </>
                )}
              </div>

              {activeCommercial ? (
                <a
                  href={activeCommercial.targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void meterCommercial('commercial_click', 0)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#991B1B] hover:bg-[#7F1D1D] text-white rounded-md whitespace-nowrap shrink-0"
                >
                  <span>{activeCommercial.ctaLabel}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onBookCommercial?.();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#991B1B] hover:bg-[#7F1D1D] text-white rounded-md whitespace-nowrap shrink-0"
                >
                  <span>Sponsor This Slot</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-3 bg-[#F5F2EB] dark:bg-[#1C1B19] border-t border-[#E5E2DC] dark:border-[#2C2A26]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#141413] dark:bg-[#F5F3EE] dark:text-[#141413] rounded-md shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setElapsedSec(0);
                setIsPlaying(true);
              }}
              aria-label="Restart reel"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <input
              type="range"
              aria-label="Seek reel playback"
              min={0}
              max={safeDuration}
              step={1}
              value={Math.min(safeDuration, Math.round(elapsedSec))}
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                setElapsedSec(nextSec);
                if (videoRef.current) videoRef.current.currentTime = nextSec;
              }}
              className="flex-1 accent-[#991B1B]"
            />

            <span className="font-mono text-xs text-[#44403C] dark:text-[#D6D3CD] tabular-nums shrink-0">
              {formatClock(elapsedSec)} / {formatClock(safeDuration)}
            </span>

            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] shrink-0"
            >
              {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#991B1B]" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{voiceEnabled ? 'Voice On' : 'Voice Off'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
            <div className="text-[#44403C] dark:text-[#D6D3CD] font-mono">
              {adStatusNote ??
                `Metered Reel Escrow Released: +$${meteredEarnedUsd.toFixed(2)} USD · Cap: 2m Max`}
            </div>

            <div className="flex items-center gap-2">
              {article && onReadArticle && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReadArticle(article);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-white dark:bg-[#141413] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] hover:border-[#141413]"
                >
                  Read Full Story
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBookCommercial?.();
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] rounded-md"
              >
                Advertise in Reels
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
