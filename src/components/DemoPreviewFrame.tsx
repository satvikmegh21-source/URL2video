import { useEffect, useState } from 'react';
import { Pause, Play, VolumeX } from 'lucide-react';

interface PreviewScene {
  id: string;
  timestamp: string;
  durationSec: number;
  route: string;
  badge: string;
  headline: string;
  caption: string;
  motionLabel: string;
  accent: string;
  cursorPos: { x: string; y: string };
}

const PREVIEW_SCENES: PreviewScene[] = [
  {
    id: 'hook',
    timestamp: '00:00 – 00:08',
    durationSec: 8,
    route: 'https://yourapp.com/',
    badge: 'Scene 1 · Hook',
    headline: 'Your live homepage, framed cleanly at 1080p',
    caption: '“Meet Pulseboard — turn merged PRs into customer-ready changelogs.”',
    motionLabel: 'Hero Pan + Zoom',
    accent: '#82CC5C',
    cursorPos: { x: '62%', y: '48%' },
  },
  {
    id: 'features',
    timestamp: '00:08 – 00:16',
    durationSec: 8,
    route: 'https://yourapp.com/features',
    badge: 'Scene 2 · Features',
    headline: 'Smooth Screen Studio zoom onto real UI blocks',
    caption: '“Tag fixes, launches, and improvements automatically from git history.”',
    motionLabel: 'Feature Zoom + Click Ripple',
    accent: '#1B8FF5',
    cursorPos: { x: '34%', y: '60%' },
  },
  {
    id: 'workflows',
    timestamp: '00:16 – 00:23',
    durationSec: 7,
    route: 'https://yourapp.com/integrations',
    badge: 'Scene 3 · Stack',
    headline: 'Captures only verified, read-only public routes',
    caption: '“Connect GitHub and Slack in two clicks without touching a timeline.”',
    motionLabel: 'Smooth Scroll',
    accent: '#F0574C',
    cursorPos: { x: '70%', y: '54%' },
  },
  {
    id: 'cta',
    timestamp: '00:23 – 00:30',
    durationSec: 7,
    route: 'https://yourapp.com/pricing',
    badge: 'Scene 4 · Ship',
    headline: 'Synced captions, voiceover, and MP4 export',
    caption: '“Start free on any public repo — ship your demo in minutes.”',
    motionLabel: 'Closing Zoom',
    accent: '#F5D42B',
    cursorPos: { x: '50%', y: '64%' },
  },
];

export function DemoPreviewFrame() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [sceneIndex, setSceneIndex] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced) {
      setIsPlaying(true);
    }
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setSceneIndex((prev) => (prev + 1) % PREVIEW_SCENES.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const active = PREVIEW_SCENES[sceneIndex];

  return (
    <section
      aria-label="Pre-launch 30-second demo preview showcase"
      className="mx-auto w-full max-w-[820px]"
    >
      <div className="relative overflow-hidden rounded-[28px] md:rounded-[48px] bg-white p-2 md:p-3.5 shadow-[0_24px_64px_rgba(47,49,48,0.18)] border border-[#2F3130]/10">
        <div className="relative flex flex-col justify-between min-h-[260px] sm:min-h-0 sm:aspect-video w-full overflow-hidden rounded-[22px] md:rounded-[38px] bg-[#222423] text-white">
          {/* Subtle radial glow matching ground */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 35%, ${active.accent}24 0%, transparent 65%)`,
            }}
          />

          {/* Top preview status pill */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-3.5 pt-3.5 md:px-6 md:pt-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/12 px-2.5 py-1 text-[11px] md:text-xs font-medium text-white backdrop-blur-sm">
              <span
                aria-hidden="true"
                className="h-2 w-2 md:h-2.5 md:w-2.5 rounded-full"
                style={{ backgroundColor: active.accent }}
              />
              <span>Pre-launch Preview Showcase</span>
            </div>

            <div className="hidden sm:inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-medium text-white">
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>1920×1080 · 30s Storyboard</span>
            </div>
          </div>

          {/* Simulated recorded page canvas */}
          <div className="relative z-10 mx-auto my-3 md:my-4 w-[90%] sm:w-[88%] rounded-2xl bg-[#F2EFE3] p-3 md:p-6 text-[#2F3130] shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-[#DDD7C5] pb-2">
              <span className="font-mono text-[11px] md:text-xs text-[#4C504E] truncate">
                {active.route}
              </span>
              <span className="shrink-0 rounded-full bg-[#2F3130] px-2.5 py-0.5 text-[10px] md:text-[11px] font-medium text-white">
                {active.motionLabel}
              </span>
            </div>

            <div className="mt-2.5 md:mt-4">
              <span
                className="inline-block rounded-full px-2.5 py-0.5 text-[10px] md:text-[11px] font-semibold text-[#2F3130]"
                style={{ backgroundColor: `${active.accent}45` }}
              >
                {active.badge} · {active.timestamp}
              </span>
              <h3 className="mt-1.5 md:mt-2 text-sm sm:text-base md:text-2xl font-semibold tracking-tight leading-snug text-[#2F3130]">
                {active.headline}
              </h3>
              <div className="mt-2.5 md:mt-3 grid grid-cols-3 gap-2">
                <div className="h-6 md:h-10 rounded-lg md:rounded-xl bg-white border border-[#DDD7C5]" />
                <div className="h-6 md:h-10 rounded-lg md:rounded-xl bg-white border border-[#DDD7C5]" />
                <div className="h-6 md:h-10 rounded-lg md:rounded-xl bg-white border border-[#DDD7C5]" />
              </div>
            </div>

            {/* Simulated Screen Studio pointer + ripple */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute transition-all duration-500"
              style={{ left: active.cursorPos.x, top: active.cursorPos.y }}
            >
              <span
                className={`absolute -inset-2 rounded-full border-2 border-[#2F3130]/50 ${
                  isPlaying ? 'animate-ripple' : ''
                }`}
              />
              <span className="block h-3.5 w-3.5 rounded-full bg-[#2F3130] ring-2 ring-white shadow" />
            </div>
          </div>

          {/* Synced Caption Strip + Play/Pause Control */}
          <div className="relative z-20 flex items-center justify-between gap-2.5 bg-[#1A1B1A]/95 px-3.5 py-2.5 md:px-6 md:py-3">
            <p className="text-xs md:text-sm font-medium text-white truncate">
              {active.caption}
            </p>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause preview showcase' : 'Play preview showcase'}
              className="overshoot-transition inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#2F3130] hover:scale-105 cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#82CC5C] text-[#2F3130]">
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 ml-0.5" aria-hidden="true" />
                )}
              </span>
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scene Timeline Pills */}
      <div
        className="mt-4 flex flex-wrap items-center justify-center gap-2"
        role="tablist"
        aria-label="Preview storyboard scenes"
      >
        {PREVIEW_SCENES.map((scene, idx) => {
          const selected = idx === sceneIndex;
          return (
            <button
              key={scene.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                setSceneIndex(idx);
                setIsPlaying(false);
              }}
              className={`overshoot-transition rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                selected
                  ? 'bg-[#2F3130] text-white shadow-sm'
                  : 'bg-white text-[#2F3130] hover:-translate-y-0.5 shadow-sm'
              }`}
            >
              {scene.badge}
            </button>
          );
        })}
      </div>
    </section>
  );
}
