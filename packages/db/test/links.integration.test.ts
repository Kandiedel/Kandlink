import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import {
  clicks,
  linkDailyStats,
  links as linkTable,
  retiredCodes,
  users,
} from '../src/schema/index.ts';

import type { OwnedLinkPageQuery } from '@kandlink/core';

// Runs as the least-privilege app role, like the web app.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const links = createLinkRepository(db);

afterAll(() => connection.close());

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({ email: `link-${suffix}@example.com`, username: `link_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user.id;
}

function newLink(userId: string, code = generateCode()) {
  return {
    userId,
    code,
    isAlias: false,
    targetUrl: 'https://example.org/',
    title: null,
    expiresAt: null,
  };
}

/** Blocks a link like an admin would, without the history. */
async function block(linkId: string) {
  await db
    .update(linkTable)
    .set({ blockedAt: new Date(), blockReason: 'spam' })
    .where(eq(linkTable.id, linkId));
}

async function createOwned(userId: string, code?: string) {
  const result = await links.create(newLink(userId, code));
  if (!result.created) {
    throw new Error('code was taken');
  }
  return result.link;
}

describe('links with PostgreSQL', () => {
  it('stores a link and reads it back as the domain sees it', async () => {
    const userId = await createUser();
    const expiresAt = new Date(Date.UTC(2030, 0, 1));
    const alias = `alias-${randomUUID().slice(0, 8)}`;
    const result = await links.create({
      userId,
      code: alias,
      isAlias: true,
      targetUrl: 'https://example.org/page',
      title: 'Launch',
      expiresAt,
    });
    expect(result).toMatchObject({
      created: true,
      link: {
        userId,
        code: alias,
        isAlias: true,
        targetUrl: 'https://example.org/page',
        title: 'Launch',
        status: 'active',
        expiresAt,
      },
    });
    if (!result.created) {
      throw new Error('not created');
    }
    expect(await links.findOwned(userId, result.link.id)).toEqual(result.link);
  });

  it('reports a taken code instead of failing, across users', async () => {
    const code = generateCode();
    await createOwned(await createUser(), code);
    expect(await links.create(newLink(await createUser(), code))).toEqual({ created: false });
  });

  it('never gives the code of a deleted link to a new one', async () => {
    const userId = await createUser();
    const link = await createOwned(userId);
    await db
      .insert(clicks)
      .values({ linkId: link.id, deviceType: 'desktop', visitorHash: Buffer.alloc(32) });

    expect(await links.deleteOwned(userId, link.id)).toBe(true);
    expect(await db.select().from(linkTable).where(eq(linkTable.id, link.id))).toEqual([]);
    expect(await db.select().from(clicks).where(eq(clicks.linkId, link.id))).toEqual([]);
    const retired = await db.select().from(retiredCodes).where(eq(retiredCodes.code, link.code));
    expect(retired.map((row) => Object.keys(row).sort())).toEqual([['code', 'retiredAt']]);

    expect(await links.create(newLink(userId, link.code))).toEqual({ created: false });
    expect(await links.deleteOwned(userId, link.id)).toBe(false);
  });

  describe('pages of links', () => {
    const now = new Date();
    const trendSince = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 13),
    );
    const query = (changes: Partial<OwnedLinkPageQuery> = {}): OwnedLinkPageQuery => ({
      search: null,
      state: 'all',
      sort: 'newest',
      offset: 0,
      limit: 25,
      now,
      trendSince,
      ...changes,
    });
    const today = now.toISOString().slice(0, 10);

    async function click(linkId: string, at: Date, count = 1) {
      await db.insert(clicks).values(
        Array.from({ length: count }, () => ({
          linkId,
          clickedAt: at,
          deviceType: 'desktop' as const,
          visitorHash: Buffer.alloc(32),
        })),
      );
    }

    it('pages through the own links with a stable order', async () => {
      const userId = await createUser();
      const created = [
        await createOwned(userId),
        await createOwned(userId),
        await createOwned(userId),
      ];
      await createOwned(await createUser());
      const first = await links.pageOwned(userId, query({ limit: 2 }));
      const second = await links.pageOwned(userId, query({ limit: 2, offset: 2 }));
      expect(first.total).toBe(3);
      expect(second.total).toBe(3);
      expect(new Set([...first.links, ...second.links].map((link) => link.id))).toEqual(
        new Set(created.map((link) => link.id)),
      );
    });

    it('counts raw clicks and daily aggregates and groups the trend by UTC day', async () => {
      const userId = await createUser();
      const link = await createOwned(userId);
      await click(link.id, now, 3);
      await click(link.id, new Date(trendSince.getTime() - 1000), 2);
      await db
        .insert(linkDailyStats)
        .values({ linkId: link.id, day: '2020-01-01', clicks: 10, uniqueVisitors: 4 });
      const [listed] = (await links.pageOwned(userId, query())).links;
      expect(listed?.clicks).toBe(15);
      expect(listed?.dailyClicks).toEqual([{ day: today, clicks: 3 }]);
    });

    it('searches code, target and title case-insensitively, with wildcards taken literally', async () => {
      const userId = await createUser();
      const titled = await links.create({ ...newLink(userId), title: 'Spring SALE 50%' });
      const other = await links.create({ ...newLink(userId), title: 'Spring sale 500' });
      if (!titled.created || !other.created) {
        throw new Error('not created');
      }
      const found = await links.pageOwned(userId, query({ search: 'sale 50%' }));
      expect(found.links.map((link) => link.id)).toEqual([titled.link.id]);
      expect((await links.pageOwned(userId, query({ search: '_' }))).total).toBe(0);
      expect(
        (await links.pageOwned(userId, query({ search: titled.link.code.toUpperCase() }))).total,
      ).toBeGreaterThanOrEqual(1);
      expect((await links.pageOwned(userId, query({ search: 'EXAMPLE.ORG' }))).total).toBe(2);
    });

    it('filters by state like linkState', async () => {
      const userId = await createUser();
      const active = await createOwned(userId);
      const expired = await createOwned(userId);
      const paused = await createOwned(userId);
      const blocked = await createOwned(userId);
      const past = new Date(now.getTime() - 60_000);
      await links.updateOwned(userId, expired.id, { expiresAt: past });
      await links.updateOwned(userId, paused.id, { status: 'disabled', expiresAt: past });
      await links.updateOwned(userId, blocked.id, { status: 'disabled', expiresAt: past });
      await block(blocked.id);
      const ids = async (state: OwnedLinkPageQuery['state']) =>
        (await links.pageOwned(userId, query({ state }))).links.map((link) => link.id);
      expect(await ids('active')).toEqual([active.id]);
      expect(await ids('expired')).toEqual([expired.id]);
      expect(await ids('disabled')).toEqual([paused.id]);
      expect(await ids('blocked')).toEqual([blocked.id]);
    });

    it('sorts by clicks and by code', async () => {
      const userId = await createUser();
      const quiet = await links.create({
        ...newLink(userId, `b-${randomUUID().slice(0, 6)}`),
        isAlias: true,
      });
      const busy = await links.create({
        ...newLink(userId, `a-${randomUUID().slice(0, 6)}`),
        isAlias: true,
      });
      if (!quiet.created || !busy.created) {
        throw new Error('not created');
      }
      await click(busy.link.id, now, 2);
      const order = async (sort: OwnedLinkPageQuery['sort']) =>
        (await links.pageOwned(userId, query({ sort }))).links.map((link) => link.id);
      expect(await order('clicks')).toEqual([busy.link.id, quiet.link.id]);
      expect(await order('code')).toEqual([busy.link.id, quiet.link.id]);
    });
  });

  it('changes only the given fields and the update time', async () => {
    const userId = await createUser();
    const link = await createOwned(userId);
    const updated = await links.updateOwned(userId, link.id, { status: 'disabled', title: 'New' });
    expect(updated).toMatchObject({
      code: link.code,
      targetUrl: link.targetUrl,
      status: 'disabled',
      title: 'New',
      expiresAt: null,
    });
    expect(updated?.updatedAt.getTime()).toBeGreaterThanOrEqual(link.updatedAt.getTime());
  });

  it('never lets the owner change a blocked link', async () => {
    const userId = await createUser();
    const link = await createOwned(userId);
    await block(link.id);
    expect(await links.updateOwned(userId, link.id, { status: 'active' })).toBeNull();
    expect(await links.findOwned(userId, link.id)).toMatchObject({
      status: 'active',
      blockReason: 'spam',
    });
    expect(await links.deleteOwned(userId, link.id)).toBe(true);
  });

  it('lets only one of two concurrent uses of a new code succeed', async () => {
    const code = generateCode();
    const userId = await createUser();
    const results = await Promise.all([
      links.create(newLink(userId, code)),
      links.create(newLink(userId, code)),
    ]);
    expect(results.filter((result) => result.created)).toHaveLength(1);
  });

  it('keeps a code retired when it is taken again while its link is deleted', async () => {
    const userId = await createUser();
    const link = await createOwned(userId);
    const [deleted, created] = await Promise.all([
      links.deleteOwned(userId, link.id),
      links.create(newLink(userId, link.code)),
    ]);
    expect(deleted).toBe(true);
    expect(created).toEqual({ created: false });
  });

  describe('authorization', () => {
    it('never shows, changes or deletes a link of another user', async () => {
      const owner = await createUser();
      const other = await createUser();
      const link = await createOwned(owner);

      expect(await links.findOwned(other, link.id)).toBeNull();
      expect(
        await links.updateOwned(other, link.id, { targetUrl: 'https://evil.example/' }),
      ).toBeNull();
      expect(await links.deleteOwned(other, link.id)).toBe(false);
      expect(
        await links.pageOwned(other, {
          search: link.code,
          state: 'all',
          sort: 'newest',
          offset: 0,
          limit: 25,
          now: new Date(),
          trendSince: new Date(),
        }),
      ).toEqual({ total: 0, links: [] });

      expect(await links.findOwned(owner, link.id)).toEqual(link);
      const retired = await db.select().from(retiredCodes).where(eq(retiredCodes.code, link.code));
      expect(retired).toEqual([]);
    });
  });
});
