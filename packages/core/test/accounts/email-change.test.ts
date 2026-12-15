import { describe, expect, it } from 'vitest';

import {
  createEmailChangeMails,
  createEmailChangeService,
  hashPassword,
  ValidationError,
} from '../../src/index.ts';
import {
  fastArgon2,
  InMemoryPendingEmailChanges,
  InMemorySessions,
  InMemoryUsers,
  InMemoryUserTokens,
  RecordingMailQueue,
} from '../../src/testing.ts';

import type { AccountUser, MailKind, MailRecipients, QueuedMail } from '../../src/index.ts';

const password = 'correct horse battery staple';
const day = 24 * 60 * 60_000;

async function setup({ verified = true } = {}) {
  let clock = Date.UTC(2026, 11, 1);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions(users);
  const tokens = new InMemoryUserTokens(users, sessions);
  const changes = new InMemoryPendingEmailChanges(users, tokens);
  const mail = new RecordingMailQueue();
  const passwordHash = await hashPassword(password, fastArgon2);
  await users.create({ email: 'Finn@Example.com', username: 'finn', passwordHash });
  await users.create({ email: 'mia@example.com', username: 'mia', passwordHash });
  const finnRow = users.rows[0];
  if (finnRow === undefined) {
    throw new Error('no user');
  }
  if (verified) {
    users.confirmEmail(finnRow.id, now());
  }
  const service = createEmailChangeService({
    users,
    changes,
    mail,
    argon2Parameters: fastArgon2,
    now,
  });
  const mails = createEmailChangeMails({
    changes,
    tokens,
    confirmUrl: (token) => `https://app.example.com/confirm-email-change?token=${token}`,
    signInUrl: 'https://app.example.com/login',
    now,
  });
  const finn = (): AccountUser => {
    const user = users.byId(finnRow.id);
    if (user === undefined) {
      throw new Error('no user');
    }
    return user;
  };
  function prepare(kind: MailKind, user: AccountUser, mailId: string) {
    switch (kind) {
      case 'email_change_old':
        return mails.prepare.email_change_old(user, mailId);
      case 'email_change_new':
        return mails.prepare.email_change_new(user, mailId);
      case 'email_change_taken':
        return mails.prepare.email_change_taken();
      case 'email_changed':
        return mails.prepare.email_changed(user);
      case 'account_exists':
      case 'email_verification':
      case 'password_reset':
      case 'password_changed':
      case 'api_key_created':
      case 'account_deleted':
      case 'link_blocked':
      case 'link_unblocked':
      case 'abuse_report':
        throw new Error(`not an email change mail: ${kind}`);
    }
  }
  /** Prepares the last queued mail like the outbox would and returns its link token. */
  async function deliverLast() {
    const request = mail.requests.at(-1);
    if (request === undefined || request.userId === null) {
      throw new Error('no mail for an account');
    }
    const queued: QueuedMail = { ...request, id: crypto.randomUUID(), attempts: 1, admitted: true };
    const user = finn();
    const recipients: MailRecipients = mails.recipients;
    const recipient = await recipients[request.kind]?.(user, queued);
    const content = await prepare(request.kind, user, queued.id);
    const token =
      content !== null && 'confirmUrl' in content
        ? new URL(content.confirmUrl).searchParams.get('token')
        : null;
    return { request, recipient, content, token: token ?? '' };
  }
  return {
    users,
    tokens,
    changes,
    mail,
    service,
    finn,
    deliverLast,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

async function fieldErrorsOf(promise: Promise<unknown>) {
  const error: unknown = await promise.then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return error instanceof ValidationError ? error.fieldErrors : undefined;
}

describe('email change', () => {
  it('asks the old address first, then the new one, and only then changes it', async () => {
    const { service, finn, mail, deliverLast, users } = await setup();
    await service.request(finn(), {
      newEmail: ' New@Example.org ',
      currentPassword: password,
      locale: 'de',
    });
    expect(await service.pending(finn())).toMatchObject({
      newEmail: 'New@Example.org',
      stage: 'confirm_old',
    });

    const old = await deliverLast();
    expect(old.request).toEqual({ kind: 'email_change_old', userId: finn().id, locale: 'de' });
    // To the current address (no recipient override), naming the new one.
    expect(old.recipient).toBeUndefined();
    expect(old.content).toMatchObject({ newEmail: 'New@Example.org', validForHours: 24 });
    expect(await service.openStage(old.token)).toBe('confirm_old');

    expect(await service.confirm(old.token, 'en')).toEqual({
      outcome: 'confirmedOld',
      userId: finn().id,
    });
    expect(finn().email).toBe('Finn@Example.com');
    expect(await service.confirm(old.token, 'en')).toEqual({ outcome: 'failed' });

    const fresh = await deliverLast();
    expect(fresh.request).toEqual({ kind: 'email_change_new', userId: finn().id, locale: 'en' });
    expect(fresh.recipient).toBe('New@Example.org');
    expect(await service.openStage(fresh.token)).toBe('confirm_new');

    expect(await service.confirm(fresh.token, 'en')).toEqual({
      outcome: 'changed',
      userId: finn().id,
    });
    expect(finn().email).toBe('New@Example.org');
    expect(finn().emailVerifiedAt).not.toBeNull();
    expect(await service.pending(finn())).toBeNull();
    expect(mail.requests.at(-1)).toEqual({
      kind: 'email_changed',
      userId: finn().id,
      locale: 'en',
      recipient: 'Finn@Example.com',
    });
    expect(await service.confirm(fresh.token, 'en')).toEqual({ outcome: 'failed' });
    expect(users.rows).toHaveLength(2);
  });

  it('skips the old address when it was never confirmed', async () => {
    const { service, finn, deliverLast } = await setup({ verified: false });
    await service.request(finn(), {
      newEmail: 'new@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const fresh = await deliverLast();
    expect(fresh.request.kind).toBe('email_change_new');
    expect(fresh.recipient).toBe('new@example.org');
    expect(await service.confirm(fresh.token, 'en')).toMatchObject({ outcome: 'changed' });
    expect(finn().email).toBe('new@example.org');
  });

  it('does not accept the link of the new address at the first stage, nor the other way round', async () => {
    const { service, finn, deliverLast, tokens } = await setup();
    await service.request(finn(), {
      newEmail: 'new@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const old = await deliverLast();
    // A token of the right purpose but for another address does not count either.
    const row = tokens.rows.find((candidate) => candidate.purpose === 'email_change_old');
    expect(row).toBeDefined();
    tokens.rows = tokens.rows.map((candidate) =>
      candidate === row ? { ...candidate, newEmail: 'other@example.org' } : candidate,
    );
    expect(await service.openStage(old.token)).toBeNull();
    expect(await service.confirm(old.token, 'en')).toEqual({ outcome: 'failed' });
  });

  it('sends a notice instead of a link when another account has the new address', async () => {
    const { service, finn, deliverLast, mail } = await setup();
    await service.request(finn(), {
      newEmail: 'MIA@example.com',
      currentPassword: password,
      locale: 'en',
    });
    const old = await deliverLast();
    await service.confirm(old.token, 'en');
    const notice = await deliverLast();
    expect(notice.request.kind).toBe('email_change_taken');
    expect(notice.recipient).toBe('MIA@example.com');
    expect(notice.content).toEqual({
      kind: 'email_change_taken',
      signInUrl: 'https://app.example.com/login',
    });
    expect(notice.token).toBe('');
    expect(mail.requests.map((request) => request.kind)).not.toContain('email_change_new');
  });

  it('drops the change when the address was taken before the last link was used', async () => {
    const { service, finn, deliverLast, users } = await setup({ verified: false });
    await service.request(finn(), {
      newEmail: 'late@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const fresh = await deliverLast();
    await users.create({ email: 'Late@example.org', username: 'late', passwordHash: '!' });
    expect(await service.confirm(fresh.token, 'en')).toEqual({ outcome: 'failed' });
    expect(finn().email).toBe('Finn@Example.com');
    expect(await service.pending(finn())).toBeNull();
  });

  it('needs the current password and a different, valid address', async () => {
    const { service, finn, mail } = await setup();
    expect(
      await fieldErrorsOf(
        service.request(finn(), {
          newEmail: 'new@example.org',
          currentPassword: 'wrong',
          locale: 'en',
        }),
      ),
    ).toEqual({ currentPassword: ['password.incorrect'] });
    expect(
      await fieldErrorsOf(
        service.request(finn(), {
          newEmail: 'not-an-address',
          currentPassword: password,
          locale: 'en',
        }),
      ),
    ).toEqual({ newEmail: ['email.invalid'] });
    expect(
      await fieldErrorsOf(
        service.request(finn(), {
          newEmail: 'finn@example.COM',
          currentPassword: password,
          locale: 'en',
        }),
      ),
    ).toEqual({ newEmail: ['email.unchanged'] });
    expect(mail.requests).toEqual([]);
    expect(await service.pending(finn())).toBeNull();
  });

  it('replaces a pending change and its links with a new request', async () => {
    const { service, finn, deliverLast } = await setup();
    await service.request(finn(), {
      newEmail: 'first@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const first = await deliverLast();
    await service.request(finn(), {
      newEmail: 'second@example.org',
      currentPassword: password,
      locale: 'en',
    });
    expect(await service.openStage(first.token)).toBeNull();
    expect(await service.confirm(first.token, 'en')).toEqual({ outcome: 'failed' });
    expect(await service.pending(finn())).toMatchObject({ newEmail: 'second@example.org' });
  });

  it('cancels a change: its links stop working and no more mails go out', async () => {
    const { service, finn, deliverLast } = await setup();
    await service.request(finn(), {
      newEmail: 'new@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const old = await deliverLast();
    await service.cancel(finn());
    expect(await service.pending(finn())).toBeNull();
    expect(await service.confirm(old.token, 'en')).toEqual({ outcome: 'failed' });
    // A mail still in the outbox finds nothing to send.
    expect((await deliverLast()).content).toBeNull();
  });

  it('lets each stage expire after a day', async () => {
    const { service, finn, deliverLast, advance } = await setup();
    await service.request(finn(), {
      newEmail: 'new@example.org',
      currentPassword: password,
      locale: 'en',
    });
    const old = await deliverLast();
    advance(day);
    expect(await service.pending(finn())).toBeNull();
    expect(await service.confirm(old.token, 'en')).toEqual({ outcome: 'failed' });
  });

  it('refuses malformed tokens without looking them up', async () => {
    const { service } = await setup();
    expect(await service.confirm('nope', 'en')).toEqual({ outcome: 'failed' });
    expect(await service.openStage('nope')).toBeNull();
  });
});
