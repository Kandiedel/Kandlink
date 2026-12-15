import { randomBytes, randomUUID } from 'node:crypto';

import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createAccountDataRepository } from '../src/repositories/account-data.ts';
import { createApiKeyRepository } from '../src/repositories/api-keys.ts';
import { apiKeys, mailOutbox, users } from '../src/schema/index.ts';

import type { NewApiKey } from '@kandlink/core';

// Runs as the least-privilege app role, like the web app.
const app = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = app;
const keys = createApiKeyRepository(db);
const data = createAccountDataRepository(db);

const createdUsers: string[] = [];

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, createdUsers.splice(0)));
});

afterAll(() => app.close());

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
