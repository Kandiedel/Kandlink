import {
  hasApiScope,
  isDomainError,
  isValidationError,
  linkBlockedConflict,
  toPublicError,
} from '@kandlink/core';
import { anonymizeIp } from '@kandlink/logger';
import { linkCreationRule } from '@kandlink/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { methodNotAllowed } from 'hono/method-not-allowed';

import { linkErrorReason, maxBodyBytes, parseCreateLinkBody, parseUpdateLinkBody } from './body.ts';
import { apiHeaders } from './headers.ts';
import { problemResponse } from './problem.ts';
import { parseLinkListParams, parseStatisticsParams } from './query.ts';
import { apiRateLimitRules } from './rate-limits.ts';
import { linkResource, listedLinkResource, statisticsResource } from './resources.ts';

import type { InvalidParam } from './query.ts';
import type { ShortUrl } from './resources.ts';
import type {
  ApiKeyAuthenticator,
  ApiKeyScope,
  ApiPrincipal,
  LinkService,
  LinkStatisticsService,
} from '@kandlink/core';
import type { RateLimitDecision, RateLimiter, RateLimitPeek } from '@kandlink/rate-limit';
import type { Context, MiddlewareHandler } from 'hono';

export interface ApiEnv {
  /**
   * Given by the server for each request: the caller's IP address, `null` when it cannot
   * be told (see `resolveClientAddress`).
   */
  Bindings: { readonly clientAddress: string | null };
  Variables: { principal: ApiPrincipal };
}

export interface ApiAppOptions {
  readonly authenticator: ApiKeyAuthenticator;
  readonly links: Pick<LinkService, 'create' | 'get' | 'listSlice' | 'update' | 'delete'>;
  readonly statistics: Pick<LinkStatisticsService, 'get'>;
  readonly rateLimiter: RateLimiter & RateLimitPeek;
  /**
   * Counts link creations under the web app's key prefix (`linkCreationKeyPrefix`), so
   * dashboard and API share one budget per account.
   */
  readonly linkCreationLimiter: RateLimiter;
  /** The short link of a code, for the `shortUrl` of links. */
  readonly shortUrl: ShortUrl;
  /** Served at `/v1/openapi.json` (see `createOpenApiDocument`). */
  readonly openApiDocument: object;
  /** Production: adds HSTS. */
  readonly https: boolean;
  readonly logger: ApiLogger;
  readonly now?: () => Date;
}

