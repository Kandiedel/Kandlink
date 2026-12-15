import { describe, expect, it } from 'vitest';

import {
  createLinkService,
  defaultLinkListQuery,
  escapeLikePattern,
  linkPageSize,
  parseLinkListQuery,
  trendDays,
} from '../../src/index.ts';
import { InMemoryLinks } from '../../src/testing.ts';

import type { AccountUser, LinkListQuery } from '../../src/index.ts';

const finn: AccountUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'finn@example.org',
  username: 'finn',
  role: 'user',
  emailVerifiedAt: new Date(Date.UTC(2025, 0, 1)),
};
const mallory: AccountUser = { ...finn, id: '00000000-0000-4000-8000-000000000002' };

function setup() {
  let clock = Date.UTC(2026, 11, 14, 12);
  const now = () => new Date(clock);
  const links = new InMemoryLinks(now);
  const service = createLinkService({
    links,
    listedDomains: links,
    policy: { ownHostnames: ['short.example'], blockedDomains: [] },
    now,
  });
  const create = async (owner: AccountUser, input: { alias?: string; title?: string } = {}) => {
    clock += 1000;
    return service.create(owner, { targetUrl: 'https://example.org/page', ...input });
  };
  const query = (changes: Partial<LinkListQuery>) => ({ ...defaultLinkListQuery, ...changes });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { links, service, create, query, now, advance };
}

describe('parseLinkListQuery', () => {
  it('reads search, filter, sort and page', () => {
    expect(
      parseLinkListQuery({ q: '  launch ', status: 'expired', sort: 'clicks', page: '3' }),
    ).toEqual({ search: 'launch', state: 'expired', sort: 'clicks', page: 3 });
  });

  it('falls back to the defaults for missing and invalid values', () => {
    expect(parseLinkListQuery({})).toEqual(defaultLinkListQuery);
    expect(parseLinkListQuery({ q: '   ', status: 'deleted', sort: 'random', page: '-2' })).toEqual(
      defaultLinkListQuery,
    );
    expect(parseLinkListQuery({ page: '1.5' }).page).toBe(1);
    expect(parseLinkListQuery({ page: 'abc' }).page).toBe(1);
  });

  it('cuts overlong search terms', () => {
    expect(parseLinkListQuery({ q: 'x'.repeat(500) }).search).toHaveLength(200);
  });
});

