import { describe, expect, it } from 'vitest';

import {
  createEmailVerificationMail,
  createEmailVerificationService,
  createPasswordResetMail,
  createPasswordResetService,
  createSessionService,
  digestSecretToken,
  isValidationError,
  verifyPassword,
} from '../../src/index.ts';
import {
  fastArgon2,
  InMemorySessions,
  InMemoryUsers,
  InMemoryUserTokens,
  RecordingMailQueue,
} from '../../src/testing.ts';

import type { BreachedPasswordCheck } from '../../src/index.ts';

const minuteMs = 60_000;
const newPassword = 'a new and long passphrase';

async function setup() {
  let clock = Date.UTC(2026, 0, 1);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  await users.create({ email: 'Finn@Example.com', username: 'finn', passwordHash: '!' });
  const sessionRows = new InMemorySessions(users);
  const sessions = createSessionService({ sessions: sessionRows, now });
  const tokens = new InMemoryUserTokens(users, sessionRows);
  const mail = new RecordingMailQueue();
  const breached = new Set<string>();
  const breachChecks: string[] = [];
  const breachedPasswords: BreachedPasswordCheck = {
    isBreached: (password) => {
      breachChecks.push(password);
      return Promise.resolve(breached.has(password));
    },
  };
  const prepare = createPasswordResetMail({
    tokens,
    resetUrl: (token) => `https://app.example.com/reset-password?token=${token}`,
    now,
  });
  const service = createPasswordResetService({
    users,
    tokens,
    breachedPasswords,
    mail,
    argon2Parameters: fastArgon2,
    now,
  });
  const currentUser = () => {
    const user = users.byId(users.rows[0]?.id ?? '');
    if (user === undefined) {
      throw new Error('user missing');
    }
    return user;
  };
  /** Prepares a mail and returns the token from its link. */
  const send = async (mailId: string) => {
    const content = await prepare(currentUser(), mailId);
    return new URL(content.resetUrl).searchParams.get('token') ?? '';
  };
  const advance = (ms: number) => {
    clock += ms;
  };
  return {
    users,
    sessions,
    sessionRows,
    tokens,
    mail,
    breached,
    breachChecks,
    prepare,
    service,
    currentUser,
    send,
    advance,
    now,
  };
}

async function validationErrorOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (isValidationError(error)) {
      return error.fieldErrors;
    }
    throw error;
  }
  throw new Error('expected a validation error');
}

