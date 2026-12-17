import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Film,
  ListFilter,
  Loader2,
  Music,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AspectRatioOption,
  BragTonePreset,
  CaptionStyleConfig,
  CrawlSummary,
  DiscoveredPage,
  VideoFormat,
  VideoPlan,
} from '@shared/types';
import { buildVideoPlanRequest, discoverSitePages } from '../lib/api';
import {
  CaptionStyleControls,
  DEFAULT_CAPTION_STYLE,
  hexToRgba,
} from './CaptionStyleControls';

interface Step2DiscoverPlanProps {
  sessionId: string;
  origin: string;
  authMode: 'verified' | 'public_preview';
  onBackToStep1: () => void;
  onProceedToStep3: (plan: VideoPlan) => void;
}

const MAX_SELECTED = 7;

const TONE_OPTIONS: Array<{ value: BragTonePreset; label: string; hint: string }> = [
  { value: 'default', label: 'Default', hint: 'Crisp & product-first' },
  { value: 'polished', label: 'Polished', hint: 'Clean Apple/Linear feel' },
  { value: 'yc-parody', label: 'YC Parody', hint: 'Dry startup hype' },
  { value: 'chaotic', label: 'Chaotic', hint: 'High energy & fast cuts' },
  { value: 'deadpan', label: 'Deadpan', hint: 'Understated & literal' },
  { value: 'cinematic', label: 'Cinematic', hint: 'Quiet dramatic reveal' },
  { value: 'app-store', label: 'App Store', hint: 'Feature-first clarity' },
];

const ASPECT_OPTIONS: Array<{
  ratio: AspectRatioOption;
  format: VideoFormat;
  label: string;
  dims: string;
}> = [
  { ratio: '16:9', format: 'landscape', label: '16:9 Landscape', dims: '1920×1080' },
  { ratio: '9:16', format: 'vertical', label: '9:16 Mobile', dims: '720×1280' },
];

const DURATION_OPTIONS = [15, 20, 25, 30] as const;

