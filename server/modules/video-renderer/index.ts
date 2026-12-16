import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Browser } from 'playwright-core';
import type {
  AspectRatioOption,
  BragTonePreset,
  CameraMotionType,
  CaptionStyleConfig,
  DiscoveredPage,
  IRecordingEngine,
  IVoiceoverAndExporter,
  RenderedSegmentTiming,
  Step3ScriptOutput,
  Step4RecordingOutput,
  Step5ExportOutput,
  VideoFormat,
  VideoPlan,
  VideoPlanSegment,
} from '../../../shared/types.ts';
import {
  BRAG_MUSIC_ATTRIBUTION,
  getSfxPaths,
  loadTrackCuesForTone,
} from '../brag-audio/index.ts';
import {
  findSafeInteractiveTargets,
  glideCursor60Hz,
  highlightAndClickFeature,
  injectStudioCursor,
  installBrowserSafetyRoutes,
  launchGuardedBrowser,
  resetZoomAndSpotlight,
  smoothScroll60Hz,
  waitForHydration,
} from '../browser-runner/index.ts';
import { DEMO_SANDBOX_HOST } from '../ownership-verifier/index.ts';
import { DEFAULT_CAPTION_STYLE } from '../plan-builder/index.ts';
import { getEnvSecret } from '../safety/index.ts';
import { buildVttCaptions } from '../script-generator/index.ts';
import { escapeXml, wrapLines } from '../shared-svg/index.ts';

const execFileAsync = promisify(execFile);

export const EXPORTS_ROOT_DIR = path.join(os.tmpdir(), 'url2video-exports');

export interface RenderContext {
  pagesById?: Map<string, DiscoveredPage>;
  watermarked?: boolean;
  outputRootDir?: string;
}

interface FormatGeometry {
  format: VideoFormat;
  outW: number;
  outH: number;
  innerW: number;
  innerH: number;
  padX: number;
  padY: number;
  vpW: number;
  vpH: number;
  isMobile: boolean;
  deviceScaleFactor: number;
  assMarginV: number;
  assMarginH: number;
  assFontSize: number;
  wmX: number;
  wmY: number;
  wmW: number;
  wmH: number;
}

interface StagePalette {
  stageBgHex: string;
  surfaceHex: string;
  textHex: string;
  accentHex: string;
  brandName: string;
}

function even(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2);
}

export function resolvePlanFormat(plan: Pick<VideoPlan, 'format' | 'aspectRatio'>): VideoFormat {
  if (plan.aspectRatio === '9:16' || plan.format === 'vertical') return 'vertical';
  if (plan.format === 'square') return 'square';
  return 'landscape';
}

export function getFormatGeometry(format: VideoFormat = 'landscape'): FormatGeometry {
  if (format === 'vertical') {
    // 9:16 mobile phone video 720x1280: capture exact 412x732 mobile viewport (1:1 recordVideo match, zero gray gutter)
    return {
      format: 'vertical',
      outW: 720,
      outH: 1280,
      innerW: 660,
      innerH: 1172,
      padX: 30,
      padY: 54,
      vpW: 412,
      vpH: 732,
      isMobile: true,
      deviceScaleFactor: 1,
      assMarginV: 112,
      assMarginH: 44,
      assFontSize: 28,
      wmX: 520,
      wmY: 14,
      wmW: 170,
      wmH: 24,
    };
  }
  if (format === 'square') {
    return {
      format: 'square',
      outW: 1080,
      outH: 1080,
      innerW: 980,
      innerH: 840,
      padX: 50,
      padY: 110,
      vpW: 900,
      vpH: 772,
      isMobile: false,
      deviceScaleFactor: 1,
      assMarginV: 42,
      assMarginH: 80,
      assFontSize: 34,
      wmX: 864,
      wmY: 20,
      wmW: 188,
      wmH: 28,
    };
  }
  // Landscape 1920x1080: top bezel y=0..46 holds watermark pill cleanly at y=10..38 (0px overlap with site UI)
  return {
    format: 'landscape',
    outW: 1920,
    outH: 1080,
    innerW: 1760,
    innerH: 984,
    padX: 80,
    padY: 46,
    vpW: 1280,
    vpH: 720,
    isMobile: false,
    deviceScaleFactor: 1,
    assMarginV: 44,
    assMarginH: 110,
    assFontSize: 38,
    wmX: 1700,
    wmY: 10,
    wmW: 188,
    wmH: 28,
  };
}

