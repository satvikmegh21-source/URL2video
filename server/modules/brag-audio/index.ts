import fs from 'node:fs';
import path from 'node:path';
import type { BragTonePreset } from '../../../shared/types.ts';

export const AUDIO_ASSETS_DIR = path.resolve(process.cwd(), 'server/assets/audio');
export const BRAG_MUSIC_ATTRIBUTION = 'Music: Sascha Ende, ende.app (CC BY 4.0)';

export interface TrackCueData {
  trackFile: string;
  trackPath: string;
  volume: number;
  beats: number[];
  strongCues: number[];
}

export const TONE_MUSIC_MAP: Record<
  BragTonePreset,
  { stem: string; volume: number; sfxStyle: 'moderate' | 'minimal' | 'dense' }
> = {
  default: {
    stem: 'happy-beats-business-moves-vol-10-by-ende-dot-app',
    volume: 0.28,
    sfxStyle: 'moderate',
  },
  chaotic: {
    stem: 'happy-beats-business-moves-vol-10-by-ende-dot-app',
    volume: 0.34,
    sfxStyle: 'dense',
  },
  'yc-parody': {
    stem: 'happy-beats-business-moves-vol-11-by-ende-dot-app',
    volume: 0.22,
    sfxStyle: 'minimal',
  },
  'app-store': {
    stem: 'happy-beats-business-moves-vol-11-by-ende-dot-app',
    volume: 0.28,
    sfxStyle: 'moderate',
  },
  polished: {
    stem: 'happy-beats-business-moves-vol-12-by-ende-dot-app',
    volume: 0.24,
    sfxStyle: 'minimal',
  },
  cinematic: {
    stem: 'happy-beats-business-moves-vol-12-by-ende-dot-app',
    volume: 0.30,
    sfxStyle: 'moderate',
  },
  deadpan: {
    stem: 'happy-beats-business-moves-vol-12-by-ende-dot-app',
    volume: 0.16,
    sfxStyle: 'minimal',
  },
};

export function loadTrackCuesForTone(tone: BragTonePreset = 'default'): TrackCueData | null {
  const cfg = TONE_MUSIC_MAP[tone] ?? TONE_MUSIC_MAP.default;
  const trackFile = `${cfg.stem}.mp3`;
  const trackPath = path.join(AUDIO_ASSETS_DIR, 'music', trackFile);
  const cuePath = path.join(AUDIO_ASSETS_DIR, 'cues', `${cfg.stem}.music-cues.json`);

  if (!fs.existsSync(trackPath)) {
    return null;
  }

  let beats: number[] = [];
  let strongCues: number[] = [];

  if (fs.existsSync(cuePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(cuePath, 'utf8')) as {
        beats?: Array<{ time?: number; intensity?: number } | number>;
        strongCues?: Array<{ time?: number } | number>;
        scoring?: { strongCueMinimumIntensity?: number };
      };
      const rawBeats = Array.isArray(raw.beats) ? raw.beats : [];
      beats = rawBeats
        .map((b) => (typeof b === 'number' ? b : b?.time))
        .filter((n): n is number => typeof n === 'number');

      if (Array.isArray(raw.strongCues)) {
        strongCues = raw.strongCues
          .map((c) => (typeof c === 'number' ? c : c?.time))
          .filter((n): n is number => typeof n === 'number');
      } else {
        const minIntensity = raw.scoring?.strongCueMinimumIntensity ?? 0.45;
        strongCues = rawBeats
          .filter((b): b is { time: number; intensity?: number } => typeof b === 'object' && b !== null && typeof b.time === 'number' && (b.intensity ?? 0) >= minIntensity)
          .map((b) => b.time);
      }
    } catch {
      // Optional cues
    }
  }

  return {
    trackFile,
    trackPath,
    volume: cfg.volume,
    beats,
    strongCues,
  };
}

export function getSfxPaths(): Record<
  'click' | 'mouseclick' | 'drop' | 'reveal' | 'bell',
  string | null
> {
  const resolveIfExists = (name: string) => {
    const p = path.join(AUDIO_ASSETS_DIR, 'sfx', name);
    return fs.existsSync(p) ? p : null;
  };
  return {
    click: resolveIfExists('click_001.ogg'),
    mouseclick: resolveIfExists('mouseclick1.ogg'),
    drop: resolveIfExists('drop_001.ogg'),
    reveal: resolveIfExists('impactSoft_medium_001.ogg'),
    bell: resolveIfExists('impactBell_heavy_000.ogg'),
  };
}

export function findNearestBeatTimestamps(
  cutTimes: number[],
  tone: BragTonePreset = 'default'
): number[] {
  const cues = loadTrackCuesForTone(tone);
  if (!cues || cues.beats.length === 0) return cutTimes;

  return cutTimes.map((t) => {
    let best = t;
    let bestDist = 0.25;
    for (const beat of cues.beats) {
      const dist = Math.abs(beat - t);
      if (dist < bestDist) {
        bestDist = dist;
        best = Math.round(beat * 100) / 100;
      }
    }
    return best;
  });
}
