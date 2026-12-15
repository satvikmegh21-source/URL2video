import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Browser } from 'playwright-core';
import type {
  BragTonePreset,
  CameraMotionType,
  DiscoveredPage,
  IRecordingEngine,
  IVoiceoverAndExporter,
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
  assMarginV: number;
  assFontSize: number;
  wmX: number;
  wmY: number;
}

interface StagePalette {
  stageBgHex: string;
  surfaceHex: string;
  textHex: string;
  accentHex: string;
  brandName: string;
}

export function getFormatGeometry(format: VideoFormat = 'landscape'): FormatGeometry {
  if (format === 'vertical') {
    // /brag-slim safe band: keep critical UI/text cleanly inside 13%..80% of 1920px (y: 250..1536)
    return {
      format: 'vertical',
      outW: 1080,
      outH: 1920,
      innerW: 980,
      innerH: 1180,
      padX: 50,
      padY: 320,
      vpW: 720,
      vpH: 868,
      assMarginV: 410,
      assFontSize: 40,
      wmX: 860,
      wmY: 268,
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
      assMarginV: 42,
      assFontSize: 34,
      wmX: 860,
      wmY: 22,
    };
  }
  return {
    format: 'landscape',
    outW: 1920,
    outH: 1080,
    innerW: 1760,
    innerH: 990,
    padX: 80,
    padY: 38,
    vpW: 1280,
    vpH: 720,
    assMarginV: 38,
    assFontSize: 38,
    wmX: 1690,
    wmY: 6,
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

    const format = plan.format ?? 'landscape';
    const geom = getFormatGeometry(format);
    const watermarked = this.context.watermarked ?? true;
    const captionsEnabled = plan.captionsEnabled !== false;
    const palette = resolveStagePalette(plan, this.context.pagesById?.get(plan.segments[0]?.pageId ?? ''));

    const scriptMap = new Map(script.segments.map((s) => [s.segmentOrder, s.narrationText]));
    const isDemoOrigin = (() => {
      try {
        return new URL(plan.origin).hostname === DEMO_SANDBOX_HOST;
      } catch {
        return false;
      }
    })();

    // Per /brag arc: Hook Card -> Live Product UI Walkthrough -> Outro Punchline
    const useHookOutroCards = plan.totalDurationSec >= 10 && Boolean(script.hookLine);
    const hookDurSec = useHookOutroCards ? 1.6 : 0;
    const outroDurSec = useHookOutroCards ? 1.8 : 0;
    const availableUiSec = Math.max(2, plan.totalDurationSec - hookDurSec - outroDurSec);

    const rawSegSum = Math.max(
      0.5,
      plan.segments.reduce((acc, s) => acc + s.durationSec, 0)
    );
    const uiDurations = plan.segments.map((s) =>
      Math.max(1.0, Number(((s.durationSec / rawSegSum) * availableUiSec).toFixed(2)))
    );
    // Snap rounding difference onto last UI segment so total matches plan.totalDurationSec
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
              `${palette.brandName} · Live Product Tour`,
            badge: (plan.tone ?? 'default').toUpperCase(),
            origin: plan.origin,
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
              `Live product tour · ${palette.brandName}`,
            badge: 'SHIP IT',
            origin: plan.origin,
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
                    watermarked,
                    geom,
                    palette,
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
                    watermarked,
                    geom,
                    palette,
                  });
                  perSegClicks[idx] = [Number((segDur * 0.45).toFixed(2))];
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
              watermarked,
              geom,
              palette,
            });
            perSegClicks[idx] = [Number((segDur * 0.45).toFixed(2))];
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

    // Flatten click timestamps into global timeline seconds
    const clickTimestampsSec: number[] = [];
    let cursorSec = hookDurSec;
    for (let i = 0; i < uiDurations.length; i++) {
      for (const offset of perSegClicks[i] ?? []) {
        clickTimestampsSec.push(Number((cursorSec + offset).toFixed(2)));
      }
      cursorSec += uiDurations[i];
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
      durationSec: plan.totalDurationSec,
      renderLatencyMs: Math.max(1, Date.now() - startMs),
      clickTimestampsSec,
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
  watermarked: boolean;
  geom: FormatGeometry;
  palette: StagePalette;
}): Promise<{ clipPath: string; clickOffsetsSec: number[] }> {
  const { browser, workDir, segment, caption, watermarked, geom, palette } = params;
  const videoDir = path.join(workDir, `rec-${segment.order}`);
  await fs.mkdir(videoDir, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: geom.vpW, height: geom.vpH },
    deviceScaleFactor: 1,
    recordVideo: {
      dir: videoDir,
      size: { width: geom.vpW, height: geom.vpH },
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

    // Record at 0.5x speed (SLOW_FACTOR = 2) so Playwright's 25fps capture yields 50 distinct real frames/sec at 1.0x
    const SLOW_FACTOR = 2;
    trimStartSec = Math.max(0.2, (Date.now() - contextStartMs) / 1000);
    const activeStartMs = Date.now();
    const targetActiveMs = Math.max(2000, segment.durationSec * 1000 * SLOW_FACTOR + 400);

    await injectStudioCursor(page);

    const allTargets = await findSafeInteractiveTargets(page);
    const fallbackTargets = [
      { docX: Math.round(geom.vpW * 0.36), docY: 320, width: 220, height: 52, isSafeInPageClick: false },
      { docX: Math.round(geom.vpW * 0.44), docY: 760, width: 320, height: 140, isSafeInPageClick: false },
      { docX: Math.round(geom.vpW * 0.54), docY: 1200, width: 320, height: 140, isSafeInPageClick: false },
    ];
    const showcaseList = (allTargets.length > 0 ? allTargets : fallbackTargets).slice(0, 3);

    for (let i = 0; i < showcaseList.length; i++) {
      const elapsed = Date.now() - activeStartMs;
      if (elapsed > targetActiveMs - 900) break;

      const t = showcaseList[i];
      const desiredScroll = Math.max(0, t.docY - Math.round(geom.vpH * 0.42));
      const currentScroll = await page.evaluate(() => window.scrollY);
      if (Math.abs(desiredScroll - currentScroll) > 60) {
        await smoothScroll60Hz(page, desiredScroll, (i === 0 ? 500 : 700) * SLOW_FACTOR);
      }

      const actualScroll = await page.evaluate(() => window.scrollY);
      const vx = Math.max(36, Math.min(geom.vpW - 36, t.docX));
      const vy = Math.max(36, Math.min(geom.vpH - 36, t.docY - actualScroll));

      await glideCursor60Hz(page, vx, vy, 450 * SLOW_FACTOR);
      const clickTimeSec = Number(
        ((Date.now() - activeStartMs) / 1000 / SLOW_FACTOR).toFixed(2)
      );
      if (clickTimeSec > 0.15 && clickTimeSec < segment.durationSec - 0.25) {
        clickOffsetsSec.push(clickTimeSec);
      }
      await highlightAndClickFeature(
        page,
        {
          x: vx,
          y: vy,
          width: t.width,
          height: t.height,
          isSafeInPageClick: t.isSafeInPageClick,
        },
        true
      );
      await page.waitForTimeout(600 * SLOW_FACTOR);
      await resetZoomAndSpotlight(page);
      await page.waitForTimeout(220 * SLOW_FACTOR);
    }

    const remainingMs = targetActiveMs - (Date.now() - activeStartMs);
    if (remainingMs > 200) {
      const endScroll = await page.evaluate(() => window.scrollY + 130);
      await smoothScroll60Hz(page, endScroll, Math.min(1100, remainingMs * 0.6));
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
  const watermarkFilter = watermarked
    ? `,drawbox=x=${geom.wmX}:y=${geom.wmY}:w=172:h=26:color=#1E201F@0.88:t=fill,drawtext=text='URL2video Preview':fontcolor=white:fontsize=14:x=${geom.wmX + 16}:y=${geom.wmY + 7}`
    : '';

  let captionFilter = '';
  if (caption.trim().length > 0) {
    const assPath = path.join(workDir, `seg-${segment.order}.ass`);
    await fs.writeFile(assPath, buildSegmentAss(caption, segment.durationSec, geom), 'utf8');
    const escapedAss = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
    captionFilter = `,ass='${escapedAss}'`;
  }

  const vf = `setpts=0.5*(PTS-STARTPTS),scale=${geom.innerW}:${geom.innerH}:flags=lanczos,pad=${geom.outW}:${geom.outH}:${geom.padX}:${geom.padY}:color=${palette.stageBgHex},fps=60,tpad=stop_mode=clone:stop_duration=2${watermarkFilter}${captionFilter}`;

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

async function renderMotionCardClip(params: {
  workDir: string;
  fileName: string;
  durationSec: number;
  headline: string;
  subline: string;
  badge: string;
  origin: string;
  palette: StagePalette;
  geom: FormatGeometry;
  watermarked: boolean;
}): Promise<string> {
  const { workDir, fileName, durationSec, headline, subline, badge, palette, geom, watermarked } = params;
  const svgPath = path.join(workDir, `${fileName}.svg`);
  const clipPath = path.join(workDir, fileName);

  const w = geom.outW;
  const h = geom.outH;
  const maxChars = geom.format === 'landscape' ? 32 : 22;
  const hLines = wrapLines(headline, maxChars, 3);
  const subLines = wrapLines(subline, maxChars + 14, 2);
  const hSize = geom.format === 'landscape' ? 74 : 62;
  const centerY = Math.round(h * 0.45);
  const lineH = Math.round(hSize * 1.18);
  const startY = centerY - Math.round(((hLines.length - 1) * lineH) / 2);

  // Subtle contrast text on background
  const isLightBg = /^#(F|E|D)/i.test(palette.stageBgHex);
  const titleFill = isLightBg ? '#171918' : '#FFFFFF';
  const subFill = isLightBg ? '#4A4E4C' : '#CBD2CE';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <radialGradient id="bragGlow" cx="50%" cy="42%" r="60%">
        <stop offset="0%" stop-color="${palette.accentHex}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${palette.stageBgHex}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="${palette.stageBgHex}"/>
    <rect width="${w}" height="${h}" fill="url(#bragGlow)"/>
    <rect x="${Math.round(w / 2 - 140)}" y="${startY - 120}" width="280" height="44" rx="22" fill="${palette.accentHex}" fill-opacity="0.22" stroke="${palette.accentHex}" stroke-width="2"/>
    <text x="${Math.round(w / 2)}" y="${startY - 91}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="18" font-weight="700" fill="${palette.accentHex}">${escapeXml(badge)}</text>
    ${hLines
      .map(
        (line, idx) =>
          `<text x="${Math.round(w / 2)}" y="${startY + idx * lineH}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="${hSize}" font-weight="700" fill="${titleFill}">${escapeXml(line)}</text>`
      )
      .join('')}
    ${subLines
      .map(
        (line, idx) =>
          `<text x="${Math.round(w / 2)}" y="${startY + hLines.length * lineH + 34 + idx * 38}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="26" font-weight="500" fill="${subFill}">${escapeXml(line)}</text>`
      )
      .join('')}
    ${
      watermarked
        ? `<text x="${w - 40}" y="${h - 28}" text-anchor="end" font-family="DejaVu Sans,sans-serif" font-size="16" font-weight="600" fill="${subFill}" fill-opacity="0.7">URL2video · Preview</text>`
        : ''
    }
  </svg>`;

  await fs.writeFile(svgPath, svg, 'utf8');

  const frames = Math.max(30, Math.round(durationSec * 60));
  const vf = `format=yuv420p,loop=loop=${Math.max(1, frames - 1)}:size=1:start=0,setpts=N/(60*TB),fade=t=in:st=0:d=0.18`;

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
  watermarked: boolean;
  geom: FormatGeometry;
  palette: StagePalette;
}): Promise<string> {
  const { workDir, segment, totalSegments, page, caption, watermarked, geom, palette } = params;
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
    await fs.writeFile(assPath, buildSegmentAss(caption, segment.durationSec, geom), 'utf8');
    const escapedAss = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
    captionFilter = `,ass='${escapedAss}'`;
  }

  const panFilter = buildFastPanFilter(segment.suggestedMotion, segment.durationSec, frames);
  const scaleToTarget =
    geom.format === 'landscape'
      ? ''
      : `,scale=${geom.innerW}:${geom.innerH}:force_original_aspect_ratio=decrease,pad=${geom.outW}:${geom.outH}:(ow-iw)/2:(oh-ih)/2:color=${palette.stageBgHex}`;
  const vf = `${panFilter}${scaleToTarget}${captionFilter}`;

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

    const format = plan.format ?? 'landscape';
    const geom = getFormatGeometry(format);
    const vttPath = path.join(workDir, 'captions.vtt');
    const posterPath = path.join(workDir, 'poster.jpg');
    const shareCopyPath = path.join(workDir, 'share-copy.txt');
    const finalMp4Path = path.join(workDir, 'demo.mp4');

    const shareCopyText =
      script.shareCopy?.trim() ||
      `${plan.siteIdentity?.brandName || new URL(plan.origin).hostname} — ${plan.siteIdentity?.strongestClaim || 'Live product walkthrough.'} ${plan.origin}`;

    const posterSeekSec = Math.min(
      Math.max(0.5, plan.totalDurationSec * 0.35),
      Math.max(1.0, plan.totalDurationSec - 1.2)
    );

    const [, , , audioResult] = await Promise.all([
      fs.writeFile(vttPath, buildVttCaptions(script), 'utf8'),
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
      prepareBragAudioMix(workDir, plan, script, recording.clickTimestampsSec ?? []),
    ]);

    // Bake poster.jpg cleanly onto frame 0 (16.7ms) so social previews & <video> show crisp poster frame immediately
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
        "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[vout]",
        '-map',
        '[vout]',
        '-map',
        '2:a',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-r',
        '60',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-movflags',
        '+faststart',
        '-t',
        plan.totalDurationSec.toFixed(2),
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
      durationSec: plan.totalDurationSec,
      resolution: `${geom.outW}x${geom.outH}`,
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

async function prepareBragAudioMix(
  workDir: string,
  plan: VideoPlan,
  script: Step3ScriptOutput,
  clickTimestampsSec: number[]
): Promise<{
  audioPath: string;
  mode: 'elevenlabs' | 'brag-music-sfx' | 'ambient-synth';
  musicUsed: boolean;
  sfxCount: number;
}> {
  const durationSec = Math.max(2, plan.totalDurationSec);
  const elevenKey = getEnvSecret('ELEVENLABS_API_KEY');
  const voiceId = getEnvSecret('ELEVENLABS_VOICE_ID') ?? '21m00Tcm4TlvDq8ikWAM';

  if (elevenKey) {
    try {
      const fullText = script.segments.map((s) => s.narrationText).join(' ');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'xi-api-key': elevenKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({ text: fullText, model_id: 'eleven_monolingual_v1' }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const mp3Path = path.join(workDir, 'voiceover.mp3');
        await fs.writeFile(mp3Path, buf);
        return { audioPath: mp3Path, mode: 'elevenlabs', musicUsed: false, sfxCount: 0 };
      }
    } catch {
      // Fall back cleanly to bundled brag audio mix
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

  if (sfxMap) {
    if (sfxMap.reveal) {
      sfxEvents.push({ file: sfxMap.reveal, delayMs: 80, vol: 0.5 });
    }
    const filteredClicks = clickTimestampsSec
      .filter((t) => t > 0.4 && t < durationSec - 1.2)
      .slice(0, 6);
    for (const clickSec of filteredClicks) {
      const clickFile = sfxMap.mouseclick ?? sfxMap.click;
      if (clickFile) {
        sfxEvents.push({ file: clickFile, delayMs: Math.round(clickSec * 1000), vol: 0.7 });
      }
    }
    if (plan.segments.length > 1 && sfxMap.drop) {
      const cutSec = plan.segments[1].startSec;
      if (cutSec > 0.8 && cutSec < durationSec - 1.2) {
        sfxEvents.push({ file: sfxMap.drop, delayMs: Math.round(cutSec * 1000), vol: 0.48 });
      }
    }
    if (durationSec >= 10 && sfxMap.bell) {
      sfxEvents.push({
        file: sfxMap.bell,
        delayMs: Math.round((durationSec - 1.8) * 1000),
        vol: 0.46,
      });
    }
  }

  if (trackCue || sfxEvents.length > 0) {
    try {
      const mixPath = path.join(workDir, 'brag-mix.wav');
      const args: string[] = ['-y'];
      const filters: string[] = [];
      let inputIdx = 0;
      const mixLabels: string[] = [];

      if (trackCue) {
        args.push('-stream_loop', '-1', '-t', durationSec.toFixed(2), '-i', trackCue.trackPath);
        const fadeOutStart = Math.max(0.4, durationSec - 0.8).toFixed(2);
        filters.push(
          `[${inputIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${trackCue.volume},afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=0.8[m${inputIdx}]`
        );
        mixLabels.push(`[m${inputIdx}]`);
        inputIdx++;
      } else {
        args.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${durationSec.toFixed(2)}`);
        filters.push(`[${inputIdx}:a]anull[m${inputIdx}]`);
        mixLabels.push(`[m${inputIdx}]`);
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

      const mixFilter = `${filters.join(';')};${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`;
      args.push('-filter_complex', mixFilter, '-map', '[aout]', '-t', durationSec.toFixed(2), mixPath);

      await execFileAsync('ffmpeg', args, { timeout: 15_000 });
      return {
        audioPath: mixPath,
        mode: 'brag-music-sfx',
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
      `aevalsrc=${expr}|${expr}:d=${durationSec.toFixed(2)}:s=48000`,
      '-af',
      `afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, durationSec - 0.8).toFixed(2)}:d=0.8`,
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

function buildSegmentAss(text: string, durationSec: number, geom: FormatGeometry): string {
  const end = formatAssTime(durationSec);
  const cleanText = text.replace(/\r?\n/g, ' ').replace(/[{}]/g, '');
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${geom.outW}
PlayResY: ${geom.outH}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${geom.assFontSize},&H00FFFFFF,&H00FFFFFF,&H001A1B1A,&HCC1A1B1A,1,0,0,0,100,100,0,0,3,16,0,2,100,100,${geom.assMarginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,${end},Default,,0,0,0,,${cleanText}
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
        ? `<rect x="1790" y="1062" width="270" height="44" rx="22" fill="#2F3130" fill-opacity="0.88"/>
           <text x="1925" y="1090" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-size="17" font-weight="600" fill="#FFFFFF">URL2video · Preview</text>`
        : ''
    }
  </svg>`;
}
