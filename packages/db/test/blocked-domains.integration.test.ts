import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import {
  createBlockedDomainLookup,
  createBlockedDomainRepository,
} from '../src/repositories/blocked-domains.ts';
import { createLinkModerationRepository } from '../src/repositories/link-moderation.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { blockedDomains, users } from '../src/schema/index.ts';

// Runs as the least-privilege app role, like the web app's admin area.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const domains = createBlockedDomainRepository(db);
const lookup = createBlockedDomainLookup(db);

afterAll(() => connection.close());

/** Every test uses domains of its own: the list is shared by all tests. */
function uniqueDomain(label = 'listed') {
  return `${label}.${randomUUID().slice(0, 8)}.example`;
}

async function createUser(prefix: string) {
  const suffix = randomUUID().slice(0, 8);
  const username = `${prefix}_${suffix}`;
  const [user] = await db
    .insert(users)
    .values({ email: `${username}@example.com`, username, passwordHash: '!' })
    .returning({ id: users.id, username: users.username });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user;
}

async function createLink(
  userId: string,
  targetUrl: string,
  repository = createLinkRepository(db),
) {
  const result = await repository.create({
    userId,
    code: generateCode(),
    isAlias: false,
    targetUrl,
    title: null,
    expiresAt: null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  return result.link;
}

const at = new Date(Date.UTC(2026, 5, 1));

describe('blocked domains with PostgreSQL', () => {
  it('adds, lists, searches and removes entries', async () => {
    const admin = await createUser('dom_admin');
    const tag = randomUUID().slice(0, 8);
    const first = `a-${tag}.example`;
    const second = `b-${tag}.example`;
    for (const domain of [second, first]) {
      expect(
        await domains.add(
          { domain, reason: 'phishing', note: 'From a report', createdBy: admin.id, at },
          10_000,
        ),
      ).toBe('added');
    }
    const page = await domains.list({ search: tag, limit: 10, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.domains).toMatchObject([
      {
        domain: first,
        reason: 'phishing',
        note: 'From a report',
        createdAt: at,
        createdByUsername: admin.username,
      },
      { domain: second },
    ]);
    expect(await domains.list({ search: tag, limit: 1, offset: 1 })).toMatchObject({
      total: 2,
      domains: [{ domain: second }],
    });
    // A host name finds the entry that covers it.
    expect(await domains.list({ search: `www.${first}`, limit: 10, offset: 0 })).toMatchObject({
      total: 1,
      domains: [{ domain: first }],
    });
    // `_` and `%` are literal characters in a search.
    expect((await domains.list({ search: `%${tag}`, limit: 10, offset: 0 })).total).toBe(0);

    const id = page.domains[0]?.id ?? '';
    expect(await domains.find(id)).toMatchObject({ domain: first });
    expect(await domains.remove(id)).toMatchObject({
      domain: first,
      createdByUsername: admin.username,
    });
    expect(await domains.remove(id)).toBeNull();
    expect(await domains.find(id)).toBeNull();
    expect((await domains.list({ search: tag, limit: 10, offset: 0 })).total).toBe(1);
  });

  it('reports a listed domain and a full list instead of adding', async () => {
    const admin = await createUser('dom_admin');
    const domain = uniqueDomain();
    const entry = { domain, reason: 'spam' as const, note: null, createdBy: admin.id, at };
    expect(await domains.add(entry, 10_000)).toBe('added');
    expect(await domains.add(entry, 10_000)).toBe('exists');
    expect(await domains.add({ ...entry, domain: uniqueDomain() }, 0)).toBe('full');
  });

  it('keeps entries of deleted admins, without their name', async () => {
    const admin = await createUser('dom_gone');
    const domain = uniqueDomain();
    await domains.add({ domain, reason: 'spam', note: null, createdBy: admin.id, at }, 10_000);
    await db.delete(users).where(eq(users.id, admin.id));
    const page = await domains.list({ search: domain, limit: 10, offset: 0 });
    expect(page.domains).toMatchObject([{ domain, createdByUsername: null }]);
  });

  it('refuses malformed domains in the table itself', async () => {
    for (const domain of [
      'Upper.Example',
      'localhost',
      '192.168.0.1',
      'trailing.example.',
      'a..b',
    ]) {
      await expect(db.insert(blockedDomains).values({ domain, reason: 'spam' })).rejects.toThrow();
    }
  });

  it('looks up a host name and the domains above it', async () => {
    const domain = uniqueDomain();
    await db.insert(blockedDomains).values({ domain, reason: 'spam' });
    expect(await lookup.isListed(domain)).toBe(true);
    expect(await lookup.isListed(`www.shop.${domain}`)).toBe(true);
    expect(await lookup.isListed(`not${domain}`)).toBe(false);
  });
});

describe('links to blocked domains', () => {
  it('marks links whose target is listed, configured or below either', async () => {
    const owner = await createUser('dom_owner');
    const listed = uniqueDomain();
    const configured = uniqueDomain('configured');
    const repository = createLinkRepository(db, { configuredBlockedDomains: [configured] });
    const onListed = await createLink(owner.id, `https://www.${listed}./path`, repository);
    const onConfigured = await createLink(owner.id, `http://${configured}:8080/`, repository);
    const elsewhere = await createLink(owner.id, `https://not-${listed}/`, repository);
    expect(onListed.targetBlocked).toBe(false);
    expect(onConfigured.targetBlocked).toBe(true);

    await db.insert(blockedDomains).values({ domain: listed, reason: 'malware' });
    expect(await repository.findOwned(owner.id, onListed.id)).toMatchObject({
      targetBlocked: true,
      blockedAt: null,
    });
    expect(await repository.findOwned(owner.id, elsewhere.id)).toMatchObject({
      targetBlocked: false,
    });
    // Without the configured list, only the listed domains count.
    expect(await createLinkRepository(db).findOwned(owner.id, onConfigured.id)).toMatchObject({
      targetBlocked: false,
    });

    const page = async (state: 'blocked' | 'active') =>
      (
        await repository.pageOwned(owner.id, {
          search: null,
          state,
          sort: 'newest',
          offset: 0,
          limit: 10,
          now: at,
          trendSince: at,
        })
      ).links.map((link) => link.id);
    expect((await page('blocked')).sort()).toEqual([onListed.id, onConfigured.id].sort());
    expect(await page('active')).toEqual([elsewhere.id]);

    expect(
      await repository.updateOwned(owner.id, elsewhere.id, { title: 'Changed' }),
    ).toMatchObject({ title: 'Changed', targetBlocked: false });
    const moderation = createLinkModerationRepository(db, {
      configuredBlockedDomains: [configured],
    });
    expect(await moderation.findByCode(onConfigured.code)).toMatchObject({ targetBlocked: true });
  });
});
