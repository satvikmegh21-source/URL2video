import { describe, expect, it } from 'vitest';
import {
  checkPathSafety,
  createLiveHttpCrawlerAdapter,
  extractPageDataFromHtml,
  PageCrawlerService,
} from '../server/modules/page-crawler/index.ts';
import type { SafeHttpFetcher } from '../server/modules/http-client/index.ts';
import type { DnsLookupAdapter } from '../server/modules/url-guard/index.ts';

const publicDns: DnsLookupAdapter = {
  async lookupAll() {
    return ['93.184.216.34'];
  },
};

describe('page-crawler', () => {
  it('blocks auth, signup, billing, and destructive paths via safety filter', () => {
    expect(checkPathSafety('/login').safe).toBe(false);
    expect(checkPathSafety('/signup').safe).toBe(false);
    expect(checkPathSafety('/checkout').safe).toBe(false);
    expect(checkPathSafety('/billing/upgrade').safe).toBe(false);
    expect(checkPathSafety('/admin').safe).toBe(false);
    expect(checkPathSafety('/features').safe).toBe(true);
    expect(checkPathSafety('/pricing').safe).toBe(true);
  });

  it('extracts grounded page metadata and same-origin links only', () => {
    const html = `
      <html>
        <head>
          <title>Acme — Fast Shipping</title>
          <meta name="description" content="Ship faster with one click." />
        </head>
        <body>
          <h1>Deploy apps without config</h1>
          <h2>Zero YAML pipelines</h2>
          <h2>Instant preview URLs</h2>
          <main><p>Connect your repository and preview every pull request automatically.</p></main>
          <a href="/features">Features</a>
          <a href="/login">Login</a>
          <a href="https://evil.otherdomain.com/steal">External</a>
        </body>
      </html>
    `;
    const parsed = extractPageDataFromHtml('https://acme.dev/', html, 'https://acme.dev');
    expect(parsed.h1).toBe('Deploy apps without config');
    expect(parsed.headings).toEqual(['Zero YAML pipelines', 'Instant preview URLs']);
    expect(parsed.links).toEqual(['https://acme.dev/features', 'https://acme.dev/login']);
  });

  it('crawls same-origin pages, skips unsafe paths, and ranks landing/features first', async () => {
    const pagesByUrl: Record<string, string> = {
      'https://acme.dev/': `
        <html><head><title>Acme Home</title></head>
        <body><h1>Build faster</h1><a href="/features">Features</a><a href="/login">Login</a><a href="/pricing">Pricing</a></body></html>
      `,
      'https://acme.dev/features': `
        <html><head><title>Features — Acme</title></head>
        <body><h1>Workflow features</h1><h2>Auto Preview</h2><p>Every commit gets a live staging URL in seconds.</p></body></html>
      `,
      'https://acme.dev/pricing': `
        <html><head><title>Pricing — Acme</title></head>
        <body><h1>Simple Pricing</h1><p>Free for solo public projects.</p></body></html>
      `,
    };

    const fetcher: SafeHttpFetcher = {
      async getText(url) {
        const emptyHeaders: Record<string, string> = {};
        if (url.endsWith('/sitemap.xml')) {
          return { status: 404, finalUrl: url, headers: emptyHeaders, body: '' };
        }
        const body = pagesByUrl[url];
        if (!body) {
          return { status: 404, finalUrl: url, headers: emptyHeaders, body: '' };
        }
        return {
          status: 200,
          finalUrl: url,
          headers: { 'content-type': 'text/html' },
          body,
        };
      },
    };

    const crawler = new PageCrawlerService({
      dnsAdapter: publicDns,
      liveAdapter: createLiveHttpCrawlerAdapter({ dnsAdapter: publicDns, httpFetcher: fetcher }),
    });

    const summary = await crawler.discoverPages({
      sessionId: 'sess_crawl',
      origin: 'https://acme.dev',
    });

    expect(summary.totalEligible).toBe(3);
    expect(summary.excludedPaths.some((e) => e.path === '/login')).toBe(true);
    expect(summary.pages[0].path).toBe('/');
    expect(summary.pages[1].path).toBe('/features');
  });

  it('extracts grounded headings, highlights, and links from JSON-LD on CSR SPA shells', () => {
    const csrHtml = `
      <html>
        <head>
          <title>KoshAI — AI Tools</title>
          <meta name="description" content="Browse curated AI tools and autonomous coding agents." />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              "itemListElement": [
                { "@type": "ListItem", "position": 1, "name": "Omnigent", "url": "https://koshai-orcin.vercel.app/tools/omnigent" },
                { "@type": "ListItem", "position": 2, "name": "OpenHands", "url": "https://koshai-orcin.vercel.app/tools/openhands" }
              ]
            }
          </script>
        </head>
        <body><div id="root"></div></body>
      </html>
    `;
    const parsed = extractPageDataFromHtml(
      'https://koshai-orcin.vercel.app/',
      csrHtml,
      'https://koshai-orcin.vercel.app'
    );
    expect(parsed.headings).toEqual(['Omnigent', 'OpenHands']);
    expect(parsed.keyHighlights[0]).toContain('Browse curated AI tools');
    expect(parsed.links).toContain('https://koshai-orcin.vercel.app/tools/omnigent');
    expect(parsed.wordCount).toBeGreaterThan(0);
  });
});
