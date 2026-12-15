import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import type { CrawlSummary, DiscoveredPage, PageCategory } from '../../../shared/types.ts';
import { createSafeHttpFetcher, type SafeHttpFetcher } from '../http-client/index.ts';
import { SessionGuard } from '../safety/index.ts';
import { validatePublicHttpsUrl, type DnsLookupAdapter } from '../url-guard/index.ts';
import { DEMO_SANDBOX_HOST } from '../ownership-verifier/index.ts';

export interface CrawledPageData {
  url: string;
  path: string;
  title: string;
  description: string;
  h1: string;
  headings: string[];
  keyHighlights: string[];
  wordCount: number;
  hasInteractiveUi: boolean;
  ogImageUrl?: string;
  links: string[];
}

export interface CrawlerAdapter {
  readonly name: string;
  crawlOrigin(
    origin: string,
    options: { maxPages: number; timeoutMs: number }
  ): Promise<{ pages: CrawledPageData[]; excludedPaths: Array<{ path: string; reason: string }> }>;
}

const UNSAFE_PATH_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /^\/(login|signin|sign-in|auth|oauth|sso)(\/|$)/i, reason: 'Authentication flow excluded by safety policy' },
  { pattern: /^\/(signup|sign-up|register|onboarding)(\/|$)/i, reason: 'Signup/form flow excluded by safety policy' },
  { pattern: /^\/(logout|signout|sign-out)(\/|$)/i, reason: 'Session mutation path excluded' },
  { pattern: /^\/(checkout|cart|billing|pay|payment|subscribe|upgrade)(\/|$)/i, reason: 'Payment/checkout flow excluded by safety policy' },
  { pattern: /^\/(admin|dashboard\/settings|account|profile|delete|remove)(\/|$)/i, reason: 'Authenticated/destructive route excluded' },
  { pattern: /^\/api(\/|$)/i, reason: 'API endpoint excluded from video crawl' },
  { pattern: /\.(pdf|zip|tar|gz|dmg|exe|png|jpg|jpeg|webp|svg|ico|css|js|json|xml)$/i, reason: 'Non-HTML asset excluded' },
];

export function checkPathSafety(pathname: string): { safe: boolean; reason?: string } {
  for (const rule of UNSAFE_PATH_PATTERNS) {
    if (rule.pattern.test(pathname)) {
      return { safe: false, reason: rule.reason };
    }
  }
  return { safe: true };
}

export function classifyPageCategory(pathname: string, title: string): PageCategory {
  const p = pathname.toLowerCase();
  const t = title.toLowerCase();
  if (p === '/' || p === '') return 'landing';
  if (/feature|capabilit|workflow|tour|overview/.test(p) || /features/.test(t)) return 'features';
  if (/product|platform|studio|editor|engine|app/.test(p)) return 'product';
  if (/pricing|plans|pro/.test(p)) return 'pricing';
  if (/docs|documentation|guide|sdk|reference/.test(p)) return 'docs';
  if (/integrat|plugin|connect|ecosystem/.test(p)) return 'integrations';
  if (/changelog|release|updates|whats-new/.test(p)) return 'changelog';
  if (/about|story|team|mission/.test(p)) return 'about';
  return 'other';
}

export function scorePagePriority(category: PageCategory, wordCount: number, headingsCount: number): number {
  const baseScores: Record<PageCategory, number> = {
    landing: 100,
    features: 92,
    product: 90,
    integrations: 82,
    pricing: 78,
    docs: 70,
    changelog: 65,
    about: 58,
    other: 52,
  };
  const base = baseScores[category];
  const contentBonus = Math.min(8, Math.floor(wordCount / 80)) + Math.min(5, headingsCount);
  return Math.min(100, base + contentBonus);
}

function truncateAtWord(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;:-]+$/, '');
}

interface JsonLdExtraction {
  headings: string[];
  highlights: string[];
  links: string[];
}

