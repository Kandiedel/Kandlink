import { describe, expect, it } from 'vitest';

import {
  createEmailVerificationMail,
  createEmailVerificationService,
  digestSecretToken,
} from '../../src/index.ts';
import {
  InMemorySessions,
  InMemoryUsers,
  InMemoryUserTokens,
  RecordingMailQueue,
} from '../../src/testing.ts';

const hourMs = 3_600_000;

async function setup() {
  let clock = Date.UTC(2026, 0, 1);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  await users.create({ email: 'finn@example.com', username: 'finn', passwordHash: '!' });
  const tokens = new InMemoryUserTokens(users, new InMemorySessions(users));
  const mail = new RecordingMailQueue();
  const prepare = createEmailVerificationMail({
    tokens,
    verifyUrl: (token) => `https://app.example.com/verify-email?token=${token}`,
    now,
  });
  const service = createEmailVerificationService({ tokens, mail, now });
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
    return new URL(content?.verifyUrl ?? 'https://invalid/').searchParams.get('token') ?? '';
  };
  const advance = (ms: number) => {
    clock += ms;
  };
  return { users, tokens, mail, prepare, service, currentUser, send, advance };
}

describe('email verification', () => {
  it('links to a token that is stored only as a digest and confirms the address once', async () => {
    const { tokens, service, currentUser, prepare } = await setup();
    const content = await prepare(currentUser(), 'mail-1');
    expect(content).toMatchObject({
      kind: 'email_verification',
      username: 'finn',
      validForHours: 24,
    });
    const token = new URL(content?.verifyUrl ?? '').searchParams.get('token') ?? '';
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(tokens.rows).toMatchObject([{ mailId: 'mail-1', purpose: 'email_verification' }]);
    expect(tokens.rows[0]?.tokenHash.equals(digestSecretToken(token))).toBe(true);
    expect(JSON.stringify(tokens.rows)).not.toContain(token);

    expect(await service.verify(token)).toEqual({
      verified: true,
      userId: currentUser().id,
    });
    expect(currentUser().emailVerifiedAt).toEqual(new Date(Date.UTC(2026, 0, 1)));
    expect(await service.verify(token)).toEqual({ verified: false });
  });

  it('expires links after 24 hours', async () => {
    const { service, send, advance } = await setup();
    const token = await send('mail-1');
    advance(24 * hourMs - 1);
    expect(await service.isOpen(token)).toBe(true);
    advance(1);
    expect(await service.isOpen(token)).toBe(false);
    expect(await service.verify(token)).toEqual({ verified: false });
  });

  it('tells whether a link works without using it up', async () => {
    const { tokens, service, send, currentUser } = await setup();
    const older = await send('mail-1');
    const token = await send('mail-2');
    expect(await service.isOpen(older)).toBe(false);
    expect(await service.isOpen(token)).toBe(true);
    expect(await service.isOpen(token)).toBe(true);
    expect(tokens.rows).toMatchObject([{ usedAt: null }]);
    expect(currentUser().emailVerifiedAt).toBeNull();

    expect(await service.verify(token)).toMatchObject({ verified: true });
    expect(await service.isOpen(token)).toBe(false);
    for (const malformed of ['', 'short', 'a'.repeat(44)]) {
      expect(await service.isOpen(malformed)).toBe(false);
    }
  });

  it('replaces the links of older mails, but keeps those of retries of the same mail', async () => {
    const { service, send } = await setup();
    const first = await send('mail-1');
    const retry = await send('mail-1');
    const newer = await send('mail-2');
    expect(await service.verify(first)).toEqual({ verified: false });
    expect(await service.verify(retry)).toEqual({ verified: false });
    expect(await service.verify(newer)).toMatchObject({ verified: true });
  });

  it('accepts any link of the newest mail once, then none of them', async () => {
    const { service, send } = await setup();
    const first = await send('mail-1');
    const retry = await send('mail-1');
    expect(await service.verify(retry)).toMatchObject({ verified: true });
    expect(await service.verify(first)).toEqual({ verified: false });
  });

  it('sends nothing for an address that is already confirmed', async () => {
    const { users, mail, service, prepare, currentUser } = await setup();
    users.confirmEmail(currentUser().id, new Date());
    expect(await prepare(currentUser(), 'mail-1')).toBeNull();
    await service.request(currentUser(), 'de');
    expect(mail.requests).toEqual([]);
  });

  it('queues a new link in the requested language', async () => {
    const { mail, service, currentUser } = await setup();
    await service.request(currentUser(), 'de');
    expect(mail.requests).toEqual([
      { kind: 'email_verification', userId: currentUser().id, locale: 'de' },
    ]);
  });

  it('rejects malformed tokens without looking them up', async () => {
    const { service } = await setup();
    for (const token of ['', 'short', `${'a'.repeat(43)}!`, 'a'.repeat(44)]) {
      expect(await service.verify(token)).toEqual({ verified: false });
    }
  });
});
