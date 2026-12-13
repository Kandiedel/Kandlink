import { randomUUID } from 'node:crypto';

import { createSecretToken } from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createUserTokenRepository } from '../src/repositories/user-tokens.ts';
import { users, userTokens } from '../src/schema/index.ts';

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

    expect(await tokens.isEmailVerificationTokenOpen(token, at(hourMs))).toBe(true);
    expect(await tokens.isEmailVerificationTokenOpen(token, at(hourMs))).toBe(true);
    expect(await tokens.isEmailVerificationTokenOpen(older, at(hourMs))).toBe(false);
    expect(await tokens.isEmailVerificationTokenOpen(reset, at(hourMs))).toBe(false);
    expect(await tokens.isEmailVerificationTokenOpen(token, at(24 * hourMs))).toBe(false);
    expect(await verifiedAt(userId)).toBeNull();
    const [row] = await db
      .select({ usedAt: userTokens.usedAt })
      .from(userTokens)
      .where(eq(userTokens.tokenHash, token));
    expect(row?.usedAt).toBeNull();

    expect(await tokens.verifyEmail(token, at(hourMs))).toBe(userId);
    expect(await tokens.isEmailVerificationTokenOpen(token, at(hourMs))).toBe(false);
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
});
