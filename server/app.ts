import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type {
  DiscoveredPage,
  SiteVisualIdentity,
  Step3ScriptOutput,
  VideoPlan,
} from '../shared/types.ts';
import {
  RecordingEngineStub,
  ScriptGeneratorStub,
  VoiceoverAndExporterStub,
} from './modules/future-pipeline/index.ts';
import { OwnershipVerifier, type OriginAuthorizationMode } from './modules/ownership-verifier/index.ts';
import { PageCrawlerService } from './modules/page-crawler/index.ts';
import { buildVideoPlan, PlanBuilderError } from './modules/plan-builder/index.ts';
import { sanitizeForLog, SessionGuard } from './modules/safety/index.ts';
import { ScreenshotService } from './modules/screenshot-service/index.ts';
import { countWords, GroundedScriptGenerator } from './modules/script-generator/index.ts';
import {
  EXPORTS_ROOT_DIR,
  sanitizePlanId,
  ScreenStudioRecordingEngine,
  VideoVoiceoverAndExporter,
} from './modules/video-renderer/index.ts';
import { normalizeHttpsInput } from './modules/url-guard/index.ts';

export interface AppDependencies {
  verifier?: OwnershipVerifier;
  crawler?: PageCrawlerService;
  screenshotService?: ScreenshotService;
  staticDir?: string;
}

const createChallengeSchema = z.object({
  sessionId: z.string().min(6).max(64).optional(),
  url: z.string().min(1).max(2048),
  method: z.enum(['dns_txt', 'html_meta', 'file_upload']).default('dns_txt'),
});

const verifyChallengeSchema = z.object({
  challengeId: z.string().min(6).max(64),
  method: z.enum(['dns_txt', 'html_meta', 'file_upload']).optional(),
});

const discoverSchema = z.object({
  sessionId: z.string().min(6).max(64),
  origin: z.string().url().max(512),
  maxPages: z.number().int().min(1).max(20).optional(),
});

const captionStyleSchema = z.object({
  textColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  backgroundMode: z.enum(['dark-translucent', 'solid-black', 'soft-pill', 'transparent', 'custom']),
  backgroundOpacity: z.number().min(0).max(1),
});

const buildPlanSchema = z.object({
  sessionId: z.string().min(6).max(64),
  origin: z.string().url().max(512),
  selectedPageIds: z.array(z.string().min(1).max(64)).min(1).max(12),
  tone: z
    .enum(['default', 'polished', 'yc-parody', 'chaotic', 'deadpan', 'cinematic', 'app-store'])
    .optional(),
  creativeDirection: z.string().max(240).optional(),
  format: z.enum(['landscape', 'vertical', 'square']).optional(),
  aspectRatio: z.enum(['16:9', '9:16']).optional(),
  captionStyle: captionStyleSchema.optional(),
  targetDurationSec: z.number().int().min(15).max(30).optional(),
  musicEnabled: z.boolean().optional(),
  sfxEnabled: z.boolean().optional(),
  captionsEnabled: z.boolean().optional(),
});

const previewAuthSchema = z.object({
  sessionId: z.string().min(6).max(64),
  url: z.string().min(1).max(2048),
});

const step3ScriptSchema = z.object({
  sessionId: z.string().min(6).max(64),
  origin: z.string().url().max(512),
  plan: z.object({
    planId: z.string().min(4).max(64),
    origin: z.string().url(),
    targetDurationSec: z.number().int().min(10).max(30),
    totalDurationSec: z.number(),
    targetWordCount: z.number(),
    estimatedWpm: z.literal(140),
    segments: z.array(z.any()).min(1).max(7),
    tone: z
      .enum(['default', 'polished', 'yc-parody', 'chaotic', 'deadpan', 'cinematic', 'app-store'])
      .optional(),
    creativeDirection: z.string().max(240).optional(),
    format: z.enum(['landscape', 'vertical', 'square']).optional(),
    aspectRatio: z.enum(['16:9', '9:16']).optional(),
    outputDimensions: z.object({ width: z.number(), height: z.number() }).optional(),
    captionStyle: captionStyleSchema.optional(),
    musicEnabled: z.boolean().optional(),
    sfxEnabled: z.boolean().optional(),
    captionsEnabled: z.boolean().optional(),
    musicTrackName: z.string().optional(),
    beatLockedTimestamps: z.array(z.number()).optional(),
    siteIdentity: z.any().optional(),
  }),
});

