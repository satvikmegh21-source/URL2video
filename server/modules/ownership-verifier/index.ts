import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import * as cheerio from 'cheerio';
import type {
  VerificationAttemptResult,
  VerificationChallenge,
  VerificationMethod,
} from '../../../shared/types.ts';
import { createSafeHttpFetcher, SafeFetchError, type SafeHttpFetcher } from '../http-client/index.ts';
import { SessionGuard, sanitizeForLog } from '../safety/index.ts';
import { validatePublicHttpsUrl, type DnsLookupAdapter } from '../url-guard/index.ts';

export const DEMO_SANDBOX_HOST = 'demo.url2video.dev';
export const DEMO_SANDBOX_URL = `https://${DEMO_SANDBOX_HOST}/`;

export interface DnsTxtResolver {
  resolveTxt(hostname: string): Promise<string[][]>;
}

export const nodeDnsTxtResolver: DnsTxtResolver = {
  async resolveTxt(hostname: string): Promise<string[][]> {
    return dns.resolveTxt(hostname);
  },
};

export interface OwnershipVerifierDeps {
  dnsLookupAdapter?: DnsLookupAdapter;
  dnsTxtResolver?: DnsTxtResolver;
  httpFetcher?: SafeHttpFetcher;
  sessionGuard?: SessionGuard;
  challengeTtlMs?: number;
  verificationTimeoutMs?: number;
  clock?: () => number;
}

interface StoredChallenge {
  challenge: VerificationChallenge;
  verified: boolean;
  verificationToken?: string;
}

export type OriginAuthorizationMode = 'verified' | 'public_preview';

export class OwnershipVerifier {
  private readonly challenges = new Map<string, StoredChallenge>();
  private readonly verifiedOriginsBySession = new Map<string, Set<string>>();
  private readonly previewOriginsBySession = new Map<string, Set<string>>();
  private readonly dnsLookupAdapter?: DnsLookupAdapter;
  private readonly dnsTxtResolver: DnsTxtResolver;
  private readonly httpFetcher: SafeHttpFetcher;
  private readonly sessionGuard: SessionGuard;
  private readonly challengeTtlMs: number;
  private readonly verificationTimeoutMs: number;
  private readonly clock: () => number;

  constructor(deps: OwnershipVerifierDeps = {}) {
    this.dnsLookupAdapter = deps.dnsLookupAdapter;
    this.dnsTxtResolver = deps.dnsTxtResolver ?? nodeDnsTxtResolver;
    this.httpFetcher = deps.httpFetcher ?? createSafeHttpFetcher({ dnsAdapter: deps.dnsLookupAdapter });
    this.sessionGuard = deps.sessionGuard ?? new SessionGuard();
    this.challengeTtlMs = deps.challengeTtlMs ?? 30 * 60 * 1000;
    this.verificationTimeoutMs = deps.verificationTimeoutMs ?? 4200; // Strictly < 5000ms target
    this.clock = deps.clock ?? (() => Date.now());
  }

  async createChallenge(params: {
    sessionId: string;
    url: string;
    method: VerificationMethod;
  }): Promise<{ ok: true; challenge: VerificationChallenge } | { ok: false; errorCode: string; errorMessage: string }> {
    const budget = this.sessionGuard.checkAndRecordChallengeCreation(params.sessionId);
    if (!budget.allowed) {
      return {
        ok: false,
        errorCode: 'RATE_LIMITED',
        errorMessage: 'Session challenge cap reached. Start a new session or try later.',
      };
    }

    const isDemo = isDemoUrl(params.url);
    const validation = await validatePublicHttpsUrl(params.url, {
      dnsAdapter: this.dnsLookupAdapter,
      skipDnsForDemoHost: isDemo ? DEMO_SANDBOX_HOST : undefined,
    });

    if (!validation.ok || !validation.hostname || !validation.origin || !validation.normalizedUrl) {
      return {
        ok: false,
        errorCode: validation.errorCode ?? 'INVALID_URL',
        errorMessage: validation.errorMessage ?? 'URL rejected by security guard.',
      };
    }

    const nowMs = this.clock();
    const challengeId = `chg_${crypto.randomBytes(10).toString('hex')}`;
    const token = `url2video-verify-${crypto.randomBytes(12).toString('hex')}`;
    const dnsRecordName = `_url2video.${validation.hostname}`;
    const wellKnownPath = '/.well-known/url2video-verification.txt';

    const challenge: VerificationChallenge = {
      challengeId,
      sessionId: params.sessionId,
      targetUrl: validation.normalizedUrl,
      origin: validation.origin,
      hostname: validation.hostname,
      method: params.method,
      token,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + this.challengeTtlMs).toISOString(),
      instructions: {
        dnsRecordName,
        dnsRecordType: 'TXT',
        dnsRecordValue: token,
        metaTagName: 'url2video-verification',
        metaTagContent: token,
        metaTagHtml: `<meta name="url2video-verification" content="${token}" />`,
        wellKnownPath,
        wellKnownUrl: `${validation.origin}${wellKnownPath}`,
        fileContent: `${token}\n`,
      },
      attemptsUsed: 0,
      maxAttempts: 6,
      demoMode: isDemo,
    };

