import { randomUUID } from 'node:crypto';

import { createSecretToken } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createUserTokenRepository } from '../src/repositories/user-tokens.ts';
import { sessions, users, userTokens } from '../src/schema/index.ts';

import type { UserTokenPurpose } from '@kandlink/core';

// Runs as the least-privilege app role, like the web app.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;
const tokens = createUserTokenRepository(db);

afterAll(() => connection.close());

const hourMs = 3_600_000;
const start = new Date(Date.UTC(2026, 0, 1));
const at = (ms: number) => new Date(start.getTime() + ms);

async function createUser() {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({ email: `tok-${suffix}@example.com`, username: `tok_${suffix}`, passwordHash: '!' })
    .returning({ id: users.id });
  if (user === undefined) {
    throw new Error('insert returned no row');
  }
  return user.id;
}

async function issue(
  userId: string,
  mailId: string,
  purpose: UserTokenPurpose = 'email_verification',
) {
  const { digest } = createSecretToken();
  await tokens.issue({
    userId,
    purpose,
    tokenHash: digest,
    mailId,
    createdAt: start,
    expiresAt: at(24 * hourMs),
  });
  return digest;
}

async function startSession(userId: string) {
  const { digest } = createSecretToken();
  await db.insert(sessions).values({ id: digest, userId, expiresAt: at(30 * 24 * hourMs) });
  return digest;
}

async function sessionCount(userId: string) {
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.length;
}

async function passwordHashOf(userId: string) {
  const [row] = await db
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  return row?.hash;
}

async function verifiedAt(userId: string) {
  const [row] = await db
    .select({ at: users.emailVerifiedAt })
    .from(users)
    .where(eq(users.id, userId));
  return row?.at ?? null;
}

