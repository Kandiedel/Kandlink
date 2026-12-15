import { describe, expect, it } from 'vitest';

import {
  codeAlphabet,
  ConflictError,
  createLinkService,
  defaultLinkListQuery,
  ForbiddenError,
  isValidationError,
  linkBlockedConflict,
  linkState,
  NotFoundError,
} from '../../src/index.ts';
import { InMemoryLinkCache, InMemoryLinks } from '../../src/testing.ts';

import type { AccountUser, RandomIndex } from '../../src/index.ts';

const hourMs = 3_600_000;

function user(id: string, verified = true): AccountUser {
  return {
    id,
    email: `${id}@example.org`,
    username: id,
    role: 'user',
    emailVerifiedAt: verified ? new Date(Date.UTC(2025, 0, 1)) : null,
  };
}

const finn = user('00000000-0000-4000-8000-000000000001');
const mallory = user('00000000-0000-4000-8000-000000000002');

function setup(randomIndex?: RandomIndex) {
  let clock = Date.UTC(2026, 0, 1);
  const now = () => new Date(clock);
  const links = new InMemoryLinks(now);
  const cache = new InMemoryLinkCache();
  const cacheErrors: unknown[] = [];
  const service = createLinkService({
    links,
    listedDomains: links,
    cache,
    onCacheError: (error) => {
      cacheErrors.push(error);
    },
    policy: { ownHostnames: ['short.example', 'app.example.com'], blockedDomains: ['bad.example'] },
    extraReservedAliases: new Set(['testbrand']),
    now,
    ...(randomIndex === undefined ? {} : { randomIndex }),
  });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { links, cache, cacheErrors, service, now, advance };
}

