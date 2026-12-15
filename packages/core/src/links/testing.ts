/**
 * In-memory link storage for tests of code that uses the link services. Never import this
 * from application code.
 */
import { randomUUID } from 'node:crypto';

import { hostnameOf, hostSuffixes, isBlockedHostname } from './blocked-domains.ts';
import { linkState } from './links.ts';
import { utcDay } from '../clicks/visitors.ts';

import type {
  BlockedDomain,
  BlockedDomainPage,
  BlockedDomainRepository,
  NewBlockedDomain,
  BlockedDomainLookup,
} from './blocked-domains.ts';
import type { ListedStoredLink, OwnedLinkPageQuery, StoredLinkPage } from './listing.ts';
import type {
  LinkModerationChange,
  LinkModerationEvent,
  LinkModerationRepository,
  ModeratedLink,
  ModerationResult,
} from './moderation.ts';
import type {
  AbuseReport,
  AbuseReportPage,
  AbuseReportRepository,
  AbuseReportStatus,
  NewAbuseReport,
} from './reports.ts';
import type {
  CreateLinkResult,
  Link,
  LinkBlockReason,
  LinkChanges,
  LinkRepository,
  NewLink,
} from './ports.ts';
import type {
  LinkCacheInvalidation,
  RedirectCache,
  RedirectTarget,
  RedirectTargetSource,
} from './redirects.ts';

/**
 * Link storage in memory, with the same code and ownership rules as PostgreSQL. It is also
 * the blocklist of domains: `blockedDomains` stands for the configured and the listed ones,
 * and `targetBlocked` is worked out from it on every read, like PostgreSQL does.
 */
export class InMemoryLinks implements LinkRepository, RedirectTargetSource, BlockedDomainLookup {
  rows: Link[] = [];
  readonly blockedDomains = new Set<string>();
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
    const row: Link = {
      id: randomUUID(),
      status: 'active',
      blockedAt: null,
      blockReason: null,
      targetBlocked: false,
      createdAt: at,
      updatedAt: at,
      ...link,
    };
    this.rows.push(row);
    return Promise.resolve({ created: true, link: this.read(row) });
  }

  /** The row as storage answers it: with `targetBlocked` as of now. */
  read(row: Link): Link {
    const hostname = hostnameOf(row.targetUrl);
    return {
      ...row,
      targetBlocked: hostname !== null && isBlockedHostname(hostname, this.blockedDomains),
    };
  }

  isListed(hostname: string): Promise<boolean> {
    return Promise.resolve(isBlockedHostname(hostname, this.blockedDomains));
  }

  /** The list as the redirect service holds it in memory. */
  blocks(targetUrl: string): boolean {
    const hostname = hostnameOf(targetUrl);
    return hostname !== null && isBlockedHostname(hostname, this.blockedDomains);
  }

  findByCode(code: string): Promise<RedirectTarget | null> {
    const row = this.rows.find((candidate) => candidate.code === code);
    return Promise.resolve(
      row === undefined
        ? null
        : {
            id: row.id,
            targetUrl: row.targetUrl,
            status: row.status,
            expiresAt: row.expiresAt,
            blockedAt: row.blockedAt,
          },
    );
  }

  findOwned(userId: string, id: string) {
    const row = this.rows.find((candidate) => candidate.id === id && candidate.userId === userId);
    return Promise.resolve(row === undefined ? null : this.read(row));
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
      .map((row) => this.read(row))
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
    // Like PostgreSQL: owners never change a blocked link.
    if (row === undefined) {
      return Promise.resolve(null);
    }
    if (row.blockedAt !== null) {
      return Promise.resolve(null);
    }
    const updated: Link = { ...row, ...changes, updatedAt: this.now() };
    this.rows[index] = updated;
    return Promise.resolve(this.read(updated));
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

/** Moderation in memory, on top of `InMemoryLinks`; `usernameOf` names owners and admins. */
export class InMemoryLinkModeration implements LinkModerationRepository {
  readonly events: (LinkModerationEvent & { readonly linkId: string | null })[] = [];

  private readonly links: InMemoryLinks;
  private readonly usernameOf: (userId: string) => string | null;
  private readonly reports: InMemoryAbuseReports | undefined;

  /** With `reports`, a block resolves the open reports of the link, like PostgreSQL. */
  constructor(
    links: InMemoryLinks,
    usernameOf: (userId: string) => string | null,
    reports?: InMemoryAbuseReports,
  ) {
    this.links = links;
    this.usernameOf = usernameOf;
    this.reports = reports;
  }

  findByCode(code: string): Promise<ModeratedLink | null> {
    const row = this.links.rows.find((candidate) => candidate.code === code);
    return Promise.resolve(
      row === undefined
        ? null
        : {
            ...this.links.read(row),
            owner: { id: row.userId, username: this.usernameOf(row.userId) ?? '' },
          },
    );
  }

  history(linkId: string): Promise<LinkModerationEvent[]> {
    return Promise.resolve(
      this.events
        .filter((event) => event.linkId === linkId)
        .map(({ linkId: _linkId, ...event }) => event)
        .reverse(),
    );
  }

  block(change: LinkModerationChange & { readonly reason: LinkBlockReason }) {
    return this.#change(change, true, change.reason);
  }

  unblock(change: LinkModerationChange) {
    return this.#change(change, false, null);
  }

  #change(
    { linkId, adminId, note, at }: LinkModerationChange,
    block: boolean,
    reason: LinkBlockReason | null,
  ): Promise<ModerationResult> {
    const index = this.links.rows.findIndex((row) => row.id === linkId);
    const row = this.links.rows[index];
    if (row === undefined) {
      return Promise.resolve('notFound');
    }
    if ((row.blockedAt !== null) === block) {
      return Promise.resolve('unchanged');
    }
    const updated: Link = {
      ...row,
      blockedAt: block ? at : null,
      blockReason: reason,
      updatedAt: at,
    };
    this.links.rows[index] = updated;
    this.events.push({
      id: randomUUID(),
      linkId,
      action: block ? 'block' : 'unblock',
      reason,
      note,
      adminUsername: this.usernameOf(adminId),
      createdAt: at,
    });
    if (block) {
      this.reports?.resolveOpenFor(linkId, adminId, at);
    }
    return Promise.resolve(this.links.read(updated));
  }
}