function cssColorToHex(color: string | undefined, fallbackHex: string): string {
  if (!color) return fallbackHex;
  const trimmed = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  const shortHex = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (shortHex) {
    const [r, g, b] = shortHex[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(trimmed);
  if (rgb) {
    const toHex = (v: string) =>
      Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0').toUpperCase();
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  return fallbackHex;
}

function resolveStagePalette(plan: VideoPlan, page?: DiscoveredPage): StagePalette {
  const id = plan.siteIdentity;
  let hostname = 'product';
  try {
    hostname = new URL(plan.origin).hostname.replace(/^www\./, '');
  } catch {
    hostname = 'product';
  }
  return {
    stageBgHex: cssColorToHex(id?.backgroundColor, '#1E201F'),
    surfaceHex: cssColorToHex(id?.surfaceColor, '#F2EFE3'),
    textHex: cssColorToHex(id?.textColor, '#FFFFFF'),
    accentHex: cssColorToHex(id?.accentColor ?? page?.themeAccent, '#82CC5C'),
    brandName: id?.brandName || hostname,
  };
}

export class ScreenStudioRecordingEngine implements IRecordingEngine {
  readonly stage = 'step-4-recording' as const;

  constructor(private readonly context: RenderContext = {}) {}

  async recordPlan(plan: VideoPlan, script: Step3ScriptOutput): Promise<Step4RecordingOutput> {
    const startMs = Date.now();
    const rootDir = this.context.outputRootDir ?? EXPORTS_ROOT_DIR;
    const safeId = sanitizePlanId(plan.planId);
    const workDir = path.join(rootDir, safeId);
    await fs.mkdir(workDir, { recursive: true });

    const format = resolvePlanFormat(plan);
    const geom = getFormatGeometry(format);
    const watermarked = this.context.watermarked ?? true;
    const captionsEnabled = plan.captionsEnabled !== false;
    const captionStyle = plan.captionStyle ?? DEFAULT_CAPTION_STYLE;
    const palette = resolveStagePalette(
      plan,
      this.context.pagesById?.get(plan.segments[0]?.pageId ?? '')
    );

    const scriptMap = new Map(script.segments.map((s) => [s.segmentOrder, s.narrationText]));
    const isDemoOrigin = (() => {
      try {
        return new URL(plan.origin).hostname === DEMO_SANDBOX_HOST;
      } catch {
        return false;
      }
    })();

    // Give Hook & Outro cards comfortable reading time (>= 1.8s–2.2s)
    const useHookOutroCards = plan.totalDurationSec >= 10 && Boolean(script.hookLine);
    const hookDurSec = useHookOutroCards ? (plan.totalDurationSec >= 14 ? 2.2 : 1.8) : 0;
    const outroDurSec = useHookOutroCards ? (plan.totalDurationSec >= 14 ? 2.2 : 1.8) : 0;
    const availableUiSec = Math.max(2, Number((plan.totalDurationSec - hookDurSec - outroDurSec).toFixed(2)));

    const rawSegSum = Math.max(
      0.5,
      plan.segments.reduce((acc, s) => acc + s.durationSec, 0)
    );
    const uiDurations = plan.segments.map((s) =>
      Math.max(1.0, Number(((s.durationSec / rawSegSum) * availableUiSec).toFixed(2)))
    );
    const diff = Number(
      (availableUiSec - uiDurations.reduce((acc, v) => acc + v, 0)).toFixed(2)
    );
    if (uiDurations.length > 0) {
      uiDurations[uiDurations.length - 1] = Math.max(
        1.0,
        Number((uiDurations[uiDurations.length - 1] + diff).toFixed(2))
      );
    }

    const browser = isDemoOrigin ? null : await launchGuardedBrowser();
    const uiClips: string[] = new Array(plan.segments.length);
    const perSegClicks: number[][] = new Array(plan.segments.length).fill(null).map(() => []);
    const seenLabelsAcrossScenes = new Set<string>();

    let hookClipPath: string | null = null;
    let outroClipPath: string | null = null;

    try {
      const cardTasks: Promise<void>[] = [];
      if (useHookOutroCards) {
        cardTasks.push(
          renderMotionCardClip({
            workDir,
            fileName: 'card-hook.mp4',
            durationSec: hookDurSec,
            headline: script.hookLine || palette.brandName,
            subline:
              plan.siteIdentity?.tagline ||
              plan.siteIdentity?.strongestClaim ||
              `${palette.brandName} — Live Product Walkthrough`,
            badge: (plan.tone ?? 'default').toUpperCase(),
            palette,
            geom,
            watermarked,
          }).then((p) => {
            hookClipPath = p;
          })
        );
        cardTasks.push(
          renderMotionCardClip({
            workDir,
            fileName: 'card-outro.mp4',
            durationSec: outroDurSec,
            headline: script.outroLine || `Try ${palette.brandName}`,
            subline:
              plan.siteIdentity?.strongestClaim ||
              plan.siteIdentity?.tagline ||
              `Live product walkthrough`,
            badge: 'SHIP IT',
            palette,
            geom,
            watermarked,
          }).then((p) => {
            outroClipPath = p;
          })
        );
      }

      if (browser) {
        const CONCURRENCY = 5;
        const recordWork = async () => {
          for (let i = 0; i < plan.segments.length; i += CONCURRENCY) {
            const batch = plan.segments.slice(i, i + CONCURRENCY);
            await Promise.all(
              batch.map(async (seg, offset) => {
                const idx = i + offset;
                const segDur = uiDurations[idx] ?? seg.durationSec;
                const caption = captionsEnabled ? (scriptMap.get(seg.order) ?? seg.title) : '';
                try {
                  const res = await recordLiveBrowserSegment({
                    browser,
                    workDir,
                    segment: { ...seg, durationSec: segDur },
                    caption,
                    captionStyle,
                    watermarked,
                    geom,
                    palette,
                    seenLabels: seenLabelsAcrossScenes,
                  });
                  uiClips[idx] = res.clipPath;
                  perSegClicks[idx] = res.clickOffsetsSec;
                } catch (err) {
                  console.warn(
                    '[video-renderer] Live Chromium segment fallback:',
                    err instanceof Error ? err.message : err
                  );
                  uiClips[idx] = await renderFallbackSvgSegment({
                    workDir,
                    segment: { ...seg, durationSec: segDur },
                    totalSegments: plan.segments.length,
                    page: this.context.pagesById?.get(seg.pageId),
                    caption,
                    captionStyle,
                    watermarked,
                    geom,
                    palette,
                  });
                  perSegClicks[idx] =
                    seg.suggestedMotion === 'click-ripple'
                      ? [Number((segDur * 0.48).toFixed(2))]
                      : [];
                }
              })
            );
          }
        };
        await Promise.all([recordWork(), ...cardTasks]);
      } else {
        await Promise.all([
          ...plan.segments.map(async (seg, idx) => {
            const segDur = uiDurations[idx] ?? seg.durationSec;
            const caption = captionsEnabled ? (scriptMap.get(seg.order) ?? seg.title) : '';
            uiClips[idx] = await renderFallbackSvgSegment({
              workDir,
              segment: { ...seg, durationSec: segDur },
              totalSegments: plan.segments.length,
              page: this.context.pagesById?.get(seg.pageId),
              caption,
              captionStyle,
              watermarked,
              geom,
              palette,
            });
            perSegClicks[idx] =
              seg.suggestedMotion === 'click-ripple'
                ? [Number((segDur * 0.48).toFixed(2))]
                : [];
          }),
          ...cardTasks,
        ]);
      }
    } finally {
      if (browser) {
        await browser.close();
      }
    }

    const orderedClips: string[] = [];
    if (hookClipPath) orderedClips.push(hookClipPath);
    orderedClips.push(...uiClips);
    if (outroClipPath) orderedClips.push(outroClipPath);

    // Build exact rendered timeline (syncs WebVTT, audio voiceover/SFX, and exports)
    const clickTimestampsSec: number[] = [];
    const segmentTimings: RenderedSegmentTiming[] = [];
    let cursorSec = hookDurSec;
    for (let i = 0; i < plan.segments.length; i++) {
      const segDur = uiDurations[i] ?? plan.segments[i].durationSec;
      const startSec = Number(cursorSec.toFixed(2));
      const endSec = Number((cursorSec + segDur).toFixed(2));
      segmentTimings.push({
        segmentOrder: plan.segments[i].order,
        pageId: plan.segments[i].pageId,
        startSec,
        endSec,
      });
      for (const offset of perSegClicks[i] ?? []) {
        clickTimestampsSec.push(Number((startSec + offset).toFixed(2)));
      }
      cursorSec = endSec;
    }

    const concatListPath = path.join(workDir, 'concat.txt');
    const concatText = orderedClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    await fs.writeFile(concatListPath, concatText, 'utf8');

    const rawVideoPath = path.join(workDir, `raw-${geom.outW}x${geom.outH}p60.mp4`);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', rawVideoPath],
      { timeout: 15_000 }
    );

    return {
      planId: plan.planId,
      rawVideoArtifactPath: rawVideoPath,
      durationSec: Number((cursorSec + outroDurSec).toFixed(2)),
      renderLatencyMs: Math.max(1, Date.now() - startMs),
      clickTimestampsSec,
      hookDurationSec: hookDurSec,
      outroDurationSec: outroDurSec,
      segmentTimings,
      config: {
        resolution: { width: geom.outW, height: geom.outH },
        fps: 60,
        codec: 'h264',
        cursorStyle: 'screen-studio',
        allowlistOnlyActions: true,
        blockFormsAndPayments: true,
      },
    };
  }
}

async function recordLiveBrowserSegment(params: {
  browser: Browser;
  workDir: string;
  segment: VideoPlanSegment;
  caption: string;
  captionStyle: CaptionStyleConfig;
  watermarked: boolean;
  geom: FormatGeometry;
  palette: StagePalette;
  seenLabels: Set<string>;
}): Promise<{ clipPath: string; clickOffsetsSec: number[] }> {
  const { browser, workDir, segment, caption, captionStyle, watermarked, geom, palette, seenLabels } = params;
  const videoDir = path.join(workDir, `rec-${segment.order}`);
  await fs.mkdir(videoDir, { recursive: true });

  const vpW = even(geom.vpW);
  const vpH = even(geom.vpH);

  const context = await browser.newContext({
    viewport: { width: vpW, height: vpH },
    isMobile: geom.isMobile,
    hasTouch: geom.isMobile,
    deviceScaleFactor: 1,
    recordVideo: {
      dir: videoDir,
      size: { width: vpW, height: vpH },
    },
  });
  await installBrowserSafetyRoutes(context);

  const contextStartMs = Date.now();
  let recordedWebmPath: string | null = null;
  let trimStartSec = 0.3;
  const clickOffsetsSec: number[] = [];

  try {
    const page = await context.newPage();
    await page.goto(segment.url, { waitUntil: 'domcontentloaded', timeout: 10_000 });
    await waitForHydration(page, 1400);

    // Record at 0.5x speed (SLOW_FACTOR = 2) -> 50 distinct real frames/s mapped cleanly to 60fps
    const SLOW_FACTOR = 2;
    trimStartSec = Math.max(0.2, (Date.now() - contextStartMs) / 1000);
    const activeStartMs = Date.now();
    const targetActiveMs = Math.max(2000, segment.durationSec * 1000 * SLOW_FACTOR + 400);

    await injectStudioCursor(page);

    const allTargets = await findSafeInteractiveTargets(page);
    // Prioritize targets whose labels were not already showcased in prior scenes for natural variety
    const freshTargets = allTargets.filter((t) => !seenLabels.has(t.label.toLowerCase()));
    const pool = freshTargets.length > 0 ? freshTargets : allTargets;
    const fallbackTargets = [
      {
        id: 'fb_1',
        docX: Math.round(vpW * 0.38),
        docY: 320,
        width: 240,
        height: 60,
        tag: 'SECTION',
        label: 'Hero section',
        actionKind: 'section-focus' as const,
        isSafeInPageClick: false,
        score: 40,
      },
      {
        id: 'fb_2',
        docX: Math.round(vpW * 0.5),
        docY: 780,
        width: 340,
        height: 150,
        tag: 'ARTICLE',
        label: 'Feature overview',
        actionKind: 'card-focus' as const,
        isSafeInPageClick: false,
        score: 35,
      },
    ];

    const motion = segment.suggestedMotion;
    const showcaseList = (pool.length > 0 ? pool : fallbackTargets).slice(0, 2);

    // Opening visual hold so viewer reads initial view before motion begins
    await page.waitForTimeout(340 * SLOW_FACTOR);

    if (motion === 'smooth-scroll') {
      // Vary behavior: clean top-to-bottom section browse without forced clicks
      const target = showcaseList[0];
      const vx = Math.max(40, Math.min(vpW - 40, target.docX));
      const vy = Math.max(40, Math.min(vpH - 40, Math.round(vpH * 0.42)));
      await glideCursor60Hz(page, vx, vy, 450 * SLOW_FACTOR);
      await smoothScroll60Hz(page, 460, 1100 * SLOW_FACTOR);
      await highlightAndClickFeature(
        page,
        {
          x: vx,
          y: vy,
          width: target.width,
          height: target.height,
          isSafeInPageClick: false,
          zoomScale: 1,
        },
        false
      );
      seenLabels.add(target.label.toLowerCase());
      await page.waitForTimeout(550 * SLOW_FACTOR);
      await resetZoomAndSpotlight(page);
    } else {
      for (let i = 0; i < showcaseList.length; i++) {
        const elapsed = Date.now() - activeStartMs;
        if (elapsed > targetActiveMs - 950) break;

        const t = showcaseList[i];
        seenLabels.add(t.label.toLowerCase());
        const desiredScroll = Math.max(0, t.docY - Math.round(vpH * 0.42));
        const currentScroll = await page.evaluate(() => window.scrollY);
        if (Math.abs(desiredScroll - currentScroll) > 60) {
          await smoothScroll60Hz(page, desiredScroll, (i === 0 ? 520 : 680) * SLOW_FACTOR);
        }

        const actualScroll = await page.evaluate(() => window.scrollY);
        const vx = Math.max(40, Math.min(vpW - 40, t.docX));
        const vy = Math.max(40, Math.min(vpH - 40, t.docY - actualScroll));

        await glideCursor60Hz(page, vx, vy, 460 * SLOW_FACTOR);

        // Only perform click + ripple when suggestedMotion is click-ripple OR target is an explicit safe tab/filter
        const allowClick =
          t.isSafeInPageClick && (motion === 'click-ripple' || (motion === 'feature-zoom' && i === 0));
        const allowZoom = motion === 'feature-zoom' || (motion === 'click-ripple' && i === 0);

        if (allowClick) {
          const clickTimeSec = Number(
            ((Date.now() - activeStartMs) / 1000 / SLOW_FACTOR).toFixed(2)
          );
          if (clickTimeSec > 0.25 && clickTimeSec < segment.durationSec - 0.35) {
            clickOffsetsSec.push(clickTimeSec);
          }
        }

        await highlightAndClickFeature(
          page,
          {
            x: vx,
            y: vy,
            width: t.width,
            height: t.height,
            isSafeInPageClick: allowClick,
            zoomScale: allowZoom ? 1.035 : 1,
          },
          allowZoom
        );
        await page.waitForTimeout(580 * SLOW_FACTOR);
        await resetZoomAndSpotlight(page);
        await page.waitForTimeout(220 * SLOW_FACTOR);
      }
    }

    const remainingMs = targetActiveMs - (Date.now() - activeStartMs);
    if (remainingMs > 240) {
      const endScroll = await page.evaluate(() => window.scrollY + 120);
      await smoothScroll60Hz(page, endScroll, Math.min(1000, remainingMs * 0.55));
      const finalRem = targetActiveMs - (Date.now() - activeStartMs);
      if (finalRem > 50) {
        await page.waitForTimeout(finalRem);
      }
    }

    recordedWebmPath = (await page.video()?.path()) ?? null;
  } finally {
    await context.close();
  }

  if (!recordedWebmPath) {
    throw new Error('Playwright did not produce a recorded video file');
  }

  const clipPath = path.join(workDir, `seg-${segment.order}.mp4`);
  const watermarkFilter = buildWatermarkDrawFilter(watermarked, geom);

  let captionFilter = '';
  if (caption.trim().length > 0) {
    const assPath = path.join(workDir, `seg-${segment.order}.ass`);
    await fs.writeFile(
      assPath,
      buildSegmentAss(caption, segment.durationSec, geom, captionStyle),
      'utf8'
    );
    const escapedAss = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
    captionFilter = `,ass='${escapedAss}'`;
  }

  const outW = even(geom.outW);
  const outH = even(geom.outH);
  const innerW = even(geom.innerW);
  const innerH = even(geom.innerH);
  // force_original_aspect_ratio=decrease guarantees zero visual squishing/stretching across 16:9 and 9:16
  const vf = `setpts=0.5*(PTS-STARTPTS),scale=${innerW}:${innerH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outW}:${outH}:(ow-iw)/2:${geom.padY}:color=${palette.stageBgHex},fps=60,tpad=stop_mode=clone:stop_duration=2${watermarkFilter}${captionFilter},setsar=1,format=yuv420p`;

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      trimStartSec.toFixed(2),
      '-i',
      recordedWebmPath,
      '-vf',
      vf,
      '-t',
      segment.durationSec.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-an',
      clipPath,
    ],
    { timeout: 30_000 }
  );

  return { clipPath, clickOffsetsSec };
}

