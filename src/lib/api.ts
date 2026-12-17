import type {
  AspectRatioOption,
  BragTonePreset,
  CaptionStyleConfig,
  CrawlSummary,
  Step3ScriptOutput,
  Step4RecordingOutput,
  Step5ExportOutput,
  VerificationAttemptResult,
  VerificationChallenge,
  VerificationMethod,
  VideoFormat,
  VideoPlan,
} from '@shared/types';

export interface ApiErrorShape {
  ok: false;
  errorCode: string;
  errorMessage: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export function resolveApiUrl(apiPath: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(apiPath)) {
    return apiPath;
  }
  return `${API_BASE_URL}${apiPath.startsWith('/') ? '' : '/'}${apiPath}`;
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (res.status === 404 || res.status === 405 || text.trim().startsWith('<')) {
      return {
        ok: false,
        errorCode: 'BACKEND_UNAVAILABLE',
        errorMessage:
          'Backend rendering API is not hosted on this static deployment. Set VITE_API_BASE_URL or run "npm start" locally for Chromium capture & FFmpeg export.',
      } as T;
    }
    throw new Error(`Unexpected server response (HTTP ${res.status})`);
  }
}

export async function createSession(): Promise<string> {
  const res = await fetch(resolveApiUrl('/api/sessions'), { method: 'POST' });
  const data = await parseJsonSafe<{ ok: boolean; sessionId?: string; errorMessage?: string }>(res);
  if (!res.ok || !data.sessionId) {
    throw new Error(data.errorMessage ?? 'Failed to initialize session');
  }
  return data.sessionId;
}

export async function requestVerificationChallenge(params: {
  sessionId: string;
  url: string;
  method: VerificationMethod;
}): Promise<
  | { ok: true; sessionId: string; challenge: VerificationChallenge }
  | { ok: false; errorCode: string; errorMessage: string }
> {
  const res = await fetch(resolveApiUrl('/api/step1/challenge'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res);
}

export async function runVerificationCheck(params: {
  challengeId: string;
  method?: VerificationMethod;
}): Promise<{ ok: boolean; result: VerificationAttemptResult }> {
  const res = await fetch(resolveApiUrl('/api/step1/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res);
}

export async function authorizePublicPreview(params: {
  sessionId: string;
  url: string;
}): Promise<
  | { ok: true; result: { origin: string; hostname: string; mode: 'public_preview'; latencyMs: number } }
  | ApiErrorShape
> {
  const res = await fetch(resolveApiUrl('/api/step1/preview-authorize'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res);
}

export async function discoverSitePages(params: {
  sessionId: string;
  origin: string;
  maxPages?: number;
}): Promise<{ ok: true; summary: CrawlSummary } | ApiErrorShape> {
  const res = await fetch(resolveApiUrl('/api/step2/discover'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res);
}

export async function buildVideoPlanRequest(params: {
  sessionId: string;
  origin: string;
  selectedPageIds: string[];
  tone?: BragTonePreset;
  creativeDirection?: string;
  format?: VideoFormat;
  aspectRatio?: AspectRatioOption;
  captionStyle?: CaptionStyleConfig;
  targetDurationSec?: number;
  musicEnabled?: boolean;
  sfxEnabled?: boolean;
  captionsEnabled?: boolean;
}): Promise<{ ok: true; plan: VideoPlan } | ApiErrorShape> {
  const res = await fetch(resolveApiUrl('/api/step2/plan'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonSafe(res);
}

function stripPlanScreenshots(plan: VideoPlan): VideoPlan {
  return {
    ...plan,
    segments: plan.segments.map(({ screenshotDataUrl: _omit, ...rest }) => rest),
  };
}

export async function generateStep3Script(params: {
  sessionId: string;
  origin: string;
  plan: VideoPlan;
}): Promise<{ ok: true; script: Step3ScriptOutput } | ApiErrorShape> {
  const res = await fetch(resolveApiUrl('/api/step3/script'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, plan: stripPlanScreenshots(params.plan) }),
  });
  return parseJsonSafe(res);
}

export async function renderStep45Video(params: {
  sessionId: string;
  origin: string;
  plan: VideoPlan;
  script: Step3ScriptOutput;
}): Promise<
  | { ok: true; recording: Step4RecordingOutput; exportResult: Step5ExportOutput }
  | ApiErrorShape
> {
  const res = await fetch(resolveApiUrl('/api/step4-5/render'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, plan: stripPlanScreenshots(params.plan) }),
  });
  return parseJsonSafe(res);
}

export async function previewFutureContracts(plan: VideoPlan): Promise<{
  ok: true;
  stub: true;
  note: string;
  contracts: {
    step3: Step3ScriptOutput;
    step4: Step4RecordingOutput;
    step5: Step5ExportOutput;
  };
}> {
  const res = await fetch(resolveApiUrl('/api/pipeline/preview-contracts'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan }),
  });
  return parseJsonSafe(res);
}