interface StoredAbuseReport {
  readonly id: string;
  readonly linkId: string | null;
  readonly code: string;
  readonly category: AbuseReport['category'];
  readonly description: string | null;
  status: AbuseReportStatus;
  readonly createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

/** Abuse reports in memory, with the same rules as PostgreSQL. */
export class InMemoryAbuseReports implements AbuseReportRepository {
  readonly rows: StoredAbuseReport[] = [];

  private readonly links: InMemoryLinks;
  private readonly usernameOf: (userId: string) => string | null;

  constructor(links: InMemoryLinks, usernameOf: (userId: string) => string | null) {
    this.links = links;
    this.usernameOf = usernameOf;
  }

  add({ code, category, description, at }: NewAbuseReport): Promise<{ id: string } | null> {
    const link = this.links.rows.find((row) => row.code === code);
    if (link === undefined) {
      return Promise.resolve(null);
    }
    const id = randomUUID();
    this.rows.push({
      id,
      linkId: link.id,
      code,
      category,
      description,
      status: 'open',
      createdAt: at,
      resolvedAt: null,
      resolvedBy: null,
    });
    return Promise.resolve({ id });
  }

  find(id: string): Promise<AbuseReport | null> {
    const row = this.rows.find((candidate) => candidate.id === id);
    return Promise.resolve(row === undefined ? null : this.#view(row));
  }

  list({
    status,
    limit,
    offset,
  }: {
    readonly status: AbuseReportStatus;
    readonly limit: number;
    readonly offset: number;
  }): Promise<AbuseReportPage> {
    const matching = this.rows
      .filter((row) => row.status === status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || compare(b.id, a.id));
    return Promise.resolve({
      reports: matching.slice(offset, offset + limit).map((row) => this.#view(row)),
      total: matching.length,
    });
  }

  resolve({
    id,
    adminId,
    at,
  }: {
    readonly id: string;
    readonly adminId: string;
    readonly at: Date;
  }): Promise<'resolved' | 'unchanged' | 'notFound'> {
    const row = this.rows.find((candidate) => candidate.id === id);
    if (row === undefined) {
      return Promise.resolve('notFound');
    }
    if (row.status === 'resolved') {
      return Promise.resolve('unchanged');
    }
    row.status = 'resolved';
    row.resolvedAt = at;
    row.resolvedBy = adminId;
    return Promise.resolve('resolved');
  }

  /** What a block does to the open reports of its link. */
  resolveOpenFor(linkId: string, adminId: string, at: Date): void {
    for (const row of this.rows) {
      if (row.linkId === linkId && row.status === 'open') {
        row.status = 'resolved';
        row.resolvedAt = at;
        row.resolvedBy = adminId;
      }
    }
  }

  #view(row: StoredAbuseReport): AbuseReport {
    const link = this.links.rows.find((candidate) => candidate.id === row.linkId);
    const { resolvedBy, ...report } = row;
    return {
      ...report,
      linkId: link === undefined ? null : link.id,
      resolvedByUsername: resolvedBy === null ? null : this.usernameOf(resolvedBy),
      linkBlocked: link === undefined ? null : link.blockedAt !== null,
    };
  }
}

/**
 * The admins' list of blocked domains in memory, with the same rules as PostgreSQL. It
 * writes to `links.blockedDomains`, so links and redirects see its entries at once.
 */
export class InMemoryBlockedDomains implements BlockedDomainRepository {
  readonly rows: (Omit<BlockedDomain, 'createdByUsername'> & { readonly createdBy: string })[] = [];

