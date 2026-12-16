/**
 * Core domain types and modular contracts for URL2video.
 * Steps 1–2 are implemented in v1 MVP.
 * Steps 3–5 are typed placeholder contracts so future stages plug in cleanly.
 */

export type VerificationMethod = 'dns_txt' | 'html_meta' | 'file_upload';

export type VerificationStatus =
  | 'idle'
  | 'validating'
  | 'challenge_issued'
  | 'verifying'
  | 'verified'
  | 'failed';

export type UrlGuardErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_PROTOCOL'
  | 'CREDENTIALS_FORBIDDEN'
  | 'NON_STANDARD_PORT'
  | 'LOCALHOST_BLOCKED'
  | 'PRIVATE_IP_BLOCKED'
  | 'DNS_RESOLUTION_FAILED'
  | 'DNS_PRIVATE_IP_BLOCKED'
  | 'REDIRECT_BLOCKED';

export interface UrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  hostname?: string;
  origin?: string;
  resolvedAddresses?: string[];
  errorCode?: UrlGuardErrorCode;
  errorMessage?: string;
}

export interface VerificationChallenge {
  challengeId: string;
  sessionId: string;
  targetUrl: string;
  origin: string;
  hostname: string;
  method: VerificationMethod;
  token: string;
  createdAt: string;
  expiresAt: string;
  instructions: {
    dnsRecordName: string;
    dnsRecordType: 'TXT';
    dnsRecordValue: string;
    metaTagName: string;
    metaTagContent: string;
    metaTagHtml: string;
    wellKnownPath: string;
    wellKnownUrl: string;
    fileContent: string;
  };
  attemptsUsed: number;
  maxAttempts: number;
  demoMode?: boolean;
}

export interface VerificationAttemptResult {
  verified: boolean;
  status: VerificationStatus;
  method: VerificationMethod;
  challengeId: string;
  hostname: string;
  origin: string;
  latencyMs: number;
  checkedAt: string;
  verificationToken?: string;
  errorCode?:
    | 'CHALLENGE_NOT_FOUND'
    | 'CHALLENGE_EXPIRED'
    | 'RATE_LIMITED'
    | 'BACKOFF_ACTIVE'
    | 'RECORD_NOT_FOUND'
    | 'TOKEN_MISMATCH'
    | 'NETWORK_ERROR'
    | 'URL_BLOCKED';
  errorMessage?: string;
  retryAfterMs?: number;
  attemptsRemaining?: number;
  evidence?: string;
}

export type PageCategory =
  | 'landing'
  | 'features'
  | 'product'
  | 'pricing'
  | 'docs'
  | 'integrations'
  | 'changelog'
  | 'about'
  | 'other';

export interface DiscoveredPage {
  id: string;
  url: string;
  path: string;
  title: string;
  description: string;
  h1: string;
  headings: string[];
  keyHighlights: string[];
  category: PageCategory;
  priorityScore: number;
  wordCount: number;
  hasInteractiveUi: boolean;
  safetyChecked: boolean;
  excludedReason?: string;
  ogImageUrl?: string;
  themeAccent?: string;
  screenshot?: ScreenshotArtifact;
}

export interface ScreenshotArtifact {
  id: string;
  pageUrl: string;
  width: number;
  height: number;
  format: 'svg' | 'png' | 'webp';
  dataUrl: string;
  capturedAt: string;
  adapterName: string;
  latencyMs: number;
}

export type BragTonePreset =
  | 'default'
  | 'polished'
  | 'yc-parody'
  | 'chaotic'
  | 'deadpan'
  | 'cinematic'
  | 'app-store';

export type VideoFormat = 'landscape' | 'vertical' | 'square';

export type AspectRatioOption = '16:9' | '9:16';

export type CaptionBgMode =
  | 'dark-translucent'
  | 'solid-black'
  | 'soft-pill'
  | 'transparent'
  | 'custom';

export interface CaptionStyleConfig {
  textColor: string;
  backgroundColor: string;
  backgroundMode: CaptionBgMode;
  backgroundOpacity: number;
}

export interface SiteVisualIdentity {
  brandName: string;
  tagline: string;
  strongestClaim: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  surfaceColor: string;
  displayFont: string;
  bodyFont: string;
  flowBeats: string[];
}

export interface CrawlSummary {
  sessionId: string;
  origin: string;
  totalDiscovered: number;
  totalEligible: number;
  excludedCount: number;
  excludedPaths: Array<{ path: string; reason: string }>;
  crawlLatencyMs: number;
  screenshotLatencyMs: number;
  adapterUsed: string;
  demoMode: boolean;
  identity?: SiteVisualIdentity;
  pages: DiscoveredPage[];
}