function buildWatermarkDrawFilter(watermarked: boolean, geom: FormatGeometry): string {
  if (!watermarked) return '';
  const fontSize = geom.outW <= 760 ? 12 : 14;
  return `,drawbox=x=${geom.wmX}:y=${geom.wmY}:w=${geom.wmW}:h=${geom.wmH}:color=#1E201F@0.88:t=fill,drawtext=text='URL2video Preview':fontcolor=white:fontsize=${fontSize}:x=${geom.wmX + 16}:y=${geom.wmY + 6}`;
}

/**
 * Wraps text into readable complete lines without mid-phrase ellipsis truncation
 * on Hook / Outro motion cards.
 */
function wrapCardLinesComplete(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length > maxCharsPerLine && current) {
      lines.push(current);
      current = w;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function renderMotionCardClip(params: {
  workDir: string;
  fileName: string;
  durationSec: number;
  headline: string;
  subline: string;
  badge: string;
  palette: StagePalette;
  geom: FormatGeometry;
  watermarked: boolean;
}): Promise<string> {
  const { workDir, fileName, durationSec, headline, subline, badge, palette, geom, watermarked } = params;
  const svgPath = path.join(workDir, `${fileName}.svg`);
  const clipPath = path.join(workDir, fileName);

  const w = even(geom.outW);
  const h = even(geom.outH);
  const isCompactWidth = w <= 760;
  const maxCharsHeadline = geom.format === 'landscape' ? 34 : isCompactWidth ? 20 : 22;
  const maxCharsSubline = geom.format === 'landscape' ? 54 : isCompactWidth ? 32 : 34;

  const hLines = wrapCardLinesComplete(headline, maxCharsHeadline).slice(0, 3);
  const subLines = wrapCardLinesComplete(subline, maxCharsSubline).slice(0, 5);
  const hSize = isCompactWidth
    ? hLines.length >= 3
      ? 36
      : 42
    : hLines.length >= 3
      ? geom.format === 'landscape'
        ? 60
        : 52
      : geom.format === 'landscape'
        ? 72
        : 60;
  const subSize = isCompactWidth ? (subLines.length >= 3 ? 17 : 19) : subLines.length >= 3 ? 22 : 26;
  const badgeW = isCompactWidth ? 200 : 280;
  const badgeFont = isCompactWidth ? 14 : 18;
  const wmFont = isCompactWidth ? 12 : 14;
  const centerY = Math.round(h * 0.43);
  const lineH = Math.round(hSize * 1.18);
  const startY = centerY - Math.round(((hLines.length - 1) * lineH) / 2);

  const isLightBg = /^#(F|E|D)/i.test(palette.stageBgHex);
  const titleFill = isLightBg ? '#171918' : '#FFFFFF';
  const subFill = isLightBg ? '#4A4E4C' : '#CBD2CE';

  // Use identical top-right watermark pill geometry across Hook, Live UI, and Outro clips
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <radialGradient id="bragGlow" cx="50%" cy="42%" r="60%">
        <stop offset="0%" stop-color="${palette.accentHex}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${palette.stageBgHex}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="${palette.stageBgHex}"/>
    <rect width="${w}" height="${h}" fill="url(#bragGlow)"/>
    <rect x="${Math.round(w / 2 - badgeW / 2)}" y="${startY - (isCompactWidth ? 86 : 120)}" width="${badgeW}" height="${isCompactWidth ? 34 : 44}" rx="${isCompactWidth ? 17 : 22}" fill="${palette.accentHex}" fill-opacity="0.22" stroke="${palette.accentHex}" stroke-width="2"/>
    <text x="${Math.round(w / 2)}" y="${startY - (isCompactWidth ? 64 : 91)}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="${badgeFont}" font-weight="700" fill="${palette.accentHex}">${escapeXml(badge)}</text>
    ${hLines
      .map(
        (line, idx) =>
          `<text x="${Math.round(w / 2)}" y="${startY + idx * lineH}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="${hSize}" font-weight="700" fill="${titleFill}">${escapeXml(line)}</text>`
      )
      .join('')}
    ${subLines
      .map(
        (line, idx) =>
          `<text x="${Math.round(w / 2)}" y="${startY + hLines.length * lineH + (isCompactWidth ? 24 : 34) + idx * (isCompactWidth ? 26 : 34)}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="${subSize}" font-weight="500" fill="${subFill}">${escapeXml(line)}</text>`
      )
      .join('')}
    ${
      watermarked
        ? `<rect x="${geom.wmX}" y="${geom.wmY}" width="${geom.wmW}" height="${geom.wmH}" rx="12" fill="#1E201F" fill-opacity="0.88"/>
           <text x="${geom.wmX + Math.round(geom.wmW / 2)}" y="${geom.wmY + Math.round(geom.wmH * 0.68)}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="${wmFont}" font-weight="600" fill="#FFFFFF">URL2video Preview</text>`
        : ''
    }
  </svg>`;

  await fs.writeFile(svgPath, svg, 'utf8');

  const frames = Math.max(30, Math.round(durationSec * 60));
  const fadeOutSt = Math.max(0.2, durationSec - 0.16).toFixed(2);
  const vf = `format=yuv420p,loop=loop=${Math.max(1, frames - 1)}:size=1:start=0,setpts=N/(60*TB),fade=t=in:st=0:d=0.18,fade=t=out:st=${fadeOutSt}:d=0.16,setsar=1,format=yuv420p`;

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      svgPath,
      '-vf',
      vf,
      '-r',
      '60',
      '-t',
      durationSec.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'stillimage',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-an',
      clipPath,
    ],
    { timeout: 20_000 }
  );

  return clipPath;
}

async function renderFallbackSvgSegment(params: {
  workDir: string;
  segment: VideoPlanSegment;
  totalSegments: number;
  page?: DiscoveredPage;
  caption: string;
  captionStyle: CaptionStyleConfig;
  watermarked: boolean;
  geom: FormatGeometry;
  palette: StagePalette;
}): Promise<string> {
  const { workDir, segment, totalSegments, page, caption, captionStyle, watermarked, geom, palette } = params;
  const svgPath = path.join(workDir, `seg-${segment.order}.svg`);
  const clipPath = path.join(workDir, `seg-${segment.order}.mp4`);

  const svg = renderStudioFrameSvg({
    segment,
    totalSegments,
    page,
    watermarked,
    palette,
  });

  await fs.writeFile(svgPath, svg, 'utf8');

  const frames = Math.max(30, Math.round(segment.durationSec * 60));
  let captionFilter = '';
  if (caption.trim().length > 0) {
    const assPath = path.join(workDir, `seg-${segment.order}.ass`);
    await fs.writeFile(
      assPath,
      buildSegmentAss(caption, segment.durationSec, geom, captionStyle),
      'utf8'
    );
    const escapedAss = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
    captionFilter = `,ass='${escapedAss}'`;
  }

  const outW = even(geom.outW);
  const outH = even(geom.outH);
  const innerW = even(geom.innerW);
  const innerH = even(geom.innerH);
  const panFilter = buildFastPanFilter(segment.suggestedMotion, segment.durationSec, frames);
  const scaleToTarget =
    geom.format === 'landscape'
      ? ''
      : `,scale=${innerW}:${innerH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=${palette.stageBgHex}`;
  const vf = `${panFilter}${scaleToTarget}${captionFilter},setsar=1,format=yuv420p`;

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      svgPath,
      '-vf',
      vf,
      '-r',
      '60',
      '-t',
      segment.durationSec.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'stillimage',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-an',
      clipPath,
    ],
    { timeout: 30_000 }
  );

  return clipPath;
}

export class VideoVoiceoverAndExporter implements IVoiceoverAndExporter {
  readonly stage = 'step-5-export' as const;

  constructor(private readonly context: RenderContext = {}) {}

  async synthesizeAndExport(
    plan: VideoPlan,
    script: Step3ScriptOutput,
    recording: Step4RecordingOutput
  ): Promise<Step5ExportOutput> {
    const startMs = Date.now();
    const rootDir = this.context.outputRootDir ?? EXPORTS_ROOT_DIR;
    const safeId = sanitizePlanId(plan.planId);
    const workDir = path.join(rootDir, safeId);
    await fs.mkdir(workDir, { recursive: true });

    const format = resolvePlanFormat(plan);
    const aspectRatio: AspectRatioOption = format === 'vertical' ? '9:16' : '16:9';
    const captionStyle = plan.captionStyle ?? DEFAULT_CAPTION_STYLE;
    const geom = getFormatGeometry(format);
    const outW = even(geom.outW);
    const outH = even(geom.outH);

    const vttPath = path.join(workDir, 'captions.vtt');
    const posterPath = path.join(workDir, 'poster.jpg');
    const shareCopyPath = path.join(workDir, 'share-copy.txt');
    const finalMp4Path = path.join(workDir, 'demo.mp4');

    // Use exact probed raw video duration so audio + video never drift or truncate early
    const probedDuration = await probeMediaDurationSec(recording.rawVideoArtifactPath);
    const exactDurationSec = probedDuration && probedDuration > 1 ? probedDuration : plan.totalDurationSec;

    const shareCopyText =
      script.shareCopy?.trim() ||
      `${plan.siteIdentity?.brandName || new URL(plan.origin).hostname} — ${plan.siteIdentity?.strongestClaim || 'Live product walkthrough.'} ${plan.origin}`;

    // Pick first settled live UI highlight frame after Hook card
    const firstUiStart = recording.segmentTimings?.[0]?.startSec ?? 0.5;
    const posterSeekSec = Math.min(
      Math.max(firstUiStart + 0.85, exactDurationSec * 0.32),
      Math.max(firstUiStart + 0.3, exactDurationSec - 1.5)
    );

    const [, , , audioResult] = await Promise.all([
      fs.writeFile(vttPath, buildVttCaptions(script, recording.segmentTimings), 'utf8'),
      fs.writeFile(shareCopyPath, shareCopyText, 'utf8'),
      execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-ss',
          posterSeekSec.toFixed(2),
          '-i',
          recording.rawVideoArtifactPath,
          '-vframes',
          '1',
          '-q:v',
          '2',
          posterPath,
        ],
        { timeout: 10_000 }
      ),
      prepareBragAudioMix(workDir, plan, script, recording, exactDurationSec),
    ]);

    // Bake poster.jpg cleanly onto frame 0 (16.7ms) and encode H.264/AAC +faststart with even dimensions
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        recording.rawVideoArtifactPath,
        '-i',
        posterPath,
        '-i',
        audioResult.audioPath,
        '-filter_complex',
        `[0:v][1:v]overlay=0:0:enable='eq(n,0)',scale=${outW}:${outH},setsar=1,format=yuv420p[vout]`,
        '-map',
        '[vout]',
        '-map',
        '2:a',
        '-c:v',
        'libx264',
        '-preset',
        'faster',
        '-crf',
        '26',
        '-maxrate',
        '1600k',
        '-bufsize',
        '3200k',
        '-r',
        '60',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        '-t',
        exactDurationSec.toFixed(3),
        finalMp4Path,
      ],
      { timeout: 30_000 }
    );

    const stat = await fs.stat(finalMp4Path);

    return {
      planId: plan.planId,
      mp4DownloadUrl: `/api/exports/${safeId}/demo.mp4`,
      captionsVttUrl: `/api/exports/${safeId}/captions.vtt`,
      posterUrl: `/api/exports/${safeId}/poster.jpg`,
      shareCopyUrl: `/api/exports/${safeId}/share-copy.txt`,
      shareCopyText,
      format,
      aspectRatio,
      captionStyle,
      durationSec: Number(exactDurationSec.toFixed(2)),
      resolution: `${outW}x${outH}`,
      fps: 60,
      audioCodec: 'aac',
      videoCodec: 'h264',
      watermarked: this.context.watermarked ?? true,
      fileSizeBytes: stat.size,
      audioMode: audioResult.mode,
      musicAttribution: audioResult.musicUsed ? BRAG_MUSIC_ATTRIBUTION : undefined,
      sfxCount: audioResult.sfxCount,
      exportLatencyMs: Math.max(1, Date.now() - startMs),
    };
  }
}

export function sanitizePlanId(planId: string): string {
  if (!/^[a-z0-9_-]{4,64}$/i.test(planId)) {
    throw new Error('Invalid planId format');
  }
  return planId;
}

async function probeMediaDurationSec(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 8_000 }
    );
    const val = Number.parseFloat(stdout.trim());
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

async function synthesizeElevenLabsSegment(
  workDir: string,
  segmentOrder: number,
  text: string,
  apiKey: string,
  voiceId: string
): Promise<{ path: string; durSec: number } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({ text, model_id: 'eleven_monolingual_v1' }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    const mp3Path = path.join(workDir, `tts-seg-${segmentOrder}.mp3`);
    await fs.writeFile(mp3Path, buf);
    const durSec = await probeMediaDurationSec(mp3Path);
    if (!durSec) return null;
    return { path: mp3Path, durSec };
  } catch {
    return null;
  }
}

async function prepareBragAudioMix(
  workDir: string,
  plan: VideoPlan,
  script: Step3ScriptOutput,
  recording: Step4RecordingOutput,
  durationSec: number
): Promise<{
  audioPath: string;
  mode: 'elevenlabs' | 'brag-music-sfx' | 'ambient-synth';
  musicUsed: boolean;
  sfxCount: number;
}> {
  const targetDur = Math.max(2, durationSec);
  const timingMap = new Map(
    (recording.segmentTimings ?? []).map((t) => [t.segmentOrder, t])
  );

  // 1. Optional per-segment ElevenLabs TTS aligned directly onto each scene window
  const elevenKey = getEnvSecret('ELEVENLABS_API_KEY');
  const voiceId = getEnvSecret('ELEVENLABS_VOICE_ID') ?? '21m00Tcm4TlvDq8ikWAM';
  const voiceClips: Array<{
    file: string;
    delayMs: number;
    atempo: number;
    maxWindowSec: number;
  }> = [];

  if (elevenKey) {
    const results = await Promise.all(
      script.segments.map(async (seg) => {
        const clip = await synthesizeElevenLabsSegment(
          workDir,
          seg.segmentOrder,
          seg.narrationText,
          elevenKey,
          voiceId
        );
        if (!clip) return null;
        const timing = timingMap.get(seg.segmentOrder) ?? seg;
        const startSec = Math.max(0, timing.startSec + 0.14);
        const windowSec = Math.max(0.8, timing.endSec - startSec - 0.12);
        // Compress slightly (clamped <= 1.25x) only when natural TTS overflows its scene cut
        const rawRatio = clip.durSec > windowSec ? clip.durSec / windowSec : 1.0;
        const atempo = Number(Math.min(1.25, Math.max(1.0, rawRatio)).toFixed(3));
        return {
          file: clip.path,
          delayMs: Math.round(startSec * 1000),
          atempo,
          maxWindowSec: windowSec,
        };
      })
    );
    for (const r of results) {
      if (r) voiceClips.push(r);
    }
  }

  const musicEnabled = plan.musicEnabled !== false;
  const sfxEnabled = plan.sfxEnabled !== false;
  const trackCue = musicEnabled ? await loadTrackCuesForTone(plan.tone as BragTonePreset) : null;
  const sfxMap = sfxEnabled ? await getSfxPaths() : null;

  interface SfxEvent {
    file: string;
    delayMs: number;
    vol: number;
  }
  const sfxEvents: SfxEvent[] = [];
  const clickTimestampsSec = recording.clickTimestampsSec ?? [];

  if (sfxMap) {
    if (sfxMap.reveal) {
      sfxEvents.push({ file: sfxMap.reveal, delayMs: 100, vol: 0.48 });
    }
    const filteredClicks = clickTimestampsSec
      .filter((t) => t > 0.4 && t < targetDur - 1.2)
      .slice(0, 6);
    for (const clickSec of filteredClicks) {
      const clickFile = sfxMap.mouseclick ?? sfxMap.click;
      if (clickFile) {
        sfxEvents.push({ file: clickFile, delayMs: Math.round(clickSec * 1000), vol: 0.68 });
      }
    }
    const timings = recording.segmentTimings ?? [];
    if (timings.length > 1 && sfxMap.drop) {
      for (let i = 1; i < Math.min(timings.length, 4); i++) {
        const cutSec = timings[i].startSec;
        const overlapsClick = filteredClicks.some((c) => Math.abs(c - cutSec) < 0.45);
        if (!overlapsClick && cutSec > 0.8 && cutSec < targetDur - 1.2) {
          sfxEvents.push({ file: sfxMap.drop, delayMs: Math.round(cutSec * 1000), vol: 0.42 });
        }
      }
    }
    const outroDur = recording.outroDurationSec ?? 0;
    if (outroDur >= 1.2 && sfxMap.bell) {
      const outroStart = Math.max(0.8, targetDur - outroDur);
      sfxEvents.push({
        file: sfxMap.bell,
        delayMs: Math.round(outroStart * 1000),
        vol: 0.44,
      });
    }
  }

  if (voiceClips.length > 0 || trackCue || sfxEvents.length > 0) {
    try {
      const mixPath = path.join(workDir, 'brag-mix.wav');
      const args: string[] = ['-y'];
      const filters: string[] = [];
      let inputIdx = 0;
      const mixLabels: string[] = [];
      const fadeOutStart = Math.max(0.4, targetDur - 0.85).toFixed(2);
      const musicVol = voiceClips.length > 0 && trackCue ? Number((trackCue.volume * 0.48).toFixed(2)) : trackCue?.volume ?? 0.25;

      if (trackCue) {
        args.push('-stream_loop', '-1', '-t', targetDur.toFixed(3), '-i', trackCue.trackPath);
        filters.push(
          `[${inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${musicVol},afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutStart}:d=0.85,apad=whole_dur=${targetDur.toFixed(3)}[m${inputIdx}]`
        );
        mixLabels.push(`[m${inputIdx}]`);
        inputIdx++;
      } else {
        args.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${targetDur.toFixed(3)}`);
        filters.push(`[${inputIdx}:a]anull[m${inputIdx}]`);
        mixLabels.push(`[m${inputIdx}]`);
        inputIdx++;
      }

      for (const vc of voiceClips) {
        args.push('-i', vc.file);
        const tempoChain = vc.atempo > 1.005 ? `,atempo=${vc.atempo}` : '';
        filters.push(
          `[${inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo${tempoChain},atrim=0:${vc.maxWindowSec.toFixed(2)},afade=t=out:st=${Math.max(0.2, vc.maxWindowSec - 0.12).toFixed(2)}:d=0.12,volume=1.0,adelay=${vc.delayMs}|${vc.delayMs}[v${inputIdx}]`
        );
        mixLabels.push(`[v${inputIdx}]`);
        inputIdx++;
      }

      for (const ev of sfxEvents) {
        args.push('-i', ev.file);
        filters.push(
          `[${inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${ev.vol},adelay=${ev.delayMs}|${ev.delayMs}[s${inputIdx}]`
        );
        mixLabels.push(`[s${inputIdx}]`);
        inputIdx++;
      }

      const mixFilter = `${filters.join(';')};${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,apad=whole_dur=${targetDur.toFixed(3)},alimiter=limit=0.95[aout]`;
      args.push('-filter_complex', mixFilter, '-map', '[aout]', '-t', targetDur.toFixed(3), mixPath);

      await execFileAsync('ffmpeg', args, { timeout: 20_000 });
      return {
        audioPath: mixPath,
        mode: voiceClips.length > 0 ? 'elevenlabs' : 'brag-music-sfx',
        musicUsed: Boolean(trackCue),
        sfxCount: sfxEvents.length,
      };
    } catch (err) {
      console.warn('[video-renderer] Brag audio mix fallback:', err instanceof Error ? err.message : err);
    }
  }

  const audioWavPath = path.join(workDir, 'ambient.wav');
  const expr =
    '0.025*sin(2*PI*261.63*t)*(0.6+0.4*sin(2*PI*0.25*t))+0.018*sin(2*PI*329.63*t)+0.016*sin(2*PI*392.00*t)+0.012*sin(2*PI*493.88*t)';
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc=${expr}|${expr}:d=${targetDur.toFixed(3)}:s=48000`,
      '-af',
      `afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, targetDur - 0.85).toFixed(2)}:d=0.85,apad=whole_dur=${targetDur.toFixed(3)}`,
      audioWavPath,
    ],
    { timeout: 10_000 }
  );

  return { audioPath: audioWavPath, mode: 'ambient-synth', musicUsed: false, sfxCount: 0 };
}

function buildFastPanFilter(motion: CameraMotionType, durationSec: number, frames: number): string {
  const dur = Math.max(0.5, durationSec).toFixed(2);
  const loopPrefix = `format=yuv420p,loop=loop=${Math.max(1, frames - 1)}:size=1:start=0,setpts=N/(60*TB)`;

  if (motion === 'hero-pan') {
    return `${loopPrefix},crop=1920:1080:x='(iw-1920)*(0.25+0.50*min(1,t/${dur}))':y='(ih-1080)*0.40'`;
  }
  if (motion === 'feature-zoom') {
    return `${loopPrefix},crop=1920:1080:x='(iw-1920)*0.50':y='(ih-1080)*(0.20+0.60*min(1,t/${dur}))'`;
  }
  if (motion === 'click-ripple') {
    return `${loopPrefix},crop=1920:1080:x='(iw-1920)*(0.50+0.25*sin(PI*min(1,t/${dur})))':y='(ih-1080)*0.50'`;
  }
  return `${loopPrefix},crop=1920:1080:x='(iw-1920)*0.50':y='(ih-1080)*(0.15+0.70*min(1,t/${dur}))'`;
}

/**
 * Converts standard `#RRGGBB` CSS hex + opacity (0..1) into ASS `&HAABBGGRR` hex format
 * (note: ASS alpha `00` = fully opaque, `FF` = fully transparent, and channels are BGR).
 */