export function Step2DiscoverPlan({
  sessionId,
  origin,
  authMode,
  onBackToStep1,
  onProceedToStep3,
}: Step2DiscoverPlanProps) {
  const [crawlSummary, setCrawlSummary] = useState<CrawlSummary | null>(null);
  const [crawling, setCrawling] = useState(true);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tone, setTone] = useState<BragTonePreset>('default');
  const [creativeDirection, setCreativeDirection] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('16:9');
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleConfig>(DEFAULT_CAPTION_STYLE);
  const [targetDurationSec, setTargetDurationSec] = useState<number>(20);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [plan, setPlan] = useState<VideoPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const format: VideoFormat = aspectRatio === '9:16' ? 'vertical' : 'landscape';

  async function runDiscovery() {
    setCrawling(true);
    setCrawlError(null);
    setPlanError(null);

    try {
      const res = await discoverSitePages({ sessionId, origin, maxPages: 12 });
      if (!res.ok) {
        setCrawlError(res.errorMessage);
        setCrawlSummary(null);
        return;
      }

      setCrawlSummary(res.summary);
      const initialSelection = res.summary.pages
        .slice(0, Math.min(5, res.summary.pages.length))
        .map((p) => p.id);
      setSelectedIds(initialSelection);
    } catch (err) {
      setCrawlError(err instanceof Error ? err.message : 'Failed to crawl origin.');
    } finally {
      setCrawling(false);
    }
  }

  useEffect(() => {
    void runDiscovery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, origin]);

  useEffect(() => {
    if (!crawlSummary || selectedIds.length === 0) {
      setPlan(null);
      return;
    }

    let cancelled = false;
    setPlanLoading(true);
    setPlanError(null);

    buildVideoPlanRequest({
      sessionId,
      origin,
      selectedPageIds: selectedIds,
      tone,
      creativeDirection: creativeDirection.trim() || undefined,
      format,
      aspectRatio,
      captionStyle,
      targetDurationSec,
      musicEnabled,
      sfxEnabled,
      captionsEnabled,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setPlanError(res.errorMessage);
          setPlan(null);
        } else {
          setPlan(res.plan);
        }
      })
      .catch(() => {
        if (!cancelled) setPlanError('Could not update Video Plan Preview.');
      })
      .finally(() => {
        if (!cancelled) setPlanLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    sessionId,
    origin,
    selectedIds,
    crawlSummary,
    tone,
    creativeDirection,
    format,
    aspectRatio,
    captionStyle,
    targetDurationSec,
    musicEnabled,
    sfxEnabled,
    captionsEnabled,
  ]);

  function togglePage(pageId: string) {
    setSelectedIds((prev) => {
      if (prev.includes(pageId)) {
        return prev.filter((id) => id !== pageId);
      }
      if (prev.length >= MAX_SELECTED) {
        return prev;
      }
      return [...prev, pageId];
    });
  }

  function moveSelected(index: number, direction: -1 | 1) {
    setSelectedIds((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  }

  const pageMap = new Map<string, DiscoveredPage>(
    (crawlSummary?.pages ?? []).map((p) => [p.id, p])
  );

  return (
    <div className="space-y-6">
      {/* Discovery Header */}
      <section
        className="rounded-[28px] bg-white p-6 md:p-8 border border-[#DCE2DA]"
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#82CC5C]/25 px-3 py-1 text-xs font-semibold text-[#1C241E]">
                Step 2: Page Discovery &amp; Selection
              </span>
              <span className="rounded-full bg-[#F4F6F3] px-2.5 py-0.5 text-xs font-semibold text-[#4A564D]">
                {authMode === 'verified' ? 'Verified Owner' : 'Public Preview (Watermarked)'}
              </span>
              <span className="font-mono text-xs text-[#4A564D]">{origin}</span>
            </div>
            <h2 className="mt-2.5 text-2xl md:text-3xl font-semibold tracking-tight text-[#1C241E]">
              Pick pages &amp; direct your launch video
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToStep1}
              className="whitespace-nowrap rounded-full border border-[#DCE2DA] bg-white px-4 py-2 text-xs font-semibold text-[#1C241E] hover:bg-[#F4F6F3] cursor-pointer"
            >
              Change URL
            </button>
            <button
              type="button"
              onClick={() => void runDiscovery()}
              disabled={crawling}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#1C241E] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${crawling ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Re-crawl Site</span>
            </button>
          </div>
        </div>

        {crawling && (
          <div className="mt-6 flex items-center gap-3 rounded-2xl bg-[#F4F6F3] p-5 text-sm font-medium text-[#1C241E]">
            <Loader2 className="h-5 w-5 animate-spin text-[#5EA63B]" aria-hidden="true" />
            <span>Scanning public routes and rendering preview cards…</span>
          </div>
        )}

        {crawlError && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-2xl border border-[#E04F44]/40 bg-[#FDECEB] p-4 text-sm text-[#8F2119]"
          >
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Discovery failed</p>
              <p className="mt-0.5">{crawlError}</p>
            </div>
          </div>
        )}

        {crawlSummary && !crawling && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F4F6F3] px-4 py-3 text-xs md:text-sm">
            <div className="flex flex-wrap items-center gap-4 text-[#1C241E]">
              <span>
                <strong>{crawlSummary.totalEligible}</strong> eligible public pages discovered in{' '}
                <strong className="font-mono">
                  {crawlSummary.crawlLatencyMs + crawlSummary.screenshotLatencyMs} ms
                </strong>
              </span>
              {crawlSummary.excludedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExcluded((v) => !v)}
                  className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-[#4A564D] underline-offset-4 hover:underline cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
                  <span>{crawlSummary.excludedCount} auth/billing paths excluded</span>
                </button>
              )}
            </div>

            {crawlSummary.pages.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    crawlSummary.pages.slice(0, Math.min(5, crawlSummary.pages.length)).map((p) => p.id)
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C241E] border border-[#DCE2DA] hover:bg-[#82CC5C]/25 cursor-pointer"
              >
                <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
                Auto-pick Top 5
              </button>
            )}
          </div>
        )}

        {showExcluded && crawlSummary && crawlSummary.excludedPaths.length > 0 && (
          <div className="mt-3 rounded-2xl border border-[#DCE2DA] bg-white p-4 text-xs text-[#4A564D]">
            <p className="font-semibold text-[#1C241E] mb-2">Excluded automatically by safety policy:</p>
            <ul className="space-y-1">
              {crawlSummary.excludedPaths.map((item) => (
                <li key={item.path} className="flex items-center justify-between gap-2">
                  <code className="font-mono text-[#1C241E]">{item.path}</code>
                  <span>{item.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {crawlSummary?.identity && !crawling && (
          <div className="mt-4 rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#1C241E]">
                <Palette className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
                <span>Site Identity Captured: {crawlSummary.identity.brandName}</span>
                <span className="rounded-full bg-white border border-[#DCE2DA] px-2.5 py-0.5 text-xs font-mono text-[#4A564D]">
                  {crawlSummary.identity.displayFont}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-[#4A564D] truncate">
                {crawlSummary.identity.strongestClaim || crawlSummary.identity.tagline}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {[
                { label: 'Bg', hex: crawlSummary.identity.backgroundColor },
                { label: 'Accent', hex: crawlSummary.identity.accentColor },
                { label: 'Text', hex: crawlSummary.identity.textColor },
              ].map((sw) => (
                <div
                  key={sw.label}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DCE2DA] px-2.5 py-1 text-xs font-medium text-[#1C241E]"
                >
                  <span
                    className="h-3 w-3 rounded-full border border-[#1C241E]/20"
                    style={{ backgroundColor: sw.hex }}
                    aria-hidden="true"
                  />
                  <span>{sw.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Main Split: Selectable Page Cards + Video Plan Preview */}
      {crawlSummary && !crawling && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Page Cards */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-base font-semibold text-[#1C241E]">
                Discovered Pages ({crawlSummary.pages.length})
              </h3>
              <span className="rounded-full bg-white px-3.5 py-1 text-xs font-semibold text-[#1C241E] border border-[#DCE2DA]">
                {selectedIds.length} / {MAX_SELECTED} selected (5–7 optimal)
              </span>
            </div>

            {crawlSummary.pages.length === 0 ? (
              <div className="rounded-[24px] bg-white p-8 border border-[#DCE2DA] text-sm text-[#4A564D]">
                No eligible public HTML pages were returned by this origin. Try re-crawling or check that the site serves public HTTPS pages.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {crawlSummary.pages.map((page) => {
                  const orderIdx = selectedIds.indexOf(page.id);
                  const isSelected = orderIdx !== -1;
                  const capReached = !isSelected && selectedIds.length >= MAX_SELECTED;

                  return (
                    <article
                      key={page.id}
                      className={`rounded-[24px] bg-white overflow-hidden border-2 transition-transform duration-200 ${
                        isSelected
                          ? 'border-[#1C241E]'
                          : 'border-[#DCE2DA] hover:border-[#1C241E]/40'
                      }`}
                      style={isSelected ? { boxShadow: 'var(--shadow-card)' } : undefined}
                    >
                      <div className="relative aspect-video bg-[#F4F6F3] border-b border-[#DCE2DA]">
                        {page.screenshot?.dataUrl ? (
                          <img
                            src={page.screenshot.dataUrl}
                            alt={`Preview of ${page.path}: ${page.title}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs font-medium text-[#4A564D]">
                            Preview unavailable
                          </div>
                        )}

                        {isSelected && (
                          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#1C241E] px-2.5 py-1 text-xs font-semibold text-white">
                            <Check className="h-3.5 w-3.5 text-[#82CC5C]" aria-hidden="true" />
                            Scene #{orderIdx + 1}
                          </span>
                        )}
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono text-xs font-medium text-[#4A564D] truncate">
                            {page.path}
                          </code>
                          <span className="shrink-0 rounded-full bg-[#F4F6F3] px-2.5 py-0.5 text-xs font-semibold text-[#1C241E]">
                            {page.category}
                          </span>
                        </div>

                        <h4 className="font-semibold text-base leading-snug text-[#1C241E] line-clamp-2">
                          {page.h1 || page.title}
                        </h4>

                        <p className="text-xs leading-relaxed text-[#4A564D] line-clamp-2">
                          {page.description || page.keyHighlights[0] || page.title}
                        </p>

                        <button
                          type="button"
                          disabled={capReached}
                          onClick={() => togglePage(page.id)}
                          className={`mt-1 w-full inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#82CC5C]/30 text-[#1C241E] hover:bg-[#FDECEB] hover:text-[#8F2119]'
                              : capReached
                                ? 'bg-[#F4F6F3] text-[#4A564D]/60 cursor-not-allowed'
                                : 'bg-[#1C241E] text-white hover:opacity-90'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Selected (click to remove)</span>
                            </>
                          ) : capReached ? (
                            <span>Max 7 pages reached</span>
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Include in Video</span>
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Structured Video Plan Preview */}
          <aside
            className="lg:col-span-5 lg:sticky lg:top-24 rounded-[28px] bg-white p-6 border border-[#DCE2DA] space-y-5"
            style={{ boxShadow: 'var(--shadow-card)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A564D]">
                  <Film className="h-3.5 w-3.5 text-[#1B8FF5]" aria-hidden="true" />
                  Launch Video Storyboard
                </span>
                <h3 className="mt-1 text-xl font-semibold text-[#1C241E]">
                  {plan ? `${plan.totalDurationSec}-Second Edit` : `${targetDurationSec}-Second Edit`}
                </h3>
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F6F3] px-3 py-1 text-xs font-semibold text-[#1C241E]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {plan ? `${plan.totalDurationSec}s` : `${targetDurationSec}s`}
              </span>
            </div>

            {/* Creative Direction Controls */}
            <div className="space-y-3 rounded-2xl bg-[#F4F6F3] p-3.5 border border-[#DCE2DA]">
              <div>
                <p className="text-xs font-semibold text-[#4A564D] mb-1.5">
                  Tone Preset
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TONE_OPTIONS.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      title={t.hint}
                      onClick={() => setTone(t.value)}
                      className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        tone === t.value
                          ? 'bg-[#1C241E] text-white'
                          : 'bg-white border border-[#DCE2DA] text-[#1C241E] hover:bg-[#E9EEE7]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <p className="text-xs font-semibold text-[#4A564D] mb-1.5">
                    Video Format &amp; Aspect Ratio
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ASPECT_OPTIONS.map((opt) => (
                      <button
                        key={opt.ratio}
                        type="button"
                        onClick={() => setAspectRatio(opt.ratio)}
                        className={`rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          aspectRatio === opt.ratio
                            ? 'bg-[#1C241E] text-white'
                            : 'bg-white border border-[#DCE2DA] text-[#1C241E] hover:bg-[#E9EEE7]'
                        }`}
                      >
                        <div className="text-xs font-semibold leading-tight whitespace-nowrap">{opt.label}</div>
                        <div
                          className={`font-mono text-xs mt-0.5 ${
                            aspectRatio === opt.ratio ? 'text-white/80' : 'text-[#4A564D]'
                          }`}
                        >
                          {opt.dims}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#4A564D] mb-1.5">
                    Duration
                  </p>
                  <div className="flex gap-1">
                    {DURATION_OPTIONS.map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        onClick={() => setTargetDurationSec(dur)}
                        className={`flex-1 whitespace-nowrap rounded-xl px-1.5 py-1.5 text-xs font-semibold cursor-pointer ${
                          targetDurationSec === dur
                            ? 'bg-[#1C241E] text-white'
                            : 'bg-white border border-[#DCE2DA] text-[#1C241E]'
                        }`}
                      >
                        {dur}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <input
                type="text"
                value={creativeDirection}
                onChange={(e) => setCreativeDirection(e.target.value)}
                maxLength={180}
                aria-label="Optional creative direction"
                placeholder="Optional angle (e.g., focus on workspace speed)…"
                className="w-full rounded-xl border border-[#DCE2DA] bg-white px-3 py-2 text-xs font-medium text-[#1C241E] placeholder:text-[#4A564D]/75 focus:border-[#1C241E] focus-visible:ring-2 focus-visible:ring-[#1C241E]/25"
              />

              <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#1C241E]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={musicEnabled}
                    onChange={(e) => setMusicEnabled(e.target.checked)}
                    className="accent-[#1C241E]"
                  />
                  <Music className="h-3.5 w-3.5 text-[#5EA63B]" />
                  <span>Beat Music</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sfxEnabled}
                    onChange={(e) => setSfxEnabled(e.target.checked)}
                    className="accent-[#1C241E]"
                  />
                  <Volume2 className="h-3.5 w-3.5 text-[#1B8FF5]" />
                  <span>Click SFX</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captionsEnabled}
                    onChange={(e) => setCaptionsEnabled(e.target.checked)}
                    className="accent-[#1C241E]"
                  />
                  <span>Burned Captions</span>
                </label>
              </div>
            </div>

            {/* Caption Style Controls & Live Preview */}
            <CaptionStyleControls
              value={captionStyle}
              onChange={setCaptionStyle}
              disabled={!captionsEnabled}
              sampleText={
                crawlSummary.identity?.strongestClaim ||
                pageMap.get(selectedIds[0] ?? '')?.keyHighlights[0] ||
                'Meet your product workflows live on stage.'
              }
            />

            {/* Live Aspect Ratio Frame Preview */}
            {plan && (() => {
              const firstPage = pageMap.get(plan.segments[0]?.pageId ?? '');
              const stageBg = crawlSummary.identity?.backgroundColor || '#1C241E';
              const isVertical = aspectRatio === '9:16';
              const isTransparent =
                captionStyle.backgroundMode === 'transparent' || captionStyle.backgroundOpacity <= 0.02;
              const sampleLine =
                firstPage?.keyHighlights[0] ||
                crawlSummary.identity?.strongestClaim ||
                firstPage?.title ||
                'Your live site walkthrough.';

              return (
                <div className="rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#4A564D]">
                    <span>Frame Preview ({aspectRatio})</span>
                    <span className="font-mono">
                      {isVertical ? '720×1280 Mobile' : '1920×1080'}
                    </span>
                  </div>
                  <div
                    data-testid="aspect-preview-frame"
                    data-aspect={aspectRatio}
                    style={{ backgroundColor: stageBg }}
                    className={`group-fade relative overflow-hidden rounded-xl border border-[#DCE2DA] flex items-center justify-center p-2 ${
                      isVertical ? 'aspect-[9/16] w-[140px] mx-auto' : 'aspect-video max-w-[310px] w-full mx-auto'
                    }`}
                  >
                    <span className="absolute right-2 top-1.5 rounded-full bg-[#1C241E]/85 px-2.5 py-0.5 text-xs font-semibold text-white">
                      URL2video Preview
                    </span>
                    {firstPage?.screenshot?.dataUrl ? (
                      <img
                        src={firstPage.screenshot.dataUrl}
                        alt={`Plan preview in ${aspectRatio}`}
                        className="max-h-full max-w-full rounded-md object-contain"
                      />
                    ) : (
                      <div className="text-xs font-medium text-[#4A564D]">No scene selected</div>
                    )}
                    {captionsEnabled && (
                      <div
                        className={`absolute inset-x-2 text-center pointer-events-none ${
                          isVertical ? 'bottom-8' : 'bottom-2'
                        }`}
                      >
                        <span
                          className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold leading-tight max-w-[96%] line-clamp-2"
                          style={{
                            color: captionStyle.textColor,
                            backgroundColor: isTransparent
                              ? 'transparent'
                              : hexToRgba(captionStyle.backgroundColor, captionStyle.backgroundOpacity),
                            textShadow: isTransparent ? '0 1px 3px rgba(28, 36, 30, 0.9)' : 'none',
                          }}
                        >
                          {sampleLine}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {selectedIds.length === 0 && (
              <div className="rounded-2xl bg-[#F4F6F3] p-5 text-sm text-[#4A564D]">
                Select 1 to 7 pages on the left to build your video plan.
              </div>
            )}

            {planError && (
              <div role="alert" className="rounded-2xl bg-[#FDECEB] p-4 text-xs font-medium text-[#8F2119]">
                {planError}
              </div>
            )}

            {plan && (
              <>
                <div>
                  <div className="flex h-4 w-full overflow-hidden rounded-full bg-[#F4F6F3] border border-[#DCE2DA]">
                    {plan.segments.map((seg, idx) => {
                      const page = pageMap.get(seg.pageId);
                      const widthPct = (seg.durationSec / Math.max(1, plan.totalDurationSec)) * 100;
                      const colors = ['#82CC5C', '#1B8FF5', '#E04F44', '#F5D42B'];
                      return (
                        <div
                          key={seg.pageId}
                          title={`#${seg.order} ${seg.path} (${seg.durationSec}s)`}
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: page?.themeAccent ?? colors[idx % colors.length],
                          }}
                          className="h-full border-r border-white last:border-r-0"
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs font-medium text-[#4A564D]">
                    <span>0.0s</span>
                    <span>
                      ~{plan.targetWordCount} words @ {plan.estimatedWpm} wpm
                    </span>
                    <span>{plan.totalDurationSec.toFixed(1)}s</span>
                  </div>
                </div>

                <div
                  className={`rounded-2xl p-3.5 text-xs font-medium leading-relaxed ${
                    plan.pacingStatus === 'optimal'
                      ? 'bg-[#82CC5C]/25 text-[#1C241E]'
                      : plan.pacingStatus === 'tight'
                        ? 'bg-[#F5D42B]/35 text-[#1C241E]'
                        : 'bg-[#F4F6F3] text-[#1C241E]'
                  }`}
                >
                  {plan.pacingNote}
                </div>

                <ol className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {plan.segments.map((seg, index) => (
                    <li
                      key={seg.pageId}
                      className="rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1C241E] text-xs font-bold text-white shrink-0">
                              {seg.order}
                            </span>
                            <code className="font-mono text-xs font-semibold text-[#1C241E] truncate">
                              {seg.path}
                            </code>
                          </div>
                          <p className="mt-1 text-xs font-medium text-[#1C241E] truncate">
                            {seg.title}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Move ${seg.path} up`}
                            disabled={index === 0}
                            onClick={() => moveSelected(index, -1)}
                            className="rounded-full p-1 hover:bg-white disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${seg.path} down`}
                            disabled={index === plan.segments.length - 1}
                            onClick={() => moveSelected(index, 1)}
                            className="rounded-full p-1 hover:bg-white disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${seg.path}`}
                            onClick={() => togglePage(seg.pageId)}
                            className="rounded-full p-1 text-[#8F2119] hover:bg-[#FDECEB] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-medium text-[#4A564D]">
                        <span className="rounded-full bg-white px-2.5 py-0.5 font-mono font-semibold text-[#1C241E]">
                          {seg.startSec.toFixed(1)}s–{seg.endSec.toFixed(1)}s ({seg.durationSec}s)
                        </span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-[#1C241E]">
                          {seg.suggestedMotion}
                        </span>
                        <span>~{seg.estimatedWords} words</span>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="border-t border-[#DCE2DA] pt-4 space-y-2.5">
                  {planLoading && (
                    <div className="flex items-center gap-2 text-xs font-medium text-[#4A564D]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Updating plan pacing…</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={planLoading}
                    onClick={() => onProceedToStep3(plan)}
                    className="overshoot-transition w-full inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[#1C241E] px-6 py-3.5 text-sm md:text-base font-semibold text-white hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
                    style={{ boxShadow: 'var(--shadow-cta)' }}
                  >
                    Continue to Script &amp; Render Video
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
