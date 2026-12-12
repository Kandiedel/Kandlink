import { PassThrough } from 'node:stream';

import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import { ServerRouter } from 'react-router';

import { cspNonceContext } from './lib/csp-nonce.ts';

import type { RenderToPipeableStreamOptions } from 'react-dom/server';
import type { EntryContext, RouterContextProvider } from 'react-router';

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
  // never be served from a shared cache and are revalidated on every visit.
  responseHeaders.set('Cache-Control', 'private, no-cache');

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
        onError() {
          statusCode = 500;
        },
      },
    );

    timeoutId = setTimeout(abort, streamTimeout + 1000);
  });
}