export function cssHexToAssBgr(hex: string, opacity = 1): string {
  const normalized = cssColorToHex(hex, '#FFFFFF').slice(1);
  const rr = normalized.slice(0, 2);
  const gg = normalized.slice(2, 4);
  const bb = normalized.slice(4, 6);
  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  const alphaByte = Math.round((1 - clampedOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${alphaByte}${bb}${gg}${rr}`;
}

/**
 * Splits long segment text into 1–2 readable subtitle lines timed cleanly inside the scene
 * with gentle 0.12s entry and 0.15s pre-cut exit padding, using user-configured caption colors.
 */
export function buildSegmentAss(
  text: string,
  durationSec: number,
  geom: FormatGeometry,
  captionStyle: CaptionStyleConfig = DEFAULT_CAPTION_STYLE
): string {
  const cleanText = text.replace(/\r?\n/g, ' ').replace(/[{}]/g, '').trim();
  const safeStart = Math.min(0.12, durationSec * 0.05);
  const safeEnd = Math.max(safeStart + 0.5, durationSec - 0.15);
  const words = cleanText.split(/\s+/).filter(Boolean);

  const cues: Array<{ start: string; end: string; line: string }> = [];
  if (cleanText.length > 74 && words.length >= 10 && safeEnd - safeStart >= 3.0) {
    const midWord = Math.floor(words.length / 2);
    let splitIdx = midWord;
    for (let offset = 0; offset <= 3; offset++) {
      if (midWord + offset < words.length - 2 && /[,;—–:]$/.test(words[midWord + offset])) {
        splitIdx = midWord + offset + 1;
        break;
      }
      if (midWord - offset >= 3 && /[,;—–:]$/.test(words[midWord - offset])) {
        splitIdx = midWord - offset + 1;
        break;
      }
    }
    const part1 = words.slice(0, splitIdx).join(' ');
    const part2 = words.slice(splitIdx).join(' ');
    const ratio = part1.length / Math.max(1, part1.length + part2.length);
    const midTime = safeStart + (safeEnd - safeStart) * Math.min(0.65, Math.max(0.35, ratio));
    cues.push({ start: formatAssTime(safeStart), end: formatAssTime(midTime - 0.05), line: part1 });
    cues.push({ start: formatAssTime(midTime + 0.03), end: formatAssTime(safeEnd), line: part2 });
  } else {
    cues.push({ start: formatAssTime(safeStart), end: formatAssTime(safeEnd), line: cleanText });
  }

  const events = cues
    .map((c) => `Dialogue: 0,${c.start},${c.end},Default,,0,0,0,,${c.line}`)
    .join('\n');

  const primaryColour = cssHexToAssBgr(captionStyle.textColor, 1);
  const isTransparent =
    captionStyle.backgroundMode === 'transparent' || captionStyle.backgroundOpacity <= 0.02;

  const borderStyle = isTransparent ? 1 : 3;
  const outlineSize = isTransparent ? 3 : 14;
  const shadowSize = isTransparent ? 1 : 0;

  const isDarkText =
    parseInt(cssColorToHex(captionStyle.textColor, '#FFFFFF').slice(1, 3), 16) < 128;
  const outlineColour = isTransparent
    ? cssHexToAssBgr(isDarkText ? '#FFFFFF' : '#111111', 0.72)
    : cssHexToAssBgr(captionStyle.backgroundColor, captionStyle.backgroundOpacity);
  const backColour = isTransparent
    ? '&HFF000000'
    : cssHexToAssBgr(captionStyle.backgroundColor, captionStyle.backgroundOpacity);

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${even(geom.outW)}
PlayResY: ${even(geom.outH)}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${geom.assFontSize},${primaryColour},${primaryColour},${outlineColour},${backColour},1,0,0,0,100,100,0,0,${borderStyle},${outlineSize},${shadowSize},2,${geom.assMarginH},${geom.assMarginH},${geom.assMarginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}
`;
}

function formatAssTime(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const hrs = Math.floor(totalCs / 360_000);
  const mins = Math.floor((totalCs % 360_000) / 6_000);
  const secs = Math.floor((totalCs % 6_000) / 100);
  const cs = totalCs % 100;
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function renderStudioFrameSvg(params: {
  segment: VideoPlanSegment;
  totalSegments: number;
  page?: DiscoveredPage;
  watermarked: boolean;
  palette: StagePalette;
}): string {
  const { segment, totalSegments, page, watermarked, palette } = params;
  const width = 2240;
  const height = 1260;
  const accent = palette.accentHex || page?.themeAccent || '#82CC5C';
  const hostname = (() => {
    try {
      return new URL(segment.url).hostname;
    } catch {
      return 'site';
    }
  })();

  const headline = page?.h1 || segment.title;
  const desc = page?.description || segment.sourceHighlights[0] || segment.focusElementHint;
  const cards = (page?.headings && page.headings.length > 0
    ? page.headings
    : [segment.focusElementHint, segment.category, segment.path]
  )
    .filter(Boolean)
    .slice(0, 3);

  while (cards.length < 3) {
    cards.push(segment.sourceHighlights[cards.length] || segment.title);
  }

  const h1Lines = wrapLines(headline, 44, 2);
  const descLines = wrapLines(desc, 74, 2);

  const h1Svg = h1Lines
    .map(
      (line, idx) =>
        `<text x="230" y="${410 + idx * 68}" font-family="DejaVu Sans,sans-serif" font-size="54" font-weight="700" fill="#2F3130">${escapeXml(line)}</text>`
    )
    .join('');

  const descSvg = descLines
    .map(
      (line, idx) =>
        `<text x="230" y="${565 + idx * 38}" font-family="DejaVu Sans,sans-serif" font-size="26" font-weight="400" fill="#4C504E">${escapeXml(line)}</text>`
    )
    .join('');

  const cardColors = [accent, '#1B8FF5', '#F5D42B'];
  const cardsSvg = cards
    .map((cardTitle, idx) => {
      const x = 230 + idx * 600;
      const truncated = cardTitle.length > 30 ? cardTitle.slice(0, 29) + '…' : cardTitle;
      const snippet =
        page?.keyHighlights[idx] ||
        page?.keyHighlights[0] ||
        `Grounded section from ${segment.path}`;
      const subLines = wrapLines(snippet, 34, 2);

      return `
        <rect x="${x}" y="690" width="565" height="320" rx="28" fill="#FFFFFF" stroke="#DDD7C5" stroke-width="2"/>
        <circle cx="${x + 48}" cy="748" r="18" fill="${cardColors[idx % cardColors.length]}"/>
        <text x="${x + 82}" y="757" font-family="DejaVu Sans,sans-serif" font-size="24" font-weight="700" fill="#2F3130">${escapeXml(truncated)}</text>
        ${subLines
          .map(
            (sl, li) =>
              `<text x="${x + 40}" y="${820 + li * 34}" font-family="DejaVu Sans,sans-serif" font-size="20" fill="#4C504E">${escapeXml(sl)}</text>`
          )
          .join('')}
        <rect x="${x + 40}" y="925" width="180" height="38" rx="19" fill="#F2EFE3"/>
        <text x="${x + 130}" y="950" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="16" font-weight="600" fill="#2F3130">${escapeXml(segment.suggestedMotion)}</text>
      `;
    })
    .join('');

  const cursorX = segment.order % 2 === 1 ? 760 : 1360;
  const cursorY = 780;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <radialGradient id="glow" cx="50%" cy="35%" r="65%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${palette.stageBgHex}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="${palette.stageBgHex}"/>
    <rect width="${width}" height="${height}" fill="url(#glow)"/>
    <rect x="130" y="90" width="1980" height="1060" rx="44" fill="#F2EFE3" stroke="#FFFFFF" stroke-opacity="0.25" stroke-width="3"/>
    <rect x="190" y="138" width="1860" height="82" rx="41" fill="#FFFFFF" stroke="#DDD7C5" stroke-width="2"/>
    <circle cx="242" cy="179" r="14" fill="${accent}"/>
    <text x="274" y="187" font-family="DejaVu Sans,sans-serif" font-size="24" font-weight="700" fill="#2F3130">${escapeXml(hostname)}</text>
    <rect x="590" y="153" width="920" height="52" rx="26" fill="#F2EFE3"/>
    <text x="624" y="187" font-family="DejaVu Sans Mono,monospace" font-size="22" fill="#4C504E">${escapeXml(segment.url)}</text>
    <rect x="1760" y="153" width="250" height="52" rx="26" fill="#2F3130"/>
    <text x="1885" y="186" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">Scene ${segment.order} / ${totalSegments}</text>
    <rect x="230" y="272" width="210" height="44" rx="22" fill="${accent}" fill-opacity="0.32"/>
    <text x="335" y="301" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="19" font-weight="700" fill="#2F3130">${escapeXml(segment.category.toUpperCase())}</text>
    ${h1Svg}
    ${descSvg}
    ${cardsSvg}
    <circle cx="${cursorX}" cy="${cursorY}" r="38" fill="${accent}" fill-opacity="0.24" stroke="${accent}" stroke-width="3"/>
    <circle cx="${cursorX}" cy="${cursorY}" r="14" fill="#2F3130" stroke="#FFFFFF" stroke-width="4"/>
    ${
      watermarked
        ? `<rect x="1920" y="100" width="188" height="28" rx="14" fill="#1E201F" fill-opacity="0.88"/>
           <text x="2014" y="119" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="14" font-weight="600" fill="#FFFFFF">URL2video Preview</text>`
        : ''
    }
  </svg>`;
}
