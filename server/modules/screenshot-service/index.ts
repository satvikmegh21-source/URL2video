import crypto from 'node:crypto';
import type { DiscoveredPage, ScreenshotArtifact, SiteVisualIdentity } from '../../../shared/types.ts';
import {
  extractSiteIdentityFromPage,
  installBrowserSafetyRoutes,
  launchGuardedBrowser,
  waitForHydration,
} from '../browser-runner/index.ts';
import { DEMO_SANDBOX_HOST } from '../ownership-verifier/index.ts';
import { escapeXml, wrapLines } from '../shared-svg/index.ts';

export interface ScreenshotCaptureOptions {
  width?: number;
  height?: number;
  timeoutMs?: number;
}

export interface ScreenshotAdapter {
  readonly name: string;
  capture(page: DiscoveredPage, options?: ScreenshotCaptureOptions): Promise<ScreenshotArtifact>;
  captureMany?(
    pages: DiscoveredPage[],
    options?: ScreenshotCaptureOptions
  ): Promise<{ shots: ScreenshotArtifact[]; identity?: SiteVisualIdentity }>;
}

/**
 * Deterministic SVG 16:9 UI Preview Adapter (used for Demo Sandbox & offline unit tests).
 */
export class WireframePreviewScreenshotAdapter implements ScreenshotAdapter {
  readonly name = 'wireframe-preview-svg';

  async capture(page: DiscoveredPage, options?: ScreenshotCaptureOptions): Promise<ScreenshotArtifact> {
    const startMs = Date.now();
    const width = options?.width ?? 960;
    const height = options?.height ?? 540;

    const svg = renderPagePreviewSvg(page, width, height);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    return {
      id: `shot_${crypto.createHash('md5').update(page.url).digest('hex').slice(0, 10)}`,
      pageUrl: page.url,
      width,
      height,
      format: 'svg',
      dataUrl,
      capturedAt: new Date().toISOString(),
      adapterName: this.name,
      latencyMs: Math.max(1, Date.now() - startMs),
    };
  }
}

/**
 * Live Headless Chromium Screenshot Adapter.
 * Renders the actual public website in headless Chromium (enforcing url-guard routes)
 * and falls back cleanly to WireframePreviewScreenshotAdapter for demo.url2video.dev or offline runs.
 */
export class PlaywrightScreenshotAdapter implements ScreenshotAdapter {
  readonly name = 'playwright-chromium';
  private readonly fallback = new WireframePreviewScreenshotAdapter();

  async capture(page: DiscoveredPage, options?: ScreenshotCaptureOptions): Promise<ScreenshotArtifact> {
    const results = await this.captureMany([page], options);
    return results.shots[0];
  }

  async captureMany(
    pages: DiscoveredPage[],
    options?: ScreenshotCaptureOptions
  ): Promise<{ shots: ScreenshotArtifact[]; identity?: SiteVisualIdentity }> {
    if (pages.length === 0) return { shots: [] };

    const allDemo = pages.every((p) => {
      try {
        return new URL(p.url).hostname === DEMO_SANDBOX_HOST;
      } catch {
        return false;
      }
    });
    if (allDemo) {
      return {
        shots: await Promise.all(pages.map((p) => this.fallback.capture(p, options))),
        identity: buildFallbackIdentity(pages),
      };
    }

    const browser = await launchGuardedBrowser();
    if (!browser) {
      return {
        shots: await Promise.all(pages.map((p) => this.fallback.capture(p, options))),
        identity: buildFallbackIdentity(pages),
      };
    }

    const width = options?.width ?? 960;
    const height = options?.height ?? 540;
    const timeoutMs = options?.timeoutMs ?? 8000;
    let extractedIdentity: SiteVisualIdentity | undefined;

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
      });
      await installBrowserSafetyRoutes(context);

      const CONCURRENCY = 4;
      const out: ScreenshotArtifact[] = new Array(pages.length);

      for (let i = 0; i < pages.length; i += CONCURRENCY) {
        const slice = pages.slice(i, i + CONCURRENCY);
        await Promise.all(
          slice.map(async (pg, offset) => {
            const idx = i + offset;
            const started = Date.now();
            try {
              if (new URL(pg.url).hostname === DEMO_SANDBOX_HOST) {
                out[idx] = await this.fallback.capture(pg, options);
                return;
              }
              const tab = await context.newPage();
              try {
                await tab.goto(pg.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
                await waitForHydration(tab, 1200);
                if (idx === 0) {
                  try {
                    const origin = new URL(pg.url).origin;
                    extractedIdentity = await extractSiteIdentityFromPage(tab, {
                      origin,
                      title: pg.title,
                      description: pg.description,
                      h1: pg.h1,
                    });
                  } catch {
                    // Fallback below if extraction fails
                  }
                }
                const buf = await tab.screenshot({ type: 'jpeg', quality: 72 });
                out[idx] = {
                  id: `shot_${crypto.createHash('md5').update(pg.url).digest('hex').slice(0, 10)}`,
                  pageUrl: pg.url,
                  width,
                  height,
                  format: 'png',
                  dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
                  capturedAt: new Date().toISOString(),
                  adapterName: this.name,
                  latencyMs: Math.max(1, Date.now() - started),
                };
              } finally {
                await tab.close();
              }
            } catch {
              out[idx] = await this.fallback.capture(pg, options);
            }
          })
        );
      }

      await context.close();
      return {
        shots: out,
        identity: extractedIdentity ?? buildFallbackIdentity(pages),
      };
    } finally {
      await browser.close();
    }
  }
}

export class ScreenshotService {
  constructor(private readonly adapter: ScreenshotAdapter = new PlaywrightScreenshotAdapter()) {}

