import { isShortCode } from '@kandlink/core';
import { negotiateLocale } from '@kandlink/i18n';
import { defineRateLimitRule } from '@kandlink/rate-limit';
import { isbot } from 'isbot';

import {
  baseHeaders,
  pageContentSecurityPolicy,
  resourceContentSecurityPolicy,
} from './headers.ts';
import { pageStatus, renderPage } from './pages.ts';

import type { PageAssets } from './assets.ts';
import type { ClickRecorder } from './click-buffer.ts';
import type { PageKind } from './pages.ts';
import type { RedirectResolver } from '@kandlink/core';
import type { Logger } from '@kandlink/logger';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { SiteConfig } from '@kandlink/site-config';

/**
 * Short link requests per client address. Generous for people (even a page that embeds
 * many short links), tight for scripts that try codes. Without Valkey redirects keep
 * working: an outage of the limiter must not break every short link.
 */
export const redirectRateLimit = defineRateLimitRule({
  name: 'redirect-ip',
  limit: 120,
  windowSeconds: 60,
  whenUnavailable: 'allow',
});

/** Requests without a known client address share one bucket (see the web app). */
const unknownClient = 'unknown-client';

/** Longer request targets than this are not short links; they are answered without a lookup. */
const maxTargetLength = 2048;

export interface RedirectRequest {
  readonly method: string;
  /** The request target as sent: path and query. */
  readonly target: string;
  readonly headers: Headers;
  readonly clientAddress: string | null;
}

export interface RedirectResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  /** Left out for HEAD requests by the server. */
  readonly body: string | Uint8Array;
}

export interface RedirectHandlerOptions {
  readonly site: SiteConfig;
  readonly resolve: RedirectResolver;
  readonly rateLimiter: RateLimiter;
  readonly assets: PageAssets;
  readonly clicks: ClickRecorder;
  readonly logger: Pick<Logger, 'warn' | 'error'>;
}

export type RedirectHandler = (request: RedirectRequest) => Promise<RedirectResponse>;

/**
 * The whole service: `GET /<code>` redirects, `/` leads to the product website, a fixed set
 * of files serves the error pages, and everything else is "not found". Only GET and HEAD
 * are allowed.
 */
export function createRedirectHandler({
  site,
  resolve,
  rateLimiter,
  assets,
  clicks,
  logger,
}: RedirectHandlerOptions): RedirectHandler {
  const https = new URL(site.origins.shortLink).protocol === 'https:';
  const base = baseHeaders(https);

  function page(request: RedirectRequest, kind: PageKind, code: string | null, extra = {}) {
    const locale = negotiateLocale(request.headers.get('accept-language'));
    return {
      status: pageStatus[kind],
      headers: {
        ...base,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Language': locale,
        'Content-Security-Policy': pageContentSecurityPolicy,
        'Referrer-Policy': 'no-referrer',
        // The state of a link can change any moment; the page must not be reused.
        'Cache-Control': 'no-store',
        Vary: 'Accept-Language',
        ...extra,
      },
      body: renderPage({ kind, locale, site, assets, code }),
    };
  }

  function redirectTo(location: string, cacheControl: string): RedirectResponse {
    return {
      status: 302,
      headers: {
        ...base,
        'Content-Security-Policy': resourceContentSecurityPolicy,
        Location: location,
        'Cache-Control': cacheControl,
      },
      body: '',
    };
  }

  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return {
        status: 405,
        headers: {
          ...base,
          'Content-Security-Policy': resourceContentSecurityPolicy,
          'Content-Type': 'text/plain; charset=utf-8',
          Allow: 'GET, HEAD',
        },
        body: 'Method Not Allowed\n',
      };
    }
    const path = pathOf(request.target);
    if (path === '/') {
      return redirectTo(site.origins.site, 'public, max-age=3600');
    }
    const asset = path === null ? undefined : assets.get(path);
    if (asset !== undefined) {
      return {
        status: 200,
        headers: {
          ...base,
          'Content-Security-Policy': resourceContentSecurityPolicy,
          'Content-Type': asset.contentType,
          'Cache-Control': asset.cacheControl,
        },
        body: asset.body,
      };
    }
    const code = path?.slice(1) ?? '';
    if (!isShortCode(code)) {
      return page(request, 'notFound', null);
    }

    const decision = await rateLimiter.check(
      redirectRateLimit,
      request.clientAddress ?? unknownClient,
    );
    if (!decision.allowed) {
      logger.warn(
        { ip: request.clientAddress, rule: redirectRateLimit.name, reason: decision.reason },
        'Rate limit refused request',
      );
      return page(
        request,
        decision.reason === 'limited' ? 'tooManyRequests' : 'unavailable',
        null,
        {
          'Retry-After': String(decision.retryAfterSeconds),
        },
      );
    }

    let outcome;
    try {
      outcome = await resolve(code);
    } catch (error) {
      logger.error({ err: error }, 'Short link lookup failed');
      return page(request, 'unavailable', code, { 'Retry-After': '30' });
    }
    if (outcome.kind === 'redirect') {
      if (isCountedVisit(request)) {
        clicks.record({
          linkId: outcome.target.id,
          clickedAt: new Date(),
          referer: request.headers.get('referer'),
          userAgent: request.headers.get('user-agent'),
          clientAddress: request.clientAddress,
        });
      }
      // `private, max-age=0`: browsers must ask again every time, so every click is seen.
      return redirectTo(outcome.target.targetUrl, 'private, max-age=0');
    }
    return page(request, outcome.kind, code);
  };
}

/**
 * Whether a redirect counts as a click: a GET from a browser. Not counted are HEAD requests
 * (link checkers), requests without a user agent, known bots and crawlers (`isbot`, which
 * includes link preview fetchers of messengers and social networks) and prefetches that a
 * browser makes before anyone clicks.
 */
function isCountedVisit({ method, headers }: RedirectRequest): boolean {
  const userAgent = headers.get('user-agent');
  return (
    method === 'GET' &&
    userAgent !== null &&
    userAgent.trim() !== '' &&
    !isbot(userAgent) &&
    !isPrefetch(headers)
  );
}

/** `Sec-Purpose` (current browsers) and the older `Purpose` and `X-Moz` headers. */
function isPrefetch(headers: Headers): boolean {
  const purpose = [headers.get('sec-purpose'), headers.get('purpose'), headers.get('x-moz')];
  return purpose.some((value) => value?.toLowerCase().includes('prefetch') === true);
}

/** The path of an origin-form request target (`/abc?x=1` → `/abc`); `null` for anything else. */
function pathOf(target: string): string | null {
  if (!target.startsWith('/') || target.startsWith('//') || target.length > maxTargetLength) {
    return null;
  }
  const end = target.search(/[?#]/);
  return end === -1 ? target : target.slice(0, end);
}
