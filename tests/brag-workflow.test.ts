import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  BRAG_MUSIC_ATTRIBUTION,
  findNearestBeatTimestamps,
  getSfxPaths,
  loadTrackCuesForTone,
} from '../server/modules/brag-audio/index.ts';
import { buildVideoPlan, resolveDimensionsForFormat } from '../server/modules/plan-builder/index.ts';
import {
  GroundedScriptGenerator,
  toCompletePhrase,
} from '../server/modules/script-generator/index.ts';
import {
  buildSegmentAss,
  cssHexToAssBgr,
  getFormatGeometry,
  ScreenStudioRecordingEngine,
  VideoVoiceoverAndExporter,
} from '../server/modules/video-renderer/index.ts';
import type {
  BragTonePreset,
  CaptionStyleConfig,
  DiscoveredPage,
  SiteVisualIdentity,
} from '../shared/types.ts';

const execFileAsync = promisify(execFile);

const ALL_TONES: BragTonePreset[] = [
  'default',
  'polished',
  'yc-parody',
  'chaotic',
  'deadpan',
  'cinematic',
  'app-store',
];

const sampleIdentity: SiteVisualIdentity = {
  brandName: 'KoshAI',
  tagline: 'Curated open-source AI tools and developer workflows',
  strongestClaim: 'Browse vetted AI coding agents and local workflows.',
  backgroundColor: '#111413',
  textColor: '#F5F7F6',
  accentColor: '#82CC5C',
  surfaceColor: '#1E2220',
  displayFont: 'Inter',
  bodyFont: 'Inter',
  flowBeats: ['Search tools', 'Compare agents', 'Copy workflow'],
};

const samplePages: DiscoveredPage[] = [
  {
    id: 'pg_home',
    url: 'https://demo.url2video.dev/',
    path: '/',
    title: 'KoshAI — Curated AI Tools',
    h1: 'Curated open-source AI tools',
    description: 'Browse vetted AI coding agents and local workflows.',
    category: 'landing',
    priorityScore: 100,
    keyHighlights: ['Compare open-source AI agents in seconds'],
    headings: ['Featured Tools', 'Coding Agents'],
    wordCount: 420,
    hasInteractiveUi: true,
    safetyChecked: true,
  },
  {
    id: 'pg_tools',
    url: 'https://demo.url2video.dev/features',
    path: '/features',
    title: 'Agent Directory',
    h1: 'Inspect workflows side by side',
    description: 'Filter tools by MIT license, speed, and local model support.',
    category: 'features',
    priorityScore: 90,
    keyHighlights: ['Filter tools by license and local Ollama compatibility'],
    headings: ['MIT Agents', 'MCP Servers'],
    wordCount: 380,
    hasInteractiveUi: true,
    safetyChecked: true,
  },
];