describe('listing links', () => {
  it('searches code, target and title without regard to case', async () => {
    const { service, create, query } = setup();
    const byAlias = await create(finn, { alias: 'spring-sale' });
    const byTitle = await create(finn, { title: 'Spring newsletter' });
    await create(finn, { title: 'Autumn' });
    const page = await service.list(finn, query({ search: 'SPRING' }));
    expect(page.links.map((link) => link.id)).toEqual([byTitle.id, byAlias.id]);
    expect(page.total).toBe(2);
  });

  it('filters by state, with paused winning over expired', async () => {
    const { service, create, query, now, advance } = setup();
    const active = await create(finn);
    const expired = await create(finn);
    const pausedAndExpired = await create(finn);
    const soon = new Date(now().getTime() + 1000);
    await service.update(finn, expired.id, { expiresAt: soon });
    await service.update(finn, pausedAndExpired.id, { status: 'disabled', expiresAt: soon });
    advance(5000);
    const ids = async (state: LinkListQuery['state']) =>
      (await service.list(finn, query({ state }))).links.map((link) => link.id);
    expect(await ids('active')).toEqual([active.id]);
    expect(await ids('expired')).toEqual([expired.id]);
    expect(await ids('disabled')).toEqual([pausedAndExpired.id]);
    expect(await ids('all')).toHaveLength(3);
  });

  it('sorts by age, clicks and code', async () => {
    const { service, links, create, query } = setup();
    await create(finn, { alias: 'beta' });
    const second = await create(finn, { alias: 'alpha-x' });
    const third = await create(finn, { alias: 'gamma' });
    links.addClicks(second.id, '2026-12-14', 5);
    links.addClicks(third.id, '2026-12-01', 9);
    const order = async (sort: LinkListQuery['sort']) =>
      (await service.list(finn, query({ sort }))).links.map((link) => link.code);
    expect(await order('newest')).toEqual(['gamma', 'alpha-x', 'beta']);
    expect(await order('oldest')).toEqual(['beta', 'alpha-x', 'gamma']);
    expect(await order('clicks')).toEqual(['gamma', 'alpha-x', 'beta']);
    expect(await order('code')).toEqual(['alpha-x', 'beta', 'gamma']);
  });

  it('pages through the links and answers the last page for a page beyond it', async () => {
    const { service, create, query } = setup();
    for (let index = 0; index < linkPageSize + 3; index += 1) {
      await create(finn);
    }
    const second = await service.list(finn, query({ page: 2 }));
    expect(second).toMatchObject({ page: 2, pageCount: 2, total: linkPageSize + 3 });
    expect(second.links).toHaveLength(3);
    const beyond = await service.list(finn, query({ page: 99 }));
    expect(beyond.page).toBe(2);
    expect(beyond.links).toHaveLength(3);
  });

  it('has one empty page without links', async () => {
    const { service, query } = setup();
    expect(await service.list(finn, query({ page: 4 }))).toMatchObject({
      links: [],
      total: 0,
      page: 1,
      pageCount: 1,
    });
  });

  it('counts all clicks and shows the last 14 days as a trend', async () => {
    const { service, links, create } = setup();
    const link = await create(finn);
    links.addClicks(link.id, '2026-12-14', 3);
    links.addClicks(link.id, '2026-12-01', 2);
    links.addClicks(link.id, '2026-11-30', 7);
    const [listed] = (await service.list(finn)).links;
    expect(listed?.clicks).toBe(12);
    expect(listed?.trend).toHaveLength(14);
    expect(listed?.trend[0]).toBe(2);
    expect(listed?.trend[13]).toBe(3);
    expect(listed?.trend.reduce((sum, clicks) => sum + clicks, 0)).toBe(5);
  });

  it('never lists links of other users, also not through search', async () => {
    const { service, create, query } = setup();
    await create(mallory, { title: 'secret' });
    expect((await service.list(finn, query({ search: 'secret' }))).total).toBe(0);
    expect((await service.list(finn)).links).toEqual([]);
  });
});

describe('listing a slice of links', () => {
  const slice = { search: null, state: 'all', sort: 'oldest', offset: 0, limit: 2 } as const;

  it('answers the links from the offset on, at most the limit, with the total', async () => {
    const { service, create } = setup();
    for (const alias of ['one', 'two', 'three']) {
      await create(finn, { alias });
    }
    await create(mallory, { alias: 'other' });
    const first = await service.listSlice(finn, slice);
    expect(first.total).toBe(3);
    expect(first.links.map((link) => link.code)).toEqual(['one', 'two']);
    const rest = await service.listSlice(finn, { ...slice, offset: 2 });
    expect(rest.links.map((link) => link.code)).toEqual(['three']);
    const beyond = await service.listSlice(finn, { ...slice, offset: 10 });
    expect(beyond).toEqual({ links: [], total: 3 });
  });

  it('refuses offsets and limits out of range', async () => {
    const { service } = setup();
    for (const range of [
      { offset: -1, limit: 1 },
      { offset: 0, limit: 0 },
      { offset: 0, limit: 101 },
      { offset: 0.5, limit: 1 },
    ]) {
      await expect(service.listSlice(finn, { ...slice, ...range })).rejects.toThrow(RangeError);
    }
  });
});

describe('trendDays', () => {
  it('lists the UTC days ending today', () => {
    expect(trendDays(new Date('2026-03-02T23:30:00-02:00'), 3)).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
    ]);
  });
});

describe('escapeLikePattern', () => {
  it('escapes the wildcards', () => {
    expect(escapeLikePattern('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});
