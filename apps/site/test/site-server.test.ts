// Runs the website behind the real HTTP server, so these tests cover what the server adds:
// fixed public origin, body limit, static files and headers on every reply.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStaticFileHandler } from '@kandlink/server/http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createSiteRequestListener, maxRequestBodyBytes } from '../server/site-server.ts';

import { startTestSite, testSiteOrigin } from './support/test-app.ts';

import type { TestSite } from './support/test-app.ts';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let site: TestSite;
let server: Server;
let base: string;
let staticRoot: string;
const errors: unknown[] = [];

beforeAll(async () => {
  site = await startTestSite();
  staticRoot = mkdtempSync(join(tmpdir(), 'site-server-'));
  mkdirSync(join(staticRoot, 'assets'));
  writeFileSync(join(staticRoot, 'assets', 'site-Ab12.css'), 'body{}');
  server = createServer(
    createSiteRequestListener({
      loadBuild: site.loadBuild,
      mode: 'development',
      origin: testSiteOrigin,
      staticFiles: createStaticFileHandler(staticRoot),
      onError: (error) => errors.push(error),
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test server has no TCP address');
  }
  base = `http://127.0.0.1:${String((address satisfies AddressInfo).port)}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  await site.close();
  rmSync(staticRoot, { recursive: true, force: true });
});

describe('site server', () => {
  it('builds absolute URLs from the configured origin, whatever the Host header says', async () => {
    const html = await (await fetch(`${base}/imprint`)).text();
    expect(html).toContain(`<link rel="canonical" href="${testSiteOrigin}/imprint"/>`);
  });

  it('serves files of the client build with the strict resource policy', async () => {
    const response = await fetch(`${base}/assets/site-Ab12.css`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('refuses bodies larger than the switcher forms need, before reading them', async () => {
    const response = await fetch(`${base}/preferences`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: testSiteOrigin },
      body: 'a'.repeat(maxRequestBodyBytes + 1),
    });
    expect(response.status).toBe(413);
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(errors).toEqual([]);
  });
});
