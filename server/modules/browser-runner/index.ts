import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { SiteVisualIdentity } from '../../../shared/types.ts';
import { validatePublicHttpsUrl, validateUrlSyntax } from '../url-guard/index.ts';

const UNSAFE_ELEMENT_PATTERN =
  /\b(log\s*in|sign\s*in|sign\s*up|register|log\s*out|sign\s*out|checkout|cart|pay|payment|buy|purchase|subscribe|upgrade|billing|delete|remove|oauth|sso|password|submit|add new)\b/i;

export interface SafeInteractiveTarget {
  id: string;
  docX: number;
  docY: number;
  width: number;
  height: number;
  tag: string;
  label: string;
  isSafeInPageClick: boolean;
  score: number;
}

export function resolveChromiumExecutable(): string | null {
  const fromEnv = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) {
    return fromEnv;
  }

  const cacheRoot = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(cacheRoot)) {
    return null;
  }

  try {
    const entries = fs.readdirSync(cacheRoot).sort().reverse();
    for (const dir of entries) {
      if (dir.startsWith('chromium_headless_shell-')) {
        const candidate = path.join(cacheRoot, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(candidate)) return candidate;
      }
      if (dir.startsWith('chromium-')) {
        const candidate = path.join(cacheRoot, dir, 'chrome-linux64', 'chrome');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export async function launchGuardedBrowser(): Promise<Browser | null> {
  const executablePath = resolveChromiumExecutable();
  if (!executablePath) return null;

  return chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  });
}

/**
 * Enforces URL-guard & read-only method rules inside Playwright browser contexts.
 */
export async function installBrowserSafetyRoutes(context: BrowserContext): Promise<void> {
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();

    if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') {
      await route.continue();
      return;
    }

    const method = req.method().toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      await route.abort('blockedbyclient');
      return;
    }

    const syntax = validateUrlSyntax(url);
    if (!syntax.ok) {
      await route.abort('blockedbyclient');
      return;
    }

    const resourceType = req.resourceType();
    if (resourceType === 'document' || resourceType === 'xhr' || resourceType === 'fetch') {
      const guard = await validatePublicHttpsUrl(url);
      if (!guard.ok) {
        await route.abort('blockedbyclient');
        return;
      }
    }

    await route.continue();
  });
}

export async function waitForHydration(page: Page, maxWaitMs = 1600): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    try {
      const ready = await page.evaluate(() => {
        const textLen = (document.body?.innerText ?? '').trim().length;
        return document.readyState !== 'loading' && textLen > 40;
      });
      if (ready) break;
    } catch {
      break;
    }
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(250);
}

/**
 * Installs in-browser 60Hz Screen Studio cursor, focus spotlight, and zoom helpers
 * via a raw JS string (avoids esbuild/tsx __name helper injection inside page.evaluate).
 */
