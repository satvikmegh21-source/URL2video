import type {
  BragTonePreset,
  IScriptGenerator,
  RenderedSegmentTiming,
  Step3ScriptOutput,
  Step3ScriptSegment,
  VideoPlan,
  VideoPlanSegment,
} from '../../../shared/types.ts';

const DANGLING_END_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'nor', 'but', 'yet', 'so', 'with', 'without',
  'on', 'in', 'at', 'by', 'for', 'from', 'to', 'of', 'into', 'onto', 'upon',
  'per', 'as', 'is', 'are', 'was', 'were', 'be', 'being', 'been', 'that',
  'which', 'who', 'whom', 'whose', 'each', 'every', 'your', 'their', 'our',
  'its', 'his', 'her', 'my', 'this', 'these', 'those', 'including', 'via',
  'using', 'through', 'across', 'between', 'among', 'within', 'about',
  'around', 'more', 'most', 'very', 'real-time', 'copy-ready', 'end-to-end',
  'open-source', 'step-by-step', 'side-by-side', 'all-in-one', 'ai-powered',
  'built-in', 'ready-to-use', 'high-contrast', 'zero-config',
]);

/**
 * Step 3: /brag-inspired Grounded Script & Share Copy Generator.
 * Produces complete, natural English sentences grounded strictly in crawled copy,
 * never ending mid-clause or leaving dangling modifiers.
 */
export class GroundedScriptGenerator implements IScriptGenerator {
  readonly stage = 'step-3-script' as const;

  async generateScript(plan: VideoPlan): Promise<Step3ScriptOutput> {
    const tone: BragTonePreset = plan.tone ?? 'default';
    const brandLabel =
      plan.siteIdentity?.brandName || extractBrandLabel(plan.origin, plan.segments[0]?.title);
    const seenTexts = new Set<string>();

    const segments: Step3ScriptSegment[] = plan.segments.map((seg, index) => {
      const narrationText = buildGroundedSegmentLine(
        seg,
        index,
        plan.segments.length,
        brandLabel,
        tone,
        seenTexts
      );
      seenTexts.add(narrationText.toLowerCase());
      const wordCount = countWords(narrationText);
      const groundedFacts = collectGroundedFacts(seg);

      return {
        segmentOrder: seg.order,
        pageId: seg.pageId,
        sceneRole: seg.sceneRole,
        startSec: seg.startSec,
        endSec: seg.endSec,
        narrationText,
        wordCount,
        groundedFacts,
      };
    });

    const totalWords = segments.reduce((sum, s) => sum + s.wordCount, 0);
    const hookLine = buildHookTitleCard(plan, brandLabel, tone);
    const outroLine = buildOutroLockup(plan, brandLabel, tone);
    const shareCopy = buildShareCopy(plan, brandLabel, tone, segments);

    return {
      planId: plan.planId,
      totalWords,
      estimatedDurationSec: Math.round((totalWords / plan.estimatedWpm) * 60 * 10) / 10,
      language: 'en',
      tone,
      hookLine,
      outroLine,
      shareCopy,
      segments,
    };
  }
}

function buildHookTitleCard(plan: VideoPlan, brand: string, tone: BragTonePreset): string {
  const claim = cleanSnippet(
    plan.siteIdentity?.strongestClaim || plan.segments[0]?.sourceHighlights[0] || plan.segments[0]?.title || brand
  );
  const complete = toCompletePhrase(claim, 10, false);
  switch (tone) {
    case 'chaotic':
      return complete.toUpperCase();
    case 'yc-parody':
      return complete.toLowerCase().startsWith(brand.toLowerCase()) ? complete : `${brand}: ${complete}`;
    case 'deadpan':
      return `${brand}. ${complete}.`;
    case 'polished':
      return complete.toLowerCase().startsWith('meet ') || complete.toLowerCase().startsWith(brand.toLowerCase())
        ? complete
        : `Meet ${brand}: ${complete}`;
    case 'cinematic':
      return `${brand} — A closer look`;
    case 'app-store':
      return `Inside ${brand}: ${toCompletePhrase(claim, 7, false)}`;
    default:
      return complete;
  }
}

function buildOutroLockup(plan: VideoPlan, brand: string, tone: BragTonePreset): string {
  const host = (() => {
    try {
      return new URL(plan.origin).hostname.replace(/^www\./, '');
    } catch {
      return plan.origin;
    }
  })();
  if (tone === 'chaotic') return `${brand.toUpperCase()} — ${host}`;
  if (tone === 'deadpan') return `${brand}. ${host}`;
  return `${brand} · ${host}`;
}

