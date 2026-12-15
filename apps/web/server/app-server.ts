import { resolveClientAddress } from '@kandlink/server';
import { createBodyLimit } from '@kandlink/server/http';
import { createReactRouterListener } from '@kandlink/server/react-router';
import { RouterContextProvider } from 'react-router';

import { appContextsOf } from './build.ts';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { StaticFileHandler } from '@kandlink/server/http';
import type { RequestListener } from 'node:http';
import type { ServerBuild } from 'react-router';

/**
 * Largest request body the app accepts. Its forms send a few hundred bytes; long target
 * URLs stay far below this.
 */
export const maxRequestBodyBytes = 64 * 1024;

export interface AppServerOptions {
  /** Loads the server build: once in production, per request in development (hot reload). */
  readonly loadBuild: () => Promise<ServerBuild>;
  readonly mode: 'development' | 'production';
  /** The app's public origin (`APP_ORIGIN`), see `ReactRouterListenerOptions.origin`. */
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
 * limiter, then React Router, with the security headers on every response.
 */
export function createAppRequestListener(options: AppServerOptions): RequestListener {
  return createReactRouterListener({
    loadBuild: options.loadBuild,
    mode: options.mode,
    origin: options.origin,
    bodyLimit: createBodyLimit(maxRequestBodyBytes),
    staticFiles: options.staticFiles,
    createContext: (request, socketAddress) => createLoadContext(options, request, socketAddress),
    onError: options.onError,
  });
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
