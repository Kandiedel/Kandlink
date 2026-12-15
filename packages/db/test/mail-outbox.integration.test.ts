import { randomUUID } from 'node:crypto';

import { generateCode, linkMailKinds, mailKinds } from '@kandlink/core';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createMailOutboxRepository } from '../src/repositories/mail-outbox.ts';
import { abuseReports, links, mailOutbox, users } from '../src/schema/index.ts';

// Runs as the least-privilege app role, like the web app's mail worker.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const outbox = createMailOutboxRepository(db);

afterAll(() => connection.close());

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({ email: `mail-${suffix}@example.com`, username: `mail_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user.id;
}

/**
 * Each test queues its mails in a year of its own in the past and claims at that time, so
 * it only ever sees its own mails, never those of other tests (which are due now).
 */
function timeline(year: number) {
  const start = new Date(Date.UTC(year, 0, 1));
  return (ms: number) => new Date(start.getTime() + ms);
}

async function createLink(userId: string) {
  const [link] = await db
    .insert(links)
    .values({ userId, code: generateCode(), targetUrl: 'https://example.org/' })
    .returning({ id: links.id });
  if (link === undefined) {
    throw new Error('insert returned no row');
  }
  return link.id;
}

async function createReport(userId: string) {
  const linkId = await createLink(userId);
  const [report] = await db
    .insert(abuseReports)
    .values({ linkId, code: 'reported', category: 'spam' })
    .returning({ id: abuseReports.id });
  if (report === undefined) {
    throw new Error('insert returned no row');
  }
  return report.id;
}

async function rowsOf(userId: string) {
  return db.select().from(mailOutbox).where(eq(mailOutbox.userId, userId));
}

describe('mail outbox with PostgreSQL', () => {
  it('stores every kind of mail the domain knows', async () => {
    // Due far in the future, so no other test claims them.
    const at = timeline(2990);
    const userId = await createUser();
    const recipient = `gone-${randomUUID()}@example.com`;
    const linkId = await createLink(userId);
    const abuseReportId = await createReport(userId);
    for (const kind of mailKinds) {
      await outbox.add(
        kind === 'account_deleted'
          ? { kind, userId: null, locale: 'en', recipient }
          : kind === 'abuse_report'
            ? { kind, userId: null, locale: 'en', abuseReportId }
            : {
                kind,
                userId,
                locale: 'en',
                ...(kind === 'email_changed' ? { recipient } : {}),
                ...(linkMailKinds.some((linkKind) => linkKind === kind) ? { linkId } : {}),
              },
        at(0),
      );
    }
    const rows = [
      ...(await rowsOf(userId)),
      ...(await db.select().from(mailOutbox).where(isNull(mailOutbox.userId))),
    ].filter(
      (row) =>
        row.userId === userId || row.recipient === recipient || row.abuseReportId === abuseReportId,
    );
    expect(rows.map((row) => row.kind).sort()).toEqual([...mailKinds].sort());
    for (const row of rows) {
      await outbox.remove(row.id);
    }
  });

  it('keeps an address only for mails to an address the account no longer has', async () => {
    const at = timeline(1985);
    const userId = await createUser();
    await outbox.add(
      { kind: 'email_changed', userId, locale: 'en', recipient: 'Old@Example.com' },
      at(0),
    );
    const claimed = await outbox.claimDue({ now: at(0), leaseUntil: at(60_000), limit: 100 });
    expect(claimed).toMatchObject([{ kind: 'email_changed', recipient: 'Old@Example.com' }]);
    await expect(
      outbox.add({ kind: 'email_changed', userId, locale: 'en' }, at(0)),
    ).rejects.toThrow();
    await expect(
      outbox.add(
        { kind: 'password_changed', userId, locale: 'en', recipient: 'x@example.com' },
        at(0),
      ),
    ).rejects.toThrow();
    for (const row of await rowsOf(userId)) {
      await outbox.remove(row.id);
    }
  });

  it('keeps the notice of a deleted account without an account, and nothing else', async () => {
    const at = timeline(1986);
    const userId = await createUser();
    await outbox.add(
      { kind: 'account_deleted', userId: null, locale: 'de', recipient: 'Gone@Example.com' },
      at(0),
    );
    const claimed = await outbox.claimDue({ now: at(0), leaseUntil: at(60_000), limit: 100 });
    expect(claimed).toMatchObject([
      { kind: 'account_deleted', userId: null, locale: 'de', recipient: 'Gone@Example.com' },
    ]);
    // Every other kind belongs to an account; the notice belongs to none and has an address.
    await expect(
      db.insert(mailOutbox).values({ kind: 'account_exists', userId: null, locale: 'en' }),
    ).rejects.toThrow();
    await expect(
      db.insert(mailOutbox).values({
        kind: 'account_deleted',
        userId,
        locale: 'en',
        recipient: 'x@example.com',
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(mailOutbox).values({ kind: 'account_deleted', userId: null, locale: 'en' }),
    ).rejects.toThrow();
    for (const mail of claimed) {
      await outbox.remove(mail.id);
    }
  });

  it('keeps a link only for mails about a link, and drops them with the link', async () => {
    const at = timeline(1987);
    const userId = await createUser();
    const linkId = await createLink(userId);
    await outbox.add({ kind: 'link_blocked', userId, locale: 'en', linkId }, at(0));
    const claimed = await outbox.claimDue({ now: at(0), leaseUntil: at(60_000), limit: 100 });
    expect(claimed).toMatchObject([{ kind: 'link_blocked', userId, linkId }]);
    await expect(
      outbox.add({ kind: 'link_unblocked', userId, locale: 'en' }, at(0)),
    ).rejects.toThrow();
    await expect(
      outbox.add({ kind: 'account_exists', userId, locale: 'en', linkId }, at(0)),
    ).rejects.toThrow();
    await db.delete(links).where(eq(links.id, linkId));
    expect(await rowsOf(userId)).toEqual([]);
  });

  it('keeps a report only for mails to the operators, and drops them with the report', async () => {
    const at = timeline(1988);
    const userId = await createUser();
    const abuseReportId = await createReport(userId);
    await outbox.add({ kind: 'abuse_report', userId: null, locale: 'en', abuseReportId }, at(0));
    const claimed = await outbox.claimDue({ now: at(0), leaseUntil: at(60_000), limit: 100 });
    expect(claimed).toMatchObject([{ kind: 'abuse_report', userId: null, abuseReportId }]);
    // Mails to the operators belong to no account and carry no address.
    await expect(
      db.insert(mailOutbox).values({ kind: 'abuse_report', userId: null, locale: 'en' }),
    ).rejects.toThrow();
    await expect(
      db.insert(mailOutbox).values({ kind: 'abuse_report', userId, locale: 'en', abuseReportId }),
    ).rejects.toThrow();
    await expect(
      db.insert(mailOutbox).values({ kind: 'account_exists', userId, locale: 'en', abuseReportId }),
    ).rejects.toThrow();
    await db.delete(abuseReports).where(eq(abuseReports.id, abuseReportId));
    expect(
      await db.select().from(mailOutbox).where(eq(mailOutbox.kind, 'abuse_report')),
    ).not.toContainEqual(expect.objectContaining({ abuseReportId }));
  });

  it('claims due mails once, counts the attempt and hides them until the lease ends', async () => {
    const at = timeline(1991);
    const userId = await createUser();
    await outbox.add({ kind: 'account_exists', userId, locale: 'de' }, at(0));

    const claimed = await outbox.claimDue({ now: at(0), leaseUntil: at(60_000), limit: 100 });
    expect(claimed).toHaveLength(1);
    expect(claimed).toMatchObject([
      {
        kind: 'account_exists',
        userId,
        locale: 'de',
        attempts: 1,
        admitted: false,
      },
    ]);
    const again = await outbox.claimDue({ now: at(59_999), leaseUntil: at(120_000), limit: 100 });
    expect(again).toEqual([]);

    const afterLease = await outbox.claimDue({ now: at(60_000), leaseUntil: at(1e6), limit: 100 });
    expect(afterLease).toMatchObject([{ id: claimed[0]?.id, attempts: 2 }]);
  });

  it('never hands the same mail to two workers claiming at the same time', async () => {
    const at = timeline(1992);
    const userId = await createUser();
    for (let index = 0; index < 6; index += 1) {
      await outbox.add({ kind: 'account_exists', userId, locale: 'en' }, at(index));
    }
    const claims = await Promise.all(
      [1, 2, 3].map(() => outbox.claimDue({ now: at(10), leaseUntil: at(60_000), limit: 2 })),
    );
    // Every worker gets its full batch, and no mail appears twice.
    expect(claims.map((claim) => claim.length)).toEqual([2, 2, 2]);
    expect(new Set(claims.flat().map((mail) => mail.id)).size).toBe(6);
  });

  it('reschedules, admits and removes mails', async () => {
    const at = timeline(1993);
    const userId = await createUser();
    await outbox.add({ kind: 'account_exists', userId, locale: 'en' }, at(0));
    const [row] = await rowsOf(userId);
    if (row === undefined) {
      throw new Error('mail was not queued');
    }

    await outbox.reschedule(row.id, at(5_000));
    await outbox.admit(row.id);
    expect(await rowsOf(userId)).toMatchObject([{ nextAttemptAt: at(5_000), admitted: true }]);

    await outbox.remove(row.id);
    expect(await rowsOf(userId)).toEqual([]);
  });

  it('stores no content, no address for mails to the account, and disappears with it', async () => {
    const at = timeline(1994);
    const userId = await createUser();
    await outbox.add({ kind: 'account_exists', userId, locale: 'en' }, at(0));
    const [row] = await rowsOf(userId);
    expect(Object.keys(row ?? {}).sort()).toEqual([
      'abuseReportId',
      'admitted',
      'attempts',
      'createdAt',
      'id',
      'kind',
      'linkId',
      'locale',
      'nextAttemptAt',
      'recipient',
      'userId',
    ]);
    expect(row?.recipient).toBeNull();

    await db.delete(users).where(eq(users.id, userId));
    expect(await rowsOf(userId)).toEqual([]);
  });

  it('accepts only supported languages', async () => {
    const userId = await createUser();
    await expect(
      db.insert(mailOutbox).values({ kind: 'account_exists', userId, locale: 'fr' }),
    ).rejects.toThrow();
  });
});