export type CameraMotionType = 'smooth-scroll' | 'feature-zoom' | 'click-ripple' | 'hero-pan';

export interface VideoPlanSegment {
  order: number;
  pageId: string;
  url: string;
  path: string;
  title: string;
  category: PageCategory;
  sceneRole?: 'hook' | 'live-ui' | 'outro';
  startSec: number;
  endSec: number;
  durationSec: number;
  estimatedWords: number;
  suggestedMotion: CameraMotionType;
  focusElementHint: string;
  sourceHighlights: string[];
  screenshotDataUrl?: string;
}

export interface VideoPlan {
  planId: string;
  origin: string;
  createdAt: string;
  targetDurationSec: number;
  totalDurationSec: number;
  targetWordCount: number;
  estimatedWpm: 140;
  minRecommendedPages: 3;
  maxPagesAllowed: 7;
  recommendedRange: [5, 7];
  selectedCount: number;
  pacingStatus: 'too-short' | 'optimal' | 'tight';
  pacingNote: string;
  tone?: BragTonePreset;
  creativeDirection?: string;
  format?: VideoFormat;
  aspectRatio?: AspectRatioOption;
  outputDimensions?: { width: number; height: number };
  captionStyle?: CaptionStyleConfig;
  musicEnabled?: boolean;
  sfxEnabled?: boolean;
  captionsEnabled?: boolean;
  musicTrackName?: string;
  beatLockedTimestamps?: number[];
  siteIdentity?: SiteVisualIdentity;
  segments: VideoPlanSegment[];
  futurePipelineReady: {
    step3ScriptContract: 'ready';
    step4RecordingContract: 'ready';
    step5ExportContract: 'ready';
  };
}

// ============================================================================
// Future Pipeline Placeholder Contracts (Steps 3–5, Post-MVP)
// ============================================================================

export interface Step3ScriptSegment {
  segmentOrder: number;
  pageId: string;
  sceneRole?: 'hook' | 'live-ui' | 'outro';
  startSec: number;
  endSec: number;
  narrationText: string;
  wordCount: number;
  groundedFacts: string[];
}

export interface Step3ScriptOutput {
  planId: string;
  totalWords: number;
  estimatedDurationSec: number;
  language: 'en';
  tone?: BragTonePreset;
  hookLine?: string;
  outroLine?: string;
  shareCopy?: string;
  segments: Step3ScriptSegment[];
}

export interface IScriptGenerator {
  readonly stage: 'step-3-script';
  generateScript(plan: VideoPlan): Promise<Step3ScriptOutput>;
}

export interface Step4RecordingConfig {
  resolution: { width: number; height: number };
  fps: 60;
  codec: 'h264';
  cursorStyle: 'screen-studio';
  allowlistOnlyActions: true;
  blockFormsAndPayments: true;
}

export interface RenderedSegmentTiming {
  segmentOrder: number;
  pageId: string;
  startSec: number;
  endSec: number;
}

export interface Step4RecordingOutput {
  planId: string;
  rawVideoArtifactPath: string;
  durationSec: number;
  renderLatencyMs?: number;
  clickTimestampsSec?: number[];
  hookDurationSec?: number;
  outroDurationSec?: number;
  segmentTimings?: RenderedSegmentTiming[];
  config: Step4RecordingConfig;
}

export interface IRecordingEngine {
  readonly stage: 'step-4-recording';
  recordPlan(plan: VideoPlan, script: Step3ScriptOutput): Promise<Step4RecordingOutput>;
}

export interface Step5ExportOutput {
  planId: string;
  mp4DownloadUrl: string;
  captionsVttUrl: string;
  posterUrl?: string;
  shareCopyUrl?: string;
  shareCopyText?: string;
  format?: VideoFormat;
  aspectRatio?: AspectRatioOption;
  captionStyle?: CaptionStyleConfig;
  durationSec: number;
  resolution: string;
  fps: 60;
  audioCodec: 'aac';
  videoCodec: 'h264';
  watermarked: boolean;
  fileSizeBytes?: number;
  audioMode?: 'brag-music-sfx' | 'elevenlabs' | 'ambient-synth';
  musicAttribution?: string;
  sfxCount?: number;
  exportLatencyMs?: number;
}

export interface IVoiceoverAndExporter {
  readonly stage: 'step-5-export';
  synthesizeAndExport(
    plan: VideoPlan,
    script: Step3ScriptOutput,
    recording: Step4RecordingOutput
  ): Promise<Step5ExportOutput>;
}
