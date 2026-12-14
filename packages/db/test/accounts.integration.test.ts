import { randomUUID } from 'node:crypto';

import {
  createAccountService,
  createSessionService,
  hashPassword,
  noBreachedPasswordCheck,
  ValidationError,
} from '@kandlink/core';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';

import { createDatabase } from '../src/client.ts';
import { createMailOutboxRepository } from '../src/repositories/mail-outbox.ts';
import { createSessionRepository } from '../src/repositories/sessions.ts';
import { createUserRepository } from '../src/repositories/users.ts';
import { mailOutbox, sessions, users } from '../src/schema/index.ts';
import { SEED_PASSWORD, SEED_USERS, seedDevelopmentData } from '../src/seed.ts';

import type { Argon2Parameters } from '@kandlink/core';

// Everything runs as the least-privilege app role, like the real apps.
const connection = createDatabase({ url: inject('databaseUrls').appUrl, applicationName: 'test' });
const { db } = connection;

afterAll(() => connection.close());

const fastArgon2: Argon2Parameters = { memory: 1024, passes: 1, parallelism: 1 };
const password = 'correct horse battery staple';
const userRepository = createUserRepository(db);
const outbox = createMailOutboxRepository(db);
const accounts = createAccountService({
  users: userRepository,
  breachedPasswords: noBreachedPasswordCheck,
  mail: { enqueue: (request) => outbox.add(request, new Date()) },
  argon2Parameters: fastArgon2,
});

function uniqueInput() {
  const suffix = randomUUID().slice(0, 8);
  return {
    email: `user-${suffix}@example.com`,
    username: `user_${suffix}`,
    password,
    locale: 'en',
  } as const;
}

async function signUpNew() {
  const input = uniqueInput();
  const result = await accounts.signUp(input);
  if (result.outcome !== 'created') {
    throw new Error('expected a new account');
  }
  return { input, user: result.user };
}

describe('sign-up with PostgreSQL', () => {
  it('stores the account and answers a taken address (any case) without a second row', async () => {
    const { input, user } = await signUpNew();
    expect(user).toMatchObject({ username: input.username, role: 'user', emailVerifiedAt: null });

    const again = await accounts.signUp({
      ...uniqueInput(),
      email: input.email.toUpperCase(),
      locale: 'de',
    });
    expect(again).toEqual({ outcome: 'emailTaken', email: input.email.toUpperCase() });
    expect(await db.$count(users, eq(users.email, input.email))).toBe(1);
    // The confirmation link for the new account and the notice for the owner are queued,
    // without address or content.
    const queued = await db
      .select({ kind: mailOutbox.kind, locale: mailOutbox.locale })
      .from(mailOutbox)
      .where(eq(mailOutbox.userId, user.id));
    expect(queued.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: 'account_exists', locale: 'de' },
      { kind: 'email_verification', locale: 'en' },
    ]);
  });

  it('resolves concurrent sign-ups for the same name or address through the constraints', async () => {
    const base = uniqueInput();
    const sameName = await Promise.allSettled(
      [1, 2, 3].map((n) => accounts.signUp({ ...base, email: `n${String(n)}-${base.email}` })),
    );
    expect(sameName.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    for (const result of sameName) {
      if (result.status === 'rejected') {
        expect(result.reason).toBeInstanceOf(ValidationError);
      }
    }

    const other = uniqueInput();
    const sameAddress = await Promise.all(
      [1, 2, 3].map((n) =>
        accounts.signUp({ ...other, username: `${other.username}${String(n)}` }),
      ),
    );
    expect(sameAddress.map((result) => result.outcome).sort()).toEqual([
      'created',
      'emailTaken',
      'emailTaken',
    ]);
  });
});

describe('sign-in with PostgreSQL', () => {
  it('finds accounts by address (any case) or name', async () => {
    const { input, user } = await signUpNew();
    for (const identifier of [input.email.toUpperCase(), input.username.toUpperCase()]) {
      expect(await accounts.signIn({ identifier, password })).toEqual({ ok: true, user });
    }
    expect(
      await accounts.signIn({ identifier: input.username, password: 'wrong password' }),
    ).toEqual({ ok: false });
  });

  it('stores the new hash when a password is rehashed', async () => {
    const { input, user } = await signUpNew();
    const oldHash = await hashPassword(password, { ...fastArgon2, memory: 512 });
    await userRepository.updatePasswordHash(user.id, oldHash);
    await accounts.signIn({ identifier: input.username, password });
    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    expect(row?.passwordHash).not.toBe(oldHash);
    expect(row?.passwordHash).toContain('m=1024,t=1,p=1');
  });

  it('lets the development seed accounts sign in with the documented password', async () => {
    await seedDevelopmentData(db);
    for (const seedUser of SEED_USERS) {
      const result = await accounts.signIn({
        identifier: seedUser.username,
        password: SEED_PASSWORD,
      });
      expect(result).toMatchObject({ ok: true, user: { role: seedUser.role } });
    }
  });
});