describe('/brag audio, tones, and launch video pipeline', () => {
  it('loads bundled beat cues and CC0 UI SFX for every tone preset', async () => {
    for (const tone of ALL_TONES) {
      const cue = await loadTrackCuesForTone(tone);
      expect(cue).not.toBeNull();
      expect(cue!.beats.length).toBeGreaterThan(20);
      expect(cue!.volume).toBeGreaterThan(0.1);
      expect(cue!.volume).toBeLessThanOrEqual(0.35);
      await fs.access(cue!.trackPath);

      const snapped = findNearestBeatTimestamps([0, 4.2, 9.5, 16.2], tone);
      expect(snapped).toHaveLength(4);
      expect(snapped[0]).toBe(0);
    }

    const sfx = await getSfxPaths();
    expect(sfx.click).not.toBeNull();
    expect(sfx.mouseclick).not.toBeNull();
    expect(sfx.drop).not.toBeNull();
    expect(sfx.bell).not.toBeNull();
    expect(sfx.reveal).not.toBeNull();

    // Ensure phrase trimming never leaves dangling modifiers/conjunctions
    const trimmed = toCompletePhrase(
      'Direct platform links, step-by-step setup playbooks, agent model roles, and copy-ready prompts verified on live workflows',
      11,
      false
    );
    expect(trimmed).not.toMatch(/\b(and|with|including|copy-ready)$/i);
    expect(trimmed).not.toContain('...');
  });

  it('builds tone-distinct grounded scripts, hooks, outros, and share copy across all 7 tones', async () => {
    const gen = new GroundedScriptGenerator();
    const hooks = new Set<string>();
    const shareCopies = new Set<string>();

    for (const tone of ALL_TONES) {
      const plan = buildVideoPlan({
        origin: 'https://demo.url2video.dev',
        availablePages: samplePages,
        selectedPageIds: ['pg_home', 'pg_tools'],
        tone,
        format: 'landscape',
        targetDurationSec: 20,
        musicEnabled: true,
        sfxEnabled: true,
        captionsEnabled: true,
        siteIdentity: sampleIdentity,
      });

      expect(plan.totalDurationSec).toBe(20);
      expect(plan.tone).toBe(tone);
      expect(plan.musicTrackName).toBeDefined();

      const script = await gen.generateScript(plan);
      expect(script.tone).toBe(tone);
      expect(script.hookLine).toBeTruthy();
      expect(script.outroLine).toBeTruthy();
      expect(script.shareCopy).toBeTruthy();
      hooks.add(script.hookLine!);
      shareCopies.add(script.shareCopy!);
    }

    expect(hooks.size).toBeGreaterThanOrEqual(5);
    expect(shareCopies.size).toBeGreaterThanOrEqual(5);
  });

  it('renders vertical mobile 720x1280 60fps MP4 with hook/outro cards, poster.jpg, share-copy.txt, and brag music+SFX', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'u2v-brag-test-'));
    try {
      const plan = buildVideoPlan({
        origin: 'https://demo.url2video.dev',
        availablePages: samplePages,
        selectedPageIds: ['pg_home', 'pg_tools'],
        tone: 'polished',
        format: 'vertical',
        targetDurationSec: 15,
        musicEnabled: true,
        sfxEnabled: true,
        captionsEnabled: true,
        siteIdentity: sampleIdentity,
      });
      // Trim duration to 10s so hook+outro motion cards still execute cleanly & fast
      plan.totalDurationSec = 10;

      const script = await new GroundedScriptGenerator().generateScript(plan);
      const recorder = new ScreenStudioRecordingEngine({ outputRootDir: tmpRoot, watermarked: true });
      const exporter = new VideoVoiceoverAndExporter({ outputRootDir: tmpRoot, watermarked: true });

      const recording = await recorder.recordPlan(plan, script);
      expect(recording.config.resolution).toEqual({ width: 720, height: 1280 });
      expect(recording.hookDurationSec).toBe(1.8);
      expect(recording.outroDurationSec).toBe(1.8);
      expect(recording.segmentTimings?.length).toBe(2);
      expect(recording.segmentTimings?.[0].startSec).toBeCloseTo(1.8, 1);

      const exported = await exporter.synthesizeAndExport(plan, script, recording);
      expect(exported.resolution).toBe('720x1280');
      expect(exported.format).toBe('vertical');
      expect(exported.durationSec).toBeCloseTo(10, 0);
      expect(exported.audioMode).toBe('brag-music-sfx');
      expect(exported.musicAttribution).toBe(BRAG_MUSIC_ATTRIBUTION);
      expect(exported.sfxCount).toBeGreaterThanOrEqual(2);
      expect(exported.posterUrl).toContain('poster.jpg');
      expect(exported.shareCopyUrl).toContain('share-copy.txt');

      const outDir = path.join(tmpRoot, plan.planId);
      const posterStat = await fs.stat(path.join(outDir, 'poster.jpg'));
      expect(posterStat.size).toBeGreaterThan(5_000);
      const shareCopyFile = await fs.readFile(path.join(outDir, 'share-copy.txt'), 'utf8');
      expect(shareCopyFile.length).toBeGreaterThan(15);
      const vttFile = await fs.readFile(path.join(outDir, 'captions.vtt'), 'utf8');
      // VTT cue 1 must align after Hook card (~1.8s), never at 00:00:00.000
      expect(vttFile).not.toContain('00:00:00.000 -->');

      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,pix_fmt,width,height,r_frame_rate,duration',
        '-of',
        'json',
        path.join(outDir, 'demo.mp4'),
      ]);
      const probe = JSON.parse(stdout) as {
        streams: Array<{
          codec_name: string;
          pix_fmt?: string;
          width?: number;
          height?: number;
          r_frame_rate?: string;
          duration?: string;
        }>;
      };
      const videoStream = probe.streams.find((s) => s.codec_name === 'h264');
      const audioStream = probe.streams.find((s) => s.codec_name === 'aac');
      expect(videoStream).toBeDefined();
      expect(videoStream?.pix_fmt).toBe('yuv420p');
      expect(videoStream?.width).toBe(720);
      expect(videoStream?.height).toBe(1280);
      expect((videoStream?.width ?? 0) % 2).toBe(0);
      expect((videoStream?.height ?? 0) % 2).toBe(0);
      expect(videoStream?.r_frame_rate).toBe('60/1');
      expect(audioStream).toBeDefined();
      const vDur = Number(videoStream?.duration ?? 0);
      const aDur = Number(audioStream?.duration ?? 0);
      expect(Math.abs(vDur - aDur)).toBeLessThan(0.2);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  }, 45_000);

  it('supports 16:9 / 9:16 format presets and converts custom caption text & background colors into ASS subtitles', () => {
    const landscapeDims = resolveDimensionsForFormat(undefined, '16:9');
    expect(landscapeDims).toEqual({
      format: 'landscape',
      aspectRatio: '16:9',
      width: 1920,
      height: 1080,
    });

    const verticalDims = resolveDimensionsForFormat(undefined, '9:16');
    expect(verticalDims).toEqual({
      format: 'vertical',
      aspectRatio: '9:16',
      width: 720,
      height: 1280,
    });

    // BGR ASS hex conversion check: #FACC15 -> &H0015CCFA (opaque)
    expect(cssHexToAssBgr('#FACC15', 1)).toBe('&H0015CCFA');
    expect(cssHexToAssBgr('#0F172A', 0.8)).toBe('&H332A170F');

    const customCaption: CaptionStyleConfig = {
      textColor: '#FACC15',
      backgroundColor: '#0F172A',
      backgroundMode: 'custom',
      backgroundOpacity: 0.88,
    };

    const plan = buildVideoPlan({
      origin: 'https://demo.url2video.dev',
      availablePages: samplePages,
      selectedPageIds: ['pg_home', 'pg_tools'],
      aspectRatio: '9:16',
      captionStyle: customCaption,
    });

    expect(plan.aspectRatio).toBe('9:16');
    expect(plan.format).toBe('vertical');
    expect(plan.outputDimensions).toEqual({ width: 720, height: 1280 });
    expect(plan.captionStyle).toEqual(customCaption);

    const geom = getFormatGeometry('vertical');
    const boxedAss = buildSegmentAss('Clean vertical caption line.', 4.5, geom, customCaption);
    expect(boxedAss).toContain('&H0015CCFA');
    expect(boxedAss).toContain('&H1F2A170F');
    expect(boxedAss).toContain(',3,14,0,');

    const transparentAss = buildSegmentAss('Clean transparent caption.', 4.5, geom, {
      textColor: '#FFFFFF',
      backgroundColor: '#000000',
      backgroundMode: 'transparent',
      backgroundOpacity: 0,
    });
    expect(transparentAss).toContain(',1,3,1,');
  });
});
