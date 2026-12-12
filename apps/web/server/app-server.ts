import { createRequestListener } from '@remix-run/node-fetch-server';
import { createRequestHandler, RouterContextProvider } from 'react-router';

import {
  applyBaseSecurityHeaders,
  resourceContentSecurityPolicy,
} from '../app/lib/security-headers.server.ts';

import { appContextsOf } from './build.ts';
import { resolveClientAddress } from './client-address.ts';
import { plainResponse, rejectOversizedBody } from './request-limits.ts';

import type { StaticFileHandler } from './static-files.ts';
import type { AuthServices } from '../app/lib/session.server.ts';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { ClientAddress } from '@remix-run/node-fetch-server';
import type { RequestListener } from 'node:http';
import type { ServerBuild } from 'react-router';

export interface AppServerOptions {
  /** Loads the server build: once in production, per request in development (hot reload). */
  readonly loadBuild: () => Promise<ServerBuild>;
  readonly mode: 'development' | 'production';
  /**
   * The app's public origin (`APP_ORIGIN`). Every request URL is built from it, whatever
   * the `Host` header says, so links, redirects and React Router's own origin check always
   * see the public https address even behind a reverse proxy.
   */
  readonly origin: string;
  /** `TRUST_PROXY_HOPS`, see `resolveClientAddress`. */
  readonly trustedHops: number;
  /** Counts requests against the app's rate limits (Valkey). */
  readonly rateLimiter: RateLimiter;
  /** Accounts and sessions (PostgreSQL). */
  readonly authServices: AuthServices;
  /** Serves the client build; omitted in development, where Vite serves it. */
  readonly staticFiles?: StaticFileHandler | undefined;
  /** Called with errors no layer below handled; the visitor gets a plain 500. */
  readonly onError: (error: unknown) => void;
}

/**
 * The app's HTTP entry point: body size limit, static files, client address and rate
 * limiter, then React Router. Every response, including the plain ones produced below
 * React Router, leaves with the security headers.
 */
export function createAppRequestListener(options: AppServerOptions): RequestListener {
  const { host, protocol } = new URL(options.origin);
  const https = protocol === 'https:';
  const handleRequest = createRequestHandler(options.loadBuild, options.mode);

  return createRequestListener(
    async (request: Request, client: ClientAddress) => {
      const response =
        rejectOversizedBody(request) ??
        options.staticFiles?.(request) ??
        (await handleRequest(request, await createLoadContext(options, request, client.address)));
      return withSecurityHeaders(response, https);
    },
    {
      host,
      protocol,
      onError(error) {
        options.onError(error);
        return withSecurityHeaders(plainResponse(500, 'Internal Server Error'), https);
      },
    },
  );
}

export async function createLoadContext(
  options: AppServerOptions,
  request: Request,
  socketAddress: string,
): Promise<RouterContextProvider> {
  const context = new RouterContextProvider();
  const clientAddress = resolveClientAddress({
    socketAddress,
    forwardedFor: request.headers.get('x-forwarded-for'),
    trustedHops: options.trustedHops,
  });
  const contexts = appContextsOf(await options.loadBuild());
  context.set(contexts.clientAddress, clientAddress);
  context.set(contexts.rateLimiter, options.rateLimiter);
  context.set(contexts.authServices, options.authServices);
  return context;
}

/** Responses of the app already carry its page policy; everything else gets the strict one. */
function withSecurityHeaders(response: Response, https: boolean): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('content-security-policy')) {
    headers.set('Content-Security-Policy', resourceContentSecurityPolicy);
  }
  applyBaseSecurityHeaders(headers, { https });
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
