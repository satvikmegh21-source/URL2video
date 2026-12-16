import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { SiteVisualIdentity } from '../../../shared/types.ts';
import { validatePublicHttpsUrl, validateUrlSyntax } from '../url-guard/index.ts';

const UNSAFE_ELEMENT_PATTERN =
  /\b(log\s*in|sign\s*in|sign\s*up|register|log\s*out|sign\s*out|checkout|cart|pay|payment|buy|purchase|subscribe|upgrade|billing|delete|remove|oauth|sso|password|submit|add new|upvote|vote|bookmark|favorite|star)\b/i;

const COUNTER_OR_TRIVIAL_LABEL = /^[\^\u25B2\u25BC★♥♡•·\d\s,+.-]{1,10}$/;

export type InteractionActionKind = 'tab-click' | 'card-focus' | 'control-hover' | 'section-focus';

export interface SafeInteractiveTarget {
  id: string;
  docX: number;
  docY: number;
  width: number;
  height: number;
  tag: string;
  label: string;
  actionKind: InteractionActionKind;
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
      '#__u2v_cursor_pointer { position: fixed; left: -4px; top: -3px; width: 32px; height: 32px; transform-origin: 4px 3px; filter: drop-shadow(0 5px 12px rgba(0, 0, 0, 0.4)); will-change: transform; }',
      '.__u2v_ripple { position: fixed; width: 26px; height: 26px; margin-left: -13px; margin-top: -13px; border-radius: 999px; border: 2px solid rgba(47, 49, 48, 0.55); background: rgba(255, 255, 255, 0.38); transform: scale(0.35); opacity: 1; animation: __u2v_ripple_anim 0.55s cubic-bezier(0.22, 1, 0.36, 1) forwards; }',
      '@keyframes __u2v_ripple_anim { 0% { transform: scale(0.35); opacity: 0.85; } 100% { transform: scale(2.4); opacity: 0; } }'
    ].join('\\n');
    document.head.appendChild(style);

    var initX = Math.round(window.innerWidth * 0.5);
    var initY = Math.round(window.innerHeight * 0.32);

    var layer = document.createElement('div');
    layer.id = '__u2v_cursor_layer';
    layer.innerHTML =
      '<div id="__u2v_cursor_pointer">' +
      '<svg viewBox="0 0 28 28" width="32" height="32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M4 3L12.2 24.2L15.4 15.6L24 12.4L4 3Z" fill="#2F3130" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>' +
      '</svg></div>';
    document.documentElement.appendChild(layer);

    window.__u2vCursor = { x: initX, y: initY };
    var ptrInit = document.getElementById('__u2v_cursor_pointer');
    if (ptrInit) {
      ptrInit.style.transform = 'translate3d(' + initX + 'px, ' + initY + 'px, 0)';
    }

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
  target: {
    x: number;
    y: number;
    width: number;
    height: number;
    isSafeInPageClick: boolean;
    zoomScale?: number;
  },
  zoomIn = true
): Promise<void> {
  const scale = zoomIn ? (target.zoomScale ?? 1.035) : 1;
  await page.evaluate(
    ({ t, scaleVal }) => {
      if (scaleVal > 1 && document.body) {
        document.body.style.transformOrigin = `${t.x}px ${t.y + window.scrollY}px`;
        document.body.style.transform = `scale(${scaleVal})`;
      }

      const layer = document.getElementById('__u2v_cursor_layer');
      const ptr = document.getElementById('__u2v_cursor_pointer');
      if (ptr && t.isSafeInPageClick) {
        ptr.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(0.84)`;
        setTimeout(() => {
          ptr.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(1)`;
        }, 140);
      }
      if (layer && t.isSafeInPageClick) {
        const ripple = document.createElement('div');
        ripple.className = '__u2v_ripple';
        ripple.style.left = `${t.x}px`;
        ripple.style.top = `${t.y}px`;
        layer.appendChild(ripple);
        setTimeout(() => ripple.remove(), 600);
      }
    },
    { t: target, scaleVal: scale }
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
        'section h2, article, [role="tab"], details summary, button, [role="button"], pre, a[href]'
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
      actionKind: 'tab-click' | 'card-focus' | 'control-hover' | 'section-focus';
      isTabOrFilter: boolean;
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

      if (rect.width < 40 || rect.height < 24 || rect.width > vw * 0.96 || rect.height > 460) continue;
      if (docY < 80 || docY > 2600 || rect.left < 0 || rect.right > vw) continue;

      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;

      const tag = el.tagName.toUpperCase();
      const label = (el.getAttribute('aria-label') || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);

      if (!label || label.length < 3) continue;
      const href = el.getAttribute('href') || '';
      const inHeaderOrNav = Boolean(el.closest('header, nav, footer'));
      const inForm = Boolean(el.closest('form'));
      const isSubmit = (el.getAttribute('type') || '').toLowerCase() === 'submit';
      const role = el.getAttribute('role') || '';
      const isTabOrFilter =
        role === 'tab' ||
        tag === 'SUMMARY' ||
        el.hasAttribute('aria-expanded') ||
        (tag === 'BUTTON' && /view uses|how to use|compare|category|all|overview|features|playbook|copy|filter|tab/i.test(label));
      const isButtonLike = tag === 'BUTTON' || tag === 'SUMMARY' || role === 'tab' || role === 'button';

      const actionKind: 'tab-click' | 'card-focus' | 'control-hover' | 'section-focus' =
        isTabOrFilter
          ? 'tab-click'
          : tag === 'ARTICLE' || tag === 'PRE'
            ? 'card-focus'
            : tag === 'H2'
              ? 'section-focus'
              : 'control-hover';

      let score = 45;
      if (!inHeaderOrNav) score += 35;
      if (actionKind === 'card-focus') score += 38;
      if (actionKind === 'section-focus') score += 32;
      if (actionKind === 'tab-click') score += 30;
      if (rect.height >= 100 && rect.width >= 220) score += 18;
      if (/copy|compare|discover|browse|directory|playbook|guide|workflow|tab|filter|demo|features|overview/i.test(label)) {
        score += 22;
      }
      if (href && (href.startsWith('#') || href.startsWith('/'))) score += 8;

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
        actionKind,
        isTabOrFilter,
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
      !COUNTER_OR_TRIVIAL_LABEL.test(item.label) &&
      !UNSAFE_ELEMENT_PATTERN.test(item.label) &&
      !UNSAFE_ELEMENT_PATTERN.test(item.href)
  );

  // Pick spatially diverse AND interaction-varied targets across top, mid, and lower sections
  // Never repeat the exact same label/button text (e.g. "Compare" or counter pills)
  const sorted = safe.sort((a, b) => b.score - a.score);
  const picked: SafeInteractiveTarget[] = [];
  const pickedLabels = new Set<string>();
  const usedKinds = new Set<InteractionActionKind>();

  const zones: Array<[number, number]> = [
    [110, 680],
    [680, 1450],
    [1450, 2500],
  ];

  const toTarget = (match: (typeof sorted)[number]): SafeInteractiveTarget => ({
    id: match.id,
    docX: match.docX,
    docY: match.docY,
    width: Math.min(match.width, 460),
    height: Math.min(match.height, 220),
    tag: match.tag,
    label: match.label,
    actionKind: match.actionKind,
    isSafeInPageClick: match.isTabOrFilter && !match.href,
    score: match.score,
  });

  for (const [zMin, zMax] of zones) {
    // Prefer an unused actionKind in this vertical zone for visual variety
    const candidate =
      sorted.find(
        (item) =>
          item.docY >= zMin &&
          item.docY < zMax &&
          !usedKinds.has(item.actionKind) &&
          !pickedLabels.has(item.label.toLowerCase()) &&
          !picked.some((p) => Math.abs(p.docY - item.docY) < 180)
      ) ??
      sorted.find(
        (item) =>
          item.docY >= zMin &&
          item.docY < zMax &&
          !pickedLabels.has(item.label.toLowerCase()) &&
          !picked.some((p) => Math.abs(p.docY - item.docY) < 180)
      );

    if (candidate) {
      picked.push(toTarget(candidate));
      pickedLabels.add(candidate.label.toLowerCase());
      usedKinds.add(candidate.actionKind);
    }
  }

  for (const item of sorted) {
    if (picked.length >= 4) break;
    if (
      !pickedLabels.has(item.label.toLowerCase()) &&
      !picked.some((p) => Math.abs(p.docX - item.docX) < 120 && Math.abs(p.docY - item.docY) < 150)
    ) {
      picked.push(toTarget(item));
      pickedLabels.add(item.label.toLowerCase());
      usedKinds.add(item.actionKind);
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
