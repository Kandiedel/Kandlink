import { randomBytes, randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq, inArray } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { provisionApiRole } from '../src/provision.ts';
import { createAccountDataRepository } from '../src/repositories/account-data.ts';
import {
  createApiKeyAuthRepository,
  createApiKeyRepository,
} from '../src/repositories/api-keys.ts';
import { createBlockedDomainLookup } from '../src/repositories/blocked-domains.ts';
import { createClickStatisticsRepository } from '../src/repositories/click-statistics.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import {
  apiKeys,
  blockedDomains,
  clicks,
  links,
  mailOutbox,
  retiredCodes,
  users,
} from '../src/schema/index.ts';

import type { NewApiKey } from '@kandlink/core';

// Runs as the least-privilege app role, like the web app.
const app = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = app;
const keys = createApiKeyRepository(db);
const data = createAccountDataRepository(db);

// Runs as the API's role, like the API.
const { ownerUrl, apiUrl } = inject('databaseUrls');
const api = createDatabase({ url: apiUrl, applicationName: 'test-api' });
const auth = createApiKeyAuthRepository(api.db);

const createdUsers: string[] = [];

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, createdUsers.splice(0)));
});

afterAll(() => Promise.all([app.close(), api.close()]));

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({ email: `key-${suffix}@example.com`, username: `key_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id, email: users.email });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  createdUsers.push(user.id);
  return user;
}

function newKey(userId: string, name = 'Key'): NewApiKey {
  return {
    userId,
    name,
    prefix: `tb_${randomUUID().slice(0, 8)}`,
    keyHash: randomBytes(32),
    scopes: ['read', 'write'],
  };
}

describe('API keys with PostgreSQL', () => {
  it('stores a key and reads it back without the digest', async () => {
    const user = await createUser();
    const key = newKey(user.id, 'Deploy');

    const result = await keys.create(key, 10);

    expect(result).toMatchObject({
      created: true,
      key: { userId: user.id, name: 'Deploy', prefix: key.prefix, scopes: ['read', 'write'] },
    });
    expect(JSON.stringify(await keys.listActive(user.id))).not.toContain('keyHash');
    const [stored] = await db.select().from(apiKeys).where(eq(apiKeys.userId, user.id));
    expect(stored?.keyHash.equals(key.keyHash)).toBe(true);
  });

  it('keeps the limit of active keys, also for parallel requests', async () => {
    const user = await createUser();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) => keys.create(newKey(user.id, `k${String(index)}`), 3)),
    );
    expect(results.filter((result) => result.created)).toHaveLength(3);
    expect(results.filter((result) => !result.created)).toEqual(
      Array.from({ length: 3 }, () => ({ created: false, reason: 'limitReached' })),
    );
  });

  it('reports a taken visible part instead of throwing', async () => {
    const user = await createUser();
    const key = newKey(user.id);
    await keys.create(key, 10);
    expect(await keys.create({ ...key, keyHash: randomBytes(32) }, 10)).toEqual({
      created: false,
      reason: 'prefixTaken',
    });
  });

  it('lists and revokes only the own active keys', async () => {
    const owner = await createUser();
    const other = await createUser();
    const first = await keys.create(newKey(owner.id, 'first'), 10);
    await keys.create(newKey(owner.id, 'second'), 10);
    const foreign = await keys.create(newKey(other.id, 'foreign'), 10);
    if (!first.created || !foreign.created) {
      throw new Error('keys were not created');
    }

    expect(await keys.revokeOwned(owner.id, foreign.key.id, new Date())).toBe(false);
    expect(await keys.revokeOwned(owner.id, first.key.id, new Date())).toBe(true);
    expect(await keys.revokeOwned(owner.id, first.key.id, new Date())).toBe(false);

    expect((await keys.listActive(owner.id)).map((key) => key.name)).toEqual(['second']);
    expect((await keys.listActive(other.id)).map((key) => key.name)).toEqual(['foreign']);
  });

  it('exports every key of the account and deletes them with it', async () => {
    const user = await createUser();
    const created = await keys.create(newKey(user.id, 'old'), 10);
    if (!created.created) {
      throw new Error('key was not created');
    }
    await keys.revokeOwned(user.id, created.key.id, new Date());
    await keys.create(newKey(user.id, 'new'), 10);

    const exported = await data.readExport(user.id);
    expect(exported?.apiKeys.map((key) => [key.name, key.revokedAt === null])).toEqual([
      ['old', false],
      ['new', true],
    ]);
    expect(JSON.stringify(exported?.apiKeys)).not.toContain('keyHash');

    await data.deleteAccount(user.id, { locale: 'en' });
    expect(await db.select().from(apiKeys).where(eq(apiKeys.userId, user.id))).toEqual([]);
    await db.delete(mailOutbox).where(eq(mailOutbox.recipient, user.email));
  });
});

describe('checking API keys with the API role', () => {
  it('finds an active key by its digest, with its account', async () => {
    const user = await createUser();
    const key = newKey(user.id);
    const created = await keys.create(key, 10);
    if (!created.created) {
      throw new Error('key not created');
    }

    const found = await auth.findActiveByDigest(key.keyHash);

    expect(found).toMatchObject({
      id: created.key.id,
      scopes: ['read', 'write'],
      lastUsedAt: null,
      user: { id: user.id, email: user.email, role: 'user', emailVerifiedAt: null },
    });
    expect(Object.keys(found?.user ?? {}).sort()).toEqual([
      'email',
      'emailVerifiedAt',
      'id',
      'role',
      'username',
    ]);
    expect(await auth.findActiveByDigest(randomBytes(32))).toBeNull();
  });

  it('does not find a revoked key', async () => {
    const user = await createUser();
    const key = newKey(user.id);
    const created = await keys.create(key, 10);
    if (!created.created) {
      throw new Error('key not created');
    }
    await keys.revokeOwned(user.id, created.key.id, new Date());

    expect(await auth.findActiveByDigest(key.keyHash)).toBeNull();
  });

  it('notes the last use only when the earlier one is older than the given time', async () => {
    const user = await createUser();
    const key = newKey(user.id);
    const created = await keys.create(key, 10);
    if (!created.created) {
      throw new Error('key not created');
    }
    const id = created.key.id;
    const first = new Date('2026-12-15T10:00:00Z');
    const lastUsed = async () => (await auth.findActiveByDigest(key.keyHash))?.lastUsedAt;

    await auth.touch(id, first, new Date('2026-12-15T09:59:00Z'));
    expect(await lastUsed()).toEqual(first);

    await auth.touch(id, new Date('2026-12-15T10:00:30Z'), new Date('2026-12-15T09:59:30Z'));
    expect(await lastUsed()).toEqual(first);

    const later = new Date('2026-12-15T10:01:01Z');
    await auth.touch(id, later, new Date('2026-12-15T10:00:01Z'));
    expect(await lastUsed()).toEqual(later);
  });
});

describe('API role', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: apiUrl });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  it('reads links with their clicks and statistics', async () => {
    const user = await createUser();
    const [link] = await db
      .insert(links)
      .values({
        userId: user.id,
        code: generateCode(),
        targetUrl: 'https://x.example/',
      })
      .returning({ id: links.id });
    if (link === undefined) {
      throw new Error('insert returned no row');
    }
    const repository = createLinkRepository(api.db);
    const now = new Date();

    const page = await repository.pageOwned(user.id, {
      search: 'x.example',
      state: 'active',
      sort: 'clicks',
      offset: 0,
      limit: 10,
      now,
      trendSince: new Date(now.getTime() - 14 * 86_400_000),
    });
    expect(page.links.map((found) => found.id)).toEqual([link.id]);
    expect(await repository.findOwned(user.id, link.id)).toMatchObject({ id: link.id });

    const statistics = createClickStatisticsRepository(api.db);
    const stored = await statistics.read({ linkId: link.id }, { unit: 'day', sinceDay: null });
    expect(stored.clicks).toBe(0);
  });

  it('sees which domains are listed, also for the links it reads', async () => {
    const user = await createUser();
    const domain = `${randomUUID().slice(0, 8)}.listed.example`;
    await db.insert(blockedDomains).values({ domain, reason: 'spam', note: 'Internal' });
    const [link] = await db
      .insert(links)
      .values({ userId: user.id, code: generateCode(), targetUrl: `https://www.${domain}/` })
      .returning({ id: links.id });
    expect(await createBlockedDomainLookup(api.db).isListed(`shop.${domain}`)).toBe(true);
    expect(await createBlockedDomainLookup(api.db).isListed('unlisted.example')).toBe(false);
    expect(await createLinkRepository(api.db).findOwned(user.id, link?.id ?? '')).toMatchObject({
      targetBlocked: true,
    });
  });

  it('creates, changes and deletes links and retires their codes', async () => {
    const user = await createUser();
    const repository = createLinkRepository(api.db);
    const code = generateCode();
    const created = await repository.create({
      userId: user.id,
      code,
      isAlias: false,
      targetUrl: 'https://x.example/',
      title: null,
      expiresAt: null,
    });
    if (!created.created) {
      throw new Error('link not created');
    }
    const id = created.link.id;
    await db
      .insert(clicks)
      .values({ linkId: id, deviceType: 'desktop', visitorHash: Buffer.alloc(32, 2) });

    expect(
      await repository.updateOwned(user.id, id, { title: 'New', status: 'disabled' }),
    ).toMatchObject({
      title: 'New',
      status: 'disabled',
    });
    expect(await repository.deleteOwned(user.id, id)).toBe(true);

    const [retired] = await db.select().from(retiredCodes).where(eq(retiredCodes.code, code));
    expect(retired?.code).toBe(code);
    expect(await db.select().from(clicks).where(eq(clicks.linkId, id))).toEqual([]);
    expect(
      await repository.create({
        ...created.link,
        code,
        isAlias: false,
        title: null,
        expiresAt: null,
      }),
    ).toEqual({ created: false });
  });

  it.each([
    ['read password hashes', 'SELECT password_hash FROM users'],
    ['read every column of users', 'SELECT * FROM users'],
    ['change users', "UPDATE users SET username = 'x'"],
    ['read key names', 'SELECT name FROM api_keys'],
    ['revoke keys', 'UPDATE api_keys SET revoked_at = now()'],
    [
      'create keys',
      "INSERT INTO api_keys (user_id, name, prefix, key_hash, scopes) VALUES (gen_random_uuid(), 'x', 'x', '\\x00', '{read}')",
    ],
    ['delete keys', 'DELETE FROM api_keys'],
    ['read sessions', 'SELECT 1 FROM sessions'],
    ['read tokens', 'SELECT 1 FROM user_tokens'],
    ['read pending email changes', 'SELECT 1 FROM pending_email_changes'],
    ['read the mail outbox', 'SELECT 1 FROM mail_outbox'],
    ['change the code of links', "UPDATE links SET code = 'x2345678'"],
    ['move links to another account', 'UPDATE links SET user_id = gen_random_uuid()'],
    ['lift a block', 'UPDATE links SET blocked_at = NULL, block_reason = NULL'],
    ['read the moderation history', 'SELECT 1 FROM link_moderation_events'],
    ['read abuse reports', 'SELECT 1 FROM abuse_reports'],
    ['read why a domain is listed', 'SELECT reason, note, created_by FROM blocked_domains'],
    ['list domains', "INSERT INTO blocked_domains (domain, reason) VALUES ('x.example', 'spam')"],
    ['take domains off the list', 'DELETE FROM blocked_domains'],
    ['give retired codes free', 'DELETE FROM retired_codes'],
    ['change retired codes', "UPDATE retired_codes SET code = 'x'"],
    ['delete clicks', 'DELETE FROM clicks'],
    ['create tables', 'CREATE TABLE intruder (id integer)'],
  ])('cannot %s', async (_label, statement) => {
    await expect(client.query(statement)).rejects.toThrow(/permission denied/);
  });

  it('keeps exactly these rights when provisioned again', async () => {
    const owner = new Client({ connectionString: ownerUrl });
    await owner.connect();
    const role = owner.escapeIdentifier(new URL(apiUrl).username);
    try {
      await owner.query(`GRANT SELECT ON sessions TO ${role}`);
      await provisionApiRole(ownerUrl, apiUrl);
    } finally {
      await owner.end();
    }
    await expect(client.query('SELECT 1 FROM sessions')).rejects.toThrow(/permission denied/);
  });
});
