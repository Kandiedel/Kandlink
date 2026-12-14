import { describe, expect, it, vi } from 'vitest';

import * as password from '../../src/accounts/password.ts';
import { createAccountService, ValidationError } from '../../src/index.ts';
import { fastArgon2, InMemoryUsers, RecordingMailQueue } from '../../src/testing.ts';

import type { BreachedPasswordCheck } from '../../src/index.ts';

const validInput = {
  email: 'finn@example.com',
  username: 'finn',
  password: 'correct horse battery staple',
  locale: 'en',
} as const;

function setup(breached = false) {
  const users = new InMemoryUsers();
  const isBreached = vi.fn(() => Promise.resolve(breached));
  const breachedPasswords: BreachedPasswordCheck = { isBreached };
  const mail = new RecordingMailQueue();
  const accounts = createAccountService({
    users,
    breachedPasswords,
    mail,
    extraReservedUsernames: new Set(['testbrand']),
    argon2Parameters: fastArgon2,
  });
  return { users, accounts, isBreached, mail };
}

async function fieldErrorsOf(promise: Promise<unknown>) {
  const error: unknown = await promise.then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return error instanceof ValidationError ? error.fieldErrors : undefined;
}

describe('signUp', () => {
  it('creates an unverified user with a normalized username and a hashed password', async () => {
    const { users, accounts, mail } = setup();
    const result = await accounts.signUp({ ...validInput, username: ' Finn ' });
    expect(result).toMatchObject({
      outcome: 'created',
      user: { email: 'finn@example.com', username: 'finn', role: 'user', emailVerifiedAt: null },
    });
    expect(result.outcome === 'created' && 'passwordHash' in result.user).toBe(false);
    expect(users.rows[0]?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(users.rows[0]?.passwordHash).not.toContain(validInput.password);
    // The confirmation link goes out in the language of the form.
    expect(mail.requests).toEqual([
      { kind: 'email_verification', userId: users.rows[0]?.id, locale: 'en' },
    ]);
  });

  it('reports every invalid field at once', async () => {
    const { accounts } = setup();
    expect(
      await fieldErrorsOf(
        accounts.signUp({ email: 'nope', username: 'a', password: 'short', locale: 'en' }),
      ),
    ).toEqual({
      email: ['email.invalid'],
      username: ['username.invalid'],
      password: ['password.tooShort'],
    });
  });

  it('blocks reserved and brand usernames', async () => {
    const { accounts } = setup();
    for (const username of ['admin', 'testbrand']) {
      expect(await fieldErrorsOf(accounts.signUp({ ...validInput, username }))).toEqual({
        username: ['username.reserved'],
      });
    }
  });

  it('refuses breached passwords and checks only passwords of valid length', async () => {
    const { accounts, isBreached } = setup(true);
    expect(await fieldErrorsOf(accounts.signUp(validInput))).toEqual({
      password: ['password.breached'],
    });
    await fieldErrorsOf(accounts.signUp({ ...validInput, password: 'short' }));
    expect(isBreached).toHaveBeenCalledTimes(1);
  });

  it('says openly that a username is taken, in any case, and sends no mail', async () => {
    const { accounts, mail } = setup();
    await accounts.signUp(validInput);
    expect(
      await fieldErrorsOf(
        accounts.signUp({ ...validInput, email: 'other@example.com', username: 'FINN' }),
      ),
    ).toEqual({ username: ['username.taken'] });
    expect(mail.requests.map((request) => request.kind)).toEqual(['email_verification']);
  });

  it('answers a taken email address like a new one and hashes in both cases', async () => {
    const { users, accounts, mail } = setup();
    await accounts.signUp(validInput);
    const hash = vi.spyOn(password, 'hashPassword');
    try {
      const result = await accounts.signUp({
        ...validInput,
        email: 'FINN@example.com',
        username: 'someone_else',
        locale: 'de',
      });
      expect(result).toEqual({ outcome: 'emailTaken', email: 'FINN@example.com' });
      expect(hash).toHaveBeenCalledOnce();
    } finally {
      hash.mockRestore();
    }
    expect(users.rows).toHaveLength(1);
    // The owner learns about it, in the language of the person who tried.
    expect(mail.requests.slice(1)).toEqual([
      { kind: 'account_exists', userId: users.rows[0]?.id, locale: 'de' },
    ]);
  });

  it('sends no notice when a taken username is the only conflict reported', async () => {
    const { accounts, mail } = setup();
    await accounts.signUp(validInput);
    expect(
      await fieldErrorsOf(accounts.signUp({ ...validInput, email: 'FINN@example.com' })),
    ).toEqual({ username: ['username.taken'] });
    expect(mail.requests.map((request) => request.kind)).toEqual(['email_verification']);
  });
});

describe('signIn', () => {
  it('accepts email (any case) or username with the right password', async () => {
    const { accounts } = setup();
    await accounts.signUp(validInput);
    for (const identifier of ['finn@example.com', 'FINN@EXAMPLE.COM', 'finn', ' Finn ']) {
      const result = await accounts.signIn({ identifier, password: validInput.password });
      expect(result).toMatchObject({ ok: true, user: { username: 'finn' } });
      expect(result.ok && 'passwordHash' in result.user).toBe(false);
    }
  });

  it('gives the same answer for a wrong password and an unknown account', async () => {
    const { accounts } = setup();
    await accounts.signUp(validInput);
    const dummy = vi.spyOn(password, 'verifyDummyPassword');
    try {
      expect(await accounts.signIn({ identifier: 'finn', password: 'wrong password!' })).toEqual({
        ok: false,
      });
      expect(dummy).not.toHaveBeenCalled();
      expect(
        await accounts.signIn({ identifier: 'nobody', password: validInput.password }),
      ).toEqual({ ok: false });
      // Unknown accounts still cost one Argon2 verification, so timing reveals nothing.
      expect(dummy).toHaveBeenCalledOnce();
    } finally {
      dummy.mockRestore();
    }
  });

  it('rejects oversized identifiers without a database lookup', async () => {
    const { users, accounts } = setup();
    const find = vi.spyOn(users, 'findByEmail');
    expect(
      await accounts.signIn({ identifier: `${'a'.repeat(300)}@x.com`, password: 'x' }),
    ).toEqual({ ok: false });
    expect(find).not.toHaveBeenCalled();
  });

  it('rehashes passwords stored with outdated parameters', async () => {
    const { users, accounts } = setup();
    const oldHash = await password.hashPassword(validInput.password, {
      ...fastArgon2,
      memory: 512,
    });
    await users.create({ email: 'old@example.com', username: 'old_user', passwordHash: oldHash });
    await accounts.signIn({ identifier: 'old_user', password: validInput.password });
    const stored = users.rows.find((row) => row.username === 'old_user')?.passwordHash;
    expect(stored).not.toBe(oldHash);
    expect(stored).toContain('m=1024,t=1,p=1');
  });
});

describe('changePassword', () => {
  const newPassword = 'a brand new passphrase';

  async function signedUp() {
    const context = setup();
    const result = await context.accounts.signUp(validInput);
    if (result.outcome !== 'created') {
      throw new Error('sign-up failed');
    }
    context.mail.requests.length = 0;
    context.isBreached.mockClear();
    return { ...context, user: result.user };
  }

  it('replaces the hash and sends a notice in the given language', async () => {
    const { users, accounts, mail, user } = await signedUp();
    const before = users.rows[0]?.passwordHash;
    await accounts.changePassword(user, {
      currentPassword: validInput.password,
      newPassword,
      locale: 'de',
    });
    expect(users.rows[0]?.passwordHash).not.toBe(before);
    expect(users.rows[0]?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(mail.requests).toEqual([{ kind: 'password_changed', userId: user.id, locale: 'de' }]);
    const signIn = await accounts.signIn({ identifier: 'finn', password: newPassword });
    expect(signIn.ok).toBe(true);
  });

  it('refuses a wrong current password before looking at the new one', async () => {
    const { users, accounts, mail, isBreached, user } = await signedUp();
    const before = users.rows[0]?.passwordHash;
    expect(
      await fieldErrorsOf(
        accounts.changePassword(user, { currentPassword: 'wrong', newPassword: 'x', locale: 'en' }),
      ),
    ).toEqual({ currentPassword: ['password.incorrect'] });
    expect(users.rows[0]?.passwordHash).toBe(before);
    expect(isBreached).not.toHaveBeenCalled();
    expect(mail.requests).toEqual([]);
  });

  it('applies the rules of sign-up to the new password', async () => {
    const { accounts, user, isBreached } = await signedUp();
    const change = (password: string) =>
      fieldErrorsOf(
        accounts.changePassword(user, {
          currentPassword: validInput.password,
          newPassword: password,
          locale: 'en',
        }),
      );
    expect(await change('too short')).toEqual({ newPassword: ['password.tooShort'] });
    expect(await change('x'.repeat(257))).toEqual({ newPassword: ['password.tooLong'] });
    isBreached.mockResolvedValue(true);
    expect(await change(newPassword)).toEqual({ newPassword: ['password.breached'] });
  });
});

describe('changeUsername', () => {
  async function twoAccounts() {
    const context = setup();
    const finn = await context.accounts.signUp(validInput);
    await context.accounts.signUp({ ...validInput, email: 'mia@example.com', username: 'mia' });
    if (finn.outcome !== 'created') {
      throw new Error('sign-up failed');
    }
    return { ...context, user: finn.user };
  }

  it('stores the normalized name, frees the old one and keeps the password', async () => {
    const { users, accounts, user } = await twoAccounts();
    expect(await accounts.changeUsername(user, ' Finn_2 ')).toBe('finn_2');
    expect(users.rows[0]?.username).toBe('finn_2');
    expect(await users.findByUsername('finn')).toBeNull();
    expect(
      (await accounts.signIn({ identifier: 'finn_2', password: validInput.password })).ok,
    ).toBe(true);
    expect((await accounts.signIn({ identifier: 'finn', password: validInput.password })).ok).toBe(
      false,
    );
  });

  it('applies the rules of sign-up', async () => {
    const { accounts, user } = await twoAccounts();
    expect(await fieldErrorsOf(accounts.changeUsername(user, 'a'))).toEqual({
      username: ['username.invalid'],
    });
    expect(await fieldErrorsOf(accounts.changeUsername(user, 'testbrand'))).toEqual({
      username: ['username.reserved'],
    });
    expect(await fieldErrorsOf(accounts.changeUsername(user, 'MIA'))).toEqual({
      username: ['username.taken'],
    });
  });

  it('accepts the current name without a change', async () => {
    const { users, accounts, user } = await twoAccounts();
    const changeUsername = vi.spyOn(users, 'changeUsername');
    expect(await accounts.changeUsername(user, 'FINN')).toBe('finn');
    expect(changeUsername).not.toHaveBeenCalled();
  });
});
