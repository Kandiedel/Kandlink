import { randomUUID } from 'node:crypto';

import {
  createAccountService,
  createEmailChangeMails,
  createEmailChangeService,
  createSecretToken,
  hashPassword,
  noBreachedPasswordCheck,
} from '@kandlink/core';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createMailOutboxRepository } from '../src/repositories/mail-outbox.ts';
import { createPendingEmailChangeRepository } from '../src/repositories/pending-email-changes.ts';
import { createUserTokenRepository } from '../src/repositories/user-tokens.ts';
import { createUserRepository } from '../src/repositories/users.ts';
import { mailOutbox, pendingEmailChanges, userTokens, users } from '../src/schema/index.ts';

import type { AccountUser, Argon2Parameters } from '@kandlink/core';

// Runs as the least-privilege app role, like the web app.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;

afterAll(() => connection.close());

const fastArgon2: Argon2Parameters = { memory: 1024, passes: 1, parallelism: 1 };
const password = 'correct horse battery staple';
const userRepository = createUserRepository(db);
const tokens = createUserTokenRepository(db);
const changes = createPendingEmailChangeRepository(db);
const outbox = createMailOutboxRepository(db);
const mail = {
  enqueue: (request: Parameters<typeof outbox.add>[0]) => outbox.add(request, new Date()),
};
const service = createEmailChangeService({
  users: userRepository,
  changes,
  mail,
  argon2Parameters: fastArgon2,
});
const mails = createEmailChangeMails({
  changes,
  tokens,
  confirmUrl: (token) => `https://app.example.com/confirm-email-change?token=${token}`,
  signInUrl: 'https://app.example.com/login',
});
const accounts = createAccountService({
  users: userRepository,
  breachedPasswords: noBreachedPasswordCheck,
  mail,
  argon2Parameters: fastArgon2,
});

async function createUser({ verified = true } = {}): Promise<AccountUser> {
  const suffix = randomUUID().slice(0, 8);
  const [row] = await db
    .insert(users)
    .values({
      email: `change-${suffix}@example.com`,
      username: `change_${suffix}`,
      passwordHash: await hashPassword(password, fastArgon2),
      emailVerifiedAt: verified ? new Date() : null,
    })
    .returning({
      id: users.id,
      email: users.email,
      username: users.username,
      role: users.role,
      emailVerifiedAt: users.emailVerifiedAt,
    });
  if (row === undefined) {
    throw new Error('insert returned no row');
  }
  return row;
}

function tokenOf(url: string | undefined): string {
  return new URL(url ?? 'https://x.invalid').searchParams.get('token') ?? '';
}

async function oldLink(user: AccountUser): Promise<string> {
  const content = await mails.prepare.email_change_old(user, randomUUID());
  return tokenOf(content?.confirmUrl);
}

async function newLink(user: AccountUser): Promise<string> {
  const content = await mails.prepare.email_change_new(user, randomUUID());
  return tokenOf(content?.confirmUrl);
}

async function kindsQueuedFor(userId: string) {
  const rows = await db
    .select({ kind: mailOutbox.kind, recipient: mailOutbox.recipient })
    .from(mailOutbox)
    .where(eq(mailOutbox.userId, userId));
  return rows;
}

