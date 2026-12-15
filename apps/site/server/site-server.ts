import { createBodyLimit } from '@kandlink/server/http';
import { createReactRouterListener } from '@kandlink/server/react-router';
import { RouterContextProvider } from 'react-router';

import type { StaticFileHandler } from '@kandlink/server/http';
import type { RequestListener } from 'node:http';
import type { ServerBuild } from 'react-router';

/**
 * Largest request body the website accepts. Its only forms are the language and theme
 * switchers, which send well under a hundred bytes.
 */
export const maxRequestBodyBytes = 4 * 1024;

export interface SiteServerOptions {
  /** Loads the server build: once in production, per request in development (hot reload). */
  readonly loadBuild: () => Promise<ServerBuild>;
  readonly mode: 'development' | 'production';
  /** The website's public origin (`SITE_ORIGIN`), see `ReactRouterListenerOptions.origin`. */
  readonly origin: string;
  /** Serves the client build; omitted in development, where Vite serves it. */
  readonly staticFiles?: StaticFileHandler | undefined;
  /** Called with errors no layer below handled; the visitor gets a plain 500. */
  readonly onError: (error: unknown) => void;
}

/**
 * The website's HTTP entry point: body size limit, static files, then React Router, with the
 * security headers on every response. The website keeps no state, so the requests' context
 * holds nothing.
 */
export function createSiteRequestListener(options: SiteServerOptions): RequestListener {
  return createReactRouterListener({
    loadBuild: options.loadBuild,
    mode: options.mode,
    origin: options.origin,
    bodyLimit: createBodyLimit(maxRequestBodyBytes),
    staticFiles: options.staticFiles,
    createContext: () => Promise.resolve(new RouterContextProvider()),
    onError: options.onError,
  });
}