describe('user tokens with PostgreSQL', () => {
  it('confirms the address with a valid token, once', async () => {
    const userId = await createUser();
    const token = await issue(userId, randomUUID());

    expect(await tokens.verifyEmail(token, at(hourMs))).toBe(userId);
    expect(await verifiedAt(userId)).toEqual(at(hourMs));
    expect(await tokens.verifyEmail(token, at(2 * hourMs))).toBeNull();
    // The first confirmation time stays.
    expect(await verifiedAt(userId)).toEqual(at(hourMs));
  });

  it('refuses expired tokens and tokens of another purpose', async () => {
    const userId = await createUser();
    const expired = await issue(userId, randomUUID());
    expect(await tokens.verifyEmail(expired, at(24 * hourMs))).toBeNull();
    const reset = await issue(userId, randomUUID(), 'password_reset');
    expect(await tokens.verifyEmail(reset, at(hourMs))).toBeNull();
    expect(await verifiedAt(userId)).toBeNull();
  });

  it('keeps tokens of the same mail and removes those of older mails', async () => {
    const userId = await createUser();
    const mailId = randomUUID();
    const older = await issue(userId, randomUUID());
    const first = await issue(userId, mailId);
    const retry = await issue(userId, mailId);
    const reset = await issue(userId, randomUUID(), 'password_reset');

    expect(await tokens.verifyEmail(older, at(hourMs))).toBeNull();
    expect(await tokens.verifyEmail(retry, at(hourMs))).toBe(userId);
    // Using one link removes the other links of the purpose, but not other purposes.
    expect(await tokens.verifyEmail(first, at(hourMs))).toBeNull();
    const left = await db
      .select({ tokenHash: userTokens.tokenHash })
      .from(userTokens)
      .where(eq(userTokens.userId, userId));
    expect(left.map((row) => row.tokenHash.toString('hex')).sort()).toEqual(
      [retry, reset].map((digest) => digest.toString('hex')).sort(),
    );
  });

  it('looks tokens up without using them, by the same rules', async () => {
    const userId = await createUser();
    const older = await issue(userId, randomUUID());
    const token = await issue(userId, randomUUID());
    const reset = await issue(userId, randomUUID(), 'password_reset');

    expect(await tokens.isTokenOpen(token, 'email_verification', at(hourMs))).toBe(true);
    expect(await tokens.isTokenOpen(token, 'email_verification', at(hourMs))).toBe(true);
    expect(await tokens.isTokenOpen(older, 'email_verification', at(hourMs))).toBe(false);
    expect(await tokens.isTokenOpen(reset, 'email_verification', at(hourMs))).toBe(false);
    expect(await tokens.isTokenOpen(token, 'email_verification', at(24 * hourMs))).toBe(false);
    expect(await verifiedAt(userId)).toBeNull();
    const [row] = await db
      .select({ usedAt: userTokens.usedAt })
      .from(userTokens)
      .where(eq(userTokens.tokenHash, token));
    expect(row?.usedAt).toBeNull();

    expect(await tokens.verifyEmail(token, at(hourMs))).toBe(userId);
    expect(await tokens.isTokenOpen(token, 'email_verification', at(hourMs))).toBe(false);
  });

  it('lets only one of two concurrent uses of a token succeed', async () => {
    const userId = await createUser();
    const token = await issue(userId, randomUUID());
    const results = await Promise.all([
      tokens.verifyEmail(token, at(hourMs)),
      tokens.verifyEmail(token, at(hourMs)),
    ]);
    expect(results.filter((result) => result === userId)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(1);
  });

  it('never touches the tokens of other users', async () => {
    const userId = await createUser();
    const bystander = await createUser();
    const theirs = await issue(bystander, randomUUID());
    await issue(userId, randomUUID());
    const mine = await issue(userId, randomUUID());
    expect(await tokens.verifyEmail(mine, at(hourMs))).toBe(userId);
    expect(await tokens.verifyEmail(theirs, at(hourMs))).toBe(bystander);
  });

  describe('password reset', () => {
    it('replaces the password, confirms the address and ends every session, once', async () => {
      const userId = await createUser();
      await startSession(userId);
      await startSession(userId);
      const token = await issue(userId, randomUUID(), 'password_reset');
      expect(await tokens.isTokenOpen(token, 'password_reset', at(hourMs))).toBe(true);

      expect(await tokens.resetPassword(token, 'new-hash', at(hourMs))).toBe(userId);
      expect(await passwordHashOf(userId)).toBe('new-hash');
      expect(await verifiedAt(userId)).toEqual(at(hourMs));
      expect(await sessionCount(userId)).toBe(0);

      await startSession(userId);
      expect(await tokens.isTokenOpen(token, 'password_reset', at(hourMs))).toBe(false);
      expect(await tokens.resetPassword(token, 'other-hash', at(hourMs))).toBeNull();
      expect(await passwordHashOf(userId)).toBe('new-hash');
      expect(await sessionCount(userId)).toBe(1);
    });

    it('refuses expired, replaced and confirmation tokens and then changes nothing', async () => {
      const userId = await createUser();
      await startSession(userId);
      const replaced = await issue(userId, randomUUID(), 'password_reset');
      const token = await issue(userId, randomUUID(), 'password_reset');
      const confirmation = await issue(userId, randomUUID());

      for (const [candidate, now] of [
        [replaced, at(hourMs)],
        [token, at(24 * hourMs)],
        [confirmation, at(hourMs)],
      ] as const) {
        expect(await tokens.resetPassword(candidate, 'new-hash', now)).toBeNull();
      }
      expect(await passwordHashOf(userId)).toBe('!');
      expect(await verifiedAt(userId)).toBeNull();
      expect(await sessionCount(userId)).toBe(1);
    });

    it('removes the other reset and confirmation links of the user only', async () => {
      const userId = await createUser();
      const bystander = await createUser();
      await startSession(bystander);
      const theirs = await issue(bystander, randomUUID(), 'password_reset');
      const mailId = randomUUID();
      const token = await issue(userId, mailId, 'password_reset');
      const retry = await issue(userId, mailId, 'password_reset');
      await issue(userId, randomUUID());

      expect(await tokens.resetPassword(token, 'new-hash', at(hourMs))).toBe(userId);
      const left = await db
        .select({ tokenHash: userTokens.tokenHash })
        .from(userTokens)
        .where(eq(userTokens.userId, userId));
      expect(left.map((row) => row.tokenHash.toString('hex'))).toEqual([token.toString('hex')]);
      expect(await tokens.resetPassword(retry, 'other-hash', at(hourMs))).toBeNull();
      expect(await sessionCount(bystander)).toBe(1);
      expect(await tokens.isTokenOpen(theirs, 'password_reset', at(hourMs))).toBe(true);
    });

    it('lets only one of two concurrent resets with the same token succeed', async () => {
      const userId = await createUser();
      const token = await issue(userId, randomUUID(), 'password_reset');
      const results = await Promise.all([
        tokens.resetPassword(token, 'first-hash', at(hourMs)),
        tokens.resetPassword(token, 'second-hash', at(hourMs)),
      ]);
      expect(results.filter((result) => result === userId)).toHaveLength(1);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      expect(['first-hash', 'second-hash']).toContain(await passwordHashOf(userId));
    });
  });
});
