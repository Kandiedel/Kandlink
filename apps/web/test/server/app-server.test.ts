// Runs the app behind the real HTTP server, so these tests cover what the server adds:
// fixed public origin, client address, body limit, static files and headers on every reply.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAppRequestListener, createLoadContext } from '../../server/app-server.ts';
import { appContextsOf } from '../../server/build.ts';
import { createStaticFileHandler } from '../../server/static-files.ts';
import { createTestAuth } from '../support/auth.ts';
import { startTestApp, testAppOrigin } from '../support/test-app.ts';

import type { AppServerOptions } from '../../server/app-server.ts';
import type { RateLimitDecision, RateLimiter } from '@kandlink/rate-limit';
import type { TestApp } from '../support/test-app.ts';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let app: TestApp;
let server: Server;
let port: number;
let staticRoot: string;
let options: AppServerOptions;
const errors: unknown[] = [];

/** Records which rule was checked for which subject, and answers with `nextDecision`. */
const rateLimitChecks: string[] = [];
let nextDecision: RateLimitDecision = { allowed: true, remaining: 59 };
const rateLimiter: RateLimiter = {
  check(rule, subject) {
    rateLimitChecks.push(`${rule.name} ${subject}`);
    return Promise.resolve(nextDecision);
  },
};

beforeAll(async () => {
  app = await startTestApp();
  staticRoot = mkdtempSync(join(tmpdir(), 'web-server-'));
  mkdirSync(join(staticRoot, 'assets'));
  writeFileSync(join(staticRoot, 'assets', 'app-Xy12.css'), 'body{}');
  options = {
    loadBuild: app.loadBuild,
    mode: 'development',
    origin: testAppOrigin,
    trustedHops: 1,
    rateLimiter,
    authServices: createTestAuth().services,
    staticFiles: createStaticFileHandler(staticRoot),
    onError: (error) => errors.push(error),
  };
  server = createServer(createAppRequestListener(options));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test server has no TCP address');
  }
  port = (address satisfies AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => {
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    }),
  );
  await app.close();
  rmSync(staticRoot, { recursive: true, force: true });
});

interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** Raw HTTP, because fetch would not send a custom Host header or a chunked body. */
function send(
  path: string,
  {
    method = 'GET',
    headers = {},
    body,
  }: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          host: `127.0.0.1:${String(port)}`,
          ...(body === undefined || 'transfer-encoding' in headers
            ? {}
            : { 'content-length': String(Buffer.byteLength(body)) }),
          ...headers,
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text });
        });
      },
    );
    request.on('error', reject);
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}

function expectBaseHeaders(headers: IncomingHttpHeaders): void {
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('same-origin');
  expect(headers['cross-origin-resource-policy']).toBe('same-origin');
  expect(headers['content-security-policy']).toBeDefined();
}

describe('app server', () => {
  it('renders the app with its own page policy', async () => {
    const response = await send('/login');
    expect(response.status).toBe(200);
    expect(response.headers['content-security-policy']).toContain("script-src 'self' 'nonce-");
    expectBaseHeaders(response.headers);
  });

  it('builds request URLs from APP_ORIGIN, whatever the Host header says', async () => {
    // React Router compares Origin with the request URL. With the configured origin, the
    // forged Host changes nothing: the request reaches the CSRF check (403, no token).
    const sameOrigin = await send('/preferences', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        origin: testAppOrigin,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'theme=dark',
    });
    expect(sameOrigin.status).toBe(403);
    const hostOrigin = await send('/preferences', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        origin: 'http://evil.example',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'theme=dark',
    });
    expect(hostOrigin.status).toBe(400);
    expectBaseHeaders(hostOrigin.headers);
    expect(hostOrigin.headers['content-security-policy']).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
  });

  it('serves static files with security headers', async () => {
    const response = await send('/assets/app-Xy12.css');
    expect(response.status).toBe(200);
    expect(response.body).toBe('body{}');
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expectBaseHeaders(response.headers);
  });

  it('refuses large or unbounded bodies before the app reads them', async () => {
    const large = await send('/preferences', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'x'.repeat(64 * 1024 + 1),
    });
    expect(large.status).toBe(413);
    expectBaseHeaders(large.headers);
    const chunked = await send('/preferences', {
      method: 'POST',
      headers: { 'transfer-encoding': 'chunked' },
      body: 'theme=dark',
    });
    expect(chunked.status).toBe(411);
  });

  it('reports nothing to the error handler for ordinary requests', () => {
    expect(errors).toEqual([]);
  });
});

