import crypto from 'node:crypto';
import type {
  AspectRatioOption,
  BragTonePreset,
  CameraMotionType,
  CaptionStyleConfig,
  DiscoveredPage,
  SiteVisualIdentity,
  VideoFormat,
  VideoPlan,
  VideoPlanSegment,
} from '../../../shared/types.ts';
import { findNearestBeatTimestamps, loadTrackCuesForTone } from '../brag-audio/index.ts';

export const DEFAULT_CAPTION_STYLE: CaptionStyleConfig = {
  textColor: '#FFFFFF',
  backgroundColor: '#1A1B1A',
  backgroundMode: 'dark-translucent',
  backgroundOpacity: 0.8,
};

export function resolveDimensionsForFormat(
  format?: VideoFormat,
  aspectRatio?: AspectRatioOption
): { format: VideoFormat; aspectRatio: AspectRatioOption; width: number; height: number } {
  if (aspectRatio === '9:16' || (!aspectRatio && format === 'vertical')) {
    return { format: 'vertical', aspectRatio: '9:16', width: 720, height: 1280 };
  }
  if (format === 'square') {
    return { format: 'square', aspectRatio: '16:9', width: 1080, height: 1080 };
  }
  return { format: 'landscape', aspectRatio: '16:9', width: 1920, height: 1080 };
}

export const MAX_PAGES_FOR_30S_VIDEO = 7;
export const RECOMMENDED_MIN_PAGES = 5;
export const TARGET_DURATION_SEC = 30;
export const ESTIMATED_WPM = 140;

export class PlanBuilderError extends Error {
  constructor(
    public readonly code: 'NO_PAGES_SELECTED' | 'TOO_MANY_PAGES' | 'PAGE_NOT_FOUND',
    message: string
  ) {
    super(message);
    this.name = 'PlanBuilderError';
  }
}

