import { resolveClientAddress } from '@kandlink/server';

import type { RedirectHandler } from './handler.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface NodeListenerOptions {
  readonly handler: RedirectHandler;
  readonly trustedHops: number;
  readonly onError: (error: unknown) => void;
}

/** Connects the handler to `node:http`. Request bodies are never read. */
export function createNodeListener({ handler, trustedHops, onError }: NodeListenerOptions) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value !== undefined) {
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      }
    }
    const method = request.method ?? 'GET';
    handler({
      method,
      target: request.url ?? '/',
      headers,
      clientAddress: resolveClientAddress({
        socketAddress: request.socket.remoteAddress,
        forwardedFor: headers.get('x-forwarded-for'),
        trustedHops,
      }),
    })
      .then(({ status, headers: responseHeaders, body }) => {
        const bytes = typeof body === 'string' ? Buffer.from(body) : body;
        response.writeHead(status, { ...responseHeaders, 'Content-Length': bytes.byteLength });
        response.end(method === 'HEAD' ? undefined : bytes);
      })
      .catch((error: unknown) => {
        onError(error);
        if (!response.headersSent) {
          response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        response.end('Internal Server Error\n');
      });
  };
}
