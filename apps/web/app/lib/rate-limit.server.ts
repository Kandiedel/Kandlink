import { defineRateLimitRule } from '@kandlink/rate-limit';
import { createContext } from 'react-router';

import { clientAddressContext } from './client-address.ts';
import { isSafeMethod } from './csrf-token.server.ts';
import { logger } from './logger.server.ts';
import { requestError } from './request-error.server.ts';

import type { RateLimiter, RateLimitRule } from '@kandlink/rate-limit';
import type { MiddlewareFunction } from 'react-router';

/**
 * The rate limiter, provided by the app server (`server.ts`), which owns the Valkey
 * connection. `null` when the app runs without that server, for example in tests that call
 * the request handler directly.
 */
export const rateLimiterContext = createContext<RateLimiter | null>(null);

/** Limits of the web app. Endpoints with their own, stricter limits follow in later steps. */
export const rateLimitRules = {
  /**
   * Every form submission and other state change, per client address. Generous for people,
   * tight for scripts. Without Valkey the app stays usable: nothing behind it is sensitive.
   */
  mutation: defineRateLimitRule({
    name: 'web-mutation',
    limit: 60,
    windowSeconds: 60,
    whenUnavailable: 'allow',
  }),
} as const satisfies Record<string, RateLimitRule>;

/**
 * Requests without a known client address share one bucket. That only happens when the
 * proxy setup is wrong (`TRUST_PROXY_HOPS`), and then a shared limit is safer than none.
 */
const unknownClient = 'unknown-client';

/** `Retry-After` seconds of a refused request, for the response that renders its error page. */
const retryAfterContext = createContext<number | null>(null);

/**
 * Counts every state-changing request against the client's limit before anything else
 * reads it. Refused requests get the 429 page (or 503 when a strict rule cannot be
 * checked) with `Retry-After`.
 */
const checkRateLimit: MiddlewareFunction<Response> = async ({ request, context }, next) => {
  const limiter = context.get(rateLimiterContext);
  if (limiter === null || isSafeMethod(request.method)) {
    return next();
  }
  const clientAddress = context.get(clientAddressContext);
  const rule = rateLimitRules.mutation;
  const decision = await limiter.check(rule, clientAddress ?? unknownClient);
  if (decision.allowed) {
    return next();
  }
  logger.warn(
    {
      method: request.method,
      path: new URL(request.url).pathname,
      ip: clientAddress,
      rule: rule.name,
      reason: decision.reason,
    },
    'Rate limit refused request',
  );
  context.set(retryAfterContext, decision.retryAfterSeconds);
  throw requestError(request, decision.reason === 'limited' ? 429 : 503);
};

/**
 * React Router renders the error page for the thrown response but drops its headers, so
 * `Retry-After` is added here, around the check, to the rendered page.
 */
const addRetryAfter: MiddlewareFunction<Response> = async ({ context }, next) => {
  const response = await next();
  const retryAfter = context.get(retryAfterContext);
  if (retryAfter !== null) {
    response.headers.set('Retry-After', String(retryAfter));
  }
  return response;
};

/** Both parts, in this order, for the root route's `middleware`. */
export const rateLimitMiddleware = [addRetryAfter, checkRateLimit] as const;