  async captureBatch(
    pages: DiscoveredPage[],
    options?: ScreenshotCaptureOptions
  ): Promise<{
    pagesWithScreenshots: DiscoveredPage[];
    totalLatencyMs: number;
    identity?: SiteVisualIdentity;
  }> {
    const startMs = Date.now();
    if (this.adapter.captureMany) {
      try {
        const res = await this.adapter.captureMany(pages, options);
        return {
          pagesWithScreenshots: pages.map((page, idx) => ({ ...page, screenshot: res.shots[idx] })),
          totalLatencyMs: Math.max(1, Date.now() - startMs),
          identity: res.identity,
        };
      } catch {
        // Fall through to per-page capture
      }
    }

    const results = await Promise.all(
      pages.map(async (page) => {
        try {
          const screenshot = await this.adapter.capture(page, options);
          return { ...page, screenshot };
        } catch {
          return page;
        }
      })
    );

    return {
      pagesWithScreenshots: results,
      totalLatencyMs: Math.max(1, Date.now() - startMs),
      identity: buildFallbackIdentity(pages),
    };
  }
}

export function buildFallbackIdentity(pages: DiscoveredPage[]): SiteVisualIdentity | undefined {
  const first = pages[0];
  if (!first) return undefined;
  const brandName = (() => {
    const pipe = first.title.split('|').map((s) => s.trim()).filter(Boolean);
    if (pipe.length > 1 && pipe[pipe.length - 1].length <= 24) return pipe[pipe.length - 1];
    const dash = first.title.match(/^([A-Za-z0-9._-]{2,24})\s+[—–-]\s+/);
    if (dash) return dash[1];
    try {
      const w = new URL(first.url).hostname.replace(/^www\./, '').split('.')[0] ?? 'App';
      return w.charAt(0).toUpperCase() + w.slice(1);
    } catch {
      return 'Product';
    }
  })();
  return {
    brandName,
    tagline: first.description || first.title,
    strongestClaim: first.h1 || first.title,
    backgroundColor: '#F2EFE3',
    textColor: '#2F3130',
    accentColor: first.themeAccent || '#82CC5C',
    surfaceColor: '#FFFFFF',
    displayFont: 'Inter',
    bodyFont: 'Inter',
    flowBeats: first.headings.slice(0, 3),
  };
}

function renderPagePreviewSvg(page: DiscoveredPage, width: number, height: number): string {
  const accent = page.themeAccent || '#82CC5C';
  const hostname = (() => {
    try {
      return new URL(page.url).hostname;
    } catch {
      return 'site';
    }
  })();

  const h1Lines = wrapLines(page.h1 || page.title, 34, 2);
  const descLines = wrapLines(
    page.description || page.keyHighlights[0] || `Live route ${page.path}`,
    54,
    2
  );
  const blocks = (
    page.headings.length > 0 ? page.headings : [page.category.toUpperCase(), 'Key section', 'Details']
  ).slice(0, 3);

  const h1Text = h1Lines
    .map(
      (line, i) =>
        `<text x="64" y="${168 + i * 38}" font-family="Inter,system-ui,sans-serif" font-size="30" font-weight="700" fill="#2F3130">${escapeXml(line)}</text>`
    )
    .join('');

  const descText = descLines
    .map(
      (line, i) =>
        `<text x="64" y="${248 + i * 24}" font-family="Inter,system-ui,sans-serif" font-size="16" font-weight="400" fill="#525654">${escapeXml(line)}</text>`
    )
    .join('');

  const blockCards = blocks
    .map((heading, idx) => {
      const x = 64 + idx * 284;
      const truncated = heading.length > 24 ? heading.slice(0, 23) + '…' : heading;
      return `
        <rect x="${x}" y="340" width="264" height="136" rx="18" fill="#FFFFFF" stroke="#E4E0D2" stroke-width="1.5"/>
        <circle cx="${x + 28}" cy="374" r="10" fill="${idx === 0 ? accent : idx === 1 ? '#1B8FF5' : '#F5D42B'}"/>
        <text x="${x + 48}" y="379" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="600" fill="#2F3130">${escapeXml(truncated)}</text>
        <rect x="${x + 20}" y="406" width="220" height="10" rx="5" fill="#ECE9DC"/>
        <rect x="${x + 20}" y="428" width="176" height="10" rx="5" fill="#ECE9DC"/>
        <rect x="${x + 20}" y="450" width="130" height="10" rx="5" fill="#F2EFE3"/>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#F2EFE3"/>
    <rect x="28" y="24" width="${width - 56}" height="48" rx="24" fill="#FFFFFF" stroke="#E4E0D2" stroke-width="1.5"/>
    <circle cx="58" cy="48" r="9" fill="${accent}"/>
    <text x="78" y="53" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="600" fill="#2F3130">${escapeXml(hostname)}</text>
    <rect x="240" y="34" width="380" height="28" rx="14" fill="#F2EFE3"/>
    <text x="258" y="53" font-family="ui-monospace,monospace" font-size="13" fill="#525654">${escapeXml(page.path)}</text>
    <rect x="${width - 148}" y="34" width="96" height="28" rx="14" fill="#2F3130"/>
    <text x="${width - 100}" y="52" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="600" fill="#FFFFFF">${escapeXml(page.category)}</text>
    <rect x="64" y="102" width="120" height="26" rx="13" fill="${accent}" fill-opacity="0.22"/>
    <text x="124" y="119" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="600" fill="#2F3130">${escapeXml(page.category.toUpperCase())}</text>
    ${h1Text}
    ${descText}
    ${blockCards}
  </svg>`;
}
