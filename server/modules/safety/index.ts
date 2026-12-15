/**
 * Safety & Secret Hygiene Module
 * - Reads secrets exclusively from process.env (never hardcoded or read from arbitrary files)
 * - Redacts secret-like keys and tokens from logs/errors
 * - Enforces per-session action caps and exponential backoff
 */

const SENSITIVE_KEY_PATTERN = /(secret|token|key|password|auth|credential|signature|cookie)/i;

/**
 * Retrieve a secret strictly from environment variables.
 * Throws or returns fallback only if explicitly marked optional.
 */
export function getEnvSecret(name: string, options?: { required?: boolean }): string | undefined {
  const value = process.env[name];
  if (!value && options?.required) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Redact sensitive fields from objects before logging or returning diagnostics.
 */
export function sanitizeForLog<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    // Mask long hex/base64-like tokens in freeform error strings
    return input.replace(/url2video-verify-[a-zA-Z0-9_-]+/g, 'url2video-verify-[REDACTED]') as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForLog(item)) as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(v);
      }
    }
    return out as T;
  }
  return input;
}

export interface SessionBudgetState {
  attempts: number;
  failures: number;
  lastAttemptAt: number;
  nextAllowedAt: number;
  crawlsCount: number;
}

export interface RateGuardConfig {
  maxVerifyAttemptsPerChallenge: number;
  maxChallengesPerSession: number;
  maxCrawlsPerSession: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
}

export const DEFAULT_RATE_GUARD_CONFIG: RateGuardConfig = {
  maxVerifyAttemptsPerChallenge: 6,
  maxChallengesPerSession: 16,
  maxCrawlsPerSession: 12,
  baseBackoffMs: 600,
  maxBackoffMs: 8000,
};

export class SessionGuard {
  private readonly challengesPerSession = new Map<string, number>();
  private readonly crawlsPerSession = new Map<string, number>();
  private readonly attemptState = new Map<string, SessionBudgetState>();
  private readonly config: RateGuardConfig;

  constructor(config: Partial<RateGuardConfig> = {}) {
    this.config = { ...DEFAULT_RATE_GUARD_CONFIG, ...config };
  }

  checkAndRecordChallengeCreation(sessionId: string): { allowed: boolean; remaining: number } {
    const used = this.challengesPerSession.get(sessionId) ?? 0;
    if (used >= this.config.maxChallengesPerSession) {
      return { allowed: false, remaining: 0 };
    }
    this.challengesPerSession.set(sessionId, used + 1);
    return {
      allowed: true,
      remaining: this.config.maxChallengesPerSession - (used + 1),
    };
  }

  checkVerificationAttempt(
    challengeId: string,
    now = Date.now()
  ): {
    allowed: boolean;
    reason?: 'RATE_LIMITED' | 'BACKOFF_ACTIVE';
    retryAfterMs?: number;
    attemptsRemaining: number;
  } {
    const state = this.attemptState.get(challengeId);
    if (!state) {
      return {
        allowed: true,
        attemptsRemaining: this.config.maxVerifyAttemptsPerChallenge,
      };
    }

    const remaining = Math.max(0, this.config.maxVerifyAttemptsPerChallenge - state.attempts);
    if (remaining <= 0) {
      return {
        allowed: false,
        reason: 'RATE_LIMITED',
        attemptsRemaining: 0,
      };
    }

    if (now < state.nextAllowedAt) {
      return {
        allowed: false,
        reason: 'BACKOFF_ACTIVE',
        retryAfterMs: state.nextAllowedAt - now,
        attemptsRemaining: remaining,
      };
    }

    return { allowed: true, attemptsRemaining: remaining };
  }

  recordVerificationOutcome(challengeId: string, success: boolean, now = Date.now()): void {
    const prev = this.attemptState.get(challengeId) ?? {
      attempts: 0,
      failures: 0,
      lastAttemptAt: 0,
      nextAllowedAt: 0,
      crawlsCount: 0,
    };

    const attempts = prev.attempts + 1;
    if (success) {
      this.attemptState.set(challengeId, {
        ...prev,
        attempts,
        lastAttemptAt: now,
        nextAllowedAt: now,
      });
      return;
    }

    const failures = prev.failures + 1;
    // Exponential backoff starting after first failure: base * 2^(failures-1), capped
    const backoff = Math.min(
      this.config.maxBackoffMs,
      this.config.baseBackoffMs * Math.pow(2, Math.max(0, failures - 1))
    );

    this.attemptState.set(challengeId, {
      ...prev,
      attempts,
      failures,
      lastAttemptAt: now,
      nextAllowedAt: now + backoff,
    });
  }

  checkAndRecordCrawl(sessionId: string): { allowed: boolean; remaining: number } {
    const used = this.crawlsPerSession.get(sessionId) ?? 0;
    if (used >= this.config.maxCrawlsPerSession) {
      return { allowed: false, remaining: 0 };
    }
    this.crawlsPerSession.set(sessionId, used + 1);
    return {
      allowed: true,
      remaining: this.config.maxCrawlsPerSession - (used + 1),
    };
  }
}