function extractJsonLdSignals($: cheerio.CheerioAPI, origin: string): JsonLdExtraction {
  const headings: string[] = [];
  const highlights: string[] = [];
  const links: string[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw || raw.length > 250_000) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const obj = node as Record<string, unknown>;
        const nodeType = typeof obj['@type'] === 'string' ? obj['@type'] : '';
        const isBreadcrumb = nodeType.toLowerCase() === 'breadcrumblist';

        if (!isBreadcrumb && typeof obj.name === 'string' && obj.name.trim().length >= 3 && obj.name.trim().length <= 90) {
          headings.push(obj.name.trim());
        }
        if (typeof obj.description === 'string' && obj.description.trim().length >= 18) {
          highlights.push(truncateAtWord(obj.description.trim(), 165));
        }
        if (Array.isArray(obj.itemListElement)) {
          for (const item of obj.itemListElement.slice(0, 12)) {
            if (!item || typeof item !== 'object') continue;
            const entry = item as Record<string, unknown>;
            if (
              !isBreadcrumb &&
              typeof entry.name === 'string' &&
              entry.name.trim().length >= 2 &&
              entry.name.trim().toLowerCase() !== 'home'
            ) {
              headings.push(entry.name.trim().slice(0, 80));
            }
            if (typeof entry.url === 'string') {
              try {
                const u = new URL(entry.url, origin);
                if (u.origin === origin && u.protocol === 'https:') {
                  u.hash = '';
                  u.search = '';
                  links.push(u.toString());
                }
              } catch {
                // ignore malformed URL
              }
            }
          }
        }
        if (Array.isArray(obj.mainEntity)) {
          for (const q of obj.mainEntity.slice(0, 6)) {
            if (!q || typeof q !== 'object') continue;
            const qa = q as Record<string, unknown>;
            if (typeof qa.name === 'string') {
              headings.push(qa.name.trim().slice(0, 80));
            }
            const ans = qa.acceptedAnswer as Record<string, unknown> | undefined;
            if (ans && typeof ans.text === 'string') {
              highlights.push(ans.text.trim().slice(0, 140));
            }
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return {
    headings: Array.from(new Set(headings)).slice(0, 6),
    highlights: Array.from(new Set(highlights)).slice(0, 4),
    links: Array.from(new Set(links)),
  };
}

export function extractPageDataFromHtml(url: string, html: string, origin: string): CrawledPageData {
  const $ = cheerio.load(html);
  const parsedUrl = new URL(url);
  const path = parsedUrl.pathname || '/';

  // Capture Schema.org JSON-LD and module bundle src BEFORE stripping <script> tags
  const jsonLd = extractJsonLdSignals($, origin);
  const moduleScriptSrcs = $('script[type="module"][src]')
    .map((_, el) => $(el).attr('src')?.trim())
    .get()
    .filter((s): s is string => Boolean(s));

  // Remove non-content elements before extracting visible DOM text
  $('script, style, noscript, svg, template').remove();

  const title = $('title').first().text().trim().slice(0, 120) || parsedUrl.hostname;
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';
  const h1 =
    $('h1').first().text().replace(/\s+/g, ' ').trim().slice(0, 140) ||
    $('meta[property="og:title"]').attr('content')?.trim().slice(0, 140) ||
    title;

  const domHeadings = $('h2, h3')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((text) => text.length >= 3 && text.length <= 90)
    .slice(0, 6);

  const headings = (domHeadings.length > 0 ? domHeadings : jsonLd.headings).slice(0, 6);

  const rawHighlights = $('main p, section p, li')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter((text) => text.length >= 18 && text.length <= 140)
    .slice(0, 4);

  const fallbackHighlights =
    rawHighlights.length > 0
      ? rawHighlights
      : jsonLd.highlights.length > 0
        ? jsonLd.highlights
        : description
          ? [truncateAtWord(description, 165)]
          : headings.slice(0, 3);

  const keyHighlights = fallbackHighlights.slice(0, 4);
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const fallbackText = [h1, description, ...headings, ...keyHighlights].filter(Boolean).join(' ');
  const wordCount = bodyText
    ? bodyText.split(' ').length
    : fallbackText
      ? fallbackText.split(/\s+/).length
      : 0;

  // Detect interactive read-only UI cues (tabs, code blocks, video, canvas, demos) without touching forms
  const hasInteractiveUi =
    $('button, [role="tab"], pre, code, video, canvas').length > 0 || moduleScriptSrcs.length > 0;

  let ogImageUrl = $('meta[property="og:image"]').attr('content')?.trim();
  if (ogImageUrl) {
    try {
      const imgUrl = new URL(ogImageUrl, origin);
      if (imgUrl.protocol !== 'https:') ogImageUrl = undefined;
      else ogImageUrl = imgUrl.toString();
    } catch {
      ogImageUrl = undefined;
    }
  }

  const linkSet = new Set<string>(jsonLd.links);
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    try {
      const resolved = new URL(href, url);
      if (resolved.origin === origin && resolved.protocol === 'https:') {
        resolved.hash = '';
        resolved.search = '';
        linkSet.add(resolved.toString());
      }
    } catch {
      // Ignore invalid links
    }
  });

  return {
    url: parsedUrl.toString(),
    path,
    title,
    description: description.slice(0, 220),
    h1,
    headings,
    keyHighlights,
    wordCount,
    hasInteractiveUi,
    ogImageUrl,
    links: Array.from(linkSet),
  };
}

