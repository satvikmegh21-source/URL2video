import { ArrowRight, CheckCircle2, Film, GlobeLock, Layers, Play, ShieldCheck } from 'lucide-react';
import { DemoPreviewFrame } from './DemoPreviewFrame';

interface LandingPageProps {
  onStartFlow: (presetUrl?: string) => void;
}

export function LandingPage({ onStartFlow }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#82CC5C] text-[#2F3130] selection:bg-[#2F3130] selection:text-white">
      {/* Floating Capsule Navigation */}
      <header className="sticky top-4 md:top-6 z-40 mx-auto max-w-[1440px] px-4 md:px-6">
        <nav
          aria-label="Primary navigation"
          className="flex items-center justify-between gap-3 rounded-full bg-white px-4 py-2.5 md:px-6 md:py-3 shadow-[0_8px_32px_rgba(47,49,48,0.14)]"
        >
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 rounded-full font-bold text-base md:text-lg tracking-tight text-[#2F3130]"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2F3130] text-[#82CC5C]"
            >
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </span>
            <span>URL2video</span>
          </a>

          <div className="flex items-center gap-2 md:gap-4">
            <a
              href="#how-it-works"
              className="hidden sm:inline-flex rounded-full px-3.5 py-2 text-sm font-medium text-[#2F3130] hover:bg-[#F2EFE3] transition-colors"
            >
              How it works
            </a>
            <a
              href="#safety-rules"
              className="hidden md:inline-flex rounded-full px-3.5 py-2 text-sm font-medium text-[#2F3130] hover:bg-[#F2EFE3] transition-colors"
            >
              Safety rules
            </a>
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex shrink-0 items-center gap-2 rounded-full bg-[#2F3130] px-3.5 py-2 sm:px-5 sm:py-2.5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap hover:-translate-y-0.5 hover:shadow-lg cursor-pointer"
            >
              <span>Paste your URL</span>
              <span
                aria-hidden="true"
                className="flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full bg-[#82CC5C] text-[#2F3130]"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </button>
          </div>
        </nav>
      </header>

      {/* Hero Section — Flush-left persuasion arc */}
      <main id="top" className="mx-auto max-w-[1440px] px-5 md:px-10 pt-10 md:pt-16">
        <div className="max-w-4xl text-left">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/90 px-4 py-1.5 text-xs md:text-sm font-semibold text-[#2F3130] shadow-sm">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#F0574C]" />
            <span>Live Launch Studio · 7 Tones · 16:9 / 9:16 / 1:1 · 60fps MP4</span>
          </div>

          <h1 className="mt-5 text-[clamp(40px,6.2vw,84px)] font-semibold leading-[0.96] tracking-[-0.025em] text-[#2F3130]">
            Turn any URL into a ship-ready launch video
          </h1>

          <p className="mt-5 max-w-[58ch] text-lg md:text-[22px] font-medium leading-[1.45] text-[#2F3130]">
            Paste your link. We extract your site palette, record live cursor interactions across key routes at 60fps, add beat-synced music &amp; click SFX, and ship an MP4 with poster &amp; social copy.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex items-center gap-3 rounded-full bg-[#2F3130] px-6 py-3.5 text-base font-semibold text-white shadow-md hover:-translate-y-0.5 hover:shadow-xl cursor-pointer"
            >
              <span>Paste your URL</span>
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#82CC5C] text-[#2F3130]"
              >
                <ArrowRight className="h-4 w-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onStartFlow('https://demo.url2video.dev/')}
              className="overshoot-transition inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-base font-semibold text-[#2F3130] shadow-sm hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <span>Try interactive demo site</span>
            </button>
          </div>
        </div>

        {/* Centered Video Proof Frame */}
        <div className="mt-10 md:mt-14">
          <DemoPreviewFrame />
        </div>

        {/* Rising Cream Slab Panel — 3-Column Feature Highlights */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="mt-14 md:mt-20 rounded-t-[36px] md:rounded-t-[48px] bg-[#F2EFE3] px-5 py-12 md:px-12 md:py-16 shadow-[0_-12px_40px_rgba(47,49,48,0.08)]"
        >
          <div className="mx-auto mb-8 h-1.5 w-24 rounded-full bg-[#82CC5C]" aria-hidden="true" />

          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-[#4C504E]">
                Built for solo makers &amp; vibe coders
              </p>
              <h2
                id="how-it-works-heading"
                className="mt-2 text-3xl md:text-4xl font-semibold tracking-tight text-[#2F3130]"
              >
                Your live site is the only script you need
              </h2>
            </div>
            <p className="max-w-md text-base text-[#4C504E]">
              No timeline editor, no invented marketing fluff, and no manual screen recording.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
            <article className="overshoot-transition rounded-[24px] bg-white p-7 border border-[#DDD7C5] hover:-translate-y-1 hover:shadow-lg">
              <div
                aria-hidden="true"
                className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F0574C] text-white"
              >
                <GlobeLock className="h-7 w-7" />
              </div>
              <h3 className="mt-5 text-xl font-semibold text-[#2F3130]">
                1. Paste Public URL
              </h3>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#4C504E]">
                Drop any public <code className="rounded bg-[#F2EFE3] px-1.5 py-0.5 text-xs font-medium text-[#2F3130]">https://</code> link. Private networks, localhost, and unsafe endpoints are automatically blocked in milliseconds.
              </p>
            </article>

            <article className="overshoot-transition rounded-[24px] bg-white p-7 border border-[#DDD7C5] hover:-translate-y-1 hover:shadow-lg">
              <div
                aria-hidden="true"
                className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1B8FF5] text-white"
              >
                <Layers className="h-7 w-7" />
              </div>
              <h3 className="mt-5 text-xl font-semibold text-[#2F3130]">
                2. Direct &amp; Pick Scenes
              </h3>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#4C504E]">
                Our read-only crawler captures your brand palette, typography, and key routes. Choose from 7 tone presets, 16:9 / 9:16 / 1:1 formats, and 15–30s pacing.
              </p>
            </article>

            <article className="overshoot-transition rounded-[24px] bg-white p-7 border border-[#DDD7C5] hover:-translate-y-1 hover:shadow-lg">
              <div
                aria-hidden="true"
                className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5D42B] text-[#2F3130]"
              >
                <Film className="h-7 w-7" />
              </div>
              <h3 className="mt-5 text-xl font-semibold text-[#2F3130]">
                3. Ship the 60fps MP4
              </h3>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#4C504E]">
                Real headless Chromium recording with smooth cursor clicks, Hook &amp; Outro motion cards, beat-synced music + CC0 UI SFX, baked frame-0 poster, and share copy.
              </p>
            </article>
          </div>

          {/* Safety Rules Strip */}
          <div
            id="safety-rules"
            className="mt-10 rounded-[24px] bg-white p-6 md:p-8 border border-[#DDD7C5]"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-xl">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#2F3130]">
                  <ShieldCheck className="h-5 w-5 text-[#5EA63B]" aria-hidden="true" />
                  <span>Safety by default — non-negotiable guardrails</span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4C504E]">
                  We only read public pages you own. Auth, billing, checkout, and form routes are automatically skipped, outbound lookups enforce strict private-IP blocking, and per-session caps protect against runaway retries.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm font-medium text-[#2F3130]">
                <span className="inline-flex items-center gap-2 rounded-full bg-[#F2EFE3] px-3.5 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Public HTTPS only (no localhost/RFC1918)
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-[#F2EFE3] px-3.5 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Never submits forms or payments
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-[#F2EFE3] px-3.5 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Zero invented prices or claims
                </span>
                <span className="inline-flex items-center gap-2 rounded-full bg-[#F2EFE3] px-3.5 py-2">
                  <CheckCircle2 className="h-4 w-4 text-[#5EA63B] shrink-0" aria-hidden="true" />
                  Secrets in env vars only, never logged
                </span>
              </div>
            </div>
          </div>

          {/* Primary Bottom CTA */}
          <div className="mt-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-[28px] bg-[#2F3130] p-7 md:p-9 text-white">
            <div>
              <h3 className="text-2xl md:text-3xl font-semibold tracking-tight">
                Ready to verify your URL and build your 30s plan?
              </h3>
              <p className="mt-1.5 text-sm md:text-base text-white/80">
                Try your own public HTTPS domain or test instantly with our built-in demo sandbox.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStartFlow()}
              className="overshoot-transition inline-flex shrink-0 items-center gap-2.5 rounded-full bg-[#82CC5C] px-6 py-3.5 text-base font-semibold text-[#2F3130] hover:scale-105 cursor-pointer"
            >
              <span>Open Steps 1–2 Workspace</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <footer className="mt-10 border-t border-[#DDD7C5] pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm text-[#4C504E]">
            <p>URL2video · Built for solo makers, vibe coders, and small startups.</p>
            <div className="flex items-center gap-5">
              <a href="#how-it-works" className="hover:text-[#2F3130] underline-offset-4 hover:underline">
                Workflow
              </a>
              <a href="#safety-rules" className="hover:text-[#2F3130] underline-offset-4 hover:underline">
                Security &amp; Guardrails
              </a>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
