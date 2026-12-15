import { describe, expect, it } from 'vitest';
import { getEnvSecret, sanitizeForLog } from '../server/modules/safety/index.ts';

describe('safety & secret hygiene', () => {
  it('reads secrets only from process.env and throws when required secret is missing', () => {
    expect(getEnvSecret('NON_EXISTENT_SECRET_XYZ')).toBeUndefined();
    expect(() => getEnvSecret('NON_EXISTENT_SECRET_XYZ', { required: true })).toThrow(
      /Missing required environment variable/
    );
  });

  it('redacts tokens and sensitive keys from log payloads', () => {
    const cleaned = sanitizeForLog({
      apiKey: 'sk_live_12345',
      token: 'abc',
      message: 'Failed check with url2video-verify-123456abcdef on host',
      nested: {
        authHeader: 'Bearer xyz',
        safeField: 'visible',
      },
    });

    expect(cleaned.apiKey).toBe('[REDACTED]');
    expect(cleaned.token).toBe('[REDACTED]');
    expect(cleaned.message).not.toContain('123456abcdef');
    expect(cleaned.nested.authHeader).toBe('[REDACTED]');
    expect(cleaned.nested.safeField).toBe('visible');
  });
});
