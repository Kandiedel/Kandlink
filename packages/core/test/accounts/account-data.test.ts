import { describe, expect, it } from 'vitest';

import {
  accountExportFormatVersion,
  createAccountDataService,
  createSessionService,
  hashPassword,
  ValidationError,
} from '../../src/index.ts';
import {
  fastArgon2,
  InMemoryAccountData,
  InMemoryApiKeys,
  InMemoryClickStatistics,
  InMemoryLinkCache,
  InMemoryLinks,
  InMemoryPendingEmailChanges,
  InMemorySessions,
  InMemoryUsers,
  InMemoryUserTokens,
  RecordingMailQueue,
} from '../../src/testing.ts';

import type { AccountUser } from '../../src/index.ts';

const password = 'correct horse battery staple';

async function setup() {
  const clock = Date.UTC(2026, 11, 10, 12);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  const sessions = new InMemorySessions(users);
  const tokens = new InMemoryUserTokens(users, sessions);
  const emailChanges = new InMemoryPendingEmailChanges(users, tokens);
  const links = new InMemoryLinks(now);
  const clicks = new InMemoryClickStatistics(links);
  const mail = new RecordingMailQueue();
  const apiKeys = new InMemoryApiKeys(now);
  const cache = new InMemoryLinkCache();
  const cacheErrors: unknown[] = [];
  const passwordHash = await hashPassword(password, fastArgon2);
  await users.create({ email: 'Finn@Example.com', username: 'finn', passwordHash });
  await users.create({ email: 'mia@example.com', username: 'mia', passwordHash });
  const sessionService = createSessionService({ sessions, now });
  const data = new InMemoryAccountData({
    users,
    sessions,
    tokens,
    emailChanges,
    links,
    clicks,
    apiKeys,
    mail,
    createdAt: new Date(Date.UTC(2026, 0, 2)),
  });
  const service = createAccountDataService({
    data,
    users,
    sessions: sessionService,
    shortUrl: (code) => `https://short.example/${code}`,
    cache,
    onCacheError: (error) => cacheErrors.push(error),
    argon2Parameters: fastArgon2,
    now,
  });
  const user = (username: string): AccountUser => {
    const row = users.rows.find((candidate) => candidate.username === username);
    if (row === undefined) {
      throw new Error(`no user ${username}`);
    }
    const { passwordHash: _hidden, ...account } = row;
    return account;
  };
  const addLink = async (owner: string, code: string, isAlias = false) => {
    const result = await links.create({
      userId: user(owner).id,
      code,
      isAlias,
      targetUrl: `https://example.com/${code}`,
      title: null,
      expiresAt: null,
    });
    if (!result.created) {
      throw new Error('link not created');
    }
    return result.link;
  };
  return {
    users,
    apiKeys,
    sessions,
    tokens,
    emailChanges,
    links,
    clicks,
    mail,
    cache,
    cacheErrors,
    sessionService,
    service,
    user,
    addLink,
    now,
  };
}