export async function injectStudioCursor(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    if (document.getElementById('__u2v_cursor_layer')) return;

    var style = document.createElement('style');
    style.id = '__u2v_cursor_style';
    style.textContent = [
      'html { scroll-behavior: auto !important; }',
      'body { transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1); }',
      '#__u2v_cursor_layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; overflow: hidden; }',
      '#__u2v_spotlight { position: fixed; left: 0; top: 0; width: 0; height: 0; border-radius: 14px; border: 2.5px solid rgba(130, 204, 92, 0.92); background: rgba(130, 204, 92, 0.14); box-shadow: 0 0 0 6px rgba(130, 204, 92, 0.20); opacity: 0; transition: opacity 0.18s ease, left 0.16s ease, top 0.16s ease, width 0.16s ease, height 0.16s ease; }',
      '#__u2v_cursor_pointer { position: fixed; left: -4px; top: -3px; width: 32px; height: 32px; transform-origin: 4px 3px; transform: translate3d(640px, 260px, 0); filter: drop-shadow(0 5px 12px rgba(0, 0, 0, 0.4)); will-change: transform; }',
      '.__u2v_ripple { position: fixed; width: 30px; height: 30px; margin-left: -15px; margin-top: -15px; border-radius: 999px; border: 3px solid #82CC5C; background: rgba(130, 204, 92, 0.32); transform: scale(0.35); opacity: 1; animation: __u2v_ripple_anim 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards; }',
      '@keyframes __u2v_ripple_anim { 0% { transform: scale(0.35); opacity: 0.95; } 100% { transform: scale(2.9); opacity: 0; } }'
    ].join('\\n');
    document.head.appendChild(style);

    var layer = document.createElement('div');
    layer.id = '__u2v_cursor_layer';
    layer.innerHTML =
      '<div id="__u2v_spotlight"></div>' +
      '<div id="__u2v_cursor_pointer">' +
      '<svg viewBox="0 0 28 28" width="32" height="32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M4 3L12.2 24.2L15.4 15.6L24 12.4L4 3Z" fill="#2F3130" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>' +
      '</svg></div>';
    document.documentElement.appendChild(layer);

    window.__u2vCursor = { x: 640, y: 260 };

    window.__u2vGlide = function(toX, toY, durationMs) {
      return new Promise(function(resolve) {
        var ptr = document.getElementById('__u2v_cursor_pointer');
        var state = window.__u2vCursor;
        var fromX = state.x;
        var fromY = state.y;
        var dx = toX - fromX;
        var dy = toY - fromY;
        var t0 = performance.now();

        function frame(now) {
          var p = Math.min(1, (now - t0) / Math.max(120, durationMs));
          var eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          var cx = fromX + dx * eased;
          var cy = fromY + dy * eased;
          var velocityBell = Math.sin(p * Math.PI);
          var tilt = Math.max(-8, Math.min(8, (dx / 120) * velocityBell));

          state.x = cx;
          state.y = cy;
          if (ptr) {
            ptr.style.transform = 'translate3d(' + cx.toFixed(1) + 'px, ' + cy.toFixed(1) + 'px, 0) rotate(' + tilt.toFixed(1) + 'deg)';
          }
          if (p < 1) {
            requestAnimationFrame(frame);
          } else {
            resolve();
          }
        }
        requestAnimationFrame(frame);
      });
    };

    window.__u2vSmoothScrollTo = function(targetY, durationMs) {
      return new Promise(function(resolve) {
        var startY = window.scrollY;
        var maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        var clamped = Math.max(0, Math.min(maxY, targetY));
        var delta = clamped - startY;
        if (Math.abs(delta) < 4) {
          resolve();
          return;
        }
        var t0 = performance.now();
        function step(now) {
          var p = Math.min(1, (now - t0) / Math.max(150, durationMs));
          var eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          window.scrollTo(0, startY + delta * eased);
          if (p < 1) {
            requestAnimationFrame(step);
          } else {
            resolve();
          }
        }
        requestAnimationFrame(step);
      });
    };
  })()`);
}

export async function glideCursor60Hz(
  page: Page,
  toX: number,
  toY: number,
  durationMs = 520
): Promise<void> {
  // Run real mouse hover near destination + smooth 60Hz in-page rAF cursor glide concurrently
  await Promise.all([
    page.evaluate(
      ({ x, y, dur }) => {
        const w = window as unknown as { __u2vGlide?: (x: number, y: number, d: number) => Promise<void> };
        return w.__u2vGlide ? w.__u2vGlide(x, y, dur) : Promise.resolve();
      },
      { x: toX, y: toY, dur: durationMs }
    ),
    page.mouse.move(toX, toY, { steps: 6 }),
  ]);
}

export async function smoothScroll60Hz(
  page: Page,
  targetScrollY: number,
  durationMs = 750
): Promise<void> {
  await page.evaluate(
    ({ y, dur }) => {
      const w = window as unknown as { __u2vSmoothScrollTo?: (y: number, d: number) => Promise<void> };
      return w.__u2vSmoothScrollTo ? w.__u2vSmoothScrollTo(y, dur) : Promise.resolve();
    },
    { y: targetScrollY, dur: durationMs }
  );
}

export async function highlightAndClickFeature(
  page: Page,
  target: { x: number; y: number; width: number; height: number; isSafeInPageClick: boolean },
  zoomIn = true
): Promise<void> {
  await page.evaluate(
    ({ t, zoom }) => {
      const spot = document.getElementById('__u2v_spotlight');
      if (spot) {
        spot.style.left = `${Math.max(4, t.x - t.width / 2 - 6)}px`;
        spot.style.top = `${Math.max(4, t.y - t.height / 2 - 4)}px`;
        spot.style.width = `${Math.min(1100, t.width + 12)}px`;
        spot.style.height = `${Math.min(400, t.height + 8)}px`;
        spot.style.opacity = '1';
      }

      if (zoom && document.body) {
        document.body.style.transformOrigin = `${t.x}px ${t.y + window.scrollY}px`;
        document.body.style.transform = 'scale(1.07)';
      }

      const layer = document.getElementById('__u2v_cursor_layer');
      const ptr = document.getElementById('__u2v_cursor_pointer');
      if (ptr) {
        ptr.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(0.84)`;
        setTimeout(() => {
          ptr.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(1)`;
        }, 140);
      }
      if (layer) {
        const ripple = document.createElement('div');
        ripple.className = '__u2v_ripple';
        ripple.style.left = `${t.x}px`;
        ripple.style.top = `${t.y}px`;
        layer.appendChild(ripple);
        setTimeout(() => ripple.remove(), 700);
      }
    },
    { t: target, zoom: zoomIn }
  );

  if (target.isSafeInPageClick) {
    try {
      await page.mouse.click(target.x, target.y);
    } catch {
      // Ignore if click dismissed or moved element
    }
  }
}

export async function resetZoomAndSpotlight(page: Page): Promise<void> {
  await page.evaluate(() => {
    const spot = document.getElementById('__u2v_spotlight');
    if (spot) spot.style.opacity = '0';
    if (document.body) {
      document.body.style.transform = 'scale(1)';
    }
  });
}

/**
 * Scans the ENTIRE page (<main> preferred, skipping header/nav noise) to locate
 * meaningful product features, CTAs, tabs, cards, copy buttons, and FAQ sections.
 */
export async function findSafeInteractiveTargets(page: Page): Promise<SafeInteractiveTarget[]> {
  const raw = await page.evaluate(() => {
    const vw = window.innerWidth;
    const scrollY = window.scrollY;
    const mainRoot = document.querySelector('main, [role="main"]') || document.body;
    const candidates = Array.from(
      mainRoot.querySelectorAll(
        'button, [role="tab"], [role="button"], article, a[href], summary, pre, [data-card]'
      )
    );

    const results: Array<{
      id: string;
      docX: number;
      docY: number;
      width: number;
      height: number;
      tag: string;
      label: string;
      href: string;
      isButtonLike: boolean;
      inHeaderOrNav: boolean;
      inForm: boolean;
      isSubmit: boolean;
      score: number;
    }> = [];

    let idx = 0;
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      const docY = Math.round(rect.top + scrollY + rect.height / 2);
      const docX = Math.round(rect.left + rect.width / 2);

      if (rect.width < 44 || rect.height < 24 || rect.width > vw * 0.92 || rect.height > 420) continue;
      if (docY < 110 || docY > 2400 || rect.left < 0 || rect.right > vw) continue;

      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;

      const tag = el.tagName.toUpperCase();
      const label = (el.getAttribute('aria-label') || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);

      if (!label || label.length < 2) continue;
      const href = el.getAttribute('href') || '';
      const inHeaderOrNav = Boolean(el.closest('header, nav, footer'));
      const inForm = Boolean(el.closest('form'));
      const isSubmit = (el.getAttribute('type') || '').toLowerCase() === 'submit';
      const isButtonLike =
        tag === 'BUTTON' ||
        tag === 'SUMMARY' ||
        el.getAttribute('role') === 'tab' ||
        el.getAttribute('role') === 'button';

      // Prioritize real interactive controls inside main content over nav links
      let score = 50;
      if (!inHeaderOrNav) score += 40;
      if (isButtonLike) score += 35;
      if (tag === 'ARTICLE') score += 25;
      if (/copy|compare|discover|browse|directory|playbook|guide|workflow|tab|filter|upvote|demo|features/i.test(label)) {
        score += 30;
      }
      if (href && (href.startsWith('#') || href.startsWith('/'))) score += 10;

      idx += 1;
      results.push({
        id: `t_${idx}`,
        docX,
        docY,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        tag,
        label,
        href,
        isButtonLike,
        inHeaderOrNav,
        inForm,
        isSubmit,
        score,
      });
    }

    return results;
  });

  const safe = raw.filter(
    (item) =>
      !item.inForm &&
      !item.isSubmit &&
      !item.inHeaderOrNav &&
      !UNSAFE_ELEMENT_PATTERN.test(item.label) &&
      !UNSAFE_ELEMENT_PATTERN.test(item.href)
  );

  // Pick up to 3 spatially diverse targets across top, mid, and lower page sections
  const sorted = safe.sort((a, b) => b.score - a.score);
  const picked: SafeInteractiveTarget[] = [];

  const zones: Array<[number, number]> = [
    [110, 680],
    [680, 1450],
    [1450, 2400],
  ];

  for (const [zMin, zMax] of zones) {
    const match = sorted.find(
      (item) =>
        item.docY >= zMin &&
        item.docY < zMax &&
        !picked.some((p) => Math.abs(p.docY - item.docY) < 180)
    );
    if (match) {
      picked.push({
        id: match.id,
        docX: match.docX,
        docY: match.docY,
        width: Math.min(match.width, 460),
        height: Math.min(match.height, 220),
        tag: match.tag,
        label: match.label,
        isSafeInPageClick: match.isButtonLike && !match.href,
        score: match.score,
      });
    }
  }

  for (const item of sorted) {
    if (picked.length >= 4) break;
    if (!picked.some((p) => Math.abs(p.docX - item.docX) < 120 && Math.abs(p.docY - item.docY) < 140)) {
      picked.push({
        id: item.id,
        docX: item.docX,
        docY: item.docY,
        width: Math.min(item.width, 460),
        height: Math.min(item.height, 220),
        tag: item.tag,
        label: item.label,
        isSafeInPageClick: item.isButtonLike && !item.href,
        score: item.score,
      });
    }
  }

  return picked;
}

/**
 * Extracts the target site's real visual identity (computed colors, fonts, brand name,
 * hero claim, and user-flow beats) from the live rendered DOM per /brag Step 1.
 */
export async function extractSiteIdentityFromPage(
  page: Page,
  fallback: { origin: string; title: string; description: string; h1: string }
): Promise<SiteVisualIdentity> {
  const raw = await page.evaluate(`(() => {
    function rgbToHex(rgb) {
      if (!rgb) return '';
      if (rgb.startsWith('#')) return rgb;
      var m = rgb.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
      if (!m) return '';
      if (m[4] !== undefined && Number(m[4]) === 0) return '';
      var r = Number(m[1]).toString(16).padStart(2, '0');
      var g = Number(m[2]).toString(16).padStart(2, '0');
      var b = Number(m[3]).toString(16).padStart(2, '0');
      return '#' + r + g + b;
    }

    var bodyStyle = window.getComputedStyle(document.body);
    var bgHex = rgbToHex(bodyStyle.backgroundColor) || rgbToHex(window.getComputedStyle(document.documentElement).backgroundColor) || '#F8F7F4';
    var textHex = rgbToHex(bodyStyle.color) || '#1E201F';

    var h1El = document.querySelector('h1');
    var h1Style = h1El ? window.getComputedStyle(h1El) : bodyStyle;
    var displayFont = (h1Style.fontFamily || bodyStyle.fontFamily || 'Inter, sans-serif').split(',')[0].replace(/['"]/g, '').trim();
    var bodyFont = (bodyStyle.fontFamily || 'Inter, sans-serif').split(',')[0].replace(/['"]/g, '').trim();

    var ctaEl = document.querySelector('main a[href], main button, [role="button"]');
    var ctaBg = ctaEl ? rgbToHex(window.getComputedStyle(ctaEl).backgroundColor) : '';
    var accentHex = (ctaBg && ctaBg !== bgHex && ctaBg !== '#ffffff' && ctaBg !== '#000000') ? ctaBg : '#82CC5C';

    var h1Text = h1El ? (h1El.innerText || h1El.textContent || '').replace(/\\s+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim() : '';
    var pEls = Array.from(document.querySelectorAll('main p, section p'));
    var subText = '';
    for (var pi = 0; pi < pEls.length; pi++) {
      var candidate = (pEls[pi].innerText || pEls[pi].textContent || '').replace(/\\s+/g, ' ').trim();
      if (candidate.length >= 20 && !/^0\\s+/.test(candidate)) {
        subText = candidate;
        break;
      }
    }

    var btns = Array.from(document.querySelectorAll('main a[href], main button'))
      .map(function(el) { return (el.textContent || '').replace(/\\s+/g, ' ').trim(); })
      .filter(function(t) { return t.length >= 3 && t.length <= 36; })
      .slice(0, 4);

    return {
      bgHex: bgHex,
      textHex: textHex,
      accentHex: accentHex,
      displayFont: displayFont,
      bodyFont: bodyFont,
      h1Text: h1Text,
      subText: subText,
      btns: btns
    };
  })()`) as {
    bgHex: string;
    textHex: string;
    accentHex: string;
    displayFont: string;
    bodyFont: string;
    h1Text: string;
    subText: string;
    btns: string[];
  };

  const brandName = extractCleanBrand(fallback.origin, fallback.title);
  return {
    brandName,
    tagline: (raw.subText || fallback.description || fallback.title).slice(0, 140),
    strongestClaim: (raw.h1Text || fallback.h1 || fallback.title).slice(0, 120),
    backgroundColor: raw.bgHex || '#F8F7F4',
    textColor: raw.textHex || '#1E201F',
    accentColor: raw.accentHex || '#82CC5C',
    surfaceColor: '#FFFFFF',
    displayFont: raw.displayFont || 'Inter',
    bodyFont: raw.bodyFont || 'Inter',
    flowBeats: raw.btns.length > 0 ? raw.btns : ['Explore main features', 'Inspect details'],
  };
}

function extractCleanBrand(origin: string, title: string): string {
  const pipe = title.split('|').map((s) => s.trim()).filter(Boolean);
  if (pipe.length > 1 && pipe[pipe.length - 1].length <= 24) {
    return pipe[pipe.length - 1];
  }
  const dash = title.match(/^([A-Za-z0-9._-]{2,24})\s+[—–-]\s+/);
  if (dash) return dash[1];
  try {
    const first = new URL(origin).hostname.replace(/^www\./, '').split('.')[0] ?? 'Product';
    const clean = first.split('-')[0] || first;
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  } catch {
    return 'Product';
  }
}
