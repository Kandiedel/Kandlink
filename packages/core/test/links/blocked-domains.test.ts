import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createBlockedDomainList,
  createBlockedDomainService,
  ForbiddenError,
  hostnameOf,
  hostSuffixes,
  isBlockedHostname,
  isValidationError,
  normalizeDomain,
  normalizeDomainSearch,
  NotFoundError,
} from '../../src/index.ts';
import { InMemoryBlockedDomains, InMemoryLinks } from '../../src/testing.ts';

import type { AccountUser, BlockedDomainSource } from '../../src/index.ts';

function user(id: string, role: AccountUser['role']): AccountUser {
  return {
    id,
    email: `${id}@example.org`,
    username: `user-${id.slice(-1)}`,
    role,
    emailVerifiedAt: new Date(Date.UTC(2025, 0, 1)),
  };
}

const admin = user('00000000-0000-4000-8000-000000000001', 'admin');
const member = user('00000000-0000-4000-8000-000000000002', 'user');
const at = new Date(Date.UTC(2026, 5, 1));

function setup(maxEntries?: number) {
  const links = new InMemoryLinks();
  const domains = new InMemoryBlockedDomains(links, (id) =>
    id === admin.id ? admin.username : null,
  );
  const service = createBlockedDomainService({
    domains,
    ownHostnames: ['short.example', 'app.kandlink.example'],
    now: () => at,
    ...(maxEntries === undefined ? {} : { maxEntries }),
  });
  return { links, domains, service };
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

describe('normalizeDomain', () => {
  it('takes the host name from a domain or a whole address', () => {
    for (const [input, domain] of [
      ['example.com', 'example.com'],
      ['  Shop.Example.COM. ', 'shop.example.com'],
      ['https://www.example.com/path?query#hash', 'www.example.com'],
      ['http://example.com:8080', 'example.com'],
      ['bücher.example', 'xn--bcher-kva.example'],
    ]) {
      expect(normalizeDomain(input ?? '')).toEqual({ ok: true, domain });
    }
  });

  it('refuses empty input, single names, IP addresses and other schemes', () => {
    expect(normalizeDomain('  ')).toEqual({ ok: false, error: 'domain.required' });
    for (const input of [
      'localhost',
      '192.168.0.1',
      '[::1]',
      'ftp://example.com',
      'exa mple.com',
      `${'a'.repeat(250)}.com`,
      'x'.repeat(3000),
    ]) {
      expect(normalizeDomain(input)).toEqual({ ok: false, error: 'domain.invalid' });
    }
  });
});

describe('matching host names', () => {
  it('covers a domain and all its subdomains, nothing else', () => {
    const domains = new Set(['bad.example']);
    expect(hostSuffixes('a.b.example')).toEqual(['a.b.example', 'b.example', 'example']);
    expect(isBlockedHostname('bad.example', domains)).toBe(true);
    expect(isBlockedHostname('www.shop.bad.example', domains)).toBe(true);
    expect(isBlockedHostname('notbad.example', domains)).toBe(false);
    expect(isBlockedHostname('bad.example.org', domains)).toBe(false);
  });

  it('reads the host of stored target addresses', () => {
    expect(hostnameOf('https://www.example.com./path')).toBe('www.example.com');
    expect(hostnameOf('mailto:someone@example.com')).toBeNull();
    expect(hostnameOf('not a url')).toBeNull();
  });

  it('cuts and lowers search terms', () => {
    expect(normalizeDomainSearch('  Shop ')).toBe('shop');
    expect(normalizeDomainSearch('   ')).toBeNull();
    expect(normalizeDomainSearch(undefined)).toBeNull();
    expect(normalizeDomainSearch('x'.repeat(300))).toHaveLength(253);
  });
});

describe('createBlockedDomainService', () => {
  it('lets admins add, list and remove domains', async () => {
    const { links, domains, service } = setup();
    expect(
      await service.add(admin, {
        domain: 'https://Bad.Example/x',
        reason: 'phishing',
        note: '  from report  ',
      }),
    ).toBe('bad.example');
    await service.add(admin, { domain: 'spam.example', reason: 'spam', note: '' });
    expect(links.blockedDomains.has('bad.example')).toBe(true);

    const page = await service.list(admin, { search: null, page: 1 });
    expect(page).toMatchObject({ total: 2, page: 1, pageCount: 1 });
    expect(page.domains).toMatchObject([
      {
        domain: 'bad.example',
        reason: 'phishing',
        note: 'from report',
        createdAt: at,
        createdByUsername: admin.username,
      },
      { domain: 'spam.example', note: null },
    ]);
    expect((await service.list(admin, { search: 'spam', page: 1 })).total).toBe(1);
    expect(await service.list(admin, { search: 'www.shop.bad.example', page: 1 })).toMatchObject({
      total: 1,
      domains: [{ domain: 'bad.example' }],
    });

    const [first] = page.domains;
    expect(await service.get(admin, first?.id ?? '')).toMatchObject({ domain: 'bad.example' });
    expect(await service.remove(admin, first?.id ?? '')).toMatchObject({ domain: 'bad.example' });
    await expect(service.get(admin, first?.id ?? '')).rejects.toBeInstanceOf(NotFoundError);
    expect(links.blockedDomains.has('bad.example')).toBe(false);
    expect(domains.rows).toHaveLength(1);
  });

  it('answers the last page for a page beyond it', async () => {
    const { service } = setup();
    for (let index = 0; index < 26; index++) {
      await service.add(admin, { domain: `d${String(index)}.example`, reason: 'spam', note: '' });
    }
    expect(await service.list(admin, { search: null, page: 9 })).toMatchObject({
      page: 2,
      pageCount: 2,
      total: 26,
    });
  });

  it('checks domain, reason and note', async () => {
    const { service, domains } = setup();
    expect(
      await fieldErrorsOf(
        service.add(admin, { domain: '', reason: 'nonsense', note: 'x'.repeat(1001) }),
      ),
    ).toEqual({
      domain: ['domain.required'],
      reason: ['reason.required'],
      note: ['note.tooLong'],
    });
    expect(domains.rows).toEqual([]);
  });

  it('refuses own domains, the domains above them and their subdomains', async () => {
    const { service } = setup();
    for (const domain of ['short.example', 'x.short.example', 'kandlink.example']) {
      expect(await fieldErrorsOf(service.add(admin, { domain, reason: 'spam', note: '' }))).toEqual(
        { domain: ['domain.ownDomain'] },
      );
    }
  });

  it('refuses a listed domain and a full list', async () => {
    const { service } = setup(1);
    await service.add(admin, { domain: 'bad.example', reason: 'spam', note: '' });
    expect(
      await fieldErrorsOf(service.add(admin, { domain: 'BAD.example', reason: 'spam', note: '' })),
    ).toEqual({ domain: ['domain.exists'] });
    expect(
      await fieldErrorsOf(
        service.add(admin, { domain: 'other.example', reason: 'spam', note: '' }),
      ),
    ).toEqual({ domain: ['domain.limit'] });
  });

  it('answers unknown and malformed IDs with not found', async () => {
    const { service } = setup();
    for (const id of ['00000000-0000-4000-8000-00000000ffff', 'not-a-uuid']) {
      await expect(service.get(admin, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.remove(admin, id)).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it('refuses everyone but admins', async () => {
    const { service, domains } = setup();
    await service.add(admin, { domain: 'bad.example', reason: 'spam', note: '' });
    const id = domains.rows[0]?.id ?? '';
    await expect(service.list(member, { search: null, page: 1 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      service.add(member, { domain: 'other.example', reason: 'spam', note: '' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.get(member, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.remove(member, id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(domains.rows).toHaveLength(1);
  });
});

describe('createBlockedDomainList', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function source(): BlockedDomainSource & { stored: string[]; failing: boolean; reads: number } {
    return {
      stored: [],
      failing: false,
      reads: 0,
      domains() {
        this.reads += 1;
        return this.failing
          ? Promise.reject(new Error('database unavailable'))
          : Promise.resolve([...this.stored]);
      },
    };
  }

  it('starts with the configured domains and reads the stored ones every minute', async () => {
    vi.useFakeTimers();
    const stored = source();
    stored.stored = ['listed.example'];
    const errors: unknown[] = [];
    const list = createBlockedDomainList({
      source: stored,
      configured: ['configured.example'],
      onError: (error) => errors.push(error),
    });
    expect(list.blocks('https://configured.example/')).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(list.blocks('https://www.listed.example/path')).toBe(true);
    expect(list.blocks('https://example.org/')).toBe(false);
    expect(list.blocks('not a url')).toBe(false);

    stored.stored = ['new.example'];
    await vi.advanceTimersByTimeAsync(59_999);
    expect(list.blocks('https://new.example/')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(list.blocks('https://new.example/')).toBe(true);
    expect(list.blocks('https://listed.example/')).toBe(false);
    expect(list.blocks('https://configured.example/')).toBe(true);
    expect(errors).toEqual([]);
    list.close();
  });

  it('keeps the last list while the database cannot be reached', async () => {
    vi.useFakeTimers();
    const stored = source();
    stored.stored = ['listed.example'];
    const errors: unknown[] = [];
    const list = createBlockedDomainList({
      source: stored,
      configured: [],
      onError: (error) => errors.push(error),
    });
    await vi.advanceTimersByTimeAsync(0);
    stored.failing = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(errors).toHaveLength(1);
    expect(list.blocks('https://listed.example/')).toBe(true);

    stored.failing = false;
    stored.stored = [];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(list.blocks('https://listed.example/')).toBe(false);
    list.close();
    const reads = stored.reads;
    await vi.advanceTimersByTimeAsync(180_000);
    expect(stored.reads).toBe(reads);
  });

  it('starts with the configured domains when the first read fails', async () => {
    vi.useFakeTimers();
    const stored = source();
    stored.failing = true;
    const errors: unknown[] = [];
    const list = createBlockedDomainList({
      source: stored,
      configured: ['configured.example'],
      onError: (error) => errors.push(error),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(errors).toHaveLength(1);
    expect(list.blocks('https://configured.example/')).toBe(true);
    list.close();
  });
});
