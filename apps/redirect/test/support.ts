import { loadSiteConfig } from '@kandlink/site-config';

import { loadPageAssets } from '../src/assets.ts';
import { createRedirectHandler } from '../src/handler.ts';

import type { PendingClick } from '../src/click-buffer.ts';
import type { RedirectRequest } from '../src/handler.ts';
import type { RedirectOutcome } from '@kandlink/core';
import type { RateLimitDecision, RateLimiter } from '@kandlink/rate-limit';

// Reserved example domains keep these tests independent of the real configuration.
export const site = loadSiteConfig({
  NODE_ENV: 'production',
  BRAND_NAME: 'Brand',
  BRAND_PARENT_NAME: 'Parent',
  BRAND_PARENT_URL: 'https://parent.example',
  BRAND_API_KEY_PREFIX: 'tb',
  SITE_ORIGIN: 'https://example.com',
  APP_ORIGIN: 'https://app.example.com',
  API_ORIGIN: 'https://api.example.com',
  SHORT_LINK_ORIGIN: 'https://short.example',
  MAIL_PROVIDER: 'resend',
  MAIL_FROM_ADDRESS: 'no-reply@mail.example.com',
  MAIL_FROM_NAME: 'Brand',
});

export const assets = await loadPageAssets();

export class FakeRateLimiter implements RateLimiter {
  decision: RateLimitDecision = { allowed: true, remaining: 1 };
  readonly subjects: string[] = [];

  check(_rule: unknown, subject: string): Promise<RateLimitDecision> {
    this.subjects.push(subject);
    return Promise.resolve(this.decision);
  }
}

export interface HandlerSetup {
  /** What the resolver answers; an error makes the lookup fail. */
  outcome: RedirectOutcome | Error;
  readonly resolved: string[];
  readonly clicks: PendingClick[];
  readonly rateLimiter: FakeRateLimiter;
  readonly warnings: unknown[];
  readonly errors: unknown[];
  send(
    request: Partial<RedirectRequest> & { readonly target: string },
  ): ReturnType<ReturnType<typeof createRedirectHandler>>;
}

export function setup(): HandlerSetup {
  const rateLimiter = new FakeRateLimiter();
  const warnings: unknown[] = [];
  const errors: unknown[] = [];
  const clicks: PendingClick[] = [];
  const state: HandlerSetup = {
    outcome: { kind: 'notFound' },
    resolved: [],
    clicks,
    rateLimiter,
    warnings,
    errors,
    send: (request) =>
      handler({
        method: 'GET',
        headers: new Headers(),
        clientAddress: '203.0.113.7',
        ...request,
      }),
  };
  const handler = createRedirectHandler({
    site,
    assets,
    rateLimiter,
    clicks: {
      record: (click) => {
        clicks.push(click);
      },
    },
    resolve: (code) => {
      state.resolved.push(code);
      const { outcome } = state;
      return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
    },
    logger: {
      warn: (details: unknown) => {
        warnings.push(details);
      },
      error: (details: unknown) => {
        errors.push(details);
      },
    },
  });
  return state;
}