describe('password reset', () => {
  it('queues a link for the address of an account, however it is spelled', async () => {
    const { mail, service, currentUser } = await setup();
    await service.request('  FINN@example.COM ', 'de');
    expect(mail.requests).toEqual([
      { kind: 'password_reset', userId: currentUser().id, locale: 'de' },
    ]);
  });

  it('queues nothing for unknown and impossible addresses', async () => {
    const { mail, service } = await setup();
    for (const email of ['nobody@example.com', 'not an address', '']) {
      await service.request(email, 'en');
    }
    expect(mail.requests).toEqual([]);
  });

  it('links to a token that is stored only as a digest and works for 30 minutes', async () => {
    const { tokens, service, prepare, currentUser, advance } = await setup();
    const content = await prepare(currentUser(), 'mail-1');
    expect(content).toMatchObject({
      kind: 'password_reset',
      username: 'finn',
      validForMinutes: 30,
    });
    const token = new URL(content.resetUrl).searchParams.get('token') ?? '';
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(tokens.rows).toMatchObject([{ mailId: 'mail-1', purpose: 'password_reset' }]);
    expect(tokens.rows[0]?.tokenHash.equals(digestSecretToken(token))).toBe(true);
    expect(JSON.stringify(tokens.rows)).not.toContain(token);

    advance(30 * minuteMs - 1);
    expect(await service.isOpen(token)).toBe(true);
    advance(1);
    expect(await service.isOpen(token)).toBe(false);
    expect(await service.reset({ token, password: newPassword, locale: 'en' })).toEqual({
      reset: false,
    });
  });

  it('sets the new password, ends every session, confirms the address and tells the owner', async () => {
    const { users, sessions, mail, service, send, currentUser, now } = await setup();
    const first = await sessions.start(currentUser().id);
    const second = await sessions.start(currentUser().id);
    const token = await send('mail-1');

    expect(await service.reset({ token, password: newPassword, locale: 'de' })).toEqual({
      reset: true,
      userId: currentUser().id,
    });
    const stored = users.rows[0]?.passwordHash ?? '';
    expect((await verifyPassword(stored, newPassword, fastArgon2)).valid).toBe(true);
    expect(await sessions.resume(first.token)).toBeNull();
    expect(await sessions.resume(second.token)).toBeNull();
    expect(currentUser().emailVerifiedAt).toEqual(now());
    expect(mail.requests).toEqual([
      { kind: 'password_changed', userId: currentUser().id, locale: 'de' },
    ]);

    // The link works once.
    expect(await service.isOpen(token)).toBe(false);
    expect(await service.reset({ token, password: `${newPassword}!`, locale: 'de' })).toEqual({
      reset: false,
    });
    expect(users.rows[0]?.passwordHash).toBe(stored);
  });

  it('keeps an earlier confirmation time', async () => {
    const { users, service, send, currentUser } = await setup();
    const confirmedAt = new Date(Date.UTC(2025, 5, 1));
    users.confirmEmail(currentUser().id, confirmedAt);
    await service.reset({ token: await send('mail-1'), password: newPassword, locale: 'en' });
    expect(currentUser().emailVerifiedAt).toEqual(confirmedAt);
  });

  it('retires open confirmation links, since the address is now confirmed', async () => {
    const { users, tokens, service, send, currentUser, now } = await setup();
    const confirm = createEmailVerificationMail({
      tokens,
      verifyUrl: (token) => `https://app.example.com/verify-email?token=${token}`,
      now,
    });
    const confirmation = await confirm(currentUser(), 'mail-1');
    const confirmationToken =
      new URL(confirmation?.verifyUrl ?? 'https://invalid/').searchParams.get('token') ?? '';
    await service.reset({ token: await send('mail-2'), password: newPassword, locale: 'en' });

    const verification = createEmailVerificationService({ tokens, mail: new RecordingMailQueue() });
    expect(await verification.isOpen(confirmationToken)).toBe(false);
    expect(tokens.rows.map((row) => row.purpose)).toEqual(['password_reset']);
    expect(users.rows).toHaveLength(1);
  });

  it('replaces the links of older mails, but keeps those of retries of the same mail', async () => {
    const { service, send } = await setup();
    const first = await send('mail-1');
    const retry = await send('mail-1');
    const newer = await send('mail-2');
    for (const token of [first, retry]) {
      expect(await service.isOpen(token)).toBe(false);
    }
    expect(
      await service.reset({ token: newer, password: newPassword, locale: 'en' }),
    ).toMatchObject({ reset: true });
  });

  it('refuses passwords that break the rules and keeps the link usable', async () => {
    const { breached, mail, service, send } = await setup();
    const token = await send('mail-1');
    breached.add(newPassword);

    expect(
      await validationErrorOf(service.reset({ token, password: 'short', locale: 'en' })),
    ).toEqual({ password: ['password.tooShort'] });
    expect(
      await validationErrorOf(service.reset({ token, password: newPassword, locale: 'en' })),
    ).toEqual({ password: ['password.breached'] });
    expect(await service.isOpen(token)).toBe(true);
    expect(mail.requests).toEqual([]);
  });

  it('checks nothing about the password when the link does not work', async () => {
    const { breachChecks, service } = await setup();
    for (const token of ['', 'short', 'a'.repeat(43)]) {
      expect(await service.reset({ token, password: 'short', locale: 'en' })).toEqual({
        reset: false,
      });
    }
    expect(breachChecks).toEqual([]);
  });

  it('tells whether a link works without using it up', async () => {
    const { tokens, service, send } = await setup();
    const token = await send('mail-1');
    expect(await service.isOpen(token)).toBe(true);
    expect(await service.isOpen(token)).toBe(true);
    expect(tokens.rows).toMatchObject([{ usedAt: null }]);
    for (const malformed of ['', 'short', 'a'.repeat(44)]) {
      expect(await service.isOpen(malformed)).toBe(false);
    }
  });
});
