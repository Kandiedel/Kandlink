import { InvalidEnvironmentError } from '@kandlink/site-config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type * as CsrfModule from '../app/lib/csrf.server.ts';

const env = {
  NODE_ENV: 'test',
  BRAND_NAME: 'Testbrand',
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'http://parent.localhost',
  SITE_ORIGIN: 'http://brand.localhost:5174',
  APP_ORIGIN: 'http://app.brand.localhost:5173',
  API_ORIGIN: 'http://api.brand.localhost:5175',
  SHORT_LINK_ORIGIN: 'http://short.localhost:5176',
  MAIL_PROVIDER: 'resend',
  MAIL_FROM_ADDRESS: 'no-reply@mail.brand.localhost',
  MAIL_FROM_NAME: 'Testbrand',
  CSRF_SECRET: 'test-csrf-secret-with-at-least-32-characters',
};

let loadCsrfSecret: typeof CsrfModule.loadCsrfSecret;

beforeAll(async () => {
  for (const [name, value] of Object.entries(env)) {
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
