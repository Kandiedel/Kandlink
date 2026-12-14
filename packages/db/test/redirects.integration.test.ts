import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { provisionRedirectRole } from '../src/provision.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { createRedirectTargetSource } from '../src/repositories/redirects.ts';
import { users } from '../src/schema/index.ts';

const { ownerUrl, appUrl, redirectUrl } = inject('databaseUrls');

const app = createDatabase({ url: appUrl, applicationName: 'test' });
const redirect = createDatabase({ url: redirectUrl, applicationName: 'test-redirect' });
const source = createRedirectTargetSource(redirect.db);

afterAll(async () => {
  await Promise.all([app.close(), redirect.close()]);
});

async function createLink(changes: { status?: 'disabled'; expiresAt?: Date } = {}) {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await app.db
    .insert(users)
    .values({ email: `go-${suffix}@example.com`, username: `go_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id });
  const links = createLinkRepository(app.db);
  const result = await links.create({
    userId: user?.id ?? '',
    code: generateCode(),
    isAlias: false,
    targetUrl: 'https://example.org/target',
    title: 'Private title',
    expiresAt: changes.expiresAt ?? null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  if (changes.status !== undefined) {
    await links.updateOwned(result.link.userId, result.link.id, { status: changes.status });
  }
  return result.link;
}

describe('redirect lookups', () => {
  it('finds a link by its code with only what a redirect needs', async () => {
    const expiresAt = new Date(Date.UTC(2030, 0, 1));
    const link = await createLink({ status: 'disabled', expiresAt });
    expect(await source.findByCode(link.code)).toEqual({
      id: link.id,
      targetUrl: 'https://example.org/target',
      status: 'disabled',
      expiresAt,
    });
  });

  it('answers null for unknown codes', async () => {
    expect(await source.findByCode('unknown-code')).toBeNull();
  });
});

describe('redirect role', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: redirectUrl });
    await client.connect();
    await createLink();
  });

  afterAll(async () => {
    await client.end();
  });

  it('reads the redirect columns of links', async () => {
    const result = await client.query(
      'SELECT id, code, target_url, status, expires_at FROM links LIMIT 1',
    );
    expect(result.rowCount).toBe(1);
  });

  it.each([
    ['read the owner of a link', 'SELECT user_id FROM links'],
    ['read the title of a link', 'SELECT title FROM links'],
    ['read every column of links', 'SELECT * FROM links'],
    ['read users', 'SELECT id FROM users'],
    ['read sessions', 'SELECT 1 FROM sessions'],
    ['read clicks', 'SELECT 1 FROM clicks'],
    ['change links', "UPDATE links SET target_url = 'https://evil.example/'"],
    ['delete links', 'DELETE FROM links'],
    [
      'create links',
      "INSERT INTO links (user_id, code, target_url) VALUES (gen_random_uuid(), 'x2345678', 'https://x.example/')",
    ],
    ['create tables', 'CREATE TABLE intruder (id integer)'],
  ])('cannot %s', async (_label, statement) => {
    await expect(client.query(statement)).rejects.toThrow(/permission denied/);
  });

  it('keeps exactly these rights when provisioned again', async () => {
    const owner = new Client({ connectionString: ownerUrl });
    await owner.connect();
    const role = owner.escapeIdentifier(new URL(redirectUrl).username);
    try {
      // A grant that does not belong there, as if someone added it by hand.
      await owner.query(`GRANT SELECT ON users TO ${role}`);
      await provisionRedirectRole(ownerUrl, redirectUrl);
    } finally {
      await owner.end();
    }
    await expect(client.query('SELECT id FROM users')).rejects.toThrow(/permission denied/);
  });
});