export function buildVideoPlan(params: {
  origin: string;
  availablePages: DiscoveredPage[];
  selectedPageIds: string[];
  tone?: BragTonePreset;
  creativeDirection?: string;
  format?: VideoFormat;
  aspectRatio?: AspectRatioOption;
  captionStyle?: CaptionStyleConfig;
  targetDurationSec?: number;
  musicEnabled?: boolean;
  sfxEnabled?: boolean;
  captionsEnabled?: boolean;
  siteIdentity?: SiteVisualIdentity;
}): VideoPlan {
  const {
    origin,
    availablePages,
    selectedPageIds,
    tone = 'default',
    creativeDirection,
    format,
    aspectRatio,
    captionStyle,
    targetDurationSec = TARGET_DURATION_SEC,
    musicEnabled = true,
    sfxEnabled = true,
    captionsEnabled = true,
    siteIdentity,
  } = params;

  const resolvedDims = resolveDimensionsForFormat(format, aspectRatio);
  const resolvedCaptionStyle: CaptionStyleConfig = {
    ...DEFAULT_CAPTION_STYLE,
    ...captionStyle,
  };

  const clampedDuration = Math.min(30, Math.max(15, Math.round(targetDurationSec)));

  if (selectedPageIds.length === 0) {
    throw new PlanBuilderError('NO_PAGES_SELECTED', 'Select at least 1 page to preview a video plan.');
  }

  if (selectedPageIds.length > MAX_PAGES_FOR_30S_VIDEO) {
    throw new PlanBuilderError(
      'TOO_MANY_PAGES',
      `A launch demo fits up to ${MAX_PAGES_FOR_30S_VIDEO} pages. Remove ${
        selectedPageIds.length - MAX_PAGES_FOR_30S_VIDEO
      } page(s).`
    );
  }

  const pageMap = new Map(availablePages.map((p) => [p.id, p]));
  const selectedPages: DiscoveredPage[] = [];
  for (const id of selectedPageIds) {
    const found = pageMap.get(id);
    if (!found) {
      throw new PlanBuilderError('PAGE_NOT_FOUND', `Selected page "${id}" was not found in crawl results.`);
    }
    selectedPages.push(found);
  }

  const durations = allocateDurations(selectedPages, clampedDuration, tone);
  let cursor = 0;
  const cutTimes: number[] = [];

  const segments: VideoPlanSegment[] = selectedPages.map((page, index) => {
    const durationSec = durations[index];
    const startSec = roundToHalf(cursor);
    const endSec = roundToHalf(cursor + durationSec);
    cursor = endSec;
    if (index < selectedPages.length - 1) {
      cutTimes.push(endSec);
    }

    const estimatedWords = Math.max(4, Math.round((durationSec / 60) * ESTIMATED_WPM));
    const suggestedMotion = pickSuggestedMotion(page, index);
    const focusElementHint = page.headings[0] || page.h1 || page.title;
    const sceneRole: VideoPlanSegment['sceneRole'] =
      index === 0 ? 'hook' : index === selectedPages.length - 1 && selectedPages.length > 2 ? 'outro' : 'live-ui';

    return {
      order: index + 1,
      pageId: page.id,
      url: page.url,
      path: page.path,
      title: page.title,
      category: page.category,
      sceneRole,
      startSec,
      endSec,
      durationSec,
      estimatedWords,
      suggestedMotion,
      focusElementHint,
      sourceHighlights: page.keyHighlights.slice(0, 2),
      screenshotDataUrl: page.screenshot?.dataUrl,
    };
  });

  const targetWordCount = segments.reduce((acc, seg) => acc + seg.estimatedWords, 0);
  const totalDurationSec = roundToHalf(segments.reduce((acc, seg) => acc + seg.durationSec, 0));

  const count = selectedPages.length;
  let pacingStatus: VideoPlan['pacingStatus'] = 'optimal';
  let pacingNote = `Balanced ${tone} pacing (~${roundToHalf(totalDurationSec / count)}s per scene, ~${targetWordCount} words @ 140 wpm).`;

  if (count < 3) {
    pacingStatus = 'too-short';
    pacingNote = `Only ${count} page(s) selected — each scene runs ${roundToHalf(totalDurationSec / count)}s. Adding 3–5 more pages sharpens the brag arc.`;
  } else if (count < RECOMMENDED_MIN_PAGES && clampedDuration >= 25) {
    pacingStatus = 'too-short';
    pacingNote = `${count} pages selected. Adding ${RECOMMENDED_MIN_PAGES - count}–${
      MAX_PAGES_FOR_30S_VIDEO - count
    } more pages hits the sweet spot for a ${clampedDuration}s demo.`;
  } else if (count === MAX_PAGES_FOR_30S_VIDEO) {
    pacingStatus = 'tight';
    pacingNote = `7 pages selected — rapid ${roundToHalf(totalDurationSec / count)}s cuts across the ${clampedDuration}s arc.`;
  }

  const cueTrack = musicEnabled ? loadTrackCuesForTone(tone) : null;
  const beatLockedTimestamps = musicEnabled ? findNearestBeatTimestamps(cutTimes, tone) : [];

  return {
    planId: `plan_${crypto.randomBytes(8).toString('hex')}`,
    origin,
    createdAt: new Date().toISOString(),
    targetDurationSec: clampedDuration,
    totalDurationSec,
    targetWordCount,
    estimatedWpm: ESTIMATED_WPM,
    minRecommendedPages: 3,
    maxPagesAllowed: MAX_PAGES_FOR_30S_VIDEO,
    recommendedRange: [RECOMMENDED_MIN_PAGES, MAX_PAGES_FOR_30S_VIDEO],
    selectedCount: count,
    pacingStatus,
    pacingNote,
    tone,
    creativeDirection,
    format: resolvedDims.format,
    aspectRatio: resolvedDims.aspectRatio,
    outputDimensions: { width: resolvedDims.width, height: resolvedDims.height },
    captionStyle: resolvedCaptionStyle,
    musicEnabled,
    sfxEnabled,
    captionsEnabled,
    musicTrackName: cueTrack?.trackFile,
    beatLockedTimestamps,
    siteIdentity,
    segments,
    futurePipelineReady: {
      step3ScriptContract: 'ready',
      step4RecordingContract: 'ready',
      step5ExportContract: 'ready',
    },
  };
}

function allocateDurations(
  pages: DiscoveredPage[],
  targetDurationSec: number,
  tone: BragTonePreset
): number[] {
  const n = pages.length;
  if (n === 1) return [targetDurationSec];

  const weights = pages.map((page, idx) => {
    if (idx === 0 || page.category === 'landing') {
      return tone === 'chaotic' ? 1.05 : 1.25;
    }
    if (page.category === 'features' || page.category === 'product') return 1.1;
    if (page.category === 'pricing') return 0.9;
    return 1.0;
  });

  const weightSum = weights.reduce((a, b) => a + b, 0);
  const totalHalfSecs = targetDurationSec * 2;
  const rawUnits = weights.map((w) => (w / weightSum) * totalHalfSecs);
  const floored = rawUnits.map((u) => Math.max(4, Math.floor(u)));
  let remainder = totalHalfSecs - floored.reduce((a, b) => a + b, 0);

  let idx = 0;
  while (remainder > 0) {
    floored[idx % n] += 1;
    remainder -= 1;
    idx += 1;
  }
  while (remainder < 0) {
    const pos = idx % n;
    if (floored[pos] > 4) {
      floored[pos] -= 1;
      remainder += 1;
    }
    idx += 1;
  }

  return floored.map((units) => units / 2);
}

function pickSuggestedMotion(page: DiscoveredPage, index: number): CameraMotionType {
  if (index === 0 || page.category === 'landing') return 'hero-pan';
  if (page.hasInteractiveUi && index % 2 === 1) return 'click-ripple';
  if (page.category === 'features' || page.category === 'product') return 'feature-zoom';
  return 'smooth-scroll';
}

function roundToHalf(val: number): number {
  return Math.round(val * 2) / 2;
}
