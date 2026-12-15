import { readCookie } from '@kandlink/i18n';
import { checkRequestOrigin } from '@kandlink/server/http';
import { InvalidEnvironmentError, parseEnv, requiredString } from '@kandlink/site-config';
import { createContext } from 'react-router';
import { z } from 'zod';

import { clientAddressContext } from './client-address.ts';
import { siteConfig } from './config.server.ts';
import { csrfFieldName } from './csrf.ts';
import {
  createCsrfSeed,
  createCsrfToken,
  csrfCookieName,
  isCsrfSeed,
  isSafeMethod,
  serializeCsrfCookie,
  verifyCsrfToken,
} from './csrf-token.server.ts';
import { logger } from './logger.server.ts';
import { requestError } from './request-error.server.ts';
import { sessionBinding } from './session.server.ts';

import type { EnvSource, NodeEnvironment } from '@kandlink/site-config';
import type { MiddlewareFunction, RouterContextProvider } from 'react-router';

const minimumSecretLength = 32;

const csrfEnvSchema = z.object({
  CSRF_SECRET: requiredString.pipe(
    z
      .string()
      .min(
        minimumSecretLength,
        `must be at least ${String(minimumSecretLength)} characters (openssl rand -base64 32)`,
      ),
  ),
});

/**
 * Reads the key that signs CSRF tokens. Production refuses the `change-me` placeholders of
 * `.env.example`, because a known key would let anyone create valid tokens.
 */
export function loadCsrfSecret(source: EnvSource, environment: NodeEnvironment): string {
  const secret = parseEnv(csrfEnvSchema, source).CSRF_SECRET;
  if (environment === 'production' && secret.startsWith('change-me')) {
    throw new InvalidEnvironmentError(['CSRF_SECRET: must not be the placeholder value']);
  }
  return secret;
}

/** The CSRF token of the current request, for the hidden field in every form. */
export const csrfTokenContext = createContext<string>();

const secret = loadCsrfSecret(process.env, siteConfig.environment);
const appOrigin = siteConfig.origins.app;
const https = new URL(appOrigin).protocol === 'https:';
const cookieName = csrfCookieName(https);

type CsrfFailure =
  Exclude<ReturnType<typeof checkRequestOrigin>, 'ok'> | 'missing-cookie' | 'invalid-token';

/**
 * Two independent layers against cross-site request forgery for every request that is not
 * GET, HEAD or OPTIONS: the origin headers, then a signed token that must match the seed in
 * the visitor's cookie (signed double-submit). Failures get the 403 error page.
 */
export const csrfMiddleware: MiddlewareFunction<Response> = async ({ request, context }, next) => {
  const cookieSeed = readCookie(request.headers.get('cookie'), cookieName);
  const hasSeed = isCsrfSeed(cookieSeed);
  const seed = hasSeed ? cookieSeed : createCsrfSeed();
  const binding = sessionBinding(context);
  context.set(csrfTokenContext, createCsrfToken(secret, seed, binding));

  if (!isSafeMethod(request.method)) {
    const failure = await findFailure(request, hasSeed ? seed : undefined, binding);
    if (failure !== undefined) {
      logCsrfFailure(request, context, failure);
      throw requestError(request, 403);
    }
  }

  const response = await next();
  if (!hasSeed) {
    response.headers.append('Set-Cookie', serializeCsrfCookie(seed, https));
  }
  return response;
};

async function findFailure(
  request: Request,
  seed: string | undefined,
  binding: string,
): Promise<CsrfFailure | undefined> {
  const origin = checkRequestOrigin(request.headers, appOrigin);
  if (origin !== 'ok') {
    return origin;
  }
  if (seed === undefined) {
    return 'missing-cookie';
  }
  const token = await readFormToken(request);
  return verifyCsrfToken(secret, seed, binding, token) ? undefined : 'invalid-token';
}

/** Reads the token from a copy of the body, so the action can still read the original. */
async function readFormToken(request: Request): Promise<unknown> {
  try {
    return (await request.clone().formData()).get(csrfFieldName);
  } catch {
    return undefined;
  }
}

/**
 * React Router itself rejects actions whose `Origin` does not match the request URL, with a
 * plain 400 before any middleware runs, and reports that to `handleError`. Such requests are
 * forgery attempts or broken clients, not app errors: they are logged like the middleware's
 * own rejections. Returns `false` when the origin looks right, so a real misconfiguration
 * (for example a proxy that rewrites the host) is still logged as an error.
 */
export function logFrameworkOriginRejection(
  request: Request,
  context: Readonly<RouterContextProvider>,
): boolean {
  if (isSafeMethod(request.method)) {
    return false;
  }
  const result = checkRequestOrigin(request.headers, appOrigin);
  if (result === 'ok') {
    return false;
  }
  logCsrfFailure(request, context, result);
  return true;
}

/**
 * Method, path, reason and the client address (truncated by the logger) only: never the
 * token, the cookie or the query string.
 */
function logCsrfFailure(
  request: Request,
  context: Readonly<RouterContextProvider>,
  reason: CsrfFailure,
): void {
  logger.warn(
    {
      method: request.method,
      path: new URL(request.url).pathname,
      ip: context.get(clientAddressContext),
      reason,
    },
    'CSRF check failed',
  );
}
