import { createRequestListener } from '@remix-run/node-fetch-server';
import { createRequestHandler } from 'react-router';

import { plainResponse } from '../http/body-limit.ts';
import {
  applyBaseSecurityHeaders,
  resourceContentSecurityPolicy,
} from '../http/security-headers.ts';

import type { BodyLimit } from '../http/body-limit.ts';
import type { StaticFileHandler } from '../http/static-files.ts';
import type { ClientAddress } from '@remix-run/node-fetch-server';
import type { RequestListener } from 'node:http';
import type { RouterContextProvider, ServerBuild } from 'react-router';

export interface ReactRouterListenerOptions {
  /** Loads the server build: once in production, per request in development (hot reload). */
  readonly loadBuild: () => Promise<ServerBuild>;
  readonly mode: 'development' | 'production';
  /**
   * The app's public origin. Every request URL is built from it, whatever the `Host` header
   * says, so links, redirects and React Router's own origin check always see the public
   * https address even behind a reverse proxy.
   */
  readonly origin: string;
  /** Refuses bodies the app never needs before anything reads them. */
  readonly bodyLimit: BodyLimit;
  /** Serves the client build; omitted in development, where Vite serves it. */
  readonly staticFiles?: StaticFileHandler | undefined;
  /** The request's context for React Router: services and the client's socket address. */
  readonly createContext: (
    request: Request,
    socketAddress: string,
  ) => Promise<RouterContextProvider>;
  /** Called with errors no layer below handled; the visitor gets a plain 500. */
  readonly onError: (error: unknown) => void;
}

/**
 * The HTTP entry point of a React Router app: body size limit, static files, then React
 * Router. Every response, including the plain ones produced below React Router, leaves with
 * the security headers.
 */
export function createReactRouterListener(options: ReactRouterListenerOptions): RequestListener {
  const { host, protocol } = new URL(options.origin);
  const https = protocol === 'https:';
  const handleRequest = createRequestHandler(options.loadBuild, options.mode);

  return createRequestListener(
    async (request: Request, client: ClientAddress) => {
      const response =
        options.bodyLimit(request) ??
        options.staticFiles?.(request) ??
        (await handleRequest(request, await options.createContext(request, client.address)));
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
