import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { provisionRedirectRole } from '../src/provision.ts';
import { createBlockedDomainSource } from '../src/repositories/blocked-domains.ts';
import { createClickWriter } from '../src/repositories/clicks.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { createRedirectTargetSource } from '../src/repositories/redirects.ts';
import { blockedDomains, clicks, links as linkTable, users } from '../src/schema/index.ts';

import type { NewClick } from '@kandlink/core';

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
      blockedAt: null,
    });
  });

  it('sees when an admin blocked a link', async () => {
    const link = await createLink();
    const blockedAt = new Date(Date.UTC(2026, 11, 15, 12));
    await app.db
      .update(linkTable)
      .set({ blockedAt, blockReason: 'phishing' })
      .where(eq(linkTable.id, link.id));
    expect(await source.findByCode(link.code)).toMatchObject({ blockedAt });
  });

  it('answers null for unknown codes', async () => {
    expect(await source.findByCode('unknown-code')).toBeNull();
  });
});

describe('click writer', () => {
  const writer = createClickWriter(redirect.db);

  function click(linkId: string, changes: Partial<NewClick> = {}): NewClick {
    return {
      linkId,
      clickedAt: new Date(Date.UTC(2026, 11, 14, 10, 0, 0)),
      referrerHost: 'news.example.org',
      country: 'DE',
      deviceType: 'mobile',
      browser: 'Safari',
      os: 'iOS',
      visitorHash: Buffer.alloc(32, 1),
      ...changes,
    };
  }

  it('stores a batch with the redirect role in one statement', async () => {
    const link = await createLink();
    const stored = await writer.insertMany([
      click(link.id),
      click(link.id, {
        referrerHost: null,
        country: null,
        deviceType: 'other',
        browser: null,
        os: null,
        visitorHash: Buffer.alloc(32, 2),
      }),
    ]);
    expect(stored).toBe(2);
    const rows = await app.db
      .select()
      .from(clicks)
      .where(eq(clicks.linkId, link.id))
      .orderBy(clicks.visitorHash);
    expect(rows).toMatchObject([
      {
        clickedAt: new Date(Date.UTC(2026, 11, 14, 10, 0, 0)),
        referrerHost: 'news.example.org',
        country: 'DE',
        deviceType: 'mobile',
        browser: 'Safari',
        os: 'iOS',
      },
      { referrerHost: null, country: null, deviceType: 'other', browser: null, os: null },
    ]);
    expect(rows[0]?.visitorHash.equals(Buffer.alloc(32, 1))).toBe(true);
    expect(rows[1]?.visitorHash.equals(Buffer.alloc(32, 2))).toBe(true);
  });

  it('skips clicks of deleted links instead of failing the batch', async () => {
    const kept = await createLink();
    const deleted = await createLink();
    await createLinkRepository(app.db).deleteOwned(deleted.userId, deleted.id);
    expect(await writer.insertMany([click(kept.id), click(deleted.id)])).toBe(1);
  });

  it('does nothing for an empty batch', async () => {
    expect(await writer.insertMany([])).toBe(0);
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

  it('reads the listed domains, and nothing else about them', async () => {
    const domain = `${randomUUID().slice(0, 8)}.listed.example`;
    await app.db.insert(blockedDomains).values({ domain, reason: 'spam', note: 'Internal' });
    expect(await createBlockedDomainSource(redirect.db).domains()).toContain(domain);
  });

  it('inserts clicks with the redirect columns, the country included', async () => {
    const result = await client.query(
      "INSERT INTO clicks (link_id, referrer_host, country, device_type, browser, os, visitor_hash) SELECT id, NULL, 'DE', 'other', NULL, NULL, $1 FROM links LIMIT 1",
      [Buffer.alloc(32, 9)],
    );
    expect(result.rowCount).toBe(1);
  });

  it.each([
    ['read the owner of a link', 'SELECT user_id FROM links'],
    ['read the title of a link', 'SELECT title FROM links'],
    ['read why a link was blocked', 'SELECT block_reason FROM links'],
    ['read the moderation history', 'SELECT 1 FROM link_moderation_events'],
    ['read abuse reports', 'SELECT 1 FROM abuse_reports'],
    ['read why a domain is listed', 'SELECT reason, note, created_by FROM blocked_domains'],
    ['list domains', "INSERT INTO blocked_domains (domain, reason) VALUES ('x.example', 'spam')"],
    ['take domains off the list', 'DELETE FROM blocked_domains'],
    ['read every column of links', 'SELECT * FROM links'],
    ['read users', 'SELECT id FROM users'],
    ['read sessions', 'SELECT 1 FROM sessions'],
    ['read clicks', 'SELECT 1 FROM clicks'],
    ['change clicks', "UPDATE clicks SET os = 'x'"],
    ['delete clicks', 'DELETE FROM clicks'],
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