function buildShareCopy(
  plan: VideoPlan,
  brand: string,
  tone: BragTonePreset,
  segments: Step3ScriptSegment[]
): string {
  const tagline = cleanSnippet(
    plan.siteIdentity?.tagline || segments[0]?.narrationText || plan.segments[0]?.title || ''
  );
  const highlight = cleanSnippet(segments[1]?.narrationText || segments[0]?.narrationText || '');
  const tagSentence = toCompletePhrase(tagline, 20, true);
  const highlightSentence = toCompletePhrase(highlight, 20, true);
  const host = (() => {
    try {
      return new URL(plan.origin).hostname.replace(/^www\./, '');
    } catch {
      return plan.origin;
    }
  })();

  switch (tone) {
    case 'polished':
      return `Introducing ${brand}: ${tagSentence} Explore it at ${host}`;
    case 'yc-parody':
      return `We built ${brand} for one workflow done right: ${tagSentence} Now live at ${host}`;
    case 'chaotic':
      return `${brand.toUpperCase()}. ${tagSentence.toUpperCase()} See it live: ${host}`;
    case 'deadpan':
      return `Built ${brand}. ${tagSentence} ${host}`;
    case 'cinematic':
      return `${brand}. ${tagSentence} ${host}`;
    case 'app-store':
      return `${brand} is live — ${highlightSentence} Try it at ${host}`;
    default:
      return `Meet ${brand}: ${tagSentence} Live at ${host}`;
  }
}

function extractBrandLabel(origin: string, firstTitle?: string): string {
  if (firstTitle) {
    const pipeParts = firstTitle.split('|').map((s) => s.trim()).filter(Boolean);
    if (pipeParts.length > 1 && pipeParts[pipeParts.length - 1].length <= 24) {
      return pipeParts[pipeParts.length - 1];
    }
    const dashMatch = firstTitle.match(/^([A-Za-z0-9._-]{2,24})\s+[—–-]\s+/);
    if (dashMatch) {
      return dashMatch[1];
    }
  }
  try {
    const host = new URL(origin).hostname.replace(/^www\./, '');
    const first = host.split('.')[0] ?? host;
    const clean = first.split('-')[0] || first;
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  } catch {
    return 'This product';
  }
}

function cleanSnippet(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\|.*$/, '')
    .replace(/\.{2,}$/, '')
    .trim();
}

/**
 * Trims text to a target word budget while preferring complete sentence or
 * grammatical clause boundaries and never leaving dangling trailing words.
 */
export function toCompletePhrase(text: string, targetWords: number, ensurePeriod = true): string {
  const cleaned = cleanSnippet(text);
  if (!cleaned) return '';

  const allWords = cleaned.split(/\s+/).filter(Boolean);
  const softCeiling = Math.max(targetWords + 4, 8);
  if (allWords.length <= softCeiling) {
    const cleanEnd = stripDanglingTail(allWords).join(' ').replace(/[,;:\-–—]+$/, '');
    if (!ensurePeriod) return cleanEnd.replace(/[.!?]+$/, '');
    return /[.!?]$/.test(cleanEnd) ? cleanEnd : `${cleanEnd}.`;
  }

  // 1. Prefer keeping the complete first sentence if within softCeiling + 3
  const firstSentenceMatch = cleaned.match(/^(.+?[.!?])(?:\s+|$)/);
  if (firstSentenceMatch) {
    const sentWords = firstSentenceMatch[1].trim().split(/\s+/).filter(Boolean);
    if (sentWords.length >= 4 && sentWords.length <= softCeiling + 3) {
      const result = firstSentenceMatch[1].trim();
      return ensurePeriod ? result : result.replace(/[.!?]+$/, '');
    }
  }

  // 2. Otherwise cut at a natural clause separator (comma, semicolon, dash) near targetWords
  let chosen = allWords.slice(0, targetWords + 2);
  let clauseCutIdx = -1;
  for (let i = Math.min(chosen.length - 1, targetWords + 1); i >= Math.max(4, Math.floor(targetWords * 0.55)); i--) {
    if (/[,;—–:]$/.test(chosen[i])) {
      clauseCutIdx = i + 1;
      break;
    }
  }
  if (clauseCutIdx !== -1) {
    chosen = chosen.slice(0, clauseCutIdx);
  } else {
    chosen = chosen.slice(0, targetWords);
  }

  chosen = stripDanglingTail(chosen);
  const clipped = chosen.join(' ').replace(/[,;:\-–—]+$/, '').trim();
  if (!ensurePeriod) return clipped.replace(/[.!?]+$/, '');
  return /[.!?]$/.test(clipped) ? clipped : `${clipped}.`;
}

