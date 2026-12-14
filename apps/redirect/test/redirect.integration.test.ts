import { randomUUID } from 'node:crypto';

import { createLinkService, createRedirectResolver } from '@kandlink/core';
import {
  createDatabase,
  createLinkRepository,
  createRedirectTargetSource,
  schema,
} from '@kandlink/db';
import { startTestDatabase } from '@kandlink/db/testing';
import { createValkeyClient } from '@kandlink/rate-limit';
import { startTestValkey } from '@kandlink/rate-limit/testing';
import { createValkeyLinkCache } from '@kandlink/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createRedirectHandler } from '../src/handler.ts';

import { assets, FakeRateLimiter, site } from './support.ts';

import type { AccountUser, LinkService } from '@kandlink/core';
import type { DatabaseConnection } from '@kandlink/db';
import type { TestDatabase } from '@kandlink/db/testing';
import type { ValkeyClient } from '@kandlink/rate-limit';
import type { TestValkey } from '@kandlink/rate-limit/testing';

let database: TestDatabase;
let valkey: TestValkey;
let client: ValkeyClient;
let app: DatabaseConnection;
let redirect: DatabaseConnection;
let links: LinkService;
let send: (code: string) => ReturnType<ReturnType<typeof createRedirectHandler>>;
const cacheErrors: unknown[] = [];

beforeAll(async () => {
  [database, valkey] = await Promise.all([startTestDatabase(), startTestValkey()]);
  client = createValkeyClient(valkey.url, { onError: () => undefined });
  await client.connect();
  app = createDatabase({ url: database.appUrl, applicationName: 'test-web' });
  redirect = createDatabase({ url: database.redirectUrl, applicationName: 'test-redirect' });
  const cache = createValkeyLinkCache(client);
  links = createLinkService({
    links: createLinkRepository(app.db),
    policy: { ownHostnames: site.ownHostnames, blockedDomains: [] },
    cache,
    onCacheError: (error) => {
      cacheErrors.push(error);
    },
  });
  const handler = createRedirectHandler({
    site,
    assets,
    rateLimiter: new FakeRateLimiter(),
    resolve: createRedirectResolver({
      // The redirect service's own database role, as in production.
      source: createRedirectTargetSource(redirect.db),
      cache,
      onCacheError: (error) => {
        cacheErrors.push(error);
      },
    }),
    logger: { warn: () => undefined, error: () => undefined },
  });
  send = (code) =>
    handler({ method: 'GET', target: `/${code}`, headers: new Headers(), clientAddress: null });
});

afterAll(async () => {
  client.destroy();
  await Promise.all([app.close(), redirect.close()]);
  await Promise.all([database.stop(), valkey.stop()]);
});

async function createUser(): Promise<AccountUser> {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await app.db
    .insert(schema.users)
    .values({
      email: `go-${suffix}@example.com`,
      username: `go_${suffix}`,
      passwordHash: '!',
      emailVerifiedAt: new Date(),
    })
    .returning();
  if (user === undefined) {
    throw new Error('user was not created');
  }
  return user;
}

describe('redirect service with PostgreSQL and Valkey', () => {
  it('redirects a new link and follows every change the web app makes', async () => {
    const user = await createUser();
    const link = await links.create(user, { targetUrl: 'https://example.org/first' });

    const first = await send(link.code);
    expect(first.status).toBe(302);
    expect(first.headers['Location']).toBe('https://example.org/first');
    // The answer is cached now; a change must not wait for the cache to expire.
    expect(await client.exists(`link-cache:v1:${link.code}`)).toBe(1);

    await links.update(user, link.id, { targetUrl: 'https://example.org/second' });
    expect((await send(link.code)).headers['Location']).toBe('https://example.org/second');

    await links.update(user, link.id, { status: 'disabled' });
    expect((await send(link.code)).status).toBe(404);

    await links.update(user, link.id, { status: 'active' });
    expect((await send(link.code)).status).toBe(302);

    await links.delete(user, link.id);
    expect((await send(link.code)).status).toBe(404);
    expect(cacheErrors).toEqual([]);
  });

  it('forgets a cached "unknown" when a link with that alias is created', async () => {
    const user = await createUser();
    const alias = `launch-${randomUUID().slice(0, 8)}`;
    expect((await send(alias)).status).toBe(404);
    expect(await client.exists(`link-cache:v1:${alias}`)).toBe(1);

    await links.create(user, { targetUrl: 'https://example.org/launch', alias });
    const response = await send(alias);
    expect(response.status).toBe(302);
    expect(response.headers['Location']).toBe('https://example.org/launch');
  });

  it('answers expired links with 410', async () => {
    const user = await createUser();
    const link = await links.create(user, {
      targetUrl: 'https://example.org/old',
      expiresAt: new Date(Date.now() + 60_000),
    });
    // Saving an expiry in the past is refused, so the link expires the way time would do it.
    await app.pool.query(
      "UPDATE links SET expires_at = now() - interval '1 minute' WHERE id = $1",
      [link.id],
    );
    await client.del(`link-cache:v1:${link.code}`);
    expect((await send(link.code)).status).toBe(410);
  });
});
