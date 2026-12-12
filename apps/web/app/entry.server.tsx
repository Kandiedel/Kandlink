import { PassThrough } from 'node:stream';

import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import { isRouteErrorResponse, ServerRouter } from 'react-router';

import { cspNonceContext } from './lib/csp-nonce.ts';
import { logFrameworkOriginRejection } from './lib/csrf.server.ts';
import { logger } from './lib/logger.server.ts';
import { currentSessionContext } from './lib/session.server.ts';

import type { RenderToPipeableStreamOptions } from 'react-dom/server';
import type { EntryContext, HandleErrorFunction, RouterContextProvider } from 'react-router';

/** Read by the app server (server/build.ts), which fills them in for every request. */
export { clientAddressContext } from './lib/client-address.ts';
export { rateLimiterContext } from './lib/rate-limit.server.ts';
export { authServicesContext } from './lib/session.server.ts';

/** Rendering is aborted after this time so that pending boundaries can still flush. */
export const streamTimeout = 5_000;

/**
 * Renders documents. Based on React Router's default entry, plus the CSP nonce: React and
 * React Router put it on every inline and module script, and nothing else may run.
 */
export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
): Promise<Response> {
  const nonce = loadContext.get(cspNonceContext);
  // Documents depend on cookies (language, theme) and carry a one-time nonce, so they must
  // never be served from a shared cache and are revalidated on every visit. Pages of a
  // signed-in account are not stored at all, not even in the browser's back/forward cache
  // on a shared computer.
  const signedIn = loadContext.get(currentSessionContext) !== null;
  responseHeaders.set('Cache-Control', signedIn ? 'no-store' : 'private, no-cache');

  if (request.method.toUpperCase() === 'HEAD') {
    return Promise.resolve(
      new Response(null, { status: responseStatusCode, headers: responseHeaders }),
    );
  }

  // Crawlers get the complete document instead of a streamed shell.
  const userAgent = request.headers.get('user-agent');
  const readyOption: keyof RenderToPipeableStreamOptions =
    (userAgent !== null && isbot(userAgent)) || routerContext.isSpaMode
      ? 'onAllReady'
      : 'onShellReady';

  return new Promise((resolve, reject) => {
    let statusCode = responseStatusCode;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} nonce={nonce} />,
      {
        nonce,
        [readyOption]() {
          const body = new PassThrough({
            final(callback) {
              clearTimeout(timeoutId);
              timeoutId = undefined;
              callback();
            },
          });
          responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
          pipe(body);
          resolve(
            new Response(createReadableStreamFromReadable(body), {
              headers: responseHeaders,
              status: statusCode,
            }),
          );
        },
        onShellError(error: unknown) {
          reject(
            error instanceof Error
              ? error
              : new Error('Rendering the shell failed', { cause: error }),
          );
        },
        onError(error: unknown) {
          statusCode = 500;
          logError(error, request);
        },
      },
    );

    timeoutId = setTimeout(abort, streamTimeout + 1000);
  });
}

/**
 * Called by React Router for every unexpected error in loaders, actions and rendering. The
 * page only ever shows a generic message; the details go to the (redacted) log.
 */
export const handleError: HandleErrorFunction = (error, { request, context }) => {
  // A client that disconnects aborts its request: that is not an error of the app.
  if (request.signal.aborted || isRouteErrorResponse(error)) {
    return;
  }
  if (logFrameworkOriginRejection(request, context)) {
    return;
  }
  logError(error, request);
};

/** Logs method and path only: query strings can carry tokens and are never logged. */
function logError(error: unknown, request: Request): void {
  const { pathname } = new URL(request.url);
  logger.error({ err: error, method: request.method, path: pathname }, 'Unhandled error');
}
