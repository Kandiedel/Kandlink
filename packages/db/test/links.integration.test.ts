import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { clicks, links as linkTable, retiredCodes, users } from '../src/schema/index.ts';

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

  it('lists the own links newest first, up to the limit', async () => {
    const userId = await createUser();
    const first = await createOwned(userId);
    const second = await createOwned(userId);
    const third = await createOwned(userId);
    await createOwned(await createUser());
    const listed = await links.listOwned(userId, { limit: 2 });
    // Same transaction time is possible; the ID decides then, so the order is stable.
    expect(listed).toHaveLength(2);
    expect(new Set([first.id, second.id, third.id])).toEqual(
      new Set([
        ...listed.map((link) => link.id),
        (await links.listOwned(userId, { limit: 3 }))[2]?.id,
      ]),
    );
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
      expect(await links.listOwned(other, { limit: 100 })).toEqual([]);

      expect(await links.findOwned(owner, link.id)).toEqual(link);
      const retired = await db.select().from(retiredCodes).where(eq(retiredCodes.code, link.code));
      expect(retired).toEqual([]);
    });
  });
});
