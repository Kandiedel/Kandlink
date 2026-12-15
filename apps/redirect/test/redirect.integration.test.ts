import { randomUUID } from 'node:crypto';

import {
  createBlockedDomainList,
  createBlockedDomainService,
  createLinkModerationService,
  createLinkService,
  createRedirectResolver,
} from '@kandlink/core';
import { RecordingMailQueue } from '@kandlink/core/testing';
import {
  createBlockedDomainLookup,
  createBlockedDomainRepository,
  createBlockedDomainSource,
  createClickWriter,
  createDatabase,
  createLinkModerationRepository,
  createLinkRepository,
  createRedirectTargetSource,
  schema,
} from '@kandlink/db';
import { startTestDatabase } from '@kandlink/db/testing';
import { createValkeyClient } from '@kandlink/rate-limit';
import { startTestValkey } from '@kandlink/rate-limit/testing';
import { createValkeyLinkCache, linkCacheKey } from '@kandlink/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createClickBuffer } from '../src/click-buffer.ts';
import { createDailySalts, createValkeySaltStore, dailySaltSeconds } from '../src/daily-salt.ts';
import { createRedirectHandler } from '../src/handler.ts';

import { assets, FakeRateLimiter, site } from './support.ts';

import type { ClickBuffer } from '../src/click-buffer.ts';
import type {
  AccountUser,
  BlockedDomainList,
  BlockedDomainService,
  LinkModerationService,
  LinkService,
} from '@kandlink/core';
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
let clicks: ClickBuffer;
let send: (code: string, headers?: Headers) => ReturnType<ReturnType<typeof createRedirectHandler>>;
const cacheErrors: unknown[] = [];
let moderation: LinkModerationService;
let domains: BlockedDomainService;
let blockedDomains: BlockedDomainList;
const domainErrors: unknown[] = [];

beforeAll(async () => {
  [database, valkey] = await Promise.all([startTestDatabase(), startTestValkey()]);
  client = createValkeyClient(valkey.url, { onError: () => undefined });
  await client.connect();
  app = createDatabase({ url: database.appUrl, applicationName: 'test-web' });
  redirect = createDatabase({ url: database.redirectUrl, applicationName: 'test-redirect' });
  const cache = createValkeyLinkCache(client);
  links = createLinkService({
    links: createLinkRepository(app.db),
    listedDomains: createBlockedDomainLookup(app.db),
    policy: { ownHostnames: site.ownHostnames, blockedDomains: [] },
    cache,
    onCacheError: (error) => {
      cacheErrors.push(error);
    },
  });
  moderation = createLinkModerationService({
    moderation: createLinkModerationRepository(app.db),
    mail: new RecordingMailQueue(),
    cache,
    onCacheError: (error) => {
      cacheErrors.push(error);
    },
  });
  domains = createBlockedDomainService({
    domains: createBlockedDomainRepository(app.db),
    ownHostnames: site.ownHostnames,
  });
  // Read with the redirect service's own role, as in production.
  blockedDomains = createBlockedDomainList({
    source: createBlockedDomainSource(redirect.db),
    configured: [],
    onError: (error) => {
      domainErrors.push(error);
    },
  });
  clicks = createClickBuffer({
    writer: createClickWriter(redirect.db),
    salts: createDailySalts({
      store: createValkeySaltStore(client),
      onUnavailable: (error) => {
        cacheErrors.push(error);
      },
    }),
    logger: { warn: () => undefined, error: () => undefined },
  });
  const handler = createRedirectHandler({
    site,
    assets,
    clicks,
    rateLimiter: new FakeRateLimiter(),
    resolve: createRedirectResolver({
      // The redirect service's own database role, as in production.
      source: createRedirectTargetSource(redirect.db),
      blockedDomains,
      cache,
      onCacheError: (error) => {
        cacheErrors.push(error);
      },
    }),
    logger: { warn: () => undefined, error: () => undefined },
  });
  send = (code, headers = new Headers()) =>
    handler({ method: 'GET', target: `/${code}`, headers, clientAddress: '203.0.113.7' });
});

