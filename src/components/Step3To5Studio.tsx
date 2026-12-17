import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Captions,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  Video,
} from 'lucide-react';
import type {
  AspectRatioOption,
  CameraMotionType,
  CaptionStyleConfig,
  Step3ScriptOutput,
  Step4RecordingOutput,
  Step5ExportOutput,
  VideoPlan,
} from '@shared/types';
import { generateStep3Script, renderStep45Video, resolveApiUrl } from '../lib/api';
import {
  CaptionStyleControls,
  DEFAULT_CAPTION_STYLE,
} from './CaptionStyleControls';

const MOTION_OPTIONS: Array<{ value: CameraMotionType; label: string }> = [
  { value: 'hero-pan', label: 'Hero Pan' },
  { value: 'feature-zoom', label: 'Feature Zoom' },
  { value: 'click-ripple', label: 'Click Ripple' },
  { value: 'smooth-scroll', label: 'Smooth Scroll' },
];

interface Step3To5StudioProps {
  sessionId: string;
  origin: string;
  plan: VideoPlan;
  onBackToStep2: () => void;
}

export function Step3To5Studio({
  sessionId,
  origin,
  plan,
  onBackToStep2,
}: Step3To5StudioProps) {
  const [editablePlan, setEditablePlan] = useState<VideoPlan>(plan);
  const [script, setScript] = useState<Step3ScriptOutput | null>(null);
  const [generatingScript, setGeneratingScript] = useState(true);
  const [scriptError, setScriptError] = useState<string | null>(null);

  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [renderResult, setRenderResult] = useState<{
    recording: Step4RecordingOutput;
    exportResult: Step5ExportOutput;
  } | null>(null);

  useEffect(() => {
    setEditablePlan(plan);
  }, [plan]);

  async function loadScript() {
    setGeneratingScript(true);
    setScriptError(null);
    setRenderResult(null);

    try {
      const res = await generateStep3Script({ sessionId, origin, plan: editablePlan });
      if (!res.ok) {
        setScriptError(res.errorMessage);
        setScript(null);
        return;
      }
      setScript(res.script);
    } catch (err) {
      setScriptError(err instanceof Error ? err.message : 'Failed to generate script.');
    } finally {
      setGeneratingScript(false);
    }
  }

  useEffect(() => {
    void loadScript();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.planId]);

  function updateSegmentText(order: number, nextText: string) {
    setScript((prev) => {
      if (!prev) return prev;
      const updated = prev.segments.map((seg) => {
        if (seg.segmentOrder !== order) return seg;
        const wc = nextText.trim() ? nextText.trim().split(/\s+/).length : 0;
        return { ...seg, narrationText: nextText, wordCount: wc };
      });
      const totalWords = updated.reduce((acc, s) => acc + s.wordCount, 0);
      return {
        ...prev,
        segments: updated,
        totalWords,
        estimatedDurationSec: Math.round((totalWords / 140) * 60 * 10) / 10,
      };
    });
  }

  function updateHookOrOutro(field: 'hookLine' | 'outroLine' | 'shareCopy', value: string) {
    setScript((prev) => (prev ? { ...prev, [field]: value } : prev));
  }

  function updateSegmentMotion(order: number, motion: CameraMotionType) {
    setEditablePlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) =>
        seg.order === order ? { ...seg, suggestedMotion: motion } : seg
      ),
    }));
  }

  function updateAspectRatio(nextRatio: AspectRatioOption) {
    const isVertical = nextRatio === '9:16';
    setEditablePlan((prev) => ({
      ...prev,
      aspectRatio: nextRatio,
      format: isVertical ? 'vertical' : 'landscape',
      outputDimensions: isVertical
        ? { width: 720, height: 1280 }
        : { width: 1920, height: 1080 },
    }));
  }

  function updateCaptionStyle(nextStyle: CaptionStyleConfig) {
    setEditablePlan((prev) => ({
      ...prev,
      captionStyle: nextStyle,
    }));
  }

  async function handleRenderVideo() {
    if (!script) return;
    setRendering(true);
    setRenderError(null);

    try {
      const res = await renderStep45Video({
        sessionId,
        origin,
        plan: editablePlan,
        script,
      });
      if (!res.ok) {
        setRenderError(res.errorMessage);
        return;
      }
      setRenderResult({
        recording: res.recording,
        exportResult: res.exportResult,
      });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Video rendering failed.');
    } finally {
      setRendering(false);
    }
  }

  const formatLabel =
    editablePlan.format === 'vertical'
      ? '720×1280 (9:16 Mobile)'
      : editablePlan.format === 'square'
        ? '1080×1080 (1:1)'
        : '1920×1080 (16:9)';

  const videoAspectClass =
    editablePlan.format === 'vertical'
      ? 'aspect-[9/16] max-h-[340px] mx-auto'
      : editablePlan.format === 'square'
        ? 'aspect-square max-h-[340px] mx-auto'
        : 'aspect-video max-w-[440px] w-full mx-auto';

  return (
    <div className="space-y-6">
      {/* Header */}
      <section
        className="rounded-[28px] bg-white p-6 md:p-8 border border-[#DCE2DA]"
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5D42B]/45 px-3 py-1 text-xs font-semibold text-[#1C241E]">
                Steps 3–5: Script, Record &amp; Export MP4
              </span>
              <span className="rounded-full bg-[#F4F6F3] px-2.5 py-0.5 text-xs font-semibold text-[#1C241E]">
                {editablePlan.tone ?? 'default'} / {formatLabel} / {editablePlan.totalDurationSec}s
              </span>
              {editablePlan.musicTrackName && editablePlan.musicEnabled !== false && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#82CC5C]/25 px-2.5 py-0.5 text-xs font-semibold text-[#1C241E]">
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Beat-synced audio</span>
                </span>
              )}
              <span className="font-mono text-xs text-[#4A564D]">{origin}</span>
            </div>
            <h2 className="mt-2.5 text-2xl md:text-3xl font-semibold tracking-tight text-[#1C241E]">
              Review your launch edit &amp; export {editablePlan.totalDurationSec}s MP4
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToStep2}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCE2DA] bg-white px-4 py-2 text-xs font-semibold text-[#1C241E] hover:bg-[#F4F6F3] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit Page Selection</span>
            </button>

            <button
              type="button"
              onClick={() => void loadScript()}
              disabled={generatingScript || rendering}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F4F6F3] hover:bg-[#E9EEE7] px-4 py-2 text-xs font-semibold text-[#1C241E] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${generatingScript ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Regenerate Script</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Split: Step 3 Script Editor + Steps 4-5 Video Export */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Step 3 Script */}
        <section
          className="lg:col-span-6 rounded-[28px] bg-white p-6 border border-[#DCE2DA] space-y-4"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold text-[#1C241E]">
                Step 3: Grounded Narration Script
              </h3>
              <p className="text-xs font-medium text-[#4A564D]">
                Derived from your crawled site copy (~140 wpm, zero invented claims).
              </p>
            </div>
            {script && (
              <span className="shrink-0 rounded-full bg-[#F4F6F3] px-3 py-1 text-xs font-semibold text-[#1C241E]">
                {script.totalWords} words (~{script.estimatedDurationSec}s)
              </span>
            )}
          </div>

          {generatingScript && (
            <div className="flex items-center gap-3 rounded-2xl bg-[#F4F6F3] p-5 text-sm font-medium text-[#1C241E]">
              <Loader2 className="h-5 w-5 animate-spin text-[#5EA63B]" aria-hidden="true" />
              <span>Building grounded script from selected pages…</span>
            </div>
          )}

          {scriptError && (
            <div role="alert" className="rounded-2xl bg-[#FDECEB] p-4 text-sm text-[#8F2119]">
              {scriptError}
            </div>
          )}

          {script && !generatingScript && (
            <div className="space-y-3">
              {/* Hook & Outro Motion Card Copy */}
              <div className="rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-4 space-y-3">
                <div>
                  <label
                    htmlFor="hook-line-input"
                    className="block text-xs font-semibold text-[#4A564D] mb-1"
                  >
                    Opening Hook Card
                  </label>
                  <input
                    id="hook-line-input"
                    type="text"
                    value={script.hookLine ?? ''}
                    onChange={(e) => updateHookOrOutro('hookLine', e.target.value)}
                    className="w-full rounded-xl border border-[#DCE2DA] bg-white px-3 py-2 text-sm font-medium text-[#1C241E] focus:border-[#1C241E] focus-visible:ring-2 focus-visible:ring-[#1C241E]/25"
                  />
                </div>
                <div>
                  <label
                    htmlFor="outro-line-input"
                    className="block text-xs font-semibold text-[#4A564D] mb-1"
                  >
                    Closing Punchline / Outro Card
                  </label>
                  <input
                    id="outro-line-input"
                    type="text"
                    value={script.outroLine ?? ''}
                    onChange={(e) => updateHookOrOutro('outroLine', e.target.value)}
                    className="w-full rounded-xl border border-[#DCE2DA] bg-white px-3 py-2 text-sm font-medium text-[#1C241E] focus:border-[#1C241E] focus-visible:ring-2 focus-visible:ring-[#1C241E]/25"
                  />
                </div>
              </div>

              {script.segments.map((seg) => {
                const planSeg = editablePlan.segments.find((p) => p.order === seg.segmentOrder);
                return (
                  <div
                    key={seg.segmentOrder}
                    className="rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#1C241E]">
                        Scene #{seg.segmentOrder}{' '}
                        <code className="font-mono font-normal text-[#4A564D]">
                          {planSeg?.path ?? '/'}
                        </code>
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Camera motion for Scene ${seg.segmentOrder}`}
                          value={planSeg?.suggestedMotion ?? 'smooth-scroll'}
                          onChange={(e) =>
                            updateSegmentMotion(seg.segmentOrder, e.target.value as CameraMotionType)
                          }
                          className="rounded-full border border-[#DCE2DA] bg-white px-2.5 py-0.5 text-xs font-medium text-[#1C241E]"
                        >
                          {MOTION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <span className="font-mono text-[#4A564D]">
                          {seg.startSec.toFixed(1)}s–{seg.endSec.toFixed(1)}s ({seg.wordCount}w)
                        </span>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      aria-label={`Narration for Scene ${seg.segmentOrder}`}
                      value={seg.narrationText}
                      onChange={(e) => updateSegmentText(seg.segmentOrder, e.target.value)}
                      className="w-full rounded-xl border border-[#DCE2DA] bg-white p-2.5 text-sm text-[#1C241E] focus:border-[#1C241E] focus-visible:ring-2 focus-visible:ring-[#1C241E]/25"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Steps 4 & 5 Recording & MP4 Player */}
        <section
          className="lg:col-span-6 rounded-[28px] bg-white p-6 border border-[#DCE2DA] space-y-5"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A564D]">
              <Video className="h-3.5 w-3.5 text-[#E04F44]" aria-hidden="true" />
              Steps 4 &amp; 5: Screen Studio Render &amp; Export
            </span>
            <h3 className="mt-1 text-xl font-semibold text-[#1C241E]">
              {formatLabel}, 60fps H.264 / AAC MP4
            </h3>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-[#4A564D] mb-1.5">
                Output Aspect Ratio
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(['16:9', '9:16'] as AspectRatioOption[]).map((ratio) => {
                  const active = (editablePlan.aspectRatio ?? (editablePlan.format === 'vertical' ? '9:16' : '16:9')) === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => updateAspectRatio(ratio)}
                      className={`whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1C241E] text-white'
                          : 'bg-[#F4F6F3] border border-[#DCE2DA] text-[#1C241E] hover:bg-[#E9EEE7]'
                      }`}
                    >
                      {ratio === '16:9' ? '16:9 Landscape (1920×1080)' : '9:16 Mobile (720×1280)'}
                    </button>
                  );
                })}
              </div>
            </div>

            <CaptionStyleControls
              value={editablePlan.captionStyle ?? DEFAULT_CAPTION_STYLE}
              onChange={updateCaptionStyle}
              disabled={editablePlan.captionsEnabled === false}
              sampleText={script?.segments[0]?.narrationText || 'Meet your product live on stage.'}
            />
          </div>

          <button
            type="button"
            disabled={!script || rendering || generatingScript}
            onClick={() => void handleRenderVideo()}
            className="overshoot-transition w-full inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-[#1C241E] px-6 py-4 text-sm md:text-base font-semibold text-white hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
            style={{ boxShadow: 'var(--shadow-cta)' }}
          >
            {rendering ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin text-[#82CC5C]" aria-hidden="true" />
                <span>Rendering {editablePlan.totalDurationSec}s MP4 with Music &amp; SFX…</span>
              </>
            ) : (
              <>
                <Film className="h-5 w-5 text-[#82CC5C]" aria-hidden="true" />
                <span>
                  {renderResult
                    ? `Re-render ${editablePlan.totalDurationSec}s Launch MP4`
                    : `Generate ${editablePlan.totalDurationSec}s Launch Video (MP4)`}
                </span>
              </>
            )}
          </button>

          {rendering && (
            <div className="rounded-2xl bg-[#F4F6F3] p-4 text-xs text-[#1C241E] space-y-1.5">
              <p className="font-semibold flex items-center gap-2">
                <Film className="h-4 w-4 text-[#5EA63B]" aria-hidden="true" />
                Recording live site scenes &amp; mixing beat-synced audio…
              </p>
              <p className="text-[#4A564D]">
                Capturing {plan.segments.length} Chromium tabs at 60fps ({formatLabel}), baking frame-0 poster, mixing UI SFX cues, and exporting share-ready copy.
              </p>
            </div>
          )}

          {renderError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-[#E04F44]/40 bg-[#FDECEB] p-4 text-sm text-[#8F2119]"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">Render Failed</p>
                <p className="mt-0.5">{renderError}</p>
              </div>
            </div>
          )}

          {renderResult && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#82CC5C]/25 border border-[#5EA63B] px-4 py-3 text-xs font-semibold text-[#1C241E]">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#1C241E]" aria-hidden="true" />
                  Ready ({renderResult.exportResult.resolution} @ {renderResult.exportResult.fps}fps)
                </span>
                <span className="font-mono">
                  {renderResult.exportResult.fileSizeBytes
                    ? `${(renderResult.exportResult.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                    : 'MP4'}
                </span>
              </div>

              <div className="overflow-hidden rounded-[22px] bg-[#1C241E] border border-[#DCE2DA]">
                <video
                  key={renderResult.exportResult.mp4DownloadUrl}
                  controls
                  playsInline
                  poster={
                    renderResult.exportResult.posterUrl
                      ? resolveApiUrl(renderResult.exportResult.posterUrl)
                      : undefined
                  }
                  className={videoAspectClass}
                  src={resolveApiUrl(renderResult.exportResult.mp4DownloadUrl)}
                >
                  <track
                    kind="captions"
                    label="English Captions"
                    srcLang="en"
                    src={resolveApiUrl(renderResult.exportResult.captionsVttUrl)}
                    default
                  />
                </video>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <a
                  href={resolveApiUrl(renderResult.exportResult.mp4DownloadUrl)}
                  download={`url2video-${plan.planId}.mp4`}
                  className="overshoot-transition col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#82CC5C] px-4 py-2.5 text-xs font-semibold text-[#1C241E] hover:scale-[1.02]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>MP4</span>
                </a>

                {renderResult.exportResult.posterUrl && (
                  <a
                    href={resolveApiUrl(renderResult.exportResult.posterUrl)}
                    download={`url2video-${plan.planId}-poster.jpg`}
                    className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCE2DA] bg-[#F4F6F3] hover:bg-[#E9EEE7] px-4 py-2.5 text-xs font-semibold text-[#1C241E]"
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Poster</span>
                  </a>
                )}

                <a
                  href={resolveApiUrl(renderResult.exportResult.captionsVttUrl)}
                  download={`url2video-${plan.planId}.vtt`}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCE2DA] bg-[#F4F6F3] hover:bg-[#E9EEE7] px-4 py-2.5 text-xs font-semibold text-[#1C241E]"
                >
                  <Captions className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>.VTT</span>
                </a>

                {renderResult.exportResult.shareCopyUrl && (
                  <a
                    href={resolveApiUrl(renderResult.exportResult.shareCopyUrl)}
                    download={`share-copy-${plan.planId}.txt`}
                    className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCE2DA] bg-[#F4F6F3] hover:bg-[#E9EEE7] px-4 py-2.5 text-xs font-semibold text-[#1C241E]"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy .txt</span>
                  </a>
                )}
              </div>

              {(renderResult.exportResult.shareCopyText || script?.shareCopy) && (
                <div className="rounded-2xl border border-[#DCE2DA] bg-[#F4F6F3] p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1C241E]">
                      Ready-to-post Share Copy ({editablePlan.tone ?? 'default'})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const text =
                          script?.shareCopy ?? renderResult.exportResult.shareCopyText ?? '';
                        void navigator.clipboard?.writeText(text);
                        setCopiedShare(true);
                        setTimeout(() => setCopiedShare(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white border border-[#DCE2DA] px-2.5 py-1 text-xs font-semibold text-[#1C241E] hover:bg-[#E9EEE7] cursor-pointer"
                    >
                      {copiedShare ? (
                        <>
                          <Check className="h-3 w-3 text-[#5EA63B]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy Post</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-[#4A564D] whitespace-pre-wrap">
                    {script?.shareCopy ?? renderResult.exportResult.shareCopyText}
                  </p>
                </div>
              )}

              <div className="space-y-1 text-xs text-[#4A564D]">
                <p>
                  Video codec: <code className="font-mono">{renderResult.exportResult.videoCodec}</code> / Audio:{' '}
                  <code className="font-mono">{renderResult.exportResult.audioCodec}</code> (
                  {renderResult.exportResult.audioMode}
                  {typeof renderResult.exportResult.sfxCount === 'number'
                    ? `, ${renderResult.exportResult.sfxCount} UI SFX cues`
                    : ''}
                  ) / Rendered in{' '}
                  {((renderResult.recording.renderLatencyMs ?? 0) + (renderResult.exportResult.exportLatencyMs ?? 0)) /
                    1000}
                  s
                </p>
                {renderResult.exportResult.musicAttribution && (
                  <p className="font-medium text-[#1C241E]">
                    {renderResult.exportResult.musicAttribution} / Frame-0 poster baked
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
