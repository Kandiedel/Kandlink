/**
 * In-memory link storage for tests of code that uses the link services. Never import this
 * from application code.
 */
import { randomUUID } from 'node:crypto';

import { linkState } from './links.ts';
import { utcDay } from '../clicks/visitors.ts';

import type { ListedStoredLink, OwnedLinkPageQuery, StoredLinkPage } from './listing.ts';
import type { CreateLinkResult, Link, LinkChanges, LinkRepository, NewLink } from './ports.ts';
import type {
  LinkCacheInvalidation,
  RedirectCache,
  RedirectTarget,
  RedirectTargetSource,
} from './redirects.ts';

/** Link storage in memory, with the same code and ownership rules as PostgreSQL. */
export class InMemoryLinks implements LinkRepository, RedirectTargetSource {
  rows: Link[] = [];
  readonly retiredCodes = new Set<string>();
  /** Clicks per link and UTC day, as stored by the redirect service. */
  readonly clicks = new Map<string, Map<string, number>>();

  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  create(link: NewLink): Promise<CreateLinkResult> {
    if (this.retiredCodes.has(link.code) || this.rows.some((row) => row.code === link.code)) {
      return Promise.resolve({ created: false });
    }
    const at = this.now();
    const row: Link = { id: randomUUID(), status: 'active', createdAt: at, updatedAt: at, ...link };
    this.rows.push(row);
    return Promise.resolve({ created: true, link: row });
  }

  findByCode(code: string): Promise<RedirectTarget | null> {
    const row = this.rows.find((candidate) => candidate.code === code);
    return Promise.resolve(
      row === undefined
        ? null
        : { id: row.id, targetUrl: row.targetUrl, status: row.status, expiresAt: row.expiresAt },
    );
  }

  findOwned(userId: string, id: string) {
    return Promise.resolve(this.rows.find((row) => row.id === id && row.userId === userId) ?? null);
  }

  /** Adds clicks of a link on a day (`YYYY-MM-DD` or a date in that day). */
  addClicks(linkId: string, day: string | Date, count = 1): void {
    const key = typeof day === 'string' ? day : utcDay(day);
    const days = this.clicks.get(linkId) ?? new Map<string, number>();
    days.set(key, (days.get(key) ?? 0) + count);
    this.clicks.set(linkId, days);
  }

  pageOwned(userId: string, query: OwnedLinkPageQuery): Promise<StoredLinkPage> {
    const search = query.search?.toLowerCase() ?? null;
    const since = utcDay(query.trendSince);
    const matching: ListedStoredLink[] = this.rows
      .filter((row) => row.userId === userId)
      .filter(
        (row) =>
          search === null ||
          [row.code, row.targetUrl, row.title ?? ''].some((text) =>
            text.toLowerCase().includes(search),
          ),
      )
      .filter((row) => query.state === 'all' || linkState(row, query.now) === query.state)
      .map((row) => {
        const days = [...(this.clicks.get(row.id) ?? new Map<string, number>())];
        return {
          ...row,
          clicks: days.reduce((sum, [, clicks]) => sum + clicks, 0),
          dailyClicks: days
            .filter(([day]) => day >= since)
            .map(([day, clicks]) => ({ day, clicks })),
        };
      });
    const newest = (a: Link, b: Link) =>
      b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
    const order: Record<
      OwnedLinkPageQuery['sort'],
      (a: ListedStoredLink, b: ListedStoredLink) => number
    > = {
      newest,
      oldest: (a, b) => newest(b, a),
      clicks: (a, b) => b.clicks - a.clicks || newest(a, b),
      // Like PostgreSQL with `lower(code), code COLLATE "C"`.
      code: (a, b) =>
        compare(a.code.toLowerCase(), b.code.toLowerCase()) || compare(a.code, b.code),
    };
    matching.sort(order[query.sort]);
    return Promise.resolve({
      total: matching.length,
      links: matching.slice(query.offset, query.offset + query.limit),
    });
  }

  updateOwned(userId: string, id: string, changes: LinkChanges) {
    const index = this.rows.findIndex((row) => row.id === id && row.userId === userId);
    const row = this.rows[index];
    if (row === undefined) {
      return Promise.resolve(null);
    }
    const updated: Link = { ...row, ...changes, updatedAt: this.now() };
    this.rows[index] = updated;
    return Promise.resolve(updated);
  }

  deleteOwned(userId: string, id: string) {
    const row = this.rows.find((candidate) => candidate.id === id && candidate.userId === userId);
    if (row === undefined) {
      return Promise.resolve(false);
    }
    this.rows = this.rows.filter((candidate) => candidate !== row);
    this.retiredCodes.add(row.code);
    return Promise.resolve(true);
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A link cache in memory that records what was invalidated; `failing` makes it throw. */
export class InMemoryLinkCache implements RedirectCache, LinkCacheInvalidation {
  readonly entries = new Map<string, RedirectTarget | null>();
  readonly invalidated: string[] = [];
  failing = false;

  get(code: string): Promise<RedirectTarget | null | undefined> {
    return this.failing ? this.#failure() : Promise.resolve(this.entries.get(code));
  }

  set(code: string, target: RedirectTarget | null): Promise<void> {
    if (this.failing) {
      return this.#failure();
    }
    this.entries.set(code, target);
    return Promise.resolve();
  }

  invalidate(code: string): Promise<void> {
    if (this.failing) {
      return this.#failure();
    }
    this.invalidated.push(code);
    this.entries.delete(code);
    return Promise.resolve();
  }

  #failure(): Promise<never> {
    return Promise.reject(new Error('cache unavailable'));
  }
}
