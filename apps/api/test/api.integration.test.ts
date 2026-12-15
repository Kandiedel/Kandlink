import { randomUUID } from 'node:crypto';

import {
  createApiKeyAuthenticator,
  createApiKeyService,
  createLinkService,
  createLinkStatisticsService,
  digestApiKey,
} from '@kandlink/core';
import { RecordingMailQueue } from '@kandlink/core/testing';
import {
  createApiKeyAuthRepository,
  createApiKeyRepository,
  createBlockedDomainLookup,
  createClickStatisticsRepository,
  createDatabase,
  createLinkRepository,
  schema,
} from '@kandlink/db';
import { startTestDatabase } from '@kandlink/db/testing';
import { createRateLimiter, createValkeyClient, valkeyScriptRunner } from '@kandlink/rate-limit';
import { startTestValkey } from '@kandlink/rate-limit/testing';
import {
  createValkeyLinkCache,
  linkCacheKey,
  linkCacheSeconds,
  linkCreationKeyPrefix,
  linkCreationRule,
} from '@kandlink/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createApiApp } from '../src/app.ts';
import { createOpenApiDocument } from '../src/openapi.ts';
import { linkSchema } from '../src/schemas.ts';

import type { AccountUser, ApiKeyService, LinkService } from '@kandlink/core';
import type { DatabaseConnection } from '@kandlink/db';
import type { TestDatabase } from '@kandlink/db/testing';
import type { RateLimiter, ValkeyClient } from '@kandlink/rate-limit';
import type { TestValkey } from '@kandlink/rate-limit/testing';

let database: TestDatabase;
let valkey: TestValkey;
let client: ValkeyClient;
let web: DatabaseConnection;
let api: DatabaseConnection;
let webLinks: LinkService;
let keys: ApiKeyService;
let app: ReturnType<typeof createApiApp>;
let webLimiter: RateLimiter;

const limiter = (keyPrefix: string) =>
  createRateLimiter({
    runScript: valkeyScriptRunner(client),
    keyPrefix,
    keySecret: 'integration-test-rate-limit-key-0123456789',
    onUnavailable: () => undefined,
  });

const policy = { ownHostnames: ['short.example'], blockedDomains: [] };

beforeAll(async () => {
  [database, valkey] = await Promise.all([startTestDatabase(), startTestValkey()]);
  client = createValkeyClient(valkey.url, { onError: () => undefined });
  await client.connect();
  // What the dashboard does, with the web app's role.
  web = createDatabase({ url: database.appUrl, applicationName: 'test-web' });
  webLinks = createLinkService({
    links: createLinkRepository(web.db),
    listedDomains: createBlockedDomainLookup(web.db),
    policy,
  });
  keys = createApiKeyService({
    keys: createApiKeyRepository(web.db),
    mail: new RecordingMailQueue(),
    prefix: 'tb',
  });
  // The API with its own role, as in production.
  api = createDatabase({ url: database.apiUrl, applicationName: 'test-api' });
  const links = createLinkService({
    links: createLinkRepository(api.db),
    listedDomains: createBlockedDomainLookup(api.db),
    policy,
    cache: createValkeyLinkCache(client),
  });
  // The web app's limiter, to show that both count link creations together.
  webLimiter = limiter(linkCreationKeyPrefix);
  app = createApiApp({
    authenticator: createApiKeyAuthenticator({
      keys: createApiKeyAuthRepository(api.db),
      prefix: 'tb',
    }),
    links,
    statistics: createLinkStatisticsService({
      links,
      statistics: createClickStatisticsRepository(api.db),
    }),
    rateLimiter: limiter('api'),
    linkCreationLimiter: limiter(linkCreationKeyPrefix),
    shortUrl: (code) => `https://short.example/${code}`,
    openApiDocument: createOpenApiDocument({ title: 'Test API', serverUrl: 'https://api.example' }),
    https: false,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });
}, 180_000);

afterAll(async () => {
  await Promise.all([web.close(), api.close()]);
  client.destroy();
  await Promise.all([database.stop(), valkey.stop()]);
});

async function createUser(): Promise<AccountUser> {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await web.db
    .insert(schema.users)
    .values({
      email: `api-${suffix}@example.com`,
      username: `api_${suffix}`,
      passwordHash: '!',
      emailVerifiedAt: new Date(),
    })
    .returning({
      id: schema.users.id,
      email: schema.users.email,
      username: schema.users.username,
      role: schema.users.role,
      emailVerifiedAt: schema.users.emailVerifiedAt,
    });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user;
}

