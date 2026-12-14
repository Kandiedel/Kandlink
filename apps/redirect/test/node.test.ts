import { once } from 'node:events';
import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { createNodeListener } from '../src/node.ts';

import type { RedirectHandler, RedirectRequest } from '../src/handler.ts';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function serve(handler: RedirectHandler, errors: unknown[] = []): Promise<string> {
  server = createServer(
    createNodeListener({
      handler,
      trustedHops: 1,
      onError: (error) => {
        errors.push(error);
      },
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected a TCP address');
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

describe('node listener', () => {
  it('passes method, target, headers and the client address behind one proxy', async () => {
    const requests: RedirectRequest[] = [];
    const origin = await serve((request) => {
      requests.push(request);
      return Promise.resolve({ status: 200, headers: { 'X-Test': 'yes' }, body: 'hello' });
    });
    const response = await fetch(`${origin}/launch?x=1`, {
      headers: { 'X-Forwarded-For': '198.51.100.4', 'Accept-Language': 'de' },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-test')).toBe('yes');
    expect(response.headers.get('content-length')).toBe('5');
    expect(await response.text()).toBe('hello');
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.target).toBe('/launch?x=1');
    expect(requests[0]?.headers.get('accept-language')).toBe('de');
    expect(requests[0]?.clientAddress).toBe('198.51.100.4');
  });

  it('sends no body for HEAD but keeps its length', async () => {
    const origin = await serve(() =>
      Promise.resolve({ status: 200, headers: {}, body: new Uint8Array([1, 2, 3]) }),
    );
    const response = await fetch(origin, { method: 'HEAD' });
    expect(response.headers.get('content-length')).toBe('3');
    expect(await response.text()).toBe('');
  });

  it('answers 500 and reports the error when the handler fails', async () => {
    const errors: unknown[] = [];
    const origin = await serve(() => Promise.reject(new Error('boom')), errors);
    const response = await fetch(origin);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error\n');
    expect(errors).toHaveLength(1);
  });
});