const step4RenderSchema = z.object({
  sessionId: z.string().min(6).max(64),
  origin: z.string().url().max(512),
  plan: z.any(),
  script: z.object({
    planId: z.string().min(4).max(64),
    language: z.literal('en'),
    tone: z
      .enum(['default', 'polished', 'yc-parody', 'chaotic', 'deadpan', 'cinematic', 'app-store'])
      .optional(),
    hookLine: z.string().max(280).optional(),
    outroLine: z.string().max(280).optional(),
    shareCopy: z.string().max(600).optional(),
    segments: z
      .array(
        z.object({
          segmentOrder: z.number().int().min(1),
          pageId: z.string().min(1),
          startSec: z.number().min(0),
          endSec: z.number().positive(),
          narrationText: z.string().min(1).max(600),
          wordCount: z.number().int().min(0).optional(),
          groundedFacts: z.array(z.string()).optional(),
        })
      )
      .min(1)
      .max(7),
  }),
});

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  const sessionGuard = new SessionGuard();
  const verifier = deps.verifier ?? new OwnershipVerifier({ sessionGuard });
  const crawler = deps.crawler ?? new PageCrawlerService({ sessionGuard });
  const screenshotService = deps.screenshotService ?? new ScreenshotService();

  const scriptGenerator = new GroundedScriptGenerator();
  const scriptStub = new ScriptGeneratorStub();
  const recordingStub = new RecordingEngineStub();
  const exportStub = new VoiceoverAndExporterStub();

  // Per-session crawl cache keyed by `${sessionId}::${origin}`
  const discoveredPagesCache = new Map<string, DiscoveredPage[]>();
  const siteIdentityCache = new Map<string, SiteVisualIdentity>();
  const authorizationModeCache = new Map<string, OriginAuthorizationMode>();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // HTTP security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      service: 'url2video',
      version: '0.1.0',
      mvpSteps: ['step-1-verify', 'step-2-discover-plan'],
    });
  });

  app.post('/api/sessions', (_req, res) => {
    const sessionId = `sess_${crypto.randomBytes(12).toString('hex')}`;
    res.status(201).json({ ok: true, sessionId });
  });

  // Step 1A: Validate URL & issue verification challenge
  app.post('/api/step1/challenge', async (req, res, next) => {
    try {
      const parsed = createChallengeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid request payload',
        });
        return;
      }

      const sessionId = parsed.data.sessionId ?? `sess_${crypto.randomBytes(12).toString('hex')}`;
      const result = await verifier.createChallenge({
        sessionId,
        url: normalizeHttpsInput(parsed.data.url),
        method: parsed.data.method,
      });

      if (!result.ok) {
        res.status(400).json({
          ok: false,
          sessionId,
          errorCode: result.errorCode,
          errorMessage: result.errorMessage,
        });
        return;
      }

      res.status(201).json({
        ok: true,
        sessionId,
        challenge: result.challenge,
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 1B: Download verification file helper
  app.get('/api/step1/challenge/:challengeId/file', (req, res) => {
    const challenge = verifier.getChallenge(req.params.challengeId);
    if (!challenge) {
      res.status(404).json({ ok: false, errorCode: 'CHALLENGE_NOT_FOUND', errorMessage: 'Challenge not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="url2video-verification.txt"');
    res.send(challenge.instructions.fileContent);
  });

  // Step 1C: Verify domain ownership (<5s target)
  app.post('/api/step1/verify', async (req, res, next) => {
    try {
      const parsed = verifyChallengeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: 'Provide a valid challengeId.',
        });
        return;
      }

      const outcome = await verifier.verifyChallenge(parsed.data.challengeId, parsed.data.method);
      const statusCode =
        outcome.verified
          ? 200
          : outcome.errorCode === 'RATE_LIMITED' || outcome.errorCode === 'BACKOFF_ACTIVE'
            ? 429
            : outcome.errorCode === 'CHALLENGE_NOT_FOUND'
              ? 404
              : outcome.errorCode === 'URL_BLOCKED'
                ? 400
                : 422;

      res.status(statusCode).json({
        ok: outcome.verified,
        result: outcome,
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 1D: Authorize read-only Public Preview Mode (strictly URL-guarded, watermarked)
  app.post('/api/step1/preview-authorize', async (req, res, next) => {
    try {
      const parsed = previewAuthSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid preview request',
        });
        return;
      }

      const outcome = await verifier.authorizePublicPreview({
        sessionId: parsed.data.sessionId,
        url: normalizeHttpsInput(parsed.data.url),
      });

      if (!outcome.ok) {
        res.status(400).json({
          ok: false,
          errorCode: outcome.errorCode,
          errorMessage: outcome.errorMessage,
        });
        return;
      }

      authorizationModeCache.set(`${parsed.data.sessionId}::${outcome.origin}`, outcome.mode);
      res.json({
        ok: true,
        result: outcome,
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 2A: Discover public pages & capture screenshot previews for an authorized origin
  app.post('/api/step2/discover', async (req, res, next) => {
    try {
      const parsed = discoverSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid discovery request',
        });
        return;
      }

      const { sessionId, maxPages } = parsed.data;
      const originUrl = new URL(parsed.data.origin);
      const normalizedOrigin = originUrl.origin;

      const authMode = verifier.getOriginAuthorization(sessionId, normalizedOrigin);
      if (!authMode) {
        res.status(403).json({
          ok: false,
          errorCode: 'ORIGIN_NOT_VERIFIED',
          errorMessage: 'Verify ownership of this HTTPS origin in Step 1 before crawling.',
        });
        return;
      }

      authorizationModeCache.set(`${sessionId}::${normalizedOrigin}`, authMode);
      const crawl = await crawler.discoverPages({
        sessionId,
        origin: normalizedOrigin,
        maxPages,
      });

      const { pagesWithScreenshots, totalLatencyMs, identity } = await screenshotService.captureBatch(
        crawl.pages
      );
      discoveredPagesCache.set(`${sessionId}::${normalizedOrigin}`, pagesWithScreenshots);
      if (identity) {
        siteIdentityCache.set(`${sessionId}::${normalizedOrigin}`, identity);
      }

      res.json({
        ok: true,
        authorizationMode: authMode,
        summary: {
          ...crawl,
          screenshotLatencyMs: totalLatencyMs,
          pages: pagesWithScreenshots,
          identity,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 2B: Build structured 30-second Video Plan Preview from selected 1–7 pages
  app.post('/api/step2/plan', async (req, res, next) => {
    try {
      const parsed = buildPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid plan request',
        });
        return;
      }

      const {
        sessionId,
        selectedPageIds,
        tone,
        creativeDirection,
        format,
        aspectRatio,
        captionStyle,
        targetDurationSec,
        musicEnabled,
        sfxEnabled,
        captionsEnabled,
      } = parsed.data;
      const normalizedOrigin = new URL(parsed.data.origin).origin;
      const cachedPages = discoveredPagesCache.get(`${sessionId}::${normalizedOrigin}`);

      if (!cachedPages) {
        res.status(404).json({
          ok: false,
          errorCode: 'CRAWL_NOT_FOUND',
          errorMessage: 'Discover pages for this verified origin first.',
        });
        return;
      }

      const plan: VideoPlan = buildVideoPlan({
        origin: normalizedOrigin,
        availablePages: cachedPages,
        selectedPageIds,
        tone,
        creativeDirection,
        format,
        aspectRatio,
        captionStyle,
        targetDurationSec,
        musicEnabled,
        sfxEnabled,
        captionsEnabled,
        siteIdentity: siteIdentityCache.get(`${sessionId}::${normalizedOrigin}`),
      });

      res.json({
        ok: true,
        plan,
      });
    } catch (err) {
      if (err instanceof PlanBuilderError) {
        res.status(400).json({
          ok: false,
          errorCode: err.code,
          errorMessage: err.message,
        });
        return;
      }
      next(err);
    }
  });

  // Step 3: Generate grounded ~70-word script mapped to VideoPlan
  app.post('/api/step3/script', async (req, res, next) => {
    try {
      const parsed = step3ScriptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid script request',
        });
        return;
      }

      const normalizedOrigin = new URL(parsed.data.origin).origin;
      const authMode = verifier.getOriginAuthorization(parsed.data.sessionId, normalizedOrigin);
      if (!authMode) {
        res.status(403).json({
          ok: false,
          errorCode: 'ORIGIN_NOT_VERIFIED',
          errorMessage: 'Complete Step 1 before generating a script.',
        });
        return;
      }

      const script = await scriptGenerator.generateScript(parsed.data.plan as VideoPlan);
      res.json({ ok: true, script });
    } catch (err) {
      next(err);
    }
  });

  // Step 4 & 5: Render 1920x1080 60fps Screen Studio MP4 + synced captions + AAC audio
  app.post('/api/step4-5/render', async (req, res, next) => {
    try {
      const parsed = step4RenderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REQUEST',
          errorMessage: parsed.error.issues[0]?.message ?? 'Invalid render request',
        });
        return;
      }

      const { sessionId } = parsed.data;
      const normalizedOrigin = new URL(parsed.data.origin).origin;
      const authMode = verifier.getOriginAuthorization(sessionId, normalizedOrigin);
      if (!authMode) {
        res.status(403).json({
          ok: false,
          errorCode: 'ORIGIN_NOT_VERIFIED',
          errorMessage: 'Complete Step 1 before rendering video.',
        });
        return;
      }

      const plan = parsed.data.plan as VideoPlan;
      const cachedPages = discoveredPagesCache.get(`${sessionId}::${normalizedOrigin}`) ?? [];
      const pagesById = new Map(cachedPages.map((p) => [p.id, p]));

      const normalizedSegments = parsed.data.script.segments.map((s) => ({
        segmentOrder: s.segmentOrder,
        pageId: s.pageId,
        startSec: s.startSec,
        endSec: s.endSec,
        narrationText: s.narrationText.trim(),
        wordCount: countWords(s.narrationText),
        groundedFacts: s.groundedFacts ?? [],
      }));

      const totalWords = normalizedSegments.reduce((sum, s) => sum + s.wordCount, 0);
      const script: Step3ScriptOutput = {
        planId: plan.planId,
        tone: parsed.data.script.tone ?? plan.tone,
        totalWords,
        estimatedDurationSec: Math.round((totalWords / 140) * 60 * 10) / 10,
        language: 'en',
        hookLine: parsed.data.script.hookLine?.trim(),
        outroLine: parsed.data.script.outroLine?.trim(),
        shareCopy: parsed.data.script.shareCopy?.trim(),
        segments: normalizedSegments,
      };

      const watermarked = true;
      const recorder = new ScreenStudioRecordingEngine({ pagesById, watermarked });
      const exporter = new VideoVoiceoverAndExporter({ pagesById, watermarked });

      const recording = await recorder.recordPlan(plan, script);
      const exportResult = await exporter.synthesizeAndExport(plan, script, recording);

      res.json({
        ok: true,
        recording,
        exportResult,
      });
    } catch (err) {
      next(err);
    }
  });

  // Serve rendered MP4 & WebVTT captions securely
  app.get('/api/exports/:planId/demo.mp4', (req, res) => {
    try {
      const safeId = sanitizePlanId(req.params.planId);
      const filePath = path.join(EXPORTS_ROOT_DIR, safeId, 'demo.mp4');
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ ok: false, errorCode: 'EXPORT_NOT_FOUND', errorMessage: 'Rendered MP4 not found.' });
        return;
      }
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `inline; filename="url2video-${safeId}.mp4"`);
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ ok: false, errorCode: 'INVALID_PLAN_ID', errorMessage: 'Invalid plan ID' });
    }
  });

  app.get('/api/exports/:planId/captions.vtt', (req, res) => {
    try {
      const safeId = sanitizePlanId(req.params.planId);
      const filePath = path.join(EXPORTS_ROOT_DIR, safeId, 'captions.vtt');
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ ok: false, errorCode: 'CAPTIONS_NOT_FOUND', errorMessage: 'Captions file not found.' });
        return;
      }
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ ok: false, errorCode: 'INVALID_PLAN_ID', errorMessage: 'Invalid plan ID' });
    }
  });

  app.get('/api/exports/:planId/poster.jpg', (req, res) => {
    try {
      const safeId = sanitizePlanId(req.params.planId);
      const filePath = path.join(EXPORTS_ROOT_DIR, safeId, 'poster.jpg');
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ ok: false, errorCode: 'POSTER_NOT_FOUND', errorMessage: 'Poster thumbnail not found.' });
        return;
      }
      res.setHeader('Content-Type', 'image/jpeg');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ ok: false, errorCode: 'INVALID_PLAN_ID', errorMessage: 'Invalid plan ID' });
    }
  });

  app.get('/api/exports/:planId/share-copy.txt', (req, res) => {
    try {
      const safeId = sanitizePlanId(req.params.planId);
      const filePath = path.join(EXPORTS_ROOT_DIR, safeId, 'share-copy.txt');
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ ok: false, errorCode: 'SHARE_COPY_NOT_FOUND', errorMessage: 'Share copy not found.' });
        return;
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="share-copy-${safeId}.txt"`);
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ ok: false, errorCode: 'INVALID_PLAN_ID', errorMessage: 'Invalid plan ID' });
    }
  });

  // Optional contract preview for future Steps 3–5
  app.post('/api/pipeline/preview-contracts', async (req, res, next) => {
    try {
      const plan = req.body?.plan as VideoPlan | undefined;
      if (!plan || !Array.isArray(plan.segments) || plan.segments.length === 0) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_PLAN',
          errorMessage: 'Valid VideoPlan required to preview Steps 3–5 contracts.',
        });
        return;
      }
      const step3 = await scriptStub.generateScript(plan);
      const step4 = await recordingStub.recordPlan(plan);
      const step5 = await exportStub.synthesizeAndExport(plan);

      res.json({
        ok: true,
        stub: true,
        note: 'Post-MVP Steps 3–5 contracts ready for implementation.',
        contracts: { step3, step4, step5 },
      });
    } catch (err) {
      next(err);
    }
  });

  // Static client bundle in production (if dist/client exists)
  const staticDir = deps.staticDir ?? path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexPath = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Client build not found');
      }
    });
  }

  // Global JSON error handler — never leaks stack traces or tokens
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const safeErr = sanitizeForLog(err instanceof Error ? err.message : 'Unexpected server error');
    res.status(500).json({
      ok: false,
      errorCode: 'INTERNAL_ERROR',
      errorMessage: typeof safeErr === 'string' ? safeErr : 'Unexpected server error',
    });
  });

  return app;
}
