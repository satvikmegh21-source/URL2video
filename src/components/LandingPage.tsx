import { CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { DemoPreviewFrame } from './DemoPreviewFrame';

interface LandingPageProps {
  onStartFlow: (presetUrl?: string) => void;
}

export function LandingPage({ onStartFlow }: LandingPageProps) {
  return (
    <div className="min-h-svh overflow-x-clip bg-[#82CC5C] text-[#1C241E] selection:bg-[#1C241E] selection:text-white">
      {/* Floating Capsule Navigation */}
      <header className="sticky top-4 md:top-6 z-40 mx-auto max-w-[1120px] px-4 md:px-8">
        <nav
          aria-label="Primary navigation"
          className="flex items-center justify-between gap-3 rounded-full bg-white px-4 py-2.5 md:px-6 md:py-3"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap rounded-full font-bold text-base md:text-lg tracking-tight text-[#1C241E]"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1C241E] text-[#82CC5C]"
            >
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </span>
            <span>URL2video</span>
          </a>

          <div className="flex items-center gap-2 md:gap-4">
            <a
              href="#how-it-works"
              className="hidden sm:inline-flex whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium text-[#1C241E] hover:bg-[#F4F6F3] transition-colors"
            >
              How it works
            </a>
            <a
              href="#safety-rules"
              className="hidden md:inline-flex whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium text-[#1C241E] hover:bg-[#F4F6F3] transition-colors"
            >
              Safety rules
            </a>
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#1C241E] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:-translate-y-0.5 cursor-pointer"
              style={{ boxShadow: 'var(--shadow-cta)' }}
            >
              Paste your URL
            </button>
          </div>
        </nav>
      </header>

      {/* Hero Section — Direct headline without pre-title pills, aligned cleanly on one axis */}
      <main id="top" className="mx-auto max-w-[1120px] px-4 md:px-8 pt-10 md:pt-14">
        <div className="max-w-3xl text-left">
          <h1 className="text-[clamp(40px,6vw,76px)] font-semibold leading-[0.98] tracking-[-0.03em] text-[#1C241E]">
            Turn any URL into a launch video now
          </h1>

          <p className="mt-5 max-w-[54ch] text-lg md:text-[21px] font-medium leading-[1.45] text-[#1C241E]">
            Drop your link before launch day ends. We record your live routes at 60fps in landscape 16:9 or mobile 9:16, customize captions, mix beat-synced audio, and ship your MP4 in minutes.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex items-center whitespace-nowrap rounded-full bg-[#1C241E] px-7 py-3.5 text-base font-semibold text-white hover:-translate-y-0.5 cursor-pointer"
              style={{ boxShadow: 'var(--shadow-cta)' }}
            >
              Paste your URL
            </button>

            <button
              type="button"
              onClick={() => onStartFlow('https://demo.url2video.dev/')}
              className="overshoot-transition inline-flex items-center whitespace-nowrap rounded-full bg-white px-6 py-3.5 text-base font-semibold text-[#1C241E] hover:-translate-y-0.5 cursor-pointer"
              style={{ boxShadow: 'var(--shadow-hero-frame)' }}
            >
              Try interactive demo site
            </button>
          </div>
        </div>

        {/* Highlighted Demo Proof Frame */}
        <div className="mt-10 md:mt-14">
          <DemoPreviewFrame />
        </div>

        {/* White Editorial Surface — Zero card grid slop, zero numbered headers */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="mt-14 md:mt-20 rounded-t-[32px] md:rounded-t-[44px] bg-white px-6 py-12 md:px-12 md:py-16"
          style={{ boxShadow: 'var(--shadow-hero-frame)' }}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <h2
                id="how-it-works-heading"
                className="text-3xl md:text-4xl font-semibold tracking-tight text-[#1C241E]"
              >
                Your live site is the only script you need
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[#4A564D]">
                No timeline editor, no invented pricing claims, and no weekend burned recording retakes. Ship the demo today.
              </p>
            </div>

            <div className="lg:col-span-7 divide-y divide-[#DCE2DA] border-t border-b border-[#DCE2DA]">
              <div className="py-5 first:pt-2">
                <h3 className="text-lg font-semibold text-[#1C241E]">
                  Scan a public HTTPS route immediately
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A564D]">
                  Paste any public <code className="rounded bg-[#F4F6F3] px-1.5 py-0.5 text-xs font-medium text-[#1C241E]">https://</code> domain. Private networks, localhost, and checkout or auth endpoints are rejected before any crawl runs.
                </p>
              </div>

              <div className="py-5">
                <h3 className="text-lg font-semibold text-[#1C241E]">
                  Pick key pages, 16:9 or 9:16 mobile, and caption colors
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A564D]">
                  Select up to 7 pages, choose desktop landscape or responsive mobile phone framing, preview your caption text and backdrop colors live, and lock your edit pacing.
                </p>
              </div>

              <div className="py-5 last:pb-2">
                <h3 className="text-lg font-semibold text-[#1C241E]">
                  Export a 60fps MP4 with captions and share copy
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A564D]">
                  Headless Chromium records cursor navigation across your selected routes alongside opening and closing motion cards, beat-synced audio, frame-0 poster, and social copy.
                </p>
              </div>
            </div>
          </div>

          {/* Open Safety Rail (borderless tinted strip, zero nested card walls) */}
          <div
            id="safety-rules"
            className="mt-12 rounded-[24px] bg-[#F4F6F3] p-6 md:p-8"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-xl">
                <div className="inline-flex items-center gap-2 text-base font-semibold text-[#1C241E]">
                  <ShieldCheck className="h-5 w-5 text-[#5EA63B]" aria-hidden="true" />
                  <span>Safety guardrails enforced on every run</span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A564D]">
                  Auth, billing, checkout, and form submits are skipped automatically, DNS resolution enforces strict private-IP blocking, and per-session caps prevent runaway retries.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm font-medium text-[#1C241E]">
                <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Public HTTPS only (no RFC1918/localhost)
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Never submits forms or payments
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Zero invented prices or claims
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Secrets in env vars only
                </span>
              </div>
            </div>
          </div>

          {/* Primary Bottom CTA */}
          <div className="mt-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-[28px] bg-[#1C241E] p-7 md:p-9 text-white">
            <div>
              <h3 className="text-2xl md:text-3xl font-semibold tracking-tight">
                Stop postponing your launch video.
              </h3>
              <p className="mt-1.5 text-sm md:text-base text-white/80">
                Verify your public link or run the built-in sandbox right now.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#82CC5C] px-7 py-3.5 text-base font-semibold text-[#1C241E] hover:scale-105 cursor-pointer"
              style={{ boxShadow: 'var(--shadow-hero-frame)' }}
            >
              Open Workspace
            </button>
          </div>

          <footer className="mt-10 border-t border-[#DCE2DA] pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm text-[#4A564D]">
            <p>URL2video — built for solo makers and small startups.</p>
            <div className="flex items-center gap-5">
              <a href="#how-it-works" className="hover:text-[#1C241E] underline-offset-4 hover:underline">
                Workflow
              </a>
              <a href="#safety-rules" className="hover:text-[#1C241E] underline-offset-4 hover:underline">
                Guardrails
              </a>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
