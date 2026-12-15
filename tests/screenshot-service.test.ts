import { describe, expect, it } from 'vitest';
import {
  ScreenshotService,
  WireframePreviewScreenshotAdapter,
  type ScreenshotAdapter,
} from '../server/modules/screenshot-service/index.ts';
import type { DiscoveredPage } from '../shared/types.ts';

const samplePage: DiscoveredPage = {
  id: 'pg_1',
  url: 'https://acme.dev/features',
  path: '/features',
  title: 'Features — Acme',
  description: 'Instant staging environments for every PR.',
  h1: 'Preview every branch live',
  headings: ['Zero-config previews', 'Branch comments'],
  keyHighlights: ['Every commit gets a live link.'],
  category: 'features',
  priorityScore: 95,
  wordCount: 250,
  hasInteractiveUi: true,
  safetyChecked: true,
};

describe('screenshot-service', () => {
  it('captures deterministic 16:9 SVG wireframe preview grounded in page metadata', async () => {
    const service = new ScreenshotService(new WireframePreviewScreenshotAdapter());
    const { pagesWithScreenshots } = await service.captureBatch([samplePage]);

    expect(pagesWithScreenshots[0].screenshot).toBeDefined();
    const shot = pagesWithScreenshots[0].screenshot!;
    expect(shot.width).toBe(960);
    expect(shot.height).toBe(540);
    expect(shot.format).toBe('svg');
    expect(shot.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(shot.dataUrl)).toContain('Preview every branch live');
  });

  it('handles adapter failures gracefully without breaking the batch', async () => {
    const flakyAdapter: ScreenshotAdapter = {
      name: 'flaky-mock',
      async capture() {
        throw new Error('Timed out');
      },
    };
    const service = new ScreenshotService(flakyAdapter);
    const { pagesWithScreenshots } = await service.captureBatch([samplePage]);
    expect(pagesWithScreenshots).toHaveLength(1);
    expect(pagesWithScreenshots[0].screenshot).toBeUndefined();
  });
});