describe('account export', () => {
  it('contains the account, its links with daily statistics and its sessions', async () => {
    const { service, user, addLink, clicks, sessionService, emailChanges } = await setup();
    const link = await addLink('finn', 'Abc2345');
    clicks.add(
      {
        linkId: link.id,
        clickedAt: new Date(Date.UTC(2026, 11, 8, 9)),
        visitor: 'a',
        referrer: 'news.example',
        country: 'DE',
        deviceType: 'mobile',
        browser: 'Firefox',
        os: 'Android',
      },
      { linkId: link.id, clickedAt: new Date(Date.UTC(2026, 11, 8, 10)), visitor: 'a' },
      { linkId: link.id, clickedAt: new Date(Date.UTC(2026, 11, 9, 10)), visitor: 'b' },
    );
    const current = await sessionService.start(user('finn').id, {
      userAgentLabel: 'Firefox · Linux',
    });
    await sessionService.start(user('finn').id, { userAgentLabel: null });
    emailChanges.rows.set(user('finn').id, {
      userId: user('finn').id,
      newEmail: 'new@example.com',
      stage: 'confirm_old',
      expiresAt: new Date(Date.UTC(2026, 11, 11)),
    });

    const exported = await service.export(user('finn'), current.token);

    expect(exported).toMatchObject({
      formatVersion: accountExportFormatVersion,
      exportedAt: '2026-12-10T12:00:00.000Z',
      account: {
        username: 'finn',
        email: 'Finn@Example.com',
        emailVerifiedAt: null,
        createdAt: '2026-01-02T00:00:00.000Z',
        pendingEmailChange: {
          newEmail: 'new@example.com',
          stage: 'confirm_old',
          expiresAt: '2026-12-11T00:00:00.000Z',
        },
      },
      links: [
        {
          code: 'Abc2345',
          shortUrl: 'https://short.example/Abc2345',
          isAlias: false,
          targetUrl: 'https://example.com/Abc2345',
          status: 'active',
          expiresAt: null,
          days: [
            {
              day: '2026-12-08',
              clicks: 2,
              uniqueVisitors: 1,
              referrers: [
                { value: 'news.example', clicks: 1 },
                { value: null, clicks: 1 },
              ],
              countries: [
                { value: 'DE', clicks: 1 },
                { value: null, clicks: 1 },
              ],
            },
            { day: '2026-12-09', clicks: 1, uniqueVisitors: 1 },
          ],
        },
      ],
      sessions: [
        { current: true, device: 'Firefox · Linux' },
        { current: false, device: null },
      ],
    });
  });

  it('holds no secrets: no password hash, session IDs, token digests or visitor hashes', async () => {
    const { service, user, addLink, clicks, sessionService, users } = await setup();
    const link = await addLink('finn', 'Abc2345');
    clicks.add({
      linkId: link.id,
      clickedAt: new Date(Date.UTC(2026, 11, 9)),
      visitor: 'visitor-hash-x',
    });
    const session = await sessionService.start(user('finn').id);

    const json = JSON.stringify(await service.export(user('finn'), session.token));

    const stored = users.rows.find((row) => row.username === 'finn');
    expect(json).not.toContain(stored?.passwordHash);
    expect(json).not.toContain(session.token);
    expect(json).not.toContain('visitor-hash-x');
    expect(json).not.toContain('handle');
    expect(json).not.toMatch(/"id"|"userId"/);
  });

  it('lists the API keys by their visible part, revoked ones included, never the digest', async () => {
    const { service, user, apiKeys } = await setup();
    await apiKeys.create(
      {
        userId: user('finn').id,
        name: 'Deploy',
        prefix: 'tb_AbCd2345',
        keyHash: Buffer.alloc(32, 7),
        scopes: ['read', 'write'],
      },
      10,
    );
    await apiKeys.create(
      {
        userId: user('mia').id,
        name: 'Other',
        prefix: 'tb_XyZa2345',
        keyHash: Buffer.alloc(32, 8),
        scopes: ['read'],
      },
      10,
    );
    await apiKeys.revokeOwned(
      user('finn').id,
      apiKeys.rows[0]?.id ?? '',
      new Date(Date.UTC(2026, 11, 11)),
    );

    const exported = await service.export(user('finn'), null);

    expect(exported.apiKeys).toEqual([
      {
        name: 'Deploy',
        prefix: 'tb_AbCd2345',
        scopes: ['read', 'write'],
        createdAt: '2026-12-10T12:00:00.000Z',
        lastUsedAt: null,
        revokedAt: '2026-12-11T00:00:00.000Z',
      },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/keyHash|0707070707/);
  });

  it('only contains the own account and links', async () => {
    const { service, user, addLink } = await setup();
    await addLink('finn', 'Abc2345');
    await addLink('mia', 'Xyz2345');

    const exported = await service.export(user('mia'), null);

    expect(exported.account.username).toBe('mia');
    expect(exported.links.map((link) => link.code)).toEqual(['Xyz2345']);
    expect(exported.sessions).toEqual([]);
  });
});

describe('account deletion', () => {
  it('deletes the account and everything of it, retires its codes and sends a notice', async () => {
    const { service, user, addLink, links, clicks, sessions, users, mail, cache, sessionService } =
      await setup();
    const own = await addLink('finn', 'Abc2345');
    await addLink('finn', 'my-alias', true);
    const other = await addLink('mia', 'Xyz2345');
    clicks.add(
      { linkId: own.id, clickedAt: new Date(Date.UTC(2026, 11, 9)), visitor: 'a' },
      { linkId: other.id, clickedAt: new Date(Date.UTC(2026, 11, 9)), visitor: 'b' },
    );
    await sessionService.start(user('finn').id);
    await sessionService.start(user('mia').id);
    const finn = user('finn');

    await service.delete(finn, { password, username: ' Finn ', locale: 'de' });

    expect(users.rows.map((row) => row.username)).toEqual(['mia']);
    expect(links.rows.map((link) => link.code)).toEqual(['Xyz2345']);
    expect([...links.retiredCodes].sort()).toEqual(['Abc2345', 'my-alias']);
    expect(clicks.clicks.map((click) => click.linkId)).toEqual([other.id]);
    expect([...sessions.rows.values()].map((session) => session.userId)).toEqual([user('mia').id]);
    expect([...cache.invalidated].sort()).toEqual(['Abc2345', 'my-alias']);
    expect(mail.requests).toEqual([
      { kind: 'account_deleted', userId: null, locale: 'de', recipient: 'Finn@Example.com' },
    ]);
  });

  it('refuses a wrong password and a wrong username, both at once, and keeps everything', async () => {
    const { service, user, addLink, users, links, mail } = await setup();
    await addLink('finn', 'Abc2345');

    const attempt = service.delete(user('finn'), {
      password: 'wrong password',
      username: 'mia',
      locale: 'en',
    });

    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toMatchObject({
      fieldErrors: { password: ['password.incorrect'], username: ['username.mismatch'] },
    });
    expect(users.rows).toHaveLength(2);
    expect(links.rows).toHaveLength(1);
    expect(links.retiredCodes.size).toBe(0);
    expect(mail.requests).toEqual([]);
  });

  it('refuses the right password with someone else’s username', async () => {
    const { service, user } = await setup();
    await expect(
      service.delete(user('finn'), { password, username: 'mia', locale: 'en' }),
    ).rejects.toMatchObject({ fieldErrors: { username: ['username.mismatch'] } });
  });

  it('treats an account deleted in the meantime like a wrong password', async () => {
    const { service, user, mail } = await setup();
    const finn = user('finn');
    await service.delete(finn, { password, username: 'finn', locale: 'en' });

    await expect(
      service.delete(finn, { password, username: 'finn', locale: 'en' }),
    ).rejects.toMatchObject({ fieldErrors: { password: ['password.incorrect'] } });
    expect(mail.requests).toHaveLength(1);
  });

  it('deletes even when the link cache fails, and reports the failure', async () => {
    const { service, user, addLink, users, cache, cacheErrors } = await setup();
    await addLink('finn', 'Abc2345');
    cache.failing = true;

    await service.delete(user('finn'), { password, username: 'finn', locale: 'en' });

    expect(users.rows.map((row) => row.username)).toEqual(['mia']);
    expect(cacheErrors).toHaveLength(1);
  });

  it('keeps a deleted code from ever being used again', async () => {
    const { service, user, addLink, links } = await setup();
    await addLink('finn', 'my-alias', true);
    await service.delete(user('finn'), { password, username: 'finn', locale: 'en' });

    const reused = await links.create({
      userId: user('mia').id,
      code: 'my-alias',
      isAlias: true,
      targetUrl: 'https://example.org/',
      title: null,
      expiresAt: null,
    });

    expect(reused.created).toBe(false);
  });
});