describe('sessions with PostgreSQL', () => {
  let clock = Date.now();
  const sessionService = createSessionService({
    sessions: createSessionRepository(db),
    policy: { idleTimeoutMs: 60_000, absoluteLifetimeMs: 600_000, touchIntervalMs: 10_000 },
    now: () => new Date(clock),
  });

  it('resumes, records activity and ends sessions', async () => {
    const { user } = await signUpNew();
    const { token } = await sessionService.start(user.id, { userAgentLabel: 'Firefox · Linux' });
    expect(await sessionService.resume(token)).toMatchObject({ user });

    clock += 20_000;
    await sessionService.resume(token);
    const [row] = await db.select().from(sessions).where(eq(sessions.userId, user.id));
    expect(row?.lastSeenAt.getTime()).toBe(clock);
    expect(row?.userAgentLabel).toBe('Firefox · Linux');

    await sessionService.end(token);
    expect(await sessionService.resume(token)).toBeNull();
    expect(await db.$count(sessions, eq(sessions.userId, user.id))).toBe(0);
  });

  it('deletes idle sessions when they are resumed', async () => {
    const { user } = await signUpNew();
    const { token } = await sessionService.start(user.id);
    clock += 60_000;
    expect(await sessionService.resume(token)).toBeNull();
    expect(await db.$count(sessions, eq(sessions.userId, user.id))).toBe(0);
  });

  it("ends all sessions of one user except the current one, and no one else's", async () => {
    const { user } = await signUpNew();
    const { user: bystander } = await signUpNew();
    const current = await sessionService.start(user.id);
    const other = await sessionService.start(user.id);
    const theirs = await sessionService.start(bystander.id);

    await sessionService.endAllForUser(user.id, current.token);
    expect(await sessionService.resume(other.token)).toBeNull();
    expect(await sessionService.resume(current.token)).not.toBeNull();
    expect(await sessionService.resume(theirs.token)).not.toBeNull();
  });

  it('rotates on sign-in and disappears with the account', async () => {
    const { user } = await signUpNew();
    const before = await sessionService.start(user.id);
    const after = await sessionService.start(user.id, { replaces: before.token });
    expect(await sessionService.resume(before.token)).toBeNull();

    await db.delete(users).where(eq(users.id, user.id));
    expect(await sessionService.resume(after.token)).toBeNull();
  });

  it('lists the active sessions of one user and ends one of them by its handle', async () => {
    const { user } = await signUpNew();
    const { user: bystander } = await signUpNew();
    const current = await sessionService.start(user.id, { userAgentLabel: 'Firefox · Linux' });
    clock += 1_000;
    const other = await sessionService.start(user.id, { userAgentLabel: 'Safari · iOS' });
    const theirs = await sessionService.start(bystander.id);

    const list = await sessionService.list(user.id, current.token);
    expect(
      list.map(({ userAgentLabel, current: isCurrent }) => [userAgentLabel, isCurrent]),
    ).toEqual([
      ['Firefox · Linux', true],
      ['Safari · iOS', false],
    ]);
    const [theirSummary] = await sessionService.list(bystander.id, theirs.token);
    expect(await sessionService.endOne(user.id, theirSummary?.handle ?? '', current.token)).toBe(
      false,
    );
    expect(await sessionService.endOne(user.id, list[1]?.handle ?? '', current.token)).toBe(true);
    expect(await sessionService.resume(other.token)).toBeNull();
    expect(await sessionService.resume(current.token)).not.toBeNull();
    expect(await sessionService.resume(theirs.token)).not.toBeNull();
  });
});

describe('password change with PostgreSQL', () => {
  const sessionService = createSessionService({ sessions: createSessionRepository(db) });

  it("stores the new hash, ends every session of the account and no one else's", async () => {
    const { input, user } = await signUpNew();
    const { user: bystander } = await signUpNew();
    const mine = await sessionService.start(user.id);
    const theirs = await sessionService.start(bystander.id);
    const newPassword = 'a brand new passphrase';

    await accounts.changePassword(user, { currentPassword: password, newPassword, locale: 'de' });

    expect(await sessionService.resume(mine.token)).toBeNull();
    expect(await sessionService.resume(theirs.token)).not.toBeNull();
    expect(await accounts.signIn({ identifier: input.username, password })).toEqual({ ok: false });
    expect(await accounts.signIn({ identifier: input.username, password: newPassword })).toEqual({
      ok: true,
      user,
    });
    const notices = await db
      .select({ kind: mailOutbox.kind, locale: mailOutbox.locale })
      .from(mailOutbox)
      .where(eq(mailOutbox.userId, user.id));
    expect(notices).toContainEqual({ kind: 'password_changed', locale: 'de' });
  });

  it('changes nothing for a wrong current password', async () => {
    const { input, user } = await signUpNew();
    const session = await sessionService.start(user.id);
    await expect(
      accounts.changePassword(user, {
        currentPassword: 'wrong password',
        newPassword: 'a brand new passphrase',
        locale: 'en',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await sessionService.resume(session.token)).not.toBeNull();
    expect(await accounts.signIn({ identifier: input.username, password })).toMatchObject({
      ok: true,
    });
  });
});