afterAll(async () => {
  blockedDomains.close();
  await clicks.close();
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
    expect(await client.exists(linkCacheKey(link.code))).toBe(1);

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

  it('stops a blocked link at once and lets it go again once the block is lifted', async () => {
    const user = await createUser();
    const admin: AccountUser = { ...(await createUser()), role: 'admin' };
    const link = await links.create(user, { targetUrl: 'https://example.org/phish' });
    expect((await send(link.code)).status).toBe(302);
    expect(await client.exists(linkCacheKey(link.code))).toBe(1);

    await moderation.block(admin, link.id, { reason: 'phishing', note: '' });
    const blocked = await send(link.code);
    expect(blocked.status).toBe(410);
    expect(blocked.headers['Location']).toBeUndefined();

    await moderation.unblock(admin, link.id, { note: '' });
    expect((await send(link.code)).headers['Location']).toBe('https://example.org/phish');
    expect(cacheErrors).toEqual([]);
  });

  it('stops links to a domain once an admin lists it, and lets them go once it is removed', async () => {
    const user = await createUser();
    const admin: AccountUser = { ...(await createUser()), role: 'admin' };
    const domain = `${randomUUID().slice(0, 8)}.listed.example`;
    const link = await links.create(user, { targetUrl: `https://www.${domain}/offer` });
    expect((await send(link.code)).status).toBe(302);

    await domains.add(admin, { domain, reason: 'malware', note: '' });
    // The service reads the list every minute; the test does not wait for that.
    await blockedDomains.refresh();
    const blocked = await send(link.code);
    expect(blocked.status).toBe(410);
    expect(blocked.headers['Location']).toBeUndefined();

    const [entry] = (await domains.list(admin, { search: domain, page: 1 })).domains;
    await domains.remove(admin, entry?.id ?? '');
    await blockedDomains.refresh();
    expect((await send(link.code)).headers['Location']).toBe(`https://www.${domain}/offer`);
    expect(domainErrors).toEqual([]);
  });

  it('forgets a cached "unknown" when a link with that alias is created', async () => {
    const user = await createUser();
    const alias = `launch-${randomUUID().slice(0, 8)}`;
    expect((await send(alias)).status).toBe(404);
    expect(await client.exists(linkCacheKey(alias))).toBe(1);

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
    await client.del(linkCacheKey(link.code));
    expect((await send(link.code)).status).toBe(410);
  });

  it('records clicks with the redirect role and a salt shared through Valkey', async () => {
    const user = await createUser();
    const link = await links.create(user, { targetUrl: 'https://example.org/counted' });
    const browser = new Headers({
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      Referer: 'https://news.example.org/story?id=1',
    });
    await send(link.code, browser);
    await send(link.code, browser);
    await send(link.code, new Headers({ 'User-Agent': 'curl/8.11.0' }));
    await clicks.flush();

    const { rows } = await app.pool.query<{
      referrer_host: string | null;
      device_type: string;
      browser: string | null;
      os: string | null;
      country: string | null;
      visitor_hash: Buffer;
    }>(
      'SELECT referrer_host, device_type, browser, os, country, visitor_hash FROM clicks WHERE link_id = $1',
      [link.id],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      referrer_host: 'news.example.org',
      device_type: 'desktop',
      browser: 'Firefox',
      os: 'Windows',
      country: null,
    });
    // Same visitor on the same day: same hash, so one unique visitor.
    expect(rows[0]?.visitor_hash.equals(rows[1]?.visitor_hash ?? Buffer.alloc(0))).toBe(true);

    const day = new Date().toISOString().slice(0, 10);
    const ttl = await client.ttl(`visitor-salt:v1:${day}`);
    expect(ttl).toBeGreaterThan(dailySaltSeconds - 10);
    expect(ttl).toBeLessThanOrEqual(dailySaltSeconds);
    expect(cacheErrors).toEqual([]);
  });
});