const send = (
  path: string,
  token: string | null,
  address = '198.51.100.7',
  { method = 'GET', body }: { method?: string; body?: unknown } = {},
) =>
  app.request(
    `http://api.example${path}`,
    {
      method,
      headers: {
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { clientAddress: address },
  );

describe('the API with PostgreSQL and Valkey', () => {
  it('serves the own links and statistics with the API role, and nothing of others', async () => {
    const [finn, mia] = await Promise.all([createUser(), createUser()]);
    const own = await webLinks.create(finn, { targetUrl: 'https://example.org/a' });
    const foreign = await webLinks.create(mia, { targetUrl: 'https://example.org/b' });
    await web.db.insert(schema.clicks).values({
      linkId: own.id,
      deviceType: 'desktop',
      visitorHash: Buffer.alloc(32, 1),
    });
    const { key, token } = await keys.create(finn, { name: 'CI', access: 'read', locale: 'en' });

    const list = await send('/v1/links', token);
    expect(list.status).toBe(200);
    const body = z
      .object({
        data: z.array(z.object({ id: z.string(), clicks: z.number() })),
        total: z.number(),
      })
      .parse(await list.json());
    expect(body.data).toEqual([expect.objectContaining({ id: own.id, clicks: 1 })]);

    const stats = await send(`/v1/links/${own.id}/stats?range=all`, token);
    expect(stats.status).toBe(200);
    expect(await stats.json()).toMatchObject({ clicks: 1 });

    expect((await send(`/v1/links/${foreign.id}`, token)).status).toBe(404);
    expect((await send(`/v1/links/${foreign.id}/stats`, token)).status).toBe(404);

    const stored = await createApiKeyAuthRepository(web.db).findActiveByDigest(digestApiKey(token));
    expect(stored?.id).toBe(key.id);
    expect(stored?.lastUsedAt).toBeInstanceOf(Date);
  });

  it('refuses a revoked key at once', async () => {
    const user = await createUser();
    const { key, token } = await keys.create(user, { name: 'CI', access: 'read', locale: 'en' });
    expect((await send('/v1/links', token)).status).toBe(200);
    await keys.revoke(user, key.id);
    expect((await send('/v1/links', token)).status).toBe(401);
  });

  it('stops checking keys from an address after 30 failures in a minute', async () => {
    const user = await createUser();
    const { token } = await keys.create(user, { name: 'CI', access: 'read', locale: 'en' });
    const address = '198.51.100.99';
    const wrong = `${token.slice(0, -1)}${token.endsWith('2') ? '3' : '2'}`;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect((await send('/v1/links', wrong, address)).status).toBe(401);
    }
    const blocked = await send('/v1/links', token, address);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    // Other addresses are not affected.
    expect((await send('/v1/links', token, '198.51.100.100')).status).toBe(200);
  });

  it('creates, changes and deletes links with the API role and drops cached redirects', async () => {
    const user = await createUser();
    const { token } = await keys.create(user, { name: 'CI', access: 'readWrite', locale: 'en' });

    const created = await send('/v1/links', token, undefined, {
      method: 'POST',
      body: { targetUrl: 'https://example.org/first' },
    });
    expect(created.status).toBe(201);
    const link = linkSchema.parse(await created.json());
    expect(created.headers.get('Location')).toBe(`/v1/links/${link.id}`);

    // A visit cached the old target.
    await client.set(linkCacheKey(link.code), 'stale', {
      expiration: { type: 'EX', value: linkCacheSeconds },
    });
    const changed = await send(`/v1/links/${link.id}`, token, undefined, {
      method: 'PATCH',
      body: { targetUrl: 'https://example.org/second' },
    });
    expect(changed.status).toBe(200);
    expect(linkSchema.parse(await changed.json()).targetUrl).toBe('https://example.org/second');
    expect(await client.exists(linkCacheKey(link.code))).toBe(0);

    expect(
      (await send(`/v1/links/${link.id}`, token, undefined, { method: 'DELETE' })).status,
    ).toBe(204);
    expect((await send(`/v1/links/${link.id}`, token)).status).toBe(404);
  });

  it('counts link creations together with the dashboard', async () => {
    const user = await createUser();
    const { token } = await keys.create(user, { name: 'CI', access: 'readWrite', locale: 'en' });
    for (let attempt = 0; attempt < linkCreationRule.limit; attempt += 1) {
      await webLimiter.check(linkCreationRule, user.id);
    }
    const refused = await send('/v1/links', token, undefined, {
      method: 'POST',
      body: { targetUrl: 'https://example.org/' },
    });
    expect(refused.status).toBe(429);
  });
});