function stripDanglingTail(words: string[]): string[] {
  const res = [...words];
  while (res.length > 4) {
    const rawLast = res[res.length - 1];
    const cleanLast = rawLast.toLowerCase().replace(/[.,;:!?—–-]+$/, '');
    const endsWithHyphen = /-$/.test(rawLast);
    if (endsWithHyphen || DANGLING_END_WORDS.has(cleanLast)) {
      res.pop();
    } else {
      break;
    }
  }
  return res;
}

function buildGroundedSegmentLine(
  seg: VideoPlanSegment,
  index: number,
  total: number,
  brandLabel: string,
  tone: BragTonePreset,
  seenTexts: Set<string>
): string {
  // Fit speaking budget (~2.2 words/sec for calm readable subtitles)
  const budget = Math.max(8, Math.round(seg.durationSec * 2.2));
  const cleanTitle = cleanSnippet(seg.title);
  const highlight = seg.sourceHighlights[0] ? cleanSnippet(seg.sourceHighlights[0]) : '';
  const focus = cleanSnippet(seg.focusElementHint);

  const titleBasedFallback =
    focus && focus.toLowerCase() !== cleanTitle.toLowerCase()
      ? `${cleanTitle}, highlighting ${focus}`
      : cleanTitle;

  const pickNonDuplicate = (preferred: string): string => {
    const candidate = toCompletePhrase(preferred, budget, true);
    if (!seenTexts.has(candidate.toLowerCase())) {
      return preferred;
    }
    return titleBasedFallback;
  };

  let raw = '';
  if (index === 0) {
    const core = pickNonDuplicate(highlight || cleanTitle);
    if (tone === 'deadpan') {
      raw = `${brandLabel}. ${core}`;
    } else if (tone === 'chaotic') {
      raw = core.toUpperCase();
    } else if (tone === 'yc-parody') {
      raw = core.toLowerCase().includes(brandLabel.toLowerCase())
        ? core
        : `${brandLabel}: ${core}`;
    } else {
      raw = core.toLowerCase().includes(brandLabel.toLowerCase())
        ? core
        : `Meet ${brandLabel}: ${core}`;
    }
  } else if (index === total - 1 && total > 1) {
    const core = pickNonDuplicate(highlight || titleBasedFallback);
    const wordCount = core.split(/\s+/).filter(Boolean).length;
    if (tone === 'chaotic') {
      raw = `${brandLabel.toUpperCase()} — ${core.toUpperCase()}`;
    } else if (tone === 'app-store') {
      raw = `Available on ${brandLabel}: ${core}`;
    } else {
      raw = wordCount <= 4 ? `Explore ${core}` : core;
    }
  } else {
    const core = pickNonDuplicate(highlight || titleBasedFallback);
    raw = tone === 'chaotic' ? core.toUpperCase() : core;
  }

  return toCompletePhrase(raw, budget, true);
}

function collectGroundedFacts(seg: VideoPlanSegment): string[] {
  const facts = [seg.title, seg.focusElementHint, ...seg.sourceHighlights]
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(facts)).slice(0, 3);
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  return cleaned ? cleaned.split(/\s+/).length : 0;
}

export function formatVttTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Generates WebVTT captions synchronized cleanly to actual rendered segment timings
 * (when provided by Step 4) so cues align accurately after Hook cards and before Outro cards.
 */
export function buildVttCaptions(
  script: Step3ScriptOutput,
  renderedTimings?: RenderedSegmentTiming[]
): string {
  const timingMap = new Map(
    (renderedTimings ?? []).map((t) => [t.segmentOrder, t])
  );
  const lines: string[] = ['WEBVTT', ''];

  for (const seg of script.segments) {
    const actual = timingMap.get(seg.segmentOrder);
    const cueStart = actual
      ? actual.startSec + Math.min(0.12, Math.max(0, (actual.endSec - actual.startSec) * 0.05))
      : seg.startSec;
    const cueEnd = actual
      ? Math.max(cueStart + 0.5, actual.endSec - 0.12)
      : seg.endSec;

    lines.push(`${seg.segmentOrder}`);
    lines.push(`${formatVttTime(cueStart)} --> ${formatVttTime(cueEnd)}`);
    lines.push(seg.narrationText.trim());
    lines.push('');
  }
  return lines.join('\n');
}