  private readonly links: InMemoryLinks;
  private readonly usernameOf: (userId: string) => string | null;

  constructor(links: InMemoryLinks, usernameOf: (userId: string) => string | null) {
    this.links = links;
    this.usernameOf = usernameOf;
  }

  list({
    search,
    limit,
    offset,
  }: {
    readonly search: string | null;
    readonly limit: number;
    readonly offset: number;
  }): Promise<BlockedDomainPage> {
    const matching = this.rows
      .filter(
        (row) =>
          search === null ||
          row.domain.includes(search) ||
          hostSuffixes(search).includes(row.domain),
      )
      .sort((a, b) => compare(a.domain, b.domain));
    return Promise.resolve({
      domains: matching.slice(offset, offset + limit).map((row) => this.#view(row)),
      total: matching.length,
    });
  }

  add(entry: NewBlockedDomain, maxEntries: number): Promise<'added' | 'exists' | 'full'> {
    if (this.rows.some((row) => row.domain === entry.domain)) {
      return Promise.resolve('exists');
    }
    if (this.rows.length >= maxEntries) {
      return Promise.resolve('full');
    }
    this.rows.push({
      id: randomUUID(),
      domain: entry.domain,
      reason: entry.reason,
      note: entry.note,
      createdAt: entry.at,
      createdBy: entry.createdBy,
    });
    this.links.blockedDomains.add(entry.domain);
    return Promise.resolve('added');
  }

  find(id: string): Promise<BlockedDomain | null> {
    const row = this.rows.find((candidate) => candidate.id === id);
    return Promise.resolve(row === undefined ? null : this.#view(row));
  }

  remove(id: string): Promise<BlockedDomain | null> {
    const index = this.rows.findIndex((row) => row.id === id);
    const [row] = index === -1 ? [] : this.rows.splice(index, 1);
    if (row === undefined) {
      return Promise.resolve(null);
    }
    this.links.blockedDomains.delete(row.domain);
    return Promise.resolve(this.#view(row));
  }

  #view({
    createdBy,
    ...row
  }: Omit<BlockedDomain, 'createdByUsername'> & { readonly createdBy: string }): BlockedDomain {
    return { ...row, createdByUsername: this.usernameOf(createdBy) };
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