    this.challenges.set(challengeId, {
      challenge,
      verified: false,
    });

    return { ok: true, challenge };
  }

  getChallenge(challengeId: string): VerificationChallenge | undefined {
    return this.challenges.get(challengeId)?.challenge;
  }

  isOriginVerified(sessionId: string, origin: string): boolean {
    return this.verifiedOriginsBySession.get(sessionId)?.has(origin) ?? false;
  }

  getOriginAuthorization(sessionId: string, origin: string): OriginAuthorizationMode | null {
    if (this.verifiedOriginsBySession.get(sessionId)?.has(origin)) {
      return 'verified';
    }
    if (this.previewOriginsBySession.get(sessionId)?.has(origin)) {
      return 'public_preview';
    }
    return null;
  }

  async authorizePublicPreview(params: {
    sessionId: string;
    url: string;
  }): Promise<
    | { ok: true; origin: string; hostname: string; mode: 'public_preview'; latencyMs: number }
    | { ok: false; errorCode: string; errorMessage: string }
  > {
    const startMs = this.clock();
    const isDemo = isDemoUrl(params.url);
    const validation = await validatePublicHttpsUrl(params.url, {
      dnsAdapter: this.dnsLookupAdapter,
      skipDnsForDemoHost: isDemo ? DEMO_SANDBOX_HOST : undefined,
    });

    if (!validation.ok || !validation.origin || !validation.hostname) {
      return {
        ok: false,
        errorCode: validation.errorCode ?? 'INVALID_URL',
        errorMessage: validation.errorMessage ?? 'URL blocked by security guard.',
      };
    }

    const set = this.previewOriginsBySession.get(params.sessionId) ?? new Set<string>();
    set.add(validation.origin);
    this.previewOriginsBySession.set(params.sessionId, set);

    return {
      ok: true,
      origin: validation.origin,
      hostname: validation.hostname,
      mode: 'public_preview',
      latencyMs: Math.max(1, this.clock() - startMs),
    };
  }

  async verifyChallenge(
    challengeId: string,
    overrideMethod?: VerificationMethod
  ): Promise<VerificationAttemptResult> {
    const startMs = this.clock();
    const stored = this.challenges.get(challengeId);

    if (!stored) {
      return {
        verified: false,
        status: 'failed',
        method: overrideMethod ?? 'dns_txt',
        challengeId,
        hostname: '',
        origin: '',
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(this.clock()).toISOString(),
        errorCode: 'CHALLENGE_NOT_FOUND',
        errorMessage: 'Verification challenge not found or expired.',
      };
    }

    const challenge = stored.challenge;
    const method = overrideMethod ?? challenge.method;
    challenge.method = method;

    const nowMs = this.clock();
    if (nowMs > Date.parse(challenge.expiresAt)) {
      return {
        verified: false,
        status: 'failed',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(nowMs).toISOString(),
        errorCode: 'CHALLENGE_EXPIRED',
        errorMessage: 'This verification challenge expired. Generate a fresh token.',
      };
    }

    const attemptKey = `${challengeId}:${method}`;
    const attemptCheck = this.sessionGuard.checkVerificationAttempt(attemptKey, nowMs);
    if (!attemptCheck.allowed) {
      return {
        verified: false,
        status: 'failed',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(nowMs).toISOString(),
        errorCode: attemptCheck.reason,
        retryAfterMs: attemptCheck.retryAfterMs,
        attemptsRemaining: attemptCheck.attemptsRemaining,
        errorMessage:
          attemptCheck.reason === 'RATE_LIMITED'
            ? 'Maximum verification attempts reached for this method. Generate a fresh token or switch methods.'
            : `Please wait ${Math.ceil((attemptCheck.retryAfterMs ?? 600) / 1000)}s before retrying ${method}.`,
      };
    }

    // Explicit Demo Sandbox path — transparently flagged as demoMode: true
    if (challenge.demoMode && challenge.hostname === DEMO_SANDBOX_HOST) {
      this.sessionGuard.recordVerificationOutcome(attemptKey, true, nowMs);
      challenge.attemptsUsed += 1;
      const tokenOut = this.markVerified(stored);
      return {
        verified: true,
        status: 'verified',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(this.clock()).toISOString(),
        verificationToken: tokenOut,
        attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attemptsUsed),
        evidence: `Verified in Demo Sandbox (${method})`,
      };
    }

    // Re-validate public URL + DNS before outbound verification request (prevents DNS rebinding)
    const recheck = await validatePublicHttpsUrl(challenge.targetUrl, {
      dnsAdapter: this.dnsLookupAdapter,
    });
    if (!recheck.ok) {
      this.sessionGuard.recordVerificationOutcome(attemptKey, false, nowMs);
      challenge.attemptsUsed += 1;
      return {
        verified: false,
        status: 'failed',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(this.clock()).toISOString(),
        errorCode: 'URL_BLOCKED',
        errorMessage: recheck.errorMessage ?? 'Target URL failed security guard check.',
        attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attemptsUsed),
      };
    }

    try {
      let checkResult: { matched: boolean; errorCode?: 'RECORD_NOT_FOUND' | 'TOKEN_MISMATCH'; errorMessage?: string; evidence?: string };
      if (method === 'dns_txt') {
        checkResult = await this.verifyDnsTxt(challenge);
      } else if (method === 'html_meta') {
        checkResult = await this.verifyHtmlMeta(challenge);
      } else {
        checkResult = await this.verifyWellKnownFile(challenge);
      }

      challenge.attemptsUsed += 1;
      this.sessionGuard.recordVerificationOutcome(attemptKey, checkResult.matched, this.clock());

      if (checkResult.matched) {
        const tokenOut = this.markVerified(stored);
        return {
          verified: true,
          status: 'verified',
          method,
          challengeId,
          hostname: challenge.hostname,
          origin: challenge.origin,
          latencyMs: Math.max(1, this.clock() - startMs),
          checkedAt: new Date(this.clock()).toISOString(),
          verificationToken: tokenOut,
          attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attemptsUsed),
          evidence: checkResult.evidence,
        };
      }

      return {
        verified: false,
        status: 'failed',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(this.clock()).toISOString(),
        errorCode: checkResult.errorCode ?? 'RECORD_NOT_FOUND',
        errorMessage: checkResult.errorMessage ?? 'Ownership token not found on target.',
        attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attemptsUsed),
      };
    } catch (err) {
      challenge.attemptsUsed += 1;
      this.sessionGuard.recordVerificationOutcome(attemptKey, false, this.clock());
      const safeMessage =
        err instanceof SafeFetchError
          ? err.message
          : sanitizeForLog((err as Error)?.message ?? 'Verification lookup failed');
      return {
        verified: false,
        status: 'failed',
        method,
        challengeId,
        hostname: challenge.hostname,
        origin: challenge.origin,
        latencyMs: Math.max(1, this.clock() - startMs),
        checkedAt: new Date(this.clock()).toISOString(),
        errorCode: err instanceof SafeFetchError && err.code === 'URL_BLOCKED' ? 'URL_BLOCKED' : 'NETWORK_ERROR',
        errorMessage: safeMessage,
        attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attemptsUsed),
      };
    }
  }

  private markVerified(stored: StoredChallenge): string {
    stored.verified = true;
    if (!stored.verificationToken) {
      stored.verificationToken = `ver_${crypto.randomBytes(12).toString('hex')}`;
    }
    const set = this.verifiedOriginsBySession.get(stored.challenge.sessionId) ?? new Set<string>();
    set.add(stored.challenge.origin);
    this.verifiedOriginsBySession.set(stored.challenge.sessionId, set);
    return stored.verificationToken;
  }

  private async verifyDnsTxt(challenge: VerificationChallenge): Promise<{
    matched: boolean;
    errorCode?: 'RECORD_NOT_FOUND' | 'TOKEN_MISMATCH';
    errorMessage?: string;
    evidence?: string;
  }> {
    const candidates = [challenge.instructions.dnsRecordName, challenge.hostname];
    const seenValues: string[] = [];

    const settled = await Promise.allSettled(
      candidates.map((recordHost) =>
        withTimeout(this.dnsTxtResolver.resolveTxt(recordHost), this.verificationTimeoutMs).then(
          (records) => ({ recordHost, records })
        )
      )
    );

    for (const entry of settled) {
      if (entry.status !== 'fulfilled') continue;
      for (const chunks of entry.value.records) {
        const value = chunks.join('').trim();
        seenValues.push(value);
        if (value === challenge.token || value.includes(challenge.token)) {
          return {
            matched: true,
            evidence: `TXT record matched on ${entry.value.recordHost}`,
          };
        }
      }
    }

    if (seenValues.length > 0) {
      return {
        matched: false,
        errorCode: 'TOKEN_MISMATCH',
        errorMessage: `Found TXT records on ${challenge.hostname}, but none contained the verification token.`,
      };
    }

    return {
      matched: false,
      errorCode: 'RECORD_NOT_FOUND',
      errorMessage: `No TXT record found at ${challenge.instructions.dnsRecordName} or ${challenge.hostname}.`,
    };
  }

  private async verifyHtmlMeta(challenge: VerificationChallenge): Promise<{
    matched: boolean;
    errorCode?: 'RECORD_NOT_FOUND' | 'TOKEN_MISMATCH';
    errorMessage?: string;
    evidence?: string;
  }> {
    const res = await this.httpFetcher.getText(challenge.origin + '/', {
      timeoutMs: this.verificationTimeoutMs,
      maxBytes: 131_072,
      accept: 'text/html',
    });

    if (res.status < 200 || res.status >= 400) {
      return {
        matched: false,
        errorCode: 'RECORD_NOT_FOUND',
        errorMessage: `Target homepage returned HTTP ${res.status}.`,
      };
    }

    const $ = cheerio.load(res.body);
    const contents = $('meta[name="url2video-verification"]')
      .map((_, el) => $(el).attr('content')?.trim() ?? '')
      .get()
      .filter(Boolean);

    if (contents.includes(challenge.token)) {
      return {
        matched: true,
        evidence: `Meta tag matched on ${res.finalUrl}`,
      };
    }

    if (contents.length > 0) {
      return {
        matched: false,
        errorCode: 'TOKEN_MISMATCH',
        errorMessage: 'Found url2video-verification meta tag, but its content does not match this token.',
      };
    }

    return {
      matched: false,
      errorCode: 'RECORD_NOT_FOUND',
      errorMessage: `Meta tag <meta name="url2video-verification" ...> not found at ${challenge.origin}/`,
    };
  }

  private async verifyWellKnownFile(challenge: VerificationChallenge): Promise<{
    matched: boolean;
    errorCode?: 'RECORD_NOT_FOUND' | 'TOKEN_MISMATCH';
    errorMessage?: string;
    evidence?: string;
  }> {
    const res = await this.httpFetcher.getText(challenge.instructions.wellKnownUrl, {
      timeoutMs: this.verificationTimeoutMs,
      maxBytes: 16_384,
      accept: 'text/plain',
    });

    if (res.status < 200 || res.status >= 300) {
      return {
        matched: false,
        errorCode: 'RECORD_NOT_FOUND',
        errorMessage: `Verification file not found at ${challenge.instructions.wellKnownPath} (HTTP ${res.status}).`,
      };
    }

    const contentType = (res.headers['content-type'] ?? '').toLowerCase();
    const trimmed = res.body.trim();
    if (
      contentType.includes('text/html') ||
      /^<!doctype\s+html/i.test(trimmed) ||
      /^<html[\s>]/i.test(trimmed)
    ) {
      return {
        matched: false,
        errorCode: 'RECORD_NOT_FOUND',
        errorMessage: `No verification .txt file found at ${challenge.instructions.wellKnownPath} (server returned an HTML fallback page).`,
      };
    }

    if (trimmed === challenge.token || trimmed.split(/\s+/).includes(challenge.token)) {
      return {
        matched: true,
        evidence: `Verification file matched at ${res.finalUrl}`,
      };
    }

    return {
      matched: false,
      errorCode: 'TOKEN_MISMATCH',
      errorMessage: 'Verification file exists, but does not match this challenge token.',
    };
  }
}

function isDemoUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'https:' && u.hostname.toLowerCase() === DEMO_SANDBOX_HOST;
  } catch {
    return false;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DNS lookup timed out')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
