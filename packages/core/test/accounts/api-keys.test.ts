import { describe, expect, it } from 'vitest';

import {
  apiKeyTouchIntervalMs,
  createApiKeyAuthenticator,
  createApiKeyService,
  digestApiKey,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/index.ts';
import { InMemoryApiKeys, InMemoryUsers, RecordingMailQueue } from '../../src/testing.ts';

import type { AccountUser } from '../../src/index.ts';

async function setup({ randomIndex }: { randomIndex?: (size: number) => number } = {}) {
  let clock = Date.UTC(2026, 11, 15, 9);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  await users.create({ email: 'finn@example.com', username: 'finn', passwordHash: '!' });
  await users.create({ email: 'mia@example.com', username: 'mia', passwordHash: '!' });
  for (const row of users.rows) {
    users.confirmEmail(row.id, now());
  }
  const keys = new InMemoryApiKeys(now, users);
  const mail = new RecordingMailQueue();
  const service = createApiKeyService({
    keys,
    mail,
    prefix: 'tb',
    maxActiveKeys: 3,
    now,
    ...(randomIndex === undefined ? {} : { randomIndex }),
  });
  const user = (username: string): AccountUser => {
    const found = users.byId(users.rows.find((row) => row.username === username)?.id ?? '');
    if (found === undefined) {
      throw new Error(`no user ${username}`);
    }
    return found;
  };
  const advance = (ms: number) => {
    clock += ms;
  };
  return { users, keys, mail, service, user, now, advance };
}

describe('API keys', () => {
  it('creates a key that is shown once and stored only as a digest', async () => {
    const { service, keys, mail, user } = await setup();

    const { key, token } = await service.create(user('finn'), {
      name: '  Deploy script ',
      access: 'readWrite',
      locale: 'de',
    });

    expect(token).toMatch(/^tb_[2-9A-HJ-NP-Za-km-z]{8}_[2-9A-HJ-NP-Za-km-z]{32}$/);
    expect(key).toMatchObject({
      name: 'Deploy script',
      prefix: token.slice(0, 11),
      scopes: ['read', 'write'],
      lastUsedAt: null,
      revokedAt: null,
    });
    const stored = keys.rows[0];
    expect(stored?.keyHash.equals(digestApiKey(token))).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(token.slice(12));
    expect(mail.requests).toEqual([
      { kind: 'api_key_created', userId: user('finn').id, locale: 'de' },
    ]);
  });

  it('gives a read-only key the read scope only', async () => {
    const { service, user } = await setup();
    const { key } = await service.create(user('finn'), {
      name: 'Report',
      access: 'read',
      locale: 'en',
    });
    expect(key.scopes).toEqual(['read']);
  });

  it('needs a confirmed address', async () => {
    const { service, users, user, keys, mail } = await setup();
    users.update(user('finn').id, { emailVerifiedAt: null });
    await expect(
      service.create(user('finn'), { name: 'x', access: 'read', locale: 'en' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(keys.rows).toEqual([]);
    expect(mail.requests).toEqual([]);
  });

  it.each([
    ['', 'apiKey.nameRequired'],
    ['   ', 'apiKey.nameRequired'],
    ['x'.repeat(101), 'apiKey.nameTooLong'],
  ])('refuses the name %j', async (name, error) => {
    const { service, user } = await setup();
    await expect(
      service.create(user('finn'), { name, access: 'read', locale: 'en' }),
    ).rejects.toMatchObject({ fieldErrors: { name: [error] } });
  });

  it('stops at the limit of active keys; revoked keys do not count', async () => {
    const { service, user, mail } = await setup();
    const created = [];
    for (const name of ['a', 'b', 'c']) {
      created.push(await service.create(user('finn'), { name, access: 'read', locale: 'en' }));
    }
    const fourth = service.create(user('finn'), { name: 'd', access: 'read', locale: 'en' });
    await expect(fourth).rejects.toBeInstanceOf(ValidationError);
    await expect(fourth).rejects.toMatchObject({
      fieldErrors: { keys: ['apiKey.limitReached'] },
    });
    expect(mail.requests).toHaveLength(3);

    await service.revoke(user('finn'), created[0]?.key.id ?? '');
    await service.create(user('finn'), { name: 'd', access: 'read', locale: 'en' });
    // Other accounts have their own limit.
    await service.create(user('mia'), { name: 'a', access: 'read', locale: 'en' });
  });

  it('tries another ID when the visible part is taken', async () => {
    let calls = 0;
    // The first two keys get the same characters; the second one must pick a new ID.
    const { service, user } = await setup({
      randomIndex: () => (calls++ < 80 ? 0 : calls % 50),
    });
    const first = await service.create(user('finn'), { name: 'a', access: 'read', locale: 'en' });
    const second = await service.create(user('finn'), { name: 'b', access: 'read', locale: 'en' });
    expect(second.key.prefix).not.toBe(first.key.prefix);
  });

  it('lists only the own active keys, newest first', async () => {
    const { service, user } = await setup();
    const old = await service.create(user('finn'), { name: 'old', access: 'read', locale: 'en' });
    await service.create(user('finn'), { name: 'new', access: 'read', locale: 'en' });
    await service.create(user('mia'), { name: 'mia', access: 'read', locale: 'en' });
    await service.revoke(user('finn'), old.key.id);

    const listed = await service.list(user('finn'));

    expect(listed.map((key) => key.name)).toEqual(['new']);
    expect(JSON.stringify(listed)).not.toContain('keyHash');
  });

  it("cannot revoke someone else's key, an unknown or a revoked one", async () => {
    const { service, user, keys } = await setup();
    const { key } = await service.create(user('mia'), {
      name: 'mia',
      access: 'read',
      locale: 'en',
    });

    await expect(service.revoke(user('finn'), key.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.revoke(user('finn'), 'unknown')).rejects.toBeInstanceOf(NotFoundError);
    expect(keys.rows[0]?.revokedAt).toBeNull();

    await service.revoke(user('mia'), key.id);
    expect(keys.rows[0]?.revokedAt).toEqual(new Date(Date.UTC(2026, 11, 15, 9)));
    await expect(service.revoke(user('mia'), key.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('authenticating API keys', () => {
  async function authSetup() {
    const context = await setup();
    const touchErrors: unknown[] = [];
    const authenticator = createApiKeyAuthenticator({
      keys: context.keys,
      prefix: 'tb',
      now: context.now,
      onTouchError: (error) => touchErrors.push(error),
    });
    return { ...context, authenticator, touchErrors };
  }

  it('answers the account and scopes of an active key', async () => {
    const { service, authenticator, user } = await authSetup();
    const { key, token } = await service.create(user('finn'), {
      name: 'CI',
      access: 'read',
      locale: 'en',
    });

    const principal = await authenticator.authenticate(token);

    expect(principal).toEqual({ user: user('finn'), keyId: key.id, scopes: ['read'] });
  });

  it('refuses unknown, malformed, foreign-prefix and revoked keys alike', async () => {
    const { service, authenticator, user } = await authSetup();
    const { key, token } = await service.create(user('finn'), {
      name: 'CI',
      access: 'readWrite',
      locale: 'en',
    });
    const secretless = token.slice(0, -1);
    const unknown = `${secretless}${token.endsWith('2') ? '3' : '2'}`;

    for (const candidate of [
      unknown,
      secretless,
      `${token}x`,
      `xx${token.slice(2)}`,
      token.replace(/_/g, '-'),
      '',
      ` ${token}`,
    ]) {
      expect(await authenticator.authenticate(candidate)).toBeNull();
    }

    await service.revoke(user('finn'), key.id);
    expect(await authenticator.authenticate(token)).toBeNull();
  });

  it('notes the last use at most once a minute', async () => {
    const { service, authenticator, keys, user, now, advance } = await authSetup();
    const { token } = await service.create(user('finn'), {
      name: 'CI',
      access: 'read',
      locale: 'en',
    });
    const lastUsed = () => keys.rows[0]?.lastUsedAt?.getTime();

    await authenticator.authenticate(token);
    const first = now().getTime();
    expect(lastUsed()).toBe(first);

    advance(apiKeyTouchIntervalMs - 1);
    await authenticator.authenticate(token);
    expect(lastUsed()).toBe(first);

    advance(2);
    await authenticator.authenticate(token);
    expect(lastUsed()).toBe(now().getTime());
  });

  it('lets the request pass when the last use cannot be saved', async () => {
    const { service, authenticator, keys, user, touchErrors } = await authSetup();
    const { token } = await service.create(user('finn'), {
      name: 'CI',
      access: 'read',
      locale: 'en',
    });
    const failure = new Error('database down');
    keys.touch = () => Promise.reject(failure);

    expect(await authenticator.authenticate(token)).not.toBeNull();
    expect(touchErrors).toEqual([failure]);
  });
});
