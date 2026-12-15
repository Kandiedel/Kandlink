import { randomBytes, randomUUID } from 'node:crypto';

import { cleanupCutoffs } from '@kandlink/core';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createCleanup } from '../src/repositories/cleanup.ts';
import {
  abuseReports,
  pendingEmailChanges,
  sessions,
  users,
  userTokens,
} from '../src/schema/index.ts';

import type { UserTokenPurpose } from '@kandlink/core';

// Runs as the least-privilege app role, which the job uses in production.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const cleanup = createCleanup(db);

afterAll(() => connection.close());

// Other test files share this database and store rows dated from 1970 on. The job runs
// as if it were 1960, so it can only ever delete the rows these tests store.
const minuteMs = 60_000;
const cutoffs = cleanupCutoffs(new Date(Date.UTC(1960, 5, 1)));
const before = (time: Date) => new Date(time.getTime() - minuteMs);
const after = (time: Date) => new Date(time.getTime() + minuteMs);

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({
      email: `clean-${suffix}@example.com`,
      username: `clean_${suffix}`,
      passwordHash: '!',
    })
    .returning({ id: users.id });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user.id;
}

async function addToken(
  userId: string,
  purpose: UserTokenPurpose,
  { expiresAt, usedAt = null }: { expiresAt: Date; usedAt?: Date | null },
) {
  const changesEmail = purpose === 'email_change_old' || purpose === 'email_change_new';
  const [token] = await db
    .insert(userTokens)
    .values({
      userId,
      purpose,
      tokenHash: randomBytes(32),
      newEmail: changesEmail ? 'next@example.com' : null,
      createdAt: before(before(cutoffs.now)),
      expiresAt,
      usedAt,
    })
    .returning({ id: userTokens.id });
  if (token === undefined) {
    throw new Error('insert returned no row');
  }
  return token.id;
}

async function addSession(
  userId: string,
  { lastSeenAt, expiresAt }: { lastSeenAt: Date; expiresAt: Date },
) {
  const id = randomBytes(32);
  await db.insert(sessions).values({ id, userId, createdAt: lastSeenAt, lastSeenAt, expiresAt });
  return id;
}

async function addReport(resolvedAt: Date | null) {
  const [report] = await db
    .insert(abuseReports)
    .values({
      code: 'cleanup',
      category: 'phishing',
      status: resolvedAt === null ? 'open' : 'resolved',
      createdAt: before(resolvedAt ?? cutoffs.now),
      resolvedAt,
    })
    .returning({ id: abuseReports.id });
  if (report === undefined) {
    throw new Error('insert returned no row');
  }
  return report.id;
}

async function remainingTokens(ids: string[]) {
  const rows = await db
    .select({ id: userTokens.id })
    .from(userTokens)
    .where(inArray(userTokens.id, ids));
  return rows.map((row) => row.id).sort();
}

describe('cleanup job with PostgreSQL', () => {
  it('deletes expired email changes with their tokens and keeps a running one', async () => {
    const expiredUser = await createUser();
    const runningUser = await createUser();
    await db.insert(pendingEmailChanges).values([
      {
        userId: expiredUser,
        newEmail: 'gone@example.com',
        stage: 'confirm_new',
        createdAt: before(before(cutoffs.now)),
        expiresAt: before(cutoffs.now),
      },
      {
        userId: runningUser,
        newEmail: 'kept@example.com',
        stage: 'confirm_old',
        createdAt: before(cutoffs.now),
        expiresAt: after(cutoffs.now),
      },
    ]);
    const live = { expiresAt: after(cutoffs.now) };
    const expiredChangeTokens = [
      await addToken(expiredUser, 'email_change_old', { ...live, usedAt: null }),
      await addToken(expiredUser, 'email_change_new', live),
    ];
    const kept = [
      await addToken(expiredUser, 'password_reset', live),
      await addToken(runningUser, 'email_change_old', live),
    ];

    expect(await cleanup.run(cutoffs)).toEqual({
      pendingEmailChanges: 1,
      userTokens: 2,
      sessions: 0,
      abuseReports: 0,
    });
    const changes = await db
      .select({ userId: pendingEmailChanges.userId })
      .from(pendingEmailChanges)
      .where(inArray(pendingEmailChanges.userId, [expiredUser, runningUser]));
    expect(changes).toEqual([{ userId: runningUser }]);
    expect(await remainingTokens([...expiredChangeTokens, ...kept])).toEqual(kept.sort());
  });

  it('deletes expired and used tokens and keeps unused ones that are still valid', async () => {
    const userId = await createUser();
    const expired = await addToken(userId, 'password_reset', { expiresAt: cutoffs.now });
    const used = await addToken(userId, 'email_verification', {
      expiresAt: after(cutoffs.now),
      usedAt: before(cutoffs.now),
    });
    const valid = await addToken(userId, 'password_reset', { expiresAt: after(cutoffs.now) });

    expect((await cleanup.run(cutoffs)).userTokens).toBe(2);
    expect(await remainingTokens([expired, used, valid])).toEqual([valid]);
  });

  it('deletes expired sessions and sessions idle past the timeout', async () => {
    const userId = await createUser();
    const active = { lastSeenAt: after(cutoffs.sessionsIdleSince), expiresAt: after(cutoffs.now) };
    await addSession(userId, { ...active, expiresAt: cutoffs.now });
    await addSession(userId, { ...active, lastSeenAt: cutoffs.sessionsIdleSince });
    const kept = await addSession(userId, active);

    expect((await cleanup.run(cutoffs)).sessions).toBe(2);
    const rows = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    expect(rows).toEqual([{ id: kept }]);
  });

  it('deletes reports resolved before the retention period and keeps the rest', async () => {
    const old = await addReport(cutoffs.reportsResolvedBefore);
    const recent = await addReport(after(cutoffs.reportsResolvedBefore));
    const open = await addReport(null);

    expect((await cleanup.run(cutoffs)).abuseReports).toBe(1);
    const rows = await db
      .select({ id: abuseReports.id })
      .from(abuseReports)
      .where(inArray(abuseReports.id, [old, recent, open]));
    expect(rows.map((row) => row.id).sort()).toEqual([recent, open].sort());
  });

  it('deletes in batches until nothing is left', async () => {
    const userId = await createUser();
    const expired = { lastSeenAt: before(cutoffs.now), expiresAt: cutoffs.now };
    for (let index = 0; index < 7; index += 1) {
      await addSession(userId, expired);
    }

    expect((await createCleanup(db, { batchSize: 3 }).run(cutoffs)).sessions).toBe(7);
    expect(await db.$count(sessions, eq(sessions.userId, userId))).toBe(0);
  });

  it('deletes every row once when runs overlap', async () => {
    const userId = await createUser();
    const expired = { lastSeenAt: before(cutoffs.now), expiresAt: cutoffs.now };
    for (let index = 0; index < 20; index += 1) {
      await addSession(userId, expired);
    }

    const small = createCleanup(db, { batchSize: 2 });
    const results = await Promise.all([
      small.run(cutoffs),
      small.run(cutoffs),
      cleanup.run(cutoffs),
    ]);
    expect(results.reduce((sum, result) => sum + result.sessions, 0)).toBe(20);
    expect(await db.$count(sessions, eq(sessions.userId, userId))).toBe(0);
    expect(await cleanup.run(cutoffs)).toEqual({
      pendingEmailChanges: 0,
      userTokens: 0,
      sessions: 0,
      abuseReports: 0,
    });
  });
});
