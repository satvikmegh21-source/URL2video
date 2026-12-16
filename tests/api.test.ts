import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { DEMO_SANDBOX_URL } from '../server/modules/ownership-verifier/index.ts';

describe('API integration (Steps 1–2)', () => {
  const app = createApp();

  it('GET /api/health returns healthy status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.service).toBe('url2video');
  });

  it('blocks private IP and localhost URLs at POST /api/step1/challenge', async () => {
    for (const badUrl of ['https://localhost', 'https://10.0.0.5', 'https://192.168.1.1', 'http://example.com']) {
      const res = await request(app)
        .post('/api/step1/challenge')
        .send({ url: badUrl, method: 'dns_txt' });
      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
    }
  });

  it('rejects crawling unverified origins at POST /api/step2/discover', async () => {
    const res = await request(app)
      .post('/api/step2/discover')
      .send({ sessionId: 'sess_unverified_123', origin: 'https://example.com' });
    expect(res.status).toBe(403);
    expect(res.body.errorCode).toBe('ORIGIN_NOT_VERIFIED');
  });

  it('completes full Step 1 -> Step 2 -> Plan flow using Demo Sandbox', async () => {
    const sessRes = await request(app).post('/api/sessions');
    expect(sessRes.status).toBe(201);
    const { sessionId } = sessRes.body;

    const chRes = await request(app)
      .post('/api/step1/challenge')
      .send({ sessionId, url: DEMO_SANDBOX_URL, method: 'html_meta' });
    expect(chRes.status).toBe(201);
    const { challengeId } = chRes.body.challenge;

    const fileRes = await request(app).get(`/api/step1/challenge/${challengeId}/file`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.text).toContain('url2video-verify-');

    const verRes = await request(app)
      .post('/api/step1/verify')
      .send({ challengeId });
    expect(verRes.status).toBe(200);
    expect(verRes.body.ok).toBe(true);
    expect(verRes.body.result.verified).toBe(true);

    const discRes = await request(app)
      .post('/api/step2/discover')
      .send({ sessionId, origin: 'https://demo.url2video.dev' });
    expect(discRes.status).toBe(200);
    expect(discRes.body.summary.pages.length).toBeGreaterThanOrEqual(6);
    expect(discRes.body.summary.pages[0].screenshot.dataUrl).toContain('data:image/svg+xml');

    const selectedPageIds = discRes.body.summary.pages.slice(0, 5).map((p: { id: string }) => p.id);
    const planRes = await request(app)
      .post('/api/step2/plan')
      .send({ sessionId, origin: 'https://demo.url2video.dev', selectedPageIds });
    expect(planRes.status).toBe(200);
    expect(planRes.body.plan.totalDurationSec).toBe(30);
    expect(planRes.body.plan.selectedCount).toBe(5);
    expect(planRes.body.plan.pacingStatus).toBe('optimal');

    const scriptRes = await request(app)
      .post('/api/step3/script')
      .send({ sessionId, origin: 'https://demo.url2video.dev', plan: planRes.body.plan });
    expect(scriptRes.status).toBe(200);
    expect(scriptRes.body.script.segments).toHaveLength(5);
  });

  it('blocks private IPs on preview-authorize and allows public preview for demo host', async () => {
    const sessRes = await request(app).post('/api/sessions');
    const { sessionId } = sessRes.body;

    const blocked = await request(app)
      .post('/api/step1/preview-authorize')
      .send({ sessionId, url: 'https://192.168.0.10' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.errorCode).toBe('PRIVATE_IP_BLOCKED');

    const okPreview = await request(app)
      .post('/api/step1/preview-authorize')
      .send({ sessionId, url: DEMO_SANDBOX_URL });
    expect(okPreview.status).toBe(200);
    expect(okPreview.body.result.mode).toBe('public_preview');
  });

  it('persists 9:16 format and custom captionStyle across /api/step2/plan and /api/step3/script', async () => {
    const sessRes = await request(app).post('/api/sessions');
    const { sessionId } = sessRes.body;

    await request(app)
      .post('/api/step1/preview-authorize')
      .send({ sessionId, url: DEMO_SANDBOX_URL });

    const discRes = await request(app)
      .post('/api/step2/discover')
      .send({ sessionId, origin: 'https://demo.url2video.dev' });
    const selectedPageIds = discRes.body.summary.pages.slice(0, 3).map((p: { id: string }) => p.id);

    const captionStyle = {
      textColor: '#FACC15',
      backgroundColor: '#0F172A',
      backgroundMode: 'custom',
      backgroundOpacity: 0.88,
    };

    const planRes = await request(app)
      .post('/api/step2/plan')
      .send({
        sessionId,
        origin: 'https://demo.url2video.dev',
        selectedPageIds,
        aspectRatio: '9:16',
        captionStyle,
        targetDurationSec: 20,
      });

    expect(planRes.status).toBe(200);
    expect(planRes.body.plan.aspectRatio).toBe('9:16');
    expect(planRes.body.plan.format).toBe('vertical');
    expect(planRes.body.plan.outputDimensions).toEqual({ width: 720, height: 1280 });
    expect(planRes.body.plan.captionStyle).toEqual(captionStyle);

    const scriptRes = await request(app)
      .post('/api/step3/script')
      .send({
        sessionId,
        origin: 'https://demo.url2video.dev',
        plan: planRes.body.plan,
      });
    expect(scriptRes.status).toBe(200);
    expect(scriptRes.body.script.segments).toHaveLength(3);
  });
});