/** The part of the logger (`@kandlink/logger`) the API uses. */
export interface ApiLogger {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

/** What the logs say about a request: never the key, and only a truncated address. */
interface RequestSummary {
  readonly method: string;
  readonly path: string;
  readonly ip: string;
}

/** `Authorization: Bearer <key>`; the scheme is case-insensitive (RFC 9110). */
const bearerPattern = /^Bearer +(\S+)$/i;

/** Sent with 401 answers (RFC 6750). */
const challenge = 'Bearer realm="api"';

/**
 * The API under `/v1`. Every endpoint needs an API key; the account behind it decides what
 * the endpoint sees, through the same services and checks as the dashboard.
 */
export function createApiApp(options: ApiAppOptions): Hono<ApiEnv> {
  const { logger, rateLimiter, links, statistics, shortUrl } = options;
  const now = options.now ?? (() => new Date());
  const app = new Hono<ApiEnv>();
  const headers = apiHeaders(options.https);

  app.use(async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(headers)) {
      c.res.headers.set(name, value);
    }
  });

  app.use(
    methodNotAllowed({
      app,
      onMethodNotAllowed: (_c, methods) =>
        problemResponse({
          status: 405,
          code: 'method_not_allowed',
          detail: `This endpoint allows ${methods.join(', ')}.`,
          headers: { Allow: methods.join(', ') },
        }),
    }),
  );

  const summary = (
    request: { readonly method: string; readonly path: string },
    clientAddress: string | null,
  ): RequestSummary => ({
    method: request.method,
    path: request.path,
    ip: anonymizeIp(clientAddress ?? 'unknown'),
  });

  /** 429 or 503 for a refused rate limit, logged like in the other apps. */
  function refused(request: RequestSummary, decision: RateLimitDecision, rule: string) {
    if (decision.allowed) {
      return undefined;
    }
    logger.warn({ ...request, rule, reason: decision.reason }, 'Rate limit refused request');
    const retry = { 'Retry-After': String(decision.retryAfterSeconds) };
    return decision.reason === 'limited'
      ? problemResponse({
          status: 429,
          code: 'rate_limited',
          detail: 'Too many requests. Try again later.',
          headers: retry,
        })
      : problemResponse({
          status: 503,
          code: 'unavailable',
          detail: 'The service is unavailable. Try again later.',
          headers: retry,
        });
  }

  const unauthorized = () =>
    problemResponse({
      status: 401,
      code: 'unauthorized',
      detail: 'A valid API key is required: Authorization: Bearer <key>.',
      headers: { 'WWW-Authenticate': challenge },
    });

  // Before the key check: describing the API needs no key.
  const openApiJson = JSON.stringify(options.openApiDocument);
  app.get('/v1/openapi.json', (c) =>
    c.body(openApiJson, 200, { 'Content-Type': 'application/json' }),
  );

  app.use('/v1/*', async (c, next) => {
    const match = bearerPattern.exec(c.req.header('Authorization') ?? '');
    const token = match?.[1];
    if (token === undefined) {
      return unauthorized();
    }
    // Requests without a usable address share one budget, which never blocks anyone else.
    const address = c.env.clientAddress ?? 'unknown';
    const request = summary(c.req, c.env.clientAddress);
    const { authFailures, keyRequests } = apiRateLimitRules;
    const blocked = refused(
      request,
      await rateLimiter.peek(authFailures, address),
      authFailures.name,
    );
    if (blocked !== undefined) {
      return blocked;
    }
    const principal = await options.authenticator.authenticate(token);
    if (principal === null) {
      await rateLimiter.check(authFailures, address);
      logger.info(request, 'API request with an invalid key');
      return unauthorized();
    }
    const limited = refused(
      request,
      await rateLimiter.check(keyRequests, principal.keyId),
      keyRequests.name,
    );
    if (limited !== undefined) {
      return limited;
    }
    c.set('principal', principal);
    await next();
    return undefined;
  });

  /** 403 for keys without the scope (RFC 6750 `insufficient_scope`). */
  const requireScope =
    (scope: ApiKeyScope): MiddlewareHandler<ApiEnv> =>
    async (c, next) => {
      if (!hasApiScope(c.get('principal').scopes, scope)) {
        return problemResponse({
          status: 403,
          code: 'insufficient_scope',
          detail: `This endpoint needs a key with ${scope} access.`,
          headers: {
            'WWW-Authenticate': `${challenge}, error="insufficient_scope", scope="${scope}"`,
          },
        });
      }
      await next();
      return undefined;
    };

  const invalidQuery = (invalid: readonly InvalidParam[]) =>
    problemResponse({
      status: 400,
      code: 'invalid_query',
      detail: 'One or more query parameters are invalid.',
      extensions: { invalidParams: invalid },
    });

  app.get('/v1/links', requireScope('read'), async (c) => {
    const query = parseLinkListParams(c.req.queries());
    if (!query.ok) {
      return invalidQuery(query.invalid);
    }
    const at = now();
    const slice = await links.listSlice(c.get('principal').user, query.value);
    return c.json({
      data: slice.links.map((link) => listedLinkResource(link, shortUrl, at)),
      total: slice.total,
      limit: query.value.limit,
      offset: query.value.offset,
    });
  });

  app.get('/v1/links/:id', requireScope('read'), async (c) => {
    const link = await links.get(c.get('principal').user, c.req.param('id'));
    return c.json(linkResource(link, shortUrl, now()));
  });

  app.get('/v1/links/:id/stats', requireScope('read'), async (c) => {
    const range = parseStatisticsParams(c.req.queries());
    if (!range.ok) {
      return invalidQuery(range.invalid);
    }
    const found = await statistics.get(c.get('principal').user, c.req.param('id'), range.value);
    return c.json(statisticsResource(found));
  });

  /**
   * The JSON body of a request, or the answer that refuses it: only `application/json`, at
   * most `maxBodyBytes` (checked by the middleware below) and well-formed.
   */
  async function readJson(c: Context<ApiEnv>): Promise<{ body: unknown } | Response> {
    const type = c.req.header('Content-Type') ?? '';
    if (!/^application\/json\s*(;|$)/i.test(type)) {
      return problemResponse({
        status: 415,
        code: 'unsupported_media_type',
        detail: 'Send the body as JSON with Content-Type: application/json.',
      });
    }
    try {
      const body: unknown = await c.req.json();
      return { body };
    } catch {
      return problemResponse({
        status: 400,
        code: 'invalid_body',
        detail: 'The body is not valid JSON.',
      });
    }
  }

  const invalidBody = (invalid: readonly InvalidParam[]) =>
    problemResponse({
      status: 400,
      code: 'invalid_body',
      detail: 'One or more fields of the body are invalid.',
      extensions: { invalidParams: invalid },
    });

  const limitBody = bodyLimit({
    maxSize: maxBodyBytes,
    onError: () =>
      problemResponse({
        status: 413,
        code: 'body_too_large',
        detail: `The body may have at most ${String(maxBodyBytes)} bytes.`,
      }),
  });

  /** Who changed what: the account, the key and the link, never their content. */
  const logChange = (c: Context<ApiEnv>, linkId: string, message: string) => {
    const principal = c.get('principal');
    logger.info({ userId: principal.user.id, apiKeyId: principal.keyId, linkId }, message);
  };

  app.post('/v1/links', requireScope('write'), limitBody, async (c) => {
    const { user } = c.get('principal');
    // Counted before the input is checked, like in the dashboard.
    const blocked = refused(
      summary(c.req, c.env.clientAddress),
      await options.linkCreationLimiter.check(linkCreationRule, user.id),
      linkCreationRule.name,
    );
    if (blocked !== undefined) {
      return blocked;
    }
    const read = await readJson(c);
    if (read instanceof Response) {
      return read;
    }
    const input = parseCreateLinkBody(read.body);
    if (!input.ok) {
      return invalidBody(input.invalid);
    }
    const link = await links.create(user, input.value);
    logChange(c, link.id, 'Link created');
    return c.json(linkResource(link, shortUrl, now()), 201, {
      Location: `/v1/links/${link.id}`,
    });
  });

  app.patch('/v1/links/:id', requireScope('write'), limitBody, async (c) => {
    const read = await readJson(c);
    if (read instanceof Response) {
      return read;
    }
    const input = parseUpdateLinkBody(read.body);
    if (!input.ok) {
      return invalidBody(input.invalid);
    }
    const link = await links.update(c.get('principal').user, c.req.param('id'), input.value);
    logChange(c, link.id, 'Link changed');
    return c.json(linkResource(link, shortUrl, now()));
  });

  app.delete('/v1/links/:id', requireScope('write'), async (c) => {
    const id = c.req.param('id');
    await links.delete(c.get('principal').user, id);
    logChange(c, id, 'Link deleted');
    return c.body(null, 204);
  });

  const notFound = (detail: string) => problemResponse({ status: 404, code: 'not_found', detail });

  app.notFound(() => notFound('There is no such endpoint.'));

  app.onError((error, c) => {
    if (isDomainError(error) && error.code === 'not_found') {
      return notFound('There is no such link.');
    }
    if (isValidationError(error)) {
      return problemResponse({
        status: 422,
        code: 'validation_failed',
        detail: 'The link breaks one or more rules.',
        extensions: {
          invalidParams: Object.entries(error.fieldErrors).flatMap(([name, codes]) =>
            codes.map((code) => ({
              name,
              code,
              reason: linkErrorReason(code),
            })),
          ),
        },
      });
    }
    if (isDomainError(error) && toPublicError(error).conflictReason === linkBlockedConflict) {
      return problemResponse({
        status: 409,
        code: 'link_blocked',
        detail:
          'The link, or the domain it points to, is blocked for breaking the rules. It can only be deleted.',
      });
    }
    if (isDomainError(error) && error.code === 'forbidden') {
      return problemResponse({
        status: 403,
        code: 'email_unverified',
        detail: 'Confirm the email address of the account before creating links.',
      });
    }
    logger.error({ err: error, method: c.req.method, path: c.req.path }, 'API request failed');
    return problemResponse({
      status: 500,
      code: 'internal_error',
      detail: 'Something went wrong on our side.',
    });
  });

  return app;
}