async function fieldErrorsOf(promise: Promise<unknown>): Promise<unknown> {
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

/** A random source that replays the given codes, one character at a time. */
function replay(...codes: string[]): RandomIndex {
  const indexes = codes
    .join('')
    .split('')
    .map((character) => codeAlphabet.indexOf(character));
  return () => {
    const next = indexes.shift();
    if (next === undefined) {
      throw new Error('no more codes');
    }
    return next;
  };
}

describe('creating links', () => {
  it('stores a link with a generated code and the normalized address', async () => {
    const { service, now } = setup();
    const link = await service.create(finn, {
      targetUrl: ' Example.org/Docs ',
      title: '  Launch notes ',
    });
    expect(link).toMatchObject({
      userId: finn.id,
      isAlias: false,
      targetUrl: 'https://example.org/Docs',
      title: 'Launch notes',
      status: 'active',
      expiresAt: null,
      createdAt: now(),
    });
    expect(link.code).toMatch(/^[2-9A-HJ-NP-Za-km-z]{7}$/);
  });

  it('replaces a code that is taken, also by a deleted link', async () => {
    const { links, service } = setup(replay('aaaaaaa', 'bbbbbbb', 'aaaaaaa', 'bbbbbbb', 'ccccccc'));
    const first = await service.create(finn, { targetUrl: 'https://example.org/1' });
    const second = await service.create(finn, { targetUrl: 'https://example.org/2' });
    await service.delete(finn, second.id);
    const third = await service.create(finn, { targetUrl: 'https://example.org/3' });
    expect([first.code, second.code, third.code]).toEqual(['aaaaaaa', 'bbbbbbb', 'ccccccc']);
    expect(links.rows.map((row) => row.code)).toEqual(['aaaaaaa', 'ccccccc']);
  });

  it('gives up with an internal error after five taken codes in a row', async () => {
    const { service } = setup(replay(...Array<string>(6).fill('aaaaaaa')));
    await service.create(finn, { targetUrl: 'https://example.org/' });
    await expect(service.create(finn, { targetUrl: 'https://example.org/' })).rejects.toThrow(
      'No free short code after 5 attempts',
    );
  });

  it('uses a free alias, in lower case', async () => {
    const { service } = setup();
    const link = await service.create(finn, {
      targetUrl: 'https://example.org/',
      alias: ' Launch ',
    });
    expect(link).toMatchObject({ code: 'launch', isAlias: true });
  });

  it('reports a taken alias, also one of another user or of a deleted link', async () => {
    const { service } = setup();
    const mine = await service.create(finn, { targetUrl: 'https://example.org/', alias: 'launch' });
    expect(
      await fieldErrorsOf(
        service.create(mallory, { targetUrl: 'https://example.org/', alias: 'LAUNCH' }),
      ),
    ).toEqual({ alias: ['alias.taken'] });
    await service.delete(finn, mine.id);
    expect(
      await fieldErrorsOf(
        service.create(finn, { targetUrl: 'https://example.org/', alias: 'launch' }),
      ),
    ).toEqual({ alias: ['alias.taken'] });
  });

  it('reports every invalid field at once', async () => {
    const { service, now } = setup();
    expect(
      await fieldErrorsOf(
        service.create(finn, {
          targetUrl: 'https://short.example/abc',
          alias: 'testbrand',
          title: 'x'.repeat(201),
          expiresAt: now(),
        }),
      ),
    ).toEqual({
      targetUrl: ['targetUrl.ownDomain'],
      alias: ['alias.reserved'],
      title: ['title.tooLong'],
      expiresAt: ['expiresAt.past'],
    });
  });

  it('accepts a title of 200 characters, counted as a reader counts them', async () => {
    const { service } = setup();
    const link = await service.create(finn, { targetUrl: 'example.org', title: '👍'.repeat(200) });
    expect(link.title).toHaveLength(400);
  });

  it('stores an empty title as none', async () => {
    const { service } = setup();
    expect(
      (await service.create(finn, { targetUrl: 'example.org', title: '   ' })).title,
    ).toBeNull();
  });

  it('refuses users whose address is not confirmed', async () => {
    const { links, service } = setup();
    await expect(
      service.create(user(finn.id, false), { targetUrl: 'https://example.org/' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(links.rows).toEqual([]);
  });
});

describe('managing links', () => {
  it('lists only the own links, newest first', async () => {
    const { service, advance } = setup();
    const older = await service.create(finn, { targetUrl: 'https://example.org/1' });
    advance(1000);
    const newer = await service.create(finn, { targetUrl: 'https://example.org/2' });
    await service.create(mallory, { targetUrl: 'https://example.org/3' });
    expect((await service.list(finn)).links.map((link) => link.id)).toEqual([newer.id, older.id]);
  });

  it('changes the target, title, status and expiry, but never the code', async () => {
    const { service, now, advance } = setup();
    const link = await service.create(finn, { targetUrl: 'https://example.org/old', title: 'Old' });
    advance(1000);
    const expiresAt = new Date(now().getTime() + hourMs);
    const updated = await service.update(finn, link.id, {
      targetUrl: 'example.org/new',
      title: ' ',
      status: 'disabled',
      expiresAt,
    });
    expect(updated).toMatchObject({
      code: link.code,
      targetUrl: 'https://example.org/new',
      title: null,
      status: 'disabled',
      expiresAt,
      updatedAt: now(),
    });
    expect(await service.update(finn, link.id, { expiresAt: null })).toMatchObject({
      expiresAt: null,
      status: 'disabled',
    });
  });

  it('validates changed fields like a new link', async () => {
    const { service, now } = setup();
    const link = await service.create(finn, { targetUrl: 'https://example.org/' });
    expect(
      await fieldErrorsOf(
        service.update(finn, link.id, { targetUrl: 'https://www.bad.example/', expiresAt: now() }),
      ),
    ).toEqual({ targetUrl: ['targetUrl.blocked'], expiresAt: ['expiresAt.past'] });
    expect((await service.get(finn, link.id)).targetUrl).toBe('https://example.org/');
  });

  it('keeps an expiry that has passed when other fields change', async () => {
    const { service, now, advance } = setup();
    const expiresAt = new Date(now().getTime() + hourMs);
    const link = await service.create(finn, { targetUrl: 'https://example.org/', expiresAt });
    advance(2 * hourMs);
    expect(linkState(link, now())).toBe('expired');
    const updated = await service.update(finn, link.id, { title: 'Renamed', expiresAt });
    expect(updated).toMatchObject({ title: 'Renamed', expiresAt });
  });

  it('retires the code of a deleted link', async () => {
    const { links, service } = setup();
    const link = await service.create(finn, { targetUrl: 'https://example.org/' });
    await service.delete(finn, link.id);
    expect(links.rows).toEqual([]);
    expect(links.retiredCodes.has(link.code)).toBe(true);
    await expect(service.get(finn, link.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('authorization', () => {
  it('treats the links of other users exactly like links that do not exist', async () => {
    const { links, service } = setup();
    const link = await service.create(finn, { targetUrl: 'https://example.org/', title: 'Mine' });
    const unknown = '00000000-0000-4000-8000-00000000ffff';

    for (const id of [link.id, unknown, 'not-a-uuid']) {
      await expect(service.get(mallory, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.update(mallory, id, { title: 'Theirs' })).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(service.delete(mallory, id)).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(links.rows).toMatchObject([{ id: link.id, title: 'Mine' }]);
    expect((await service.list(mallory)).links).toEqual([]);
  });
});

describe('domains on the blocklist', () => {
  it('refuses new targets on a listed domain or below it', async () => {
    const { links, service } = setup();
    links.blockedDomains.add('listed.example');
    for (const targetUrl of ['listed.example', 'https://shop.listed.example./page']) {
      expect(await fieldErrorsOf(service.create(finn, { targetUrl }))).toEqual({
        targetUrl: ['targetUrl.blocked'],
      });
    }
    const link = await service.create(finn, { targetUrl: 'https://notlisted.example/' });
    expect(
      await fieldErrorsOf(service.update(finn, link.id, { targetUrl: 'listed.example/x' })),
    ).toEqual({ targetUrl: ['targetUrl.blocked'] });
    expect(links.rows).toHaveLength(1);
  });

  it('blocks existing links while the domain is listed, and only lets their owner delete them', async () => {
    const { links, service, now } = setup();
    const link = await service.create(finn, { targetUrl: 'https://www.listed.example/' });
    links.blockedDomains.add('listed.example');

    const blocked = await service.get(finn, link.id);
    expect(blocked).toMatchObject({ targetBlocked: true, blockedAt: null, blockReason: null });
    expect(linkState(blocked, now())).toBe('blocked');
    expect((await service.list(finn, { ...defaultLinkListQuery, state: 'blocked' })).total).toBe(1);
    await expect(service.update(finn, link.id, { title: 'Changed' })).rejects.toEqual(
      new ConflictError(linkBlockedConflict),
    );

    links.blockedDomains.delete('listed.example');
    expect(await service.update(finn, link.id, { title: 'Changed' })).toMatchObject({
      title: 'Changed',
      targetBlocked: false,
    });

    links.blockedDomains.add('listed.example');
    await service.delete(finn, link.id);
    expect(links.rows).toEqual([]);
  });
});

describe('redirect cache', () => {
  it('drops the cached copy of every created, changed and deleted code', async () => {
    const { service, cache } = setup();
    const generated = await service.create(finn, { targetUrl: 'example.com' });
    const alias = await service.create(finn, { targetUrl: 'example.com', alias: 'launch' });
    await service.update(finn, alias.id, { status: 'disabled' });
    await service.delete(finn, generated.id);
    expect(cache.invalidated).toEqual([generated.code, 'launch', 'launch', generated.code]);
  });

  it('leaves the cache alone when nothing changed', async () => {
    const { service, cache } = setup();
    const link = await service.create(finn, { targetUrl: 'example.com' });
    cache.invalidated.length = 0;
    await expect(service.update(finn, link.id, { targetUrl: 'ftp://x' })).rejects.toThrow();
    await expect(service.delete(mallory, link.id)).rejects.toThrow(NotFoundError);
    await expect(service.create(finn, { targetUrl: 'example.com', alias: 'x' })).rejects.toThrow();
    expect(cache.invalidated).toEqual([]);
  });

  it('saves the change and reports a failing cache', async () => {
    const { service, cache, cacheErrors, links } = setup();
    cache.failing = true;
    const link = await service.create(finn, { targetUrl: 'example.com' });
    await service.update(finn, link.id, { title: 'Kept' });
    await service.delete(finn, link.id);
    expect(links.rows).toEqual([]);
    expect(cacheErrors).toHaveLength(3);
  });
});

describe('link state', () => {
  it('derives what a visitor gets from block, status and expiry', () => {
    const now = new Date(Date.UTC(2026, 0, 1));
    const later = new Date(now.getTime() + 1);
    const open = { blockedAt: null, targetBlocked: false };
    expect(linkState({ ...open, status: 'active', expiresAt: null }, now)).toBe('active');
    expect(linkState({ ...open, status: 'active', expiresAt: later }, now)).toBe('active');
    expect(linkState({ ...open, status: 'active', expiresAt: now }, now)).toBe('expired');
    expect(linkState({ ...open, status: 'disabled', expiresAt: null }, now)).toBe('disabled');
    expect(linkState({ ...open, status: 'disabled', expiresAt: now }, now)).toBe('disabled');
    const blocked = { blockedAt: now, targetBlocked: false };
    expect(linkState({ ...blocked, status: 'active', expiresAt: null }, now)).toBe('blocked');
    expect(linkState({ ...blocked, status: 'disabled', expiresAt: now }, now)).toBe('blocked');
    const targetBlocked = { blockedAt: null, targetBlocked: true };
    expect(linkState({ ...targetBlocked, status: 'active', expiresAt: null }, now)).toBe('blocked');
    expect(linkState({ ...targetBlocked, status: 'disabled', expiresAt: now }, now)).toBe(
      'blocked',
    );
  });
});