describe('email change with PostgreSQL', () => {
  it('moves through both confirmations and changes the address at the end', async () => {
    const user = await createUser();
    const newEmail = `New-${randomUUID().slice(0, 8)}@Example.org`;
    // An open reset link of the old address must die with the change.
    const reset = createSecretToken();
    await tokens.issue({
      userId: user.id,
      purpose: 'password_reset',
      tokenHash: reset.digest,
      mailId: randomUUID(),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await service.request(user, { newEmail, currentPassword: password, locale: 'en' });
    expect(await service.pending(user)).toMatchObject({ newEmail, stage: 'confirm_old' });
    const first = await oldLink(user);
    expect(await service.openStage(first)).toBe('confirm_old');
    // The new address gets nothing before the old one agreed.
    expect(await mails.recipients.email_change_new(user)).toBeNull();

    expect(await service.confirm(first, 'de')).toEqual({
      outcome: 'confirmedOld',
      userId: user.id,
    });
    expect(await service.confirm(first, 'de')).toEqual({ outcome: 'failed' });
    expect(await mails.recipients.email_change_new(user)).toBe(newEmail);
    const second = await newLink(user);
    expect(await service.openStage(second)).toBe('confirm_new');

    expect(await service.confirm(second, 'de')).toEqual({ outcome: 'changed', userId: user.id });
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row?.email).toBe(newEmail);
    expect(row?.emailVerifiedAt).not.toBeNull();
    expect(await db.$count(pendingEmailChanges, eq(pendingEmailChanges.userId, user.id))).toBe(0);
    expect(await tokens.isTokenOpen(reset.digest, 'password_reset', new Date())).toBe(false);
    expect(await service.confirm(second, 'de')).toEqual({ outcome: 'failed' });
    expect(await kindsQueuedFor(user.id)).toEqual(
      expect.arrayContaining([
        { kind: 'email_change_old', recipient: null },
        { kind: 'email_change_new', recipient: null },
        { kind: 'email_changed', recipient: user.email },
      ]),
    );
  });

  it('lets only one of two simultaneous uses of a link through', async () => {
    const user = await createUser();
    await service.request(user, {
      newEmail: `race-${randomUUID().slice(0, 8)}@example.org`,
      currentPassword: password,
      locale: 'en',
    });
    const link = await oldLink(user);
    const results = await Promise.all([service.confirm(link, 'en'), service.confirm(link, 'en')]);
    expect(results.map((result) => result.outcome).sort()).toEqual(['confirmedOld', 'failed']);
  });

  it('kills the links of a replaced or cancelled change', async () => {
    const user = await createUser();
    await service.request(user, {
      newEmail: 'first@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const first = await oldLink(user);
    await service.request(user, {
      newEmail: 'second@example.org',
      currentPassword: password,
      locale: 'en',
    });
    expect(await service.openStage(first)).toBeNull();
    expect(await service.confirm(first, 'en')).toEqual({ outcome: 'failed' });

    const second = await oldLink(user);
    await service.cancel(user);
    expect(await service.pending(user)).toBeNull();
    expect(await service.confirm(second, 'en')).toEqual({ outcome: 'failed' });
    expect(
      await db.$count(
        userTokens,
        and(eq(userTokens.userId, user.id), eq(userTokens.purpose, 'email_change_old')),
      ),
    ).toBe(0);
  });

  it('drops the change when another account got the address before the last link', async () => {
    const user = await createUser({ verified: false });
    const newEmail = `late-${randomUUID().slice(0, 8)}@example.org`;
    await service.request(user, { newEmail, currentPassword: password, locale: 'en' });
    const link = await newLink(user);
    await db.insert(users).values({
      email: newEmail.toUpperCase(),
      username: `late_${randomUUID().slice(0, 8)}`,
      passwordHash: '!',
    });

    expect(await service.confirm(link, 'en')).toEqual({ outcome: 'failed' });
    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, user.id));
    expect(row?.email).toBe(user.email);
    expect(await service.pending(user)).toBeNull();
  });

  it('queues a notice instead of a link when the address belongs to another account', async () => {
    const user = await createUser({ verified: false });
    const other = await createUser();
    await service.request(user, {
      newEmail: other.email.toUpperCase(),
      currentPassword: password,
      locale: 'en',
    });
    const queued = await kindsQueuedFor(user.id);
    expect(queued).toEqual([{ kind: 'email_change_taken', recipient: null }]);
    expect(await mails.recipients.email_change_taken(user)).toBe(other.email.toUpperCase());
  });
});

describe('username change with PostgreSQL', () => {
  it('renames, frees the old name and refuses a taken one in any case', async () => {
    const user = await createUser();
    const other = await createUser();
    const renamed = `renamed_${randomUUID().slice(0, 8)}`;
    expect(await accounts.changeUsername(user, renamed.toUpperCase())).toBe(renamed);
    expect(await userRepository.findByUsername(user.username)).toBeNull();
    expect(await userRepository.findByUsername(renamed)).toMatchObject({ id: user.id });
    expect(await userRepository.changeUsername(user.id, other.username)).toBe(false);
  });
});
