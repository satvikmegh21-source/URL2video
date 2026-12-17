import { useEffect, useState } from 'react';
import { Pause, Play, VolumeX } from 'lucide-react';

interface PreviewScene {
  id: string;
  timestamp: string;
  durationSec: number;
  route: string;
  label: string;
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
    label: 'Hook',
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
    label: 'Features',
    headline: 'Smooth Screen Studio motion over interactive UI blocks',
    caption: '“Tag fixes, launches, and updates straight from your live routes.”',
    motionLabel: 'Feature Zoom',
    accent: '#1B8FF5',
    cursorPos: { x: '34%', y: '60%' },
  },
  {
    id: 'workflows',
    timestamp: '00:16 – 00:23',
    durationSec: 7,
    route: 'https://yourapp.com/integrations',
    label: 'Stack',
    headline: 'Captures only verified, read-only public pages',
    caption: '“Connect GitHub and Slack cleanly without touching a timeline editor.”',
    motionLabel: 'Smooth Scroll',
    accent: '#E04F44',
    cursorPos: { x: '70%', y: '54%' },
  },
  {
    id: 'cta',
    timestamp: '00:23 – 00:30',
    durationSec: 7,
    route: 'https://yourapp.com/pricing',
    label: 'Ship',
    headline: 'Synced captions, beat-locked music, and instant MP4 export',
    caption: '“Start on any public URL and publish your launch video today.”',
    motionLabel: 'Closing Card',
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
      className="mx-auto w-full max-w-[840px]"
    >
      <div
        className="relative overflow-hidden rounded-[28px] md:rounded-[40px] bg-white p-2.5 md:p-3.5 border border-[#1C241E]/12"
        style={{ boxShadow: 'var(--shadow-hero-frame)' }}
      >
        <div className="relative flex flex-col justify-between min-h-[270px] sm:min-h-0 sm:aspect-video w-full overflow-hidden rounded-[20px] md:rounded-[30px] bg-[#1C241E] text-white">
          {/* Top preview status bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 pt-4 md:px-6 md:pt-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-medium text-white">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: active.accent }}
              />
              <span>Sample Storyboard Preview</span>
            </div>

            <div className="hidden sm:inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-medium text-white">
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>1920×1080 / 60fps MP4</span>
            </div>
          </div>

          {/* Group-faded page stage (transform & opacity only) */}
          <div
            key={active.id}
            className="group-fade relative z-10 mx-auto my-3 md:my-4 w-[90%] sm:w-[88%] rounded-2xl bg-[#F4F6F3] p-4 md:p-6 text-[#1C241E]"
            style={{ boxShadow: 'var(--shadow-card)' }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#DCE2DA] pb-2.5">
              <span className="font-mono text-xs text-[#4A564D] truncate">
                {active.route}
              </span>
              <span className="shrink-0 rounded-full bg-[#1C241E] px-2.5 py-0.5 text-xs font-medium text-white">
                {active.motionLabel}
              </span>
            </div>

            <div className="mt-3 md:mt-4">
              <span
                className="inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold text-[#1C241E]"
                style={{ backgroundColor: `${active.accent}45` }}
              >
                {active.label} ({active.timestamp})
              </span>
              <h3 className="mt-2 text-base md:text-2xl font-semibold tracking-tight leading-snug text-[#1C241E]">
                {active.headline}
              </h3>
              <div className="mt-3 grid grid-cols-3 gap-2.5">
                <div className="h-7 md:h-10 rounded-lg bg-white border border-[#DCE2DA]" />
                <div className="h-7 md:h-10 rounded-lg bg-white border border-[#DCE2DA]" />
                <div className="h-7 md:h-10 rounded-lg bg-white border border-[#DCE2DA]" />
              </div>
            </div>

            {/* Screen Studio pointer (transform-composited for 60fps+ UI) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute transition-transform duration-500 ease-out"
              style={{
                left: 0,
                top: 0,
                transform: `translate3d(${active.cursorPos.x}, ${active.cursorPos.y}, 0)`,
              }}
            >
              <span className="block h-3.5 w-3.5 rounded-full bg-[#1C241E] ring-2 ring-white" />
            </div>
          </div>

          {/* Synced Caption Strip + Single-line Play/Pause */}
          <div className="relative z-20 flex items-center justify-between gap-3 bg-[#141A15] px-4 py-2.5 md:px-6 md:py-3">
            <p className="hang-quotes text-xs md:text-sm font-medium text-white truncate">
              {active.caption}
            </p>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause preview showcase' : 'Play preview showcase'}
              className="overshoot-transition inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C241E] hover:scale-105 cursor-pointer"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#82CC5C] text-[#1C241E]">
                {isPlaying ? (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3 ml-0.5" aria-hidden="true" />
                )}
              </span>
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scene Timeline Tabs */}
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
              className={`overshoot-transition whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                selected
                  ? 'bg-[#1C241E] text-white'
                  : 'bg-white text-[#1C241E] hover:-translate-y-0.5'
              }`}
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              {scene.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
