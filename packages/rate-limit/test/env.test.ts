import { InvalidEnvironmentError } from '@kandlink/site-config';
import { describe, expect, it } from 'vitest';

import { loadRateLimitKeySecret, loadValkeyUrl } from '../src/env.ts';

describe('loadValkeyUrl', () => {
  it('accepts redis:// and rediss:// URLs', () => {
    expect(loadValkeyUrl({ VALKEY_URL: 'redis://default:pw@localhost:6379' })).toBe(
      'redis://default:pw@localhost:6379',
    );
    expect(loadValkeyUrl({ VALKEY_URL: 'rediss://cache.internal:6380' })).toBe(
      'rediss://cache.internal:6380',
    );
  });

  it('refuses missing or foreign URLs without echoing them', () => {
    expect(() => loadValkeyUrl({})).toThrow(InvalidEnvironmentError);
    const secret = 'http://user:s3cret@localhost:6379';
    expect(() => loadValkeyUrl({ VALKEY_URL: secret })).toThrow(/VALKEY_URL: must be a redis/);
    try {
      loadValkeyUrl({ VALKEY_URL: secret });
    } catch (error) {
      expect(String(error)).not.toContain('s3cret');
    }
  });
});

describe('loadRateLimitKeySecret', () => {
  const placeholder = 'change-me-local-rate-limit-key-0123456789';

  it('requires at least 32 characters', () => {
    expect(() => loadRateLimitKeySecret({}, 'development')).toThrow(InvalidEnvironmentError);
    expect(() => loadRateLimitKeySecret({ RATE_LIMIT_KEY_SECRET: 'short' }, 'development')).toThrow(
      /RATE_LIMIT_KEY_SECRET: must be at least 32 characters/,
    );
    expect(loadRateLimitKeySecret({ RATE_LIMIT_KEY_SECRET: placeholder }, 'development')).toBe(
      placeholder,
    );
  });

  it('refuses the placeholder in production without echoing it', () => {
    expect(() =>
      loadRateLimitKeySecret({ RATE_LIMIT_KEY_SECRET: placeholder }, 'production'),
    ).toThrow(/RATE_LIMIT_KEY_SECRET: must not be the placeholder value/);
    try {
      loadRateLimitKeySecret({ RATE_LIMIT_KEY_SECRET: placeholder }, 'production');
    } catch (error) {
      expect(String(error)).not.toContain(placeholder);
    }
  });
});
