import { describe, expect, it } from 'vitest';
import {
  DEMO_SANDBOX_URL,
  OwnershipVerifier,
  type DnsTxtResolver,
} from '../server/modules/ownership-verifier/index.ts';
import type { SafeHttpFetcher } from '../server/modules/http-client/index.ts';
import type { DnsLookupAdapter } from '../server/modules/url-guard/index.ts';
import { SessionGuard } from '../server/modules/safety/index.ts';

const publicDnsLookup: DnsLookupAdapter = {
  async lookupAll() {
    return ['93.184.216.34'];
  },
};

describe('ownership-verifier', () => {
  it('verifies ownership via DNS TXT record', async () => {
    let issuedToken = '';
    const dnsTxtResolver: DnsTxtResolver = {
      async resolveTxt(hostname) {
        if (hostname === '_url2video.shipfast.dev') {
          return [[issuedToken]];
        }
        return [];
      },
    };

    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      dnsTxtResolver,
    });

    const created = await verifier.createChallenge({
      sessionId: 'sess_1',
      url: 'https://shipfast.dev',
      method: 'dns_txt',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    issuedToken = created.challenge.token;
    const result = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(result.verified).toBe(true);
    expect(result.status).toBe('verified');
    expect(result.latencyMs).toBeLessThan(5000);
    expect(verifier.isOriginVerified('sess_1', 'https://shipfast.dev')).toBe(true);
  });

  it('verifies ownership via HTML meta tag', async () => {
    let issuedToken = '';
    const httpFetcher: SafeHttpFetcher = {
      async getText(url) {
        return {
          status: 200,
          finalUrl: url,
          headers: { 'content-type': 'text/html' },
          body: `<html><head><meta name="url2video-verification" content="${issuedToken}" /></head><body>Hi</body></html>`,
        };
      },
    };

    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      httpFetcher,
    });

    const created = await verifier.createChallenge({
      sessionId: 'sess_2',
      url: 'https://builder.io',
      method: 'html_meta',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    issuedToken = created.challenge.token;
    const result = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(result.verified).toBe(true);
    expect(result.evidence).toContain('Meta tag matched');
  });

  it('verifies ownership via .well-known file upload', async () => {
    let issuedToken = '';
    const httpFetcher: SafeHttpFetcher = {
      async getText(url) {
        expect(url).toBe('https://makerapp.dev/.well-known/url2video-verification.txt');
        return {
          status: 200,
          finalUrl: url,
          headers: { 'content-type': 'text/plain' },
          body: `${issuedToken}\n`,
        };
      },
    };

    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      httpFetcher,
    });

    const created = await verifier.createChallenge({
      sessionId: 'sess_3',
      url: 'https://makerapp.dev',
      method: 'file_upload',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    issuedToken = created.challenge.token;
    const result = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(result.verified).toBe(true);
    expect(result.evidence).toContain('Verification file matched');
  });

  it('enforces exponential backoff and per-challenge max attempts', async () => {
    let now = 1_000_000;
    const dnsTxtResolver: DnsTxtResolver = {
      async resolveTxt() {
        return [];
      },
    };

    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      dnsTxtResolver,
      clock: () => now,
      sessionGuard: new SessionGuard({
        maxVerifyAttemptsPerChallenge: 2,
        baseBackoffMs: 2000,
      }),
    });

    const created = await verifier.createChallenge({
      sessionId: 'sess_4',
      url: 'https://retrytest.dev',
      method: 'dns_txt',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const first = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(first.verified).toBe(false);
    expect(first.errorCode).toBe('RECORD_NOT_FOUND');

    // Immediate retry should hit exponential backoff
    now += 500;
    const tooSoon = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(tooSoon.verified).toBe(false);
    expect(tooSoon.errorCode).toBe('BACKOFF_ACTIVE');

    // After backoff passes, 2nd attempt allowed
    now += 2500;
    const second = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(second.verified).toBe(false);
    expect(second.errorCode).toBe('RECORD_NOT_FOUND');

    // 3rd attempt hits max cap
    now += 10000;
    const capped = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(capped.verified).toBe(false);
    expect(capped.errorCode).toBe('RATE_LIMITED');
  });

  it('supports explicit Demo Sandbox URL cleanly', async () => {
    const verifier = new OwnershipVerifier();
    const created = await verifier.createChallenge({
      sessionId: 'sess_demo',
      url: DEMO_SANDBOX_URL,
      method: 'dns_txt',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.challenge.demoMode).toBe(true);

    const res = await verifier.verifyChallenge(created.challenge.challengeId);
    expect(res.verified).toBe(true);
  });

  it('allows immediate verification when switching methods without false backoff', async () => {
    let now = 2_000_000;
    const dnsTxtResolver: DnsTxtResolver = {
      async resolveTxt() {
        return [];
      },
    };
    const httpFetcher: SafeHttpFetcher = {
      async getText(url) {
        return {
          status: 200,
          finalUrl: url,
          headers: { 'content-type': 'text/html' },
          body: '<html><head></head><body>No token</body></html>',
        };
      },
    };
    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      dnsTxtResolver,
      httpFetcher,
      clock: () => now,
    });
    const created = await verifier.createChallenge({
      sessionId: 'sess_switch',
      url: 'https://switchtest.dev',
      method: 'dns_txt',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const first = await verifier.verifyChallenge(created.challenge.challengeId, 'dns_txt');
    expect(first.errorCode).toBe('RECORD_NOT_FOUND');

    now += 50; // Immediately switch to html_meta within 50ms
    const second = await verifier.verifyChallenge(created.challenge.challengeId, 'html_meta');
    expect(second.errorCode).toBe('RECORD_NOT_FOUND');
  });

  it('reports RECORD_NOT_FOUND instead of TOKEN_MISMATCH when SPA returns HTML fallback for .well-known file', async () => {
    const httpFetcher: SafeHttpFetcher = {
      async getText(url) {
        return {
          status: 200,
          finalUrl: url,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<!doctype html><html><body><div id="root"></div></body></html>',
        };
      },
    };
    const verifier = new OwnershipVerifier({
      dnsLookupAdapter: publicDnsLookup,
      httpFetcher,
    });
    const created = await verifier.createChallenge({
      sessionId: 'sess_spa_wk',
      url: 'https://spa-site.dev',
      method: 'file_upload',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const res = await verifier.verifyChallenge(created.challenge.challengeId, 'file_upload');
    expect(res.verified).toBe(false);
    expect(res.errorCode).toBe('RECORD_NOT_FOUND');
  });
});
