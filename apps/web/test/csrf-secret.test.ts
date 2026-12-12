import { InvalidEnvironmentError } from '@kandlink/site-config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { testEnv } from './support/test-app.ts';

import type * as CsrfModule from '../app/lib/csrf.server.ts';

let loadCsrfSecret: typeof CsrfModule.loadCsrfSecret;

beforeAll(async () => {
  for (const [name, value] of Object.entries(testEnv)) {
    vi.stubEnv(name, value);
  }
  ({ loadCsrfSecret } = await import('../app/lib/csrf.server.ts'));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('loadCsrfSecret', () => {
  it('returns a long enough secret', () => {
    const secret = 'x'.repeat(32);
    expect(loadCsrfSecret({ CSRF_SECRET: secret }, 'production')).toBe(secret);
  });

  it('refuses a missing or short secret without echoing it', () => {
    expect(() => loadCsrfSecret({}, 'development')).toThrow(InvalidEnvironmentError);
    const short = 'short-secret-value';
    expect(() => loadCsrfSecret({ CSRF_SECRET: short }, 'development')).toThrow(
      /CSRF_SECRET: must be at least 32 characters/,
    );
    try {
      loadCsrfSecret({ CSRF_SECRET: short }, 'development');
    } catch (error) {
      expect(String(error)).not.toContain(short);
    }
  });

  it('refuses the placeholder of .env.example in production only', () => {
    const placeholder = 'change-me-local-csrf-secret-0123456789';
    expect(loadCsrfSecret({ CSRF_SECRET: placeholder }, 'development')).toBe(placeholder);
    expect(() => loadCsrfSecret({ CSRF_SECRET: placeholder }, 'production')).toThrow(
      /CSRF_SECRET: must not be the placeholder value/,
    );
  });
});
