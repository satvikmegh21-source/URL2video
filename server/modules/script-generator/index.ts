import type {
  BragTonePreset,
  IScriptGenerator,
  Step3ScriptOutput,
  Step3ScriptSegment,
  VideoPlan,
  VideoPlanSegment,
} from '../../../shared/types.ts';

const DANGLING_END_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'with', 'without', 'on', 'in', 'at', 'by',
  'for', 'from', 'to', 'of', 'into', 'onto', 'per', 'as', 'is', 'are', 'was',
  'that', 'which', 'who', 'each', 'every', 'your', 'their', 'our',
]);

/**
 * Step 3: /brag-inspired Grounded Script & Share Copy Generator.
 * Adapts framing & energy to the 7 /brag tone presets while keeping every factual claim
 * strictly grounded in the live crawled site copy (zero invented numbers or SaaS clichés).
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
  const clipped = trimToWordBudget(claim, 9).replace(/\.$/, '');
  switch (tone) {
    case 'chaotic':
      return clipped.toUpperCase();
    case 'yc-parody':
      return `${brand}: ${clipped}`;
    case 'deadpan':
      return `${brand}. ${clipped}.`;
    case 'polished':
      return `Meet ${brand} — ${clipped}`;
    case 'cinematic':
      return `${brand}: A closer look`;
    case 'app-store':
      return `Inside ${brand}: ${trimToWordBudget(clipped, 6).replace(/\.$/, '')}`;
    default:
      return clipped;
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
  const host = (() => {
    try {
      return new URL(plan.origin).hostname.replace(/^www\./, '');
    } catch {
      return plan.origin;
    }
  })();

  switch (tone) {
    case 'polished':
      return `Introducing ${brand}: ${trimToWordBudget(tagline, 18)} ${host}`;
    case 'yc-parody':
      return `We built ${brand} to handle one thing seriously: ${trimToWordBudget(tagline, 16)} Now live at ${host}`;
    case 'chaotic':
      return `${brand.toUpperCase()}. ${trimToWordBudget(tagline, 14).toUpperCase()} Check ${host}`;
    case 'deadpan':
      return `Made ${brand}. ${trimToWordBudget(tagline, 16)} ${host}`;
    case 'cinematic':
      return `${brand}. ${trimToWordBudget(tagline, 18)} ${host}`;
    case 'app-store':
      return `${brand} is live — ${trimToWordBudget(highlight, 18)} Try it at ${host}`;
    default:
      return `Built ${brand}. ${trimToWordBudget(tagline, 18)} ${host}`;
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
    .trim();
}

function trimToWordBudget(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return words.join(' ');
  }

  let chosen = words.slice(0, maxWords);
  while (chosen.length > 4) {
    const last = chosen[chosen.length - 1].toLowerCase().replace(/[.,;:!?-]+$/, '');
    if (DANGLING_END_WORDS.has(last)) {
      chosen = chosen.slice(0, -1);
    } else {
      break;
    }
  }

  const clipped = chosen.join(' ').replace(/[,;:-]+$/, '');
  return /[.!?]$/.test(clipped) ? clipped : `${clipped}.`;
}

function buildGroundedSegmentLine(
  seg: VideoPlanSegment,
  index: number,
  total: number,
  brandLabel: string,
  tone: BragTonePreset,
  seenTexts: Set<string>
): string {
  const budget = Math.max(9, seg.estimatedWords);
  const cleanTitle = cleanSnippet(seg.title);
  const highlight = seg.sourceHighlights[0] ? cleanSnippet(seg.sourceHighlights[0]) : '';
  const focus = cleanSnippet(seg.focusElementHint);

  const titleBasedFallback =
    focus && focus.toLowerCase() !== cleanTitle.toLowerCase()
      ? `${cleanTitle}, covering ${focus}`
      : cleanTitle;

  const pickNonDuplicate = (preferred: string): string => {
    const candidate = trimToWordBudget(preferred, budget + 6);
    const normalized = (/[.!?]$/.test(candidate) ? candidate : `${candidate}.`).toLowerCase();
    if (!seenTexts.has(normalized)) {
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
      raw = `Available now on ${brandLabel}: ${core}`;
    } else {
      raw = wordCount <= 4 ? `Explore ${core}` : core;
    }
  } else {
    const core = pickNonDuplicate(highlight || titleBasedFallback);
    raw = tone === 'chaotic' ? core.toUpperCase() : core;
  }

  const bounded = trimToWordBudget(raw, budget + 6);
  return /[.!?]$/.test(bounded) ? bounded : `${bounded}.`;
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

export function buildVttCaptions(script: Step3ScriptOutput): string {
  const lines: string[] = ['WEBVTT', ''];
  for (const seg of script.segments) {
    lines.push(`${seg.segmentOrder}`);
    lines.push(`${formatVttTime(seg.startSec)} --> ${formatVttTime(seg.endSec)}`);
    lines.push(seg.narrationText.trim());
    lines.push('');
  }
  return lines.join('\n');
}
