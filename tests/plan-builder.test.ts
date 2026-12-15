import { describe, expect, it } from 'vitest';
import { buildVideoPlan, PlanBuilderError } from '../server/modules/plan-builder/index.ts';
import type { DiscoveredPage } from '../shared/types.ts';

function makePages(count: number): DiscoveredPage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `pg_${i + 1}`,
    url: `https://acme.dev/page-${i + 1}`,
    path: i === 0 ? '/' : `/page-${i + 1}`,
    title: `Page ${i + 1}`,
    description: `Description ${i + 1}`,
    h1: `Headline ${i + 1}`,
    headings: [`Section ${i + 1}`],
    keyHighlights: [`Real fact from page ${i + 1}`],
    category: i === 0 ? 'landing' : i === 1 ? 'features' : 'product',
    priorityScore: 95 - i,
    wordCount: 200,
    hasInteractiveUi: i % 2 === 1,
    safetyChecked: true,
  }));
}

describe('plan-builder', () => {
  it('builds an exact 30-second video plan for 5–7 selected pages', () => {
    const pages = makePages(8);
    const plan = buildVideoPlan({
      origin: 'https://acme.dev',
      availablePages: pages,
      selectedPageIds: ['pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5'],
    });

    expect(plan.totalDurationSec).toBe(30);
    expect(plan.selectedCount).toBe(5);
    expect(plan.pacingStatus).toBe('optimal');
    expect(plan.segments[0].startSec).toBe(0);
    expect(plan.segments[4].endSec).toBe(30);
    expect(plan.targetWordCount).toBeGreaterThanOrEqual(65);
    expect(plan.targetWordCount).toBeLessThanOrEqual(75);
    expect(plan.futurePipelineReady.step3ScriptContract).toBe('ready');
  });

  it('rejects empty selection and >7 page selection', () => {
    const pages = makePages(9);

    expect(() =>
      buildVideoPlan({ origin: 'https://acme.dev', availablePages: pages, selectedPageIds: [] })
    ).toThrow(PlanBuilderError);

    expect(() =>
      buildVideoPlan({
        origin: 'https://acme.dev',
        availablePages: pages,
        selectedPageIds: pages.slice(0, 8).map((p) => p.id),
      })
    ).toThrow(/fits up to 7 pages/);
  });

  it('preserves user-defined ordering in the generated timeline', () => {
    const pages = makePages(6);
    const plan = buildVideoPlan({
      origin: 'https://acme.dev',
      availablePages: pages,
      selectedPageIds: ['pg_5', 'pg_2', 'pg_1'],
    });

    expect(plan.segments.map((s) => s.pageId)).toEqual(['pg_5', 'pg_2', 'pg_1']);
    expect(plan.pacingStatus).toBe('too-short');
  });
});
