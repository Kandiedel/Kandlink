import { randomUUID } from 'node:crypto';

import { generateCode } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createAbuseReportRepository } from '../src/repositories/abuse-reports.ts';
import { createLinkModerationRepository } from '../src/repositories/link-moderation.ts';
import { createLinkRepository } from '../src/repositories/links.ts';
import { abuseReports, users } from '../src/schema/index.ts';

// Runs as the least-privilege app role, like the web app's form and admin area.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const reports = createAbuseReportRepository(db);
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

/** Each test reports at a time of its own, so lists only hold what it stored. */
function at(year: number, minute = 0) {
  return new Date(Date.UTC(year, 0, 1, 0, minute));
}

async function add(code: string, when: Date, description: string | null = null) {
  const stored = await reports.add({ code, category: 'phishing', description, at: when });
  if (stored === null) {
    throw new Error('report was not stored');
  }
  return stored.id;
}

describe('abuse reports with PostgreSQL', () => {
  it('stores a report only for an existing link, with nothing about who sent it', async () => {
    const owner = await createUser('owner');
    const link = await createLink(owner.id);
    const id = await add(link.code, at(2001), 'Asks for my bank login');
    expect(await reports.find(id)).toEqual({
      id,
      linkId: link.id,
      code: link.code,
      category: 'phishing',
      description: 'Asks for my bank login',
      status: 'open',
      createdAt: at(2001),
      resolvedAt: null,
      resolvedByUsername: null,
      linkBlocked: false,
    });
    const [row] = await db.select().from(abuseReports).where(eq(abuseReports.id, id));
    expect(Object.keys(row ?? {}).sort()).toEqual([
      'category',
      'code',
      'createdAt',
      'description',
      'id',
      'linkId',
      'resolvedAt',
      'resolvedBy',
      'status',
    ]);
    expect(
      await reports.add({
        code: 'unknown-code',
        category: 'spam',
        description: null,
        at: at(2001),
      }),
    ).toBeNull();
    expect(await reports.find(randomUUID())).toBeNull();
  });

  it('lists the reports of one status, newest first, in pages', async () => {
    const owner = await createUser('owner');
    const link = await createLink(owner.id);
    // A status of its own: resolved reports of this test only.
    const ids = [];
    for (let minute = 0; minute < 3; minute += 1) {
      ids.push(await add(link.code, at(1970, minute)));
    }
    const admin = await createUser('admin');
    for (const id of ids) {
      await reports.resolve({ id, adminId: admin.id, at: at(1970, 10) });
    }
    const all = await reports.list({ status: 'resolved', limit: 100, offset: 0 });
    const mine = all.reports.filter((report) => report.linkId === link.id);
    expect(mine.map((report) => report.id)).toEqual([...ids].reverse());
    expect(mine[0]).toMatchObject({ resolvedByUsername: admin.username, resolvedAt: at(1970, 10) });
    expect(all.total).toBeGreaterThanOrEqual(3);
    const page = await reports.list({ status: 'resolved', limit: 1, offset: 1 });
    expect(page.reports).toHaveLength(1);
    expect(page.total).toBe(all.total);
  });

  it('resolves a report once', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    const id = await add(link.code, at(2002));
    expect(await reports.resolve({ id, adminId: admin.id, at: at(2002, 1) })).toBe('resolved');
    expect(await reports.resolve({ id, adminId: admin.id, at: at(2002, 2) })).toBe('unchanged');
    expect(await reports.find(id)).toMatchObject({ status: 'resolved', resolvedAt: at(2002, 1) });
    expect(await reports.resolve({ id: randomUUID(), adminId: admin.id, at: at(2002) })).toBe(
      'notFound',
    );
  });

  it('resolves the open reports of a link when it is blocked, and only those', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    const other = await createLink(owner.id);
    const reported = await add(link.code, at(2003));
    const otherReport = await add(other.code, at(2003));
    await moderation.block({
      linkId: link.id,
      adminId: admin.id,
      reason: 'phishing',
      note: null,
      at: at(2003, 5),
    });
    expect(await reports.find(reported)).toMatchObject({
      status: 'resolved',
      resolvedAt: at(2003, 5),
      resolvedByUsername: admin.username,
      linkBlocked: true,
    });
    expect(await reports.find(otherReport)).toMatchObject({ status: 'open' });
  });

  it('keeps reports without the link and without the admin who resolved them', async () => {
    const owner = await createUser('owner');
    const admin = await createUser('admin');
    const link = await createLink(owner.id);
    const id = await add(link.code, at(2004));
    await reports.resolve({ id, adminId: admin.id, at: at(2004, 1) });
    await links.deleteOwned(owner.id, link.id);
    await db.delete(users).where(eq(users.id, admin.id));
    expect(await reports.find(id)).toMatchObject({
      linkId: null,
      code: link.code,
      status: 'resolved',
      resolvedByUsername: null,
      linkBlocked: null,
    });
  });

  it('refuses a long description and an inconsistent status', async () => {
    const owner = await createUser('owner');
    const link = await createLink(owner.id);
    await expect(
      db
        .insert(abuseReports)
        .values({ code: link.code, category: 'spam', description: 'x'.repeat(1001) }),
    ).rejects.toThrow();
    await expect(
      db.insert(abuseReports).values({ code: link.code, category: 'spam', status: 'resolved' }),
    ).rejects.toThrow();
  });
});
