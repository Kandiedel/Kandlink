import { checkRequestOrigin } from '@kandlink/server/http';

import { siteConfig } from './config.server.ts';
import { logger } from './logger.server.ts';
import { requestError } from './request-error.server.ts';

import type { OriginCheckResult } from '@kandlink/server/http';
import type { MiddlewareFunction } from 'react-router';

/**
 * The website's protection against cross-site request forgery. Its only state-changing
 * requests are the language and theme switchers, which set a cookie and nothing else, and
 * it has no sessions to bind a token to. So the browser's own statement decides:
 * `Sec-Fetch-Site` must say `same-origin` and `Origin` must be the website's origin, and a
 * request that carries neither header is refused too.
 */
export const originCheckMiddleware: MiddlewareFunction<Response> = ({ request }, next) => {
  if (isSafeMethod(request.method)) {
    return next();
  }
  const result = checkOrigin(request);
  if (result !== 'ok') {
    logRejection(request, result);
    throw requestError(request, 403);
  }
  return next();
};

/**
 * React Router itself rejects actions whose `Origin` does not match the request URL, with a
 * plain 400 before any middleware runs, and reports that to `handleError`. Such requests are
 * forgery attempts or broken clients, not errors of the website: they are logged like the
 * middleware's own rejections. Returns `false` when the origin looks right, so a real
 * misconfiguration (for example a proxy that rewrites the host) is still logged as an error.
 */
export function logFrameworkOriginRejection(request: Request): boolean {
  if (isSafeMethod(request.method)) {
    return false;
  }
  const result = checkOrigin(request);
  if (result === 'ok') {
    return false;
  }
  logRejection(request, result);
  return true;
}

function checkOrigin(request: Request): OriginCheckResult {
  return checkRequestOrigin(request.headers, siteConfig.origins.site, { requireHeaders: true });
}

function isSafeMethod(method: string): boolean {
  return ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}

/** Method, path and reason only: never the query string or the request's cookies. */
function logRejection(request: Request, reason: Exclude<OriginCheckResult, 'ok'>): void {
  logger.warn(
    { method: request.method, path: new URL(request.url).pathname, reason },
    'Cross-origin request refused',
  );
}
