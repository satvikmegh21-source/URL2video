import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { GroundedScriptGenerator } from '../server/modules/script-generator/index.ts';
import {
  ScreenStudioRecordingEngine,
  VideoVoiceoverAndExporter,
} from '../server/modules/video-renderer/index.ts';
import type { VideoPlan } from '../shared/types.ts';

const execFileAsync = promisify(execFile);

describe('video-renderer (Steps 4–5)', () => {
  it('renders a valid 1920x1080 60fps H.264/AAC MP4 and WebVTT captions', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'u2v-render-test-'));
    const plan: VideoPlan = {
      planId: 'plan_render_unit_1',
      origin: 'https://demo.url2video.dev',
      createdAt: new Date().toISOString(),
      targetDurationSec: 30,
      totalDurationSec: 6,
      targetWordCount: 16,
      estimatedWpm: 140,
      minRecommendedPages: 3,
      maxPagesAllowed: 7,
      recommendedRange: [5, 7],
      selectedCount: 2,
      pacingStatus: 'too-short',
      pacingNote: 'Short unit test clip',
      futurePipelineReady: {
        step3ScriptContract: 'ready',
        step4RecordingContract: 'ready',
        step5ExportContract: 'ready',
      },
      segments: [
        {
          order: 1,
          pageId: 'pg_1',
          url: 'https://demo.url2video.dev/',
          path: '/',
          title: 'Demo Home',
          category: 'landing',
          startSec: 0,
          endSec: 3,
          durationSec: 3,
          estimatedWords: 8,
          suggestedMotion: 'hero-pan',
          focusElementHint: 'Hero Section',
          sourceHighlights: ['Turn merged PRs into customer-ready release updates.'],
        },
        {
          order: 2,
          pageId: 'pg_2',
          url: 'https://demo.url2video.dev/features',
          path: '/features',
          title: 'Demo Features',
          category: 'features',
          startSec: 3,
          endSec: 6,
          durationSec: 3,
          estimatedWords: 8,
          suggestedMotion: 'feature-zoom',
          focusElementHint: 'PR Clustering',
          sourceHighlights: ['Automatic release note grouping with zero manual tagging.'],
        },
      ],
    };

    try {
      const script = await new GroundedScriptGenerator().generateScript(plan);
      const recorder = new ScreenStudioRecordingEngine({ outputRootDir: tmpRoot, watermarked: true });
      const exporter = new VideoVoiceoverAndExporter({ outputRootDir: tmpRoot, watermarked: true });

      const recording = await recorder.recordPlan(plan, script);
      expect(recording.config.resolution).toEqual({ width: 1920, height: 1080 });

      const exported = await exporter.synthesizeAndExport(plan, script, recording);
      expect(exported.fileSizeBytes).toBeGreaterThan(20_000);

      const mp4Path = path.join(tmpRoot, plan.planId, 'demo.mp4');
      const vttPath = path.join(tmpRoot, plan.planId, 'captions.vtt');
      const vtt = await fs.readFile(vttPath, 'utf8');
      expect(vtt).toContain('WEBVTT');

      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,width,height,r_frame_rate',
        '-of',
        'json',
        mp4Path,
      ]);
      const probe = JSON.parse(stdout) as {
        streams: Array<{ codec_name: string; width?: number; height?: number; r_frame_rate?: string }>;
      };
      const videoStream = probe.streams.find((s) => s.codec_name === 'h264');
      const audioStream = probe.streams.find((s) => s.codec_name === 'aac');

      expect(videoStream).toBeDefined();
      expect(videoStream?.width).toBe(1920);
      expect(videoStream?.height).toBe(1080);
      expect(videoStream?.r_frame_rate).toBe('60/1');
      expect(audioStream).toBeDefined();
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  }, 45_000);
});
