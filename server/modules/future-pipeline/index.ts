import type {
  IRecordingEngine,
  IScriptGenerator,
  IVoiceoverAndExporter,
  Step3ScriptOutput,
  Step4RecordingOutput,
  Step5ExportOutput,
  VideoPlan,
} from '../../../shared/types.ts';

/**
 * Step 3–5 Placeholder Stubs (Post-MVP).
 * These define clean integration boundaries so Steps 3–5 can be wired in
 * without modifying url-guard, ownership-verifier, page-crawler, or plan-builder.
 */

export class ScriptGeneratorStub implements IScriptGenerator {
  readonly stage = 'step-3-script' as const;

  async generateScript(plan: VideoPlan): Promise<Step3ScriptOutput> {
    return {
      planId: plan.planId,
      totalWords: plan.targetWordCount,
      estimatedDurationSec: plan.totalDurationSec,
      language: 'en',
      segments: plan.segments.map((seg) => ({
        segmentOrder: seg.order,
        pageId: seg.pageId,
        startSec: seg.startSec,
        endSec: seg.endSec,
        narrationText: `[Step 3 stub] Grounded summary for ${seg.title} (${seg.path})`,
        wordCount: seg.estimatedWords,
        groundedFacts: seg.sourceHighlights,
      })),
    };
  }
}

export class RecordingEngineStub implements IRecordingEngine {
  readonly stage = 'step-4-recording' as const;

  async recordPlan(plan: VideoPlan): Promise<Step4RecordingOutput> {
    return {
      planId: plan.planId,
      rawVideoArtifactPath: `/artifacts/${plan.planId}/raw-1080p60.mp4`,
      durationSec: 30,
      config: {
        resolution: { width: 1920, height: 1080 },
        fps: 60,
        codec: 'h264',
        cursorStyle: 'screen-studio',
        allowlistOnlyActions: true,
        blockFormsAndPayments: true,
      },
    };
  }
}

export class VoiceoverAndExporterStub implements IVoiceoverAndExporter {
  readonly stage = 'step-5-export' as const;

  async synthesizeAndExport(plan: VideoPlan): Promise<Step5ExportOutput> {
    return {
      planId: plan.planId,
      mp4DownloadUrl: `/api/exports/${plan.planId}/demo.mp4`,
      captionsVttUrl: `/api/exports/${plan.planId}/captions.vtt`,
      durationSec: 30,
      resolution: '1920x1080',
      fps: 60,
      audioCodec: 'aac',
      videoCodec: 'h264',
      watermarked: true,
    };
  }
}
