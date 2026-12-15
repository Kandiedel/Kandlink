import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { setUserRole } from '../src/admin-role.ts';
import { createDatabase } from '../src/client.ts';
import { createLinkModerationRepository } from '../src/repositories/link-moderation.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { linkModerationEvents, users } from '../src/schema/index.ts';

// Runs as the least-privilege app role, like the web app's admin area.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const moderation = createLinkModerationRepository(db);
const links = createLinkRepository(db);

afterAll(() => connection.close());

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

async function createLink(userId: string) {
  const result = await links.create({
    userId,
    code: generateCode(),
    isAlias: false,
    targetUrl: 'https://phish.example/',
    title: null,
    expiresAt: null,
  });
  if (!result.created) {
    throw new Error('code was taken');
  }
  return result.link;
}

describe('link moderation with PostgreSQL', () => {
  it('finds any link by its code, with its owner', async () => {
    const owner = await createUser('owner');
    const link = await createLink(owner.id);
    expect(await moderation.findByCode(link.code)).toEqual({
      ...link,
      owner: { id: owner.id, username: owner.username },
    });
    expect(await moderation.findByCode('unknown-code')).toBeNull();
  });

  it('blocks and unblocks once each, with the history newest first', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    const blockedAt = new Date(Date.UTC(2026, 11, 15, 12));
    const change = { linkId: link.id, adminId: admin.id, note: null, at: blockedAt };

    expect(
      await moderation.block({ ...change, reason: 'phishing', note: 'Bank login' }),
    ).toMatchObject({ id: link.id, blockedAt, blockReason: 'phishing' });
    expect(await moderation.block({ ...change, reason: 'spam' })).toBe('unchanged');
    const unblockedAt = new Date(blockedAt.getTime() + 60_000);
    expect(await moderation.unblock({ ...change, at: unblockedAt })).toMatchObject({
      blockedAt: null,
      blockReason: null,
    });
    expect(await moderation.unblock({ ...change, at: unblockedAt })).toBe('unchanged');
    expect(await moderation.block({ ...change, linkId: randomUUID(), reason: 'spam' })).toBe(
      'notFound',
    );

    expect(await moderation.history(link.id)).toEqual([
      expect.objectContaining({ action: 'unblock', reason: null, adminUsername: admin.username }),
      expect.objectContaining({
        action: 'block',
        reason: 'phishing',
        note: 'Bank login',
        adminUsername: admin.username,
        createdAt: blockedAt,
      }),
    ]);
  });

  it('only lets two concurrent blocks change the link once', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    const change = { linkId: link.id, adminId: admin.id, note: null, at: new Date() };
    const results = await Promise.all([
      moderation.block({ ...change, reason: 'spam' }),
      moderation.block({ ...change, reason: 'malware' }),
    ]);
    expect(results.filter((result) => result === 'unchanged')).toHaveLength(1);
    expect(await moderation.history(link.id)).toHaveLength(1);
  });

  it('keeps the history without the link and without the admin', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    await moderation.block({
      linkId: link.id,
      adminId: admin.id,
      note: null,
      at: new Date(),
      reason: 'malware',
    });
    await db.delete(users).where(eq(users.id, admin.id));
    expect(await moderation.history(link.id)).toMatchObject([{ adminUsername: null }]);
    await links.deleteOwned(owner.id, link.id);
    const kept = await db
      .select()
      .from(linkModerationEvents)
      .where(eq(linkModerationEvents.code, link.code));
    expect(kept).toMatchObject([{ linkId: null, adminId: null, reason: 'malware' }]);
  });
});

describe('admin role', () => {
  it('is given and taken by username, regardless of case', async () => {
    const user = await createUser('mod');
    expect(await setUserRole(db, user.username.toUpperCase(), 'admin')).toBe('changed');
    expect(await setUserRole(db, user.username, 'admin')).toBe('unchanged');
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, user.id));
    expect(row?.role).toBe('admin');
    expect(await setUserRole(db, user.username, 'user')).toBe('changed');
    expect(await setUserRole(db, 'nobody_here', 'admin')).toBe('notFound');
  });
});
