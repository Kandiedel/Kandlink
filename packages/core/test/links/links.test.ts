import { describe, expect, it } from 'vitest';

import {
  codeAlphabet,
  createLinkService,
  ForbiddenError,
  isValidationError,
  linkState,
  NotFoundError,
} from '../../src/index.ts';
import { InMemoryLinks } from '../../src/testing.ts';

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
  const service = createLinkService({
    links,
    policy: { ownHostnames: ['short.example', 'app.example.com'], blockedDomains: ['bad.example'] },
    extraReservedAliases: new Set(['testbrand']),
    now,
    ...(randomIndex === undefined ? {} : { randomIndex }),
  });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { links, service, now, advance };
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
    expect((await service.list(finn)).map((link) => link.id)).toEqual([newer.id, older.id]);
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
    expect(await service.list(mallory)).toEqual([]);
  });
});

describe('link state', () => {
  it('derives what a visitor gets from status and expiry', () => {
    const now = new Date(Date.UTC(2026, 0, 1));
    const later = new Date(now.getTime() + 1);
    expect(linkState({ status: 'active', expiresAt: null }, now)).toBe('active');
    expect(linkState({ status: 'active', expiresAt: later }, now)).toBe('active');
    expect(linkState({ status: 'active', expiresAt: now }, now)).toBe('expired');
    expect(linkState({ status: 'disabled', expiresAt: null }, now)).toBe('disabled');
    expect(linkState({ status: 'disabled', expiresAt: now }, now)).toBe('disabled');
  });
});