describe('rate limiting', () => {
  const form = {
    method: 'POST',
    headers: {
      origin: testAppOrigin,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': '198.51.100.1, 203.0.113.7',
    },
    body: 'theme=dark',
  };

  it('counts state-changing requests per client address, not page views', async () => {
    rateLimitChecks.length = 0;
    await send('/');
    expect(rateLimitChecks).toEqual([]);
    await send('/preferences', form);
    expect(rateLimitChecks).toEqual(['web-mutation 203.0.113.7']);
  });

  /** Fetches the sign-in page like a browser and keeps the CSRF cookie and form token. */
  async function csrfHeaders(): Promise<{ cookie: string; token: string }> {
    const page = await send('/login');
    const cookie = /^csrf=[^;]+/.exec(page.headers['set-cookie']?.[0] ?? '')?.[0];
    const token = /name="csrf" value="([^"]+)"/.exec(page.body)?.[1];
    if (cookie === undefined || token === undefined) {
      throw new Error('The sign-in page did not issue a CSRF cookie and token');
    }
    return { cookie, token };
  }

  it('counts sign-in attempts per client address and per entered account', async () => {
    const { cookie, token } = await csrfHeaders();
    rateLimitChecks.length = 0;
    const body = new URLSearchParams({ csrf: token, identifier: ' Finn ', password: 'wrong' });
    const response = await send('/login', {
      ...form,
      headers: { ...form.headers, cookie },
      body: body.toString(),
    });
    expect(response.status).toBe(400);
    expect(rateLimitChecks).toEqual([
      'web-mutation 203.0.113.7',
      'sign-in-ip 203.0.113.7',
      'sign-in-account finn',
    ]);
  });

  it('counts sign-ups per client address', async () => {
    const { cookie, token } = await csrfHeaders();
    rateLimitChecks.length = 0;
    const body = new URLSearchParams({ csrf: token, email: '', username: '', password: '' });
    await send('/signup', { ...form, headers: { ...form.headers, cookie }, body: body.toString() });
    expect(rateLimitChecks).toEqual(['web-mutation 203.0.113.7', 'sign-up-ip 203.0.113.7']);
  });

  it('refuses limited requests with the 429 page and Retry-After', async () => {
    nextDecision = { allowed: false, reason: 'limited', retryAfterSeconds: 42 };
    try {
      const response = await send('/preferences', form);
      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBe('42');
      expect(response.body).toContain('>Too many requests</h1>');
      expect(response.headers['content-security-policy']).toContain("script-src 'self' 'nonce-");
      // Background submissions of JavaScript-enabled forms are refused the same way.
      const dataRequest = await send('/preferences.data', form);
      expect(dataRequest.status).toBe(429);
      expect(dataRequest.headers['retry-after']).toBe('42');
      // The root loader does not run, yet the page keeps the visitor's language and theme.
      const german = await send('/preferences', {
        ...form,
        headers: { ...form.headers, cookie: 'lang=de; theme=light' },
      });
      expect(german.body).toContain('<html lang="de" data-theme="light">');
      expect(german.body).toContain('>Zu viele Anfragen</h1>');
    } finally {
      nextDecision = { allowed: true, remaining: 59 };
    }
  });

  it('answers 503 when a strict rule cannot be checked', async () => {
    nextDecision = { allowed: false, reason: 'unavailable', retryAfterSeconds: 30 };
    try {
      const response = await send('/preferences', form);
      expect(response.status).toBe(503);
      expect(response.headers['retry-after']).toBe('30');
      expect(response.body).toContain('>Temporarily unavailable</h1>');
    } finally {
      nextDecision = { allowed: true, remaining: 59 };
    }
  });
});

describe('createLoadContext', () => {
  it('hands the client address from the trusted proxy to the app', async () => {
    const build = await app.loadBuild();
    const request = new Request(`${testAppOrigin}/`, {
      headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' },
    });
    const context = await createLoadContext(options, request, '10.0.0.2');
    const contexts = appContextsOf(build);
    expect(context.get(contexts.clientAddress)).toBe('203.0.113.7');
    expect(context.get(contexts.rateLimiter)).toBe(rateLimiter);
  });
});
