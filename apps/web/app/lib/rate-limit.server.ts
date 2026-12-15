import { defineRateLimitRule } from '@kandlink/rate-limit';
import { linkCreationRule } from '@kandlink/server';
import { createContext } from 'react-router';

import { clientAddressContext } from './client-address.ts';
import { isSafeMethod } from './csrf-token.server.ts';
import { logger } from './logger.server.ts';
import { requestError } from './request-error.server.ts';

import type { RateLimiter, RateLimitRule } from '@kandlink/rate-limit';
import type { MiddlewareFunction, RouterContextProvider } from 'react-router';

/**
 * The rate limiter, provided by the app server (`server.ts`), which owns the Valkey
 * connection. `null` when the app runs without that server, for example in tests that call
 * the request handler directly.
 */
export const rateLimiterContext = createContext<RateLimiter | null>(null);

/** Limits of the web app. */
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
  /**
   * Sign-in attempts per client address and per account (email or username as entered,
   * normalized). The account limit stops slow guessing spread over many addresses; it can
   * lock an account for at most one window. Without Valkey sign-in is refused (503): an
   * unlimited password guessing endpoint is worse than a short outage.
   */
  signInAddress: defineRateLimitRule({
    name: 'sign-in-ip',
    limit: 20,
    windowSeconds: 15 * 60,
    whenUnavailable: 'deny',
  }),
  signInAccount: defineRateLimitRule({
    name: 'sign-in-account',
    limit: 10,
    windowSeconds: 15 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Reset links requested per client address. Each request may look up an account and send
   * a mail, so without Valkey the form is refused (503).
   */
  passwordResetAddress: defineRateLimitRule({
    name: 'password-reset-ip',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** Shared with the API (`@kandlink/server`): one budget per account. */
  linkCreateAccount: linkCreationRule,
  /**
   * Password changes per account (user ID). Each one checks the current password, so this
   * also limits guessing it from a session left open. Without Valkey it is refused (503).
   */
  passwordChangeAccount: defineRateLimitRule({
    name: 'password-change-account',
    limit: 10,
    windowSeconds: 15 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Username changes per account (user ID): renaming frees names, so this keeps one
   * account from cycling through names. Without Valkey it is refused (503).
   */
  usernameChangeAccount: defineRateLimitRule({
    name: 'username-change-account',
    limit: 10,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Requests to change the email address per account (user ID). Each one checks the
   * current password and sends a mail. Without Valkey it is refused (503).
   */
  emailChangeAccount: defineRateLimitRule({
    name: 'email-change-account',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Data exports per account (user ID). Each one reads every link and its statistics, so
   * this keeps an account from loading the database with it. Without Valkey it is refused.
   */
  dataExportAccount: defineRateLimitRule({
    name: 'data-export-account',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Attempts to delete the account per account (user ID). Each one checks the password,
   * so, like the password change, this limits guessing it from a session left open.
   * Without Valkey it is refused (503).
   */
  accountDeleteAccount: defineRateLimitRule({
    name: 'account-delete-account',
    limit: 10,
    windowSeconds: 15 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * API keys created per account (user ID). Each one sends a notice mail, and keys are
   * limited in number anyway. Without Valkey it is refused (503).
   */
  apiKeyCreateAccount: defineRateLimitRule({
    name: 'api-key-create-account',
    limit: 10,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Abuse reports per client address. Anyone may send them without an account, so this is
   * the limit a visitor sees (429). Without Valkey the form is refused (503).
   */
  abuseReportAddress: defineRateLimitRule({
    name: 'abuse-report-ip',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Reports per client address and link: one a day is enough to be heard. Further ones are
   * thanked for like the first, but not stored.
   */
  abuseReportAddressLink: defineRateLimitRule({
    name: 'abuse-report-ip-link',
    limit: 1,
    windowSeconds: 24 * 60 * 60,
    whenUnavailable: 'deny',
  }),
  /**
   * Reports per link from everyone: enough to see that a link is a problem, without
   * letting a wave of reports fill the list. Further ones are thanked for but not stored.
   */
  abuseReportLink: defineRateLimitRule({
    name: 'abuse-report-link',
    limit: 50,
    windowSeconds: 24 * 60 * 60,
    whenUnavailable: 'deny',
  }),
  /** New accounts per client address, against mass registration. */
  signUpAddress: defineRateLimitRule({
    name: 'sign-up-ip',
    limit: 5,
    windowSeconds: 60 * 60,
    whenUnavailable: 'deny',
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
const checkRateLimit: MiddlewareFunction<Response> = async (args, next) => {
  if (!isSafeMethod(args.request.method)) {
    await enforceRateLimit(args, rateLimitRules.mutation, clientSubject(args.context));
  }
  return next();
};

/** The client address as a rate limit subject. */
export function clientSubject(context: Readonly<RouterContextProvider>): string {
  return context.get(clientAddressContext) ?? unknownClient;
}

/**
 * Counts one request for `subject` under `rule`, for actions with limits of their own.
 * Throws the 429 or 503 error response when the request must not proceed; does nothing
 * when the app runs without a rate limiter (tests).
 */
export async function enforceRateLimit(
  {
    request,
    context,
  }: { readonly request: Request; readonly context: Readonly<RouterContextProvider> },
  rule: RateLimitRule,
  subject: string,
): Promise<void> {
  const limiter = context.get(rateLimiterContext);
  if (limiter === null) {
    return;
  }
  const decision = await limiter.check(rule, subject);
  if (decision.allowed) {
    return;
  }
  logger.warn(
    {
      method: request.method,
      path: new URL(request.url).pathname,
      ip: context.get(clientAddressContext),
      rule: rule.name,
      reason: decision.reason,
    },
    'Rate limit refused request',
  );
  context.set(retryAfterContext, decision.retryAfterSeconds);
  throw requestError(request, decision.reason === 'limited' ? 429 : 503);
}

/**
 * Counts one request for `subject` under `rule` and tells whether it may proceed, for limits
 * that the visitor should not notice: the caller skips the work but answers as usual. A
 * refusal is logged. Always `true` when the app runs without a rate limiter (tests).
 */
export async function isWithinLimit(
  {
    request,
    context,
  }: { readonly request: Request; readonly context: Readonly<RouterContextProvider> },
  rule: RateLimitRule,
  subject: string,
): Promise<boolean> {
  const limiter = context.get(rateLimiterContext);
  if (limiter === null) {
    return true;
  }
  const decision = await limiter.check(rule, subject);
  if (!decision.allowed) {
    logger.warn(
      {
        method: request.method,
        path: new URL(request.url).pathname,
        ip: context.get(clientAddressContext),
        rule: rule.name,
        reason: decision.reason,
      },
      'Rate limit skipped the work of a request',
    );
  }
  return decision.allowed;
}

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
