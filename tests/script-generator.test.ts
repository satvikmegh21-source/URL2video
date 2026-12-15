import { describe, expect, it } from 'vitest';
import { buildVttCaptions, GroundedScriptGenerator } from '../server/modules/script-generator/index.ts';
import type { VideoPlan } from '../shared/types.ts';

const samplePlan: VideoPlan = {
  planId: 'plan_script_test',
  origin: 'https://koshai-orcin.vercel.app',
  createdAt: new Date().toISOString(),
  targetDurationSec: 30,
  totalDurationSec: 30,
  targetWordCount: 70,
  estimatedWpm: 140,
  minRecommendedPages: 3,
  maxPagesAllowed: 7,
  recommendedRange: [5, 7],
  selectedCount: 5,
  pacingStatus: 'optimal',
  pacingNote: 'Balanced pacing',
  futurePipelineReady: {
    step3ScriptContract: 'ready',
    step4RecordingContract: 'ready',
    step5ExportContract: 'ready',
  },
  segments: [
    {
      order: 1,
      pageId: 'pg_1',
      url: 'https://koshai-orcin.vercel.app/',
      path: '/',
      title: 'KoshAI — AI Tools & Developer Workflows',
      category: 'landing',
      startSec: 0,
      endSec: 7,
      durationSec: 7,
      estimatedWords: 16,
      suggestedMotion: 'hero-pan',
      focusElementHint: 'Browse curated AI tools',
      sourceHighlights: ['Browse curated AI tools, autonomous coding agents, and local Ollama workflows.'],
    },
    {
      order: 2,
      pageId: 'pg_2',
      url: 'https://koshai-orcin.vercel.app/best/open-source-ai-agents',
      path: '/best/open-source-ai-agents',
      title: 'Best Open-Source AI Agents',
      category: 'other',
      startSec: 7,
      endSec: 13,
      durationSec: 6,
      estimatedWords: 14,
      suggestedMotion: 'feature-zoom',
      focusElementHint: 'Omnigent',
      sourceHighlights: ['Inspect, fork, and self-host open-source AI agents with MIT or Apache-2.0 licenses.'],
    },
    {
      order: 3,
      pageId: 'pg_3',
      url: 'https://koshai-orcin.vercel.app/tool/cursor',
      path: '/tool/cursor',
      title: 'Cursor — Features & Playbook',
      category: 'other',
      startSec: 13,
      endSec: 19,
      durationSec: 6,
      estimatedWords: 14,
      suggestedMotion: 'click-ripple',
      focusElementHint: 'Cursor',
      sourceHighlights: ['Setup guide, MCP capabilities, and developer workflow notes for Cursor.'],
    },
    {
      order: 4,
      pageId: 'pg_4',
      url: 'https://koshai-orcin.vercel.app/guide/cursor',
      path: '/guide/cursor',
      title: 'Cursor Guide & Prompts',
      category: 'docs',
      startSec: 19,
      endSec: 24.5,
      durationSec: 5.5,
      estimatedWords: 13,
      suggestedMotion: 'smooth-scroll',
      focusElementHint: 'Cursor Guide',
      sourceHighlights: ['Hands-on prompt templates and workflow setup instructions.'],
    },
    {
      order: 5,
      pageId: 'pg_5',
      url: 'https://koshai-orcin.vercel.app/compare',
      path: '/compare',
      title: 'Compare AI Tools Side-by-Side',
      category: 'other',
      startSec: 24.5,
      endSec: 30,
      durationSec: 5.5,
      estimatedWords: 13,
      suggestedMotion: 'smooth-scroll',
      focusElementHint: 'Comparison Matrix',
      sourceHighlights: ['Compare pricing tiers, open source licenses, and MCP support side by side.'],
    },
  ],
};

describe('script-generator (Step 3)', () => {
  it('generates a grounded ~70-word English script aligned with plan segments', async () => {
    const gen = new GroundedScriptGenerator();
    const out = await gen.generateScript(samplePlan);

    expect(out.language).toBe('en');
    expect(out.segments).toHaveLength(5);
    expect(out.totalWords).toBeGreaterThanOrEqual(45);
    expect(out.totalWords).toBeLessThanOrEqual(90);
    expect(out.segments[0].groundedFacts.length).toBeGreaterThan(0);
    for (const seg of out.segments) {
      expect(seg.narrationText).not.toMatch(/\b(and|with|on|in|of|to|for|the)\.\s*$/i);
    }

    const vtt = buildVttCaptions(out);
    expect(vtt).toContain('WEBVTT');
    expect(vtt).toContain('00:00:00.000 --> 00:00:07.000');
  });
});
