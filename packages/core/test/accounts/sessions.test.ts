import { describe, expect, it } from 'vitest';

import { createSessionService, isSessionToken } from '../../src/index.ts';
import { InMemorySessions, InMemoryUsers } from '../../src/accounts/testing.ts';

import type { AccountUser, SessionPolicy } from '../../src/index.ts';

const user: AccountUser = {
  id: 'user-1',
  email: 'finn@example.com',
  username: 'finn',
  role: 'user',
  emailVerifiedAt: null,
};
const users = new InMemoryUsers();
users.rows.push({ ...user, passwordHash: '!' });
users.rows.push({
  ...user,
  id: 'someone-else',
  email: 'mia@example.com',
  username: 'mia',
  passwordHash: '!',
});
const policy: SessionPolicy = {
  idleTimeoutMs: 1_000,
  absoluteLifetimeMs: 5_000,
  touchIntervalMs: 100,
};

function setup() {
  let clock = 1_000_000;
  const sessions = new InMemorySessions(users);
  const service = createSessionService({ sessions, policy, now: () => new Date(clock) });
  return {
    sessions,
    service,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe('createSessionService', () => {
  it('hands out a random token and stores only its digest', async () => {
    const { sessions, service } = setup();
    const { token, expiresAt } = await service.start(user.id, { userAgentLabel: 'Firefox' });
    expect(isSessionToken(token)).toBe(true);
    expect(expiresAt).toEqual(new Date(1_000_000 + 5_000));
    const [stored] = [...sessions.rows.values()];
    expect(stored?.id).toHaveLength(32);
    expect(stored?.id.toString('base64url')).not.toBe(token);
    expect(stored?.userAgentLabel).toBe('Firefox');
    expect((await service.start(user.id)).token).not.toBe(token);
  });

  it('resumes a valid session with its user', async () => {
    const { service } = setup();
    const { token } = await service.start(user.id);
    expect(await service.resume(token)).toEqual({ user, expiresAt: new Date(1_005_000) });
  });

  it.each(['', 'not-a-token', 'a'.repeat(43)])('does not resume %j', async (token) => {
    const { service } = setup();
    expect(await service.resume(token)).toBeNull();
  });

  it('ends idle sessions and records activity at most once per interval', async () => {
    const { sessions, service, advance } = setup();
    const { token } = await service.start(user.id);
    const lastSeen = () => [...sessions.rows.values()][0]?.lastSeenAt.getTime();
    advance(50);
    await service.resume(token);
    expect(lastSeen()).toBe(1_000_000);
    advance(100);
    await service.resume(token);
    expect(lastSeen()).toBe(1_000_150);
    advance(999);
    expect(await service.resume(token)).not.toBeNull();
    advance(1_000);
    expect(await service.resume(token)).toBeNull();
    expect(sessions.rows.size).toBe(0);
  });

  it('ends sessions after the absolute lifetime despite activity', async () => {
    const { sessions, service, advance } = setup();
    const { token } = await service.start(user.id);
    for (let elapsed = 0; elapsed < 4_800; elapsed += 800) {
      advance(800);
      expect(await service.resume(token)).not.toBeNull();
    }
    advance(400);
    expect(await service.resume(token)).toBeNull();
    expect(sessions.rows.size).toBe(0);
  });

  it('replaces the previous session when signing in again (rotation)', async () => {
    const { service } = setup();
    const before = await service.start(user.id);
    const after = await service.start(user.id, { replaces: before.token });
    expect(await service.resume(before.token)).toBeNull();
    expect(await service.resume(after.token)).not.toBeNull();
  });

  it('ends one session or all sessions of a user', async () => {
    const { service } = setup();
    const first = await service.start(user.id);
    const second = await service.start(user.id);
    const third = await service.start(user.id);
    await service.end(first.token);
    expect(await service.resume(first.token)).toBeNull();
    await service.endAllForUser(user.id, third.token);
    expect(await service.resume(second.token)).toBeNull();
    expect(await service.resume(third.token)).not.toBeNull();
    await service.endAllForUser(user.id);
    expect(await service.resume(third.token)).toBeNull();
  });

  it('lists the active sessions of a user, the current one first, without secrets', async () => {
    const { service, advance } = setup();
    const old = await service.start(user.id, { userAgentLabel: 'Safari · iOS' });
    advance(200);
    const current = await service.start(user.id, { userAgentLabel: 'Firefox · Windows' });
    advance(200);
    await service.start(user.id, { userAgentLabel: 'Chrome · Android' });
    await service.start('someone-else');
    const list = await service.list(user.id, current.token);
    expect(list.map((session) => [session.userAgentLabel, session.current])).toEqual([
      ['Firefox · Windows', true],
      ['Chrome · Android', false],
      ['Safari · iOS', false],
    ]);
    const serialized = JSON.stringify(list);
    expect(serialized).not.toContain(old.token);
    expect(serialized).not.toContain(current.token);
    expect(new Set(list.map((session) => session.handle)).size).toBe(3);
  });

  it('leaves idle and expired sessions out of the list', async () => {
    const { service, advance } = setup();
    await service.start(user.id);
    advance(1_000);
    expect(await service.list(user.id, null)).toEqual([]);
  });

  it('ends one own session by its handle, but never the current one or a foreign one', async () => {
    const { service } = setup();
    const current = await service.start(user.id);
    const other = await service.start(user.id);
    const foreign = await service.start('someone-else');
    const [, otherSummary] = await service.list(user.id, current.token);
    const [foreignSummary] = await service.list('someone-else', foreign.token);
    const [currentSummary] = await service.list(user.id, current.token);

    expect(await service.endOne(user.id, foreignSummary?.handle ?? '', current.token)).toBe(false);
    expect(await service.resume(foreign.token)).not.toBeNull();
    expect(await service.endOne(user.id, currentSummary?.handle ?? '', current.token)).toBe(false);
    expect(await service.endOne(user.id, 'unknown', current.token)).toBe(false);
    expect(await service.endOne(user.id, otherSummary?.handle ?? '', current.token)).toBe(true);
    expect(await service.resume(other.token)).toBeNull();
    expect(await service.resume(current.token)).not.toBeNull();
  });
});