function selectDiverseUrls(urls: string[], limit: number): string[] {
  if (urls.length <= limit) return urls;
  const groups = new Map<string, string[]>();
  for (const url of urls) {
    const pathname = new URL(url).pathname;
    const prefix = pathname === '/' ? '/' : `/${pathname.split('/').filter(Boolean)[0] ?? ''}`;
    const list = groups.get(prefix) ?? [];
    list.push(url);
    groups.set(prefix, list);
  }

  // Round-robin across top-level route prefixes so we get diverse sections (/, /about, /compare, /best/..., /guide/...)
  const picked: string[] = [];
  const iterators = Array.from(groups.values());
  let round = 0;
  while (picked.length < limit) {
    let addedInRound = false;
    for (const list of iterators) {
      if (round < list.length && picked.length < limit) {
        picked.push(list[round]);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return picked;
}

export function createLiveHttpCrawlerAdapter(deps?: {
  dnsAdapter?: DnsLookupAdapter;
  httpFetcher?: SafeHttpFetcher;
}): CrawlerAdapter {
  const fetcher = deps?.httpFetcher ?? createSafeHttpFetcher({ dnsAdapter: deps?.dnsAdapter });

  return {
    name: 'live-http-crawler',
    async crawlOrigin(origin, options) {
      const visited = new Set<string>();
      const queue: string[] = [];
      const pages: CrawledPageData[] = [];
      const excludedPaths: Array<{ path: string; reason: string }> = [];
      const startedAt = Date.now();

      const fetchAndExtract = async (target: string): Promise<CrawledPageData | null> => {
        const normalizedTarget = normalizeCrawlUrl(target);
        if (visited.has(normalizedTarget)) return null;
        visited.add(normalizedTarget);

        const parsed = new URL(normalizedTarget);
        const safety = checkPathSafety(parsed.pathname);
        if (!safety.safe) {
          excludedPaths.push({ path: parsed.pathname, reason: safety.reason! });
          return null;
        }

        const guard = await validatePublicHttpsUrl(normalizedTarget, {
          dnsAdapter: deps?.dnsAdapter,
        });
        if (!guard.ok) {
          excludedPaths.push({ path: parsed.pathname, reason: guard.errorMessage ?? 'Blocked by URL guard' });
          return null;
        }

        const remaining = Math.max(1200, options.timeoutMs - (Date.now() - startedAt));
        try {
          const res = await fetcher.getText(normalizedTarget, {
            timeoutMs: Math.min(3500, remaining),
            maxBytes: 400_000,
            accept: 'text/html',
          });

          const contentType = res.headers['content-type'] ?? '';
          if (res.status >= 200 && res.status < 300 && (contentType.includes('text/html') || contentType === '')) {
            const data = extractPageDataFromHtml(res.finalUrl, res.body, origin);

            // Read-only static module route fallback only if homepage yielded zero links
            if (data.path === '/' && data.links.length === 0) {
              const $root = cheerio.load(res.body);
              const entryScript = $root('script[type="module"][src]').first().attr('src');
              if (entryScript) {
                try {
                  const scriptUrl = new URL(entryScript, origin);
                  if (scriptUrl.origin === origin && scriptUrl.protocol === 'https:') {
                    const jsRes = await fetcher.getText(scriptUrl.toString(), {
                      timeoutMs: 2500,
                      maxBytes: 900_000,
                      accept: 'application/javascript,text/javascript',
                    });
                    if (jsRes.status >= 200 && jsRes.status < 300) {
                      const matches =
                        jsRes.body.match(
                          /["'](\/(?:about|compare|features|pricing|docs|guide|integrations|workflows|changelog|product)(?:\/[a-z0-9-]+)?)["']/gi
                        ) ?? [];
                      for (const m of matches.slice(0, 12)) {
                        data.links.push(`${origin}${m.slice(1, -1)}`);
                      }
                    }
                  }
                } catch {
                  // Ignore optional bundle scan errors
                }
              }
            }

            return data;
          }
        } catch {
          // Skip unreachable subpage without failing entire crawl
        }
        return null;
      };

      const fetchSitemapUrls = async (): Promise<string[]> => {
        try {
          const sitemapTimeout = Math.min(4500, Math.max(2000, Math.floor(options.timeoutMs * 0.45)));
          const sitemapRes = await fetcher.getText(`${origin}/sitemap.xml`, {
            timeoutMs: sitemapTimeout,
            maxBytes: 500_000,
            accept: 'application/xml,text/xml',
          });
          if (sitemapRes.status >= 200 && sitemapRes.status < 300 && sitemapRes.body.includes('<loc>')) {
            const $sm = cheerio.load(sitemapRes.body, { xmlMode: true });
            const urls: string[] = [];
            $sm('loc').each((_, el) => {
              const loc = $sm(el).text().trim();
              try {
                const u = new URL(loc);
                if (u.origin === origin && u.protocol === 'https:') {
                  u.hash = '';
                  u.search = '';
                  urls.push(normalizeCrawlUrl(u.toString()));
                }
              } catch {
                // ignore malformed sitemap loc
              }
            });
            return selectDiverseUrls(Array.from(new Set(urls)), options.maxPages * 2);
          }
        } catch {
          // Sitemap optional
        }
        return [];
      };

      // Fetch homepage AND sitemap.xml concurrently to cut initial discovery wait in half
      const [homeData, sitemapUrls] = await Promise.all([
        fetchAndExtract(`${origin}/`),
        fetchSitemapUrls(),
      ]);

      if (homeData) {
        pages.push(homeData);
        for (const nextLink of homeData.links) {
          const norm = normalizeCrawlUrl(nextLink);
          if (!visited.has(norm) && !queue.includes(norm)) {
            queue.push(norm);
          }
        }
      }

      for (const smUrl of sitemapUrls) {
        if (!visited.has(smUrl) && !queue.includes(smUrl) && queue.length < options.maxPages * 3) {
          queue.push(smUrl);
        }
      }

      const CONCURRENCY = 8;
      while (queue.length > 0 && pages.length < options.maxPages) {
        if (Date.now() - startedAt > options.timeoutMs) {
          break;
        }

        const remainingNeeded = options.maxPages - pages.length;
        const batch = queue.splice(0, Math.min(CONCURRENCY, remainingNeeded));
        const results = await Promise.all(batch.map((target) => fetchAndExtract(target)));

        for (const data of results) {
          if (!data) continue;
          pages.push(data);
          for (const nextLink of data.links) {
            const norm = normalizeCrawlUrl(nextLink);
            if (!visited.has(norm) && !queue.includes(norm) && queue.length < options.maxPages * 3) {
              queue.push(norm);
            }
          }
        }
      }

      return { pages, excludedPaths };
    },
  };
}

export function createDemoSandboxCrawlerAdapter(): CrawlerAdapter {
  return {
    name: 'demo-sandbox-crawler',
    async crawlOrigin(origin) {
      const pages: CrawledPageData[] = [
        {
          url: `${origin}/`,
          path: '/',
          title: 'Pulseboard — Release Notes & Changelogs for Fast Teams',
          description: 'Turn GitHub merges into crisp customer-ready release updates in 30 seconds.',
          h1: 'Ship changelogs customers actually read',
          headings: ['Auto-grouped PR summaries', 'Embeddable launch widget', 'Instant RSS & email digest'],
          keyHighlights: [
            'Connect your repo once and draft release notes straight from merged PRs.',
            'Embed a calm, branded update feed right inside your app.',
          ],
          wordCount: 340,
          hasInteractiveUi: true,
          links: [`${origin}/features`, `${origin}/workflows`, `${origin}/integrations`, `${origin}/pricing`],
        },
        {
          url: `${origin}/features`,
          path: '/features',
          title: 'Features — Pulseboard',
          description: 'Smart PR grouping, diff-to-copy drafts, and one-line widget embed.',
          h1: 'Built for builders who hate writing release notes',
          headings: ['PR Tag Clustering', 'Markdown & Media Blocks', 'Keyboard-First Editor'],
          keyHighlights: [
            'Groups bug fixes, improvements, and launches automatically without manual tagging.',
            'One-click preview in light or dark surfaces before publishing.',
          ],
          wordCount: 410,
          hasInteractiveUi: true,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/workflows`,
          path: '/workflows',
          title: 'Automated Workflows — Pulseboard',
          description: 'Trigger release drafts on GitHub release tags or weekly schedules.',
          h1: 'From git tag to published update in two clicks',
          headings: ['GitHub Release Sync', 'Slack Review Ping', 'Scheduled Digests'],
          keyHighlights: [
            'Posts a quiet review draft in Slack before anything goes public.',
          ],
          wordCount: 280,
          hasInteractiveUi: true,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/integrations`,
          path: '/integrations',
          title: 'Integrations — Pulseboard',
          description: 'Works cleanly with GitHub, Linear, Slack, and custom webhooks.',
          h1: 'Plugs into the stack you already ship with',
          headings: ['GitHub App', 'Linear Issues', 'Slack Alerts', 'JSON Feed'],
          keyHighlights: [
            'Read-only GitHub permissions by default; no code leaves your repo.',
          ],
          wordCount: 250,
          hasInteractiveUi: true,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/widget`,
          path: '/widget',
          title: 'In-App Widget — Pulseboard',
          description: 'Drop a 4KB script into your header to show unread product updates.',
          h1: 'A lightweight update bell your users will open',
          headings: ['Zero Layout Shift', 'Custom Accent Pill', 'Unread Badge Counter'],
          keyHighlights: [
            'Under 4KB gzipped with automatic reduced-motion support.',
          ],
          wordCount: 220,
          hasInteractiveUi: true,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/pricing`,
          path: '/pricing',
          title: 'Pricing — Pulseboard',
          description: 'Simple maker pricing. Free for solo public repos.',
          h1: 'Transparent pricing with zero seat surprises',
          headings: ['Maker Free Tier', 'Startup Pro', 'Self-Host Docs'],
          keyHighlights: [
            'Start free on one public repository with unlimited changelogs.',
          ],
          wordCount: 195,
          hasInteractiveUi: false,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/docs`,
          path: '/docs',
          title: 'Documentation — Pulseboard',
          description: 'Quickstart guide, webhook schema, and widget configuration.',
          h1: 'Up and running in three minutes',
          headings: ['Quickstart CLI', 'Widget Attributes', 'Webhook Events'],
          keyHighlights: [
            'Install @pulseboard/widget or paste a single script tag.',
          ],
          wordCount: 310,
          hasInteractiveUi: true,
          links: [`${origin}/`],
        },
        {
          url: `${origin}/changelog`,
          path: '/changelog',
          title: 'Changelog — Pulseboard',
          description: 'See how we ship Pulseboard itself every week.',
          h1: 'Recent product updates',
          headings: ['v1.8 Faster diff parsing', 'v1.7 Linear status sync'],
          keyHighlights: [
            'Weekly updates dogfooded directly from our own repo.',
          ],
          wordCount: 180,
          hasInteractiveUi: false,
          links: [`${origin}/`],
        },
      ];

      return {
        pages,
        excludedPaths: [
          { path: '/login', reason: 'Authentication flow excluded by safety policy' },
          { path: '/billing', reason: 'Payment/checkout flow excluded by safety policy' },
        ],
      };
    },
  };
}

export interface PageCrawlerDeps {
  liveAdapter?: CrawlerAdapter;
  demoAdapter?: CrawlerAdapter;
  sessionGuard?: SessionGuard;
  dnsAdapter?: DnsLookupAdapter;
}

export class PageCrawlerService {
  private readonly liveAdapter: CrawlerAdapter;
  private readonly demoAdapter: CrawlerAdapter;
  private readonly sessionGuard: SessionGuard;
  private readonly dnsAdapter?: DnsLookupAdapter;

  constructor(deps: PageCrawlerDeps = {}) {
    this.dnsAdapter = deps.dnsAdapter;
    this.liveAdapter = deps.liveAdapter ?? createLiveHttpCrawlerAdapter({ dnsAdapter: deps.dnsAdapter });
    this.demoAdapter = deps.demoAdapter ?? createDemoSandboxCrawlerAdapter();
    this.sessionGuard = deps.sessionGuard ?? new SessionGuard();
  }

  async discoverPages(params: {
    sessionId: string;
    origin: string;
    maxPages?: number;
    timeoutMs?: number;
  }): Promise<Omit<CrawlSummary, 'screenshotLatencyMs'>> {
    const startMs = Date.now();
    const crawlCap = this.sessionGuard.checkAndRecordCrawl(params.sessionId);
    if (!crawlCap.allowed) {
      throw new Error('Session crawl limit reached. Start a fresh session to crawl again.');
    }

    const parsedOrigin = new URL(params.origin);
    const isDemo = parsedOrigin.hostname.toLowerCase() === DEMO_SANDBOX_HOST;

    const guard = await validatePublicHttpsUrl(params.origin, {
      dnsAdapter: this.dnsAdapter,
      skipDnsForDemoHost: isDemo ? DEMO_SANDBOX_HOST : undefined,
    });
    if (!guard.ok || !guard.origin) {
      throw new Error(guard.errorMessage ?? 'Origin blocked by URL guard');
    }

    const maxPages = Math.min(20, Math.max(1, params.maxPages ?? 12));
    const timeoutMs = Math.min(13500, Math.max(2000, params.timeoutMs ?? 12000));

    const adapter = isDemo ? this.demoAdapter : this.liveAdapter;
    const raw = await adapter.crawlOrigin(guard.origin, { maxPages, timeoutMs });

    const accentPalette = ['#F0574C', '#1B8FF5', '#82CC5C', '#F5D42B'];
    const pages: DiscoveredPage[] = raw.pages
      .map((item, idx) => {
        const category = classifyPageCategory(item.path, item.title);
        const priorityScore = scorePagePriority(category, item.wordCount, item.headings.length);
        const id = `pg_${crypto.createHash('sha1').update(item.url).digest('hex').slice(0, 10)}`;
        return {
          id,
          url: item.url,
          path: item.path,
          title: item.title,
          description: item.description,
          h1: item.h1,
          headings: item.headings,
          keyHighlights: item.keyHighlights,
          category,
          priorityScore,
          wordCount: item.wordCount,
          hasInteractiveUi: item.hasInteractiveUi,
          safetyChecked: true,
          ogImageUrl: item.ogImageUrl,
          themeAccent: accentPalette[idx % accentPalette.length],
        };
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);

    return {
      sessionId: params.sessionId,
      origin: guard.origin,
      totalDiscovered: pages.length + raw.excludedPaths.length,
      totalEligible: pages.length,
      excludedCount: raw.excludedPaths.length,
      excludedPaths: raw.excludedPaths,
      crawlLatencyMs: Math.max(1, Date.now() - startMs),
      adapterUsed: adapter.name,
      demoMode: isDemo,
      pages,
    };
  }
}

function normalizeCrawlUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  u.search = '';
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
    u.pathname = u.pathname.slice(0, -1);
  }
  return u.toString();
}
