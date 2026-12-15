import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { linkBlockReasons } from './ports.ts';
import { matchesAny, publicHostnamePattern } from './target-url.ts';

import type { AccountUser } from '../accounts/ports.ts';
import type { LinkBlockReason } from './ports.ts';

/**
 * Domains nobody may link to, managed by admins on top of the configured list
 * (`LINK_BLOCKED_DOMAINS`). An entry covers the domain and all its subdomains. New links to
 * such a domain are refused, and existing ones lead nowhere until the entry is removed: they
 * are not blocked one by one, so nothing about them changes.
 */

export const blockedDomainMaxEntries = 10_000;
export const blockedDomainNoteMaxLength = 1000;
export const blockedDomainPageSize = 25;
/** Longer search terms are cut; no host name is longer. */
export const blockedDomainSearchMaxLength = 253;
/** How often the redirect service reads the list again. */
export const blockedDomainRefreshMs = 60_000;

/** An entry has the reasons an admin blocks a single link for. */
export const blockedDomainReasons = linkBlockReasons;

export type BlockedDomainError =
  'domain.required' | 'domain.invalid' | 'domain.ownDomain' | 'domain.exists' | 'domain.limit';
export type BlockedDomainReasonError = 'reason.required';
export type BlockedDomainNoteError = 'note.tooLong';

/** Longest host name DNS allows. */
const hostnameMaxLength = 253;
const schemePattern = /^[a-z][a-z0-9+.-]*:\/\//i;

export type DomainResult =
  | { readonly ok: true; readonly domain: string }
  | { readonly ok: false; readonly error: 'domain.required' | 'domain.invalid' };

/**
 * The host name in what an admin typed: a bare domain (`example.com`) or a whole address
 * (`https://example.com/page`), written the way the `URL` parser writes hosts (lower case,
 * punycode), without a trailing dot. Single names and IP addresses are refused, like for
 * the targets of links.
 */
export function normalizeDomain(input: string): DomainResult {
  const trimmed = input.trim();
  if (trimmed === '') {
    return { ok: false, error: 'domain.required' };
  }
  // Checked before parsing, so a huge value is never parsed.
  if (trimmed.length > 2048) {
    return { ok: false, error: 'domain.invalid' };
  }
  let url: URL;
  try {
    url = new URL(schemePattern.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: 'domain.invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'domain.invalid' };
  }
  const domain = url.hostname.replace(/\.$/, '');
  if (domain.length > hostnameMaxLength || !publicHostnamePattern.test(domain)) {
    return { ok: false, error: 'domain.invalid' };
  }
  return { ok: true, domain };
}

/**
 * The host name of a stored target address, without a trailing dot; `null` for anything
 * that is no http(s) address.
 */
export function hostnameOf(targetUrl: string): string | null {
  try {
    const url = new URL(targetUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.hostname.replace(/\.$/, '');
  } catch {
    return null;
  }
}

/** The host name and every domain above it: `a.b.example` → `a.b.example`, `b.example`, `example`. */
export function hostSuffixes(hostname: string): string[] {
  const labels = hostname.split('.');
  return labels.map((_label, index) => labels.slice(index).join('.'));
}

/** Whether the host name is one of `domains` or a subdomain of one. */
export function isBlockedHostname(hostname: string, domains: ReadonlySet<string>): boolean {
  return hostSuffixes(hostname).some((suffix) => domains.has(suffix));
}

export interface BlockedDomain {
  readonly id: string;
  readonly domain: string;
  readonly reason: LinkBlockReason;
  /** Internal; only admins see it. */
  readonly note: string | null;
  readonly createdAt: Date;
  /** `null` once the admin's account is gone. */
  readonly createdByUsername: string | null;
}

export interface BlockedDomainPage {
  readonly domains: readonly BlockedDomain[];
  readonly total: number;
}

export interface NewBlockedDomain {
  readonly domain: string;
  readonly reason: LinkBlockReason;
  readonly note: string | null;
  readonly createdBy: string;
  readonly at: Date;
}

/** Storage for the list; `@kandlink/db` implements it with PostgreSQL. */
export interface BlockedDomainRepository {
  /**
   * Alphabetical. `search` matches parts of a domain, and the entries that cover it when it
   * is a host name (`www.shop.example` finds `shop.example`).
   */
  list(query: {
    readonly search: string | null;
    readonly limit: number;
    readonly offset: number;
  }): Promise<BlockedDomainPage>;
  /**
   * Adds the entry unless the domain is listed already (`exists`) or the list holds
   * `maxEntries` entries (`full`).
   */
  add(entry: NewBlockedDomain, maxEntries: number): Promise<'added' | 'exists' | 'full'>;
  find(id: string): Promise<BlockedDomain | null>;
  /** The removed entry; `null` if there was none. */
  remove(id: string): Promise<BlockedDomain | null>;
}

/** What the link services ask before they save a target. */
export interface BlockedDomainLookup {
  /** Whether an admin listed the host name or a domain above it. */
  isListed(hostname: string): Promise<boolean>;
}

/** What the redirect service reads: every listed domain. */
export interface BlockedDomainSource {
  domains(): Promise<string[]>;
}

export interface BlockedDomainListQuery {
  readonly search: string | null;
  /** From 1. */
  readonly page: number;
}

export interface BlockedDomainListPage extends BlockedDomainPage {
  readonly page: number;
  readonly pageCount: number;
}

export interface BlockedDomainInput {
  readonly domain: string;
  /** Unchecked form input; must be one of `blockedDomainReasons`. */
  readonly reason: string;
  readonly note: string;
}

export interface BlockedDomainService {
  /**
   * One page of the list. A page beyond the last one answers the last page instead. Throws
   * `ForbiddenError` for anyone but an admin.
   */
  list(admin: AccountUser, query: BlockedDomainListQuery): Promise<BlockedDomainListPage>;
  /**
   * Adds a domain and answers it as stored. Throws `ValidationError` for invalid input, an
   * own domain, a listed domain or a full list.
   */
  add(admin: AccountUser, input: BlockedDomainInput): Promise<string>;
  /** One entry; `NotFoundError` for an unknown one. */
  get(admin: AccountUser, id: string): Promise<BlockedDomain>;
  /** Answers the removed entry; `NotFoundError` for an unknown one. */
  remove(admin: AccountUser, id: string): Promise<BlockedDomain>;
}

export interface BlockedDomainServiceOptions {
  readonly domains: BlockedDomainRepository;
  /** Host names of this installation; links to them are refused anyway. */
  readonly ownHostnames: readonly string[];
  readonly maxEntries?: number;
  readonly now?: () => Date;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireAdmin(user: AccountUser): void {
  if (user.role !== 'admin') {
    throw new ForbiddenError();
  }
}

function isReason(value: string): value is LinkBlockReason {
  return blockedDomainReasons.some((reason) => reason === value);
}

/** Cuts and trims a search term; `null` for none. */
export function normalizeDomainSearch(search: string | undefined): string | null {
  const trimmed = (search ?? '').trim().toLowerCase().slice(0, blockedDomainSearchMaxLength);
  return trimmed === '' ? null : trimmed;
}

export function createBlockedDomainService({
  domains,
  ownHostnames,
  maxEntries = blockedDomainMaxEntries,
  now = () => new Date(),
}: BlockedDomainServiceOptions): BlockedDomainService {
  return {
    async list(admin, { search, page }) {
      requireAdmin(admin);
      const fetch = (current: number) =>
        domains.list({
          search,
          limit: blockedDomainPageSize,
          offset: (current - 1) * blockedDomainPageSize,
        });
      let current = Number.isInteger(page) && page > 0 ? page : 1;
      let found = await fetch(current);
      const pageCount = Math.max(1, Math.ceil(found.total / blockedDomainPageSize));
      if (current > pageCount) {
        current = pageCount;
        found = await fetch(current);
      }
      return { ...found, page: current, pageCount };
    },

    async add(admin, input) {
      requireAdmin(admin);
      const errors: {
        domain?: BlockedDomainError[];
        reason?: BlockedDomainReasonError[];
        note?: BlockedDomainNoteError[];
      } = {};
      const domain = normalizeDomain(input.domain);
      if (!domain.ok) {
        errors.domain = [domain.error];
      } else if (
        matchesAny(domain.domain, ownHostnames) ||
        ownHostnames.some((own) => matchesAny(own, [domain.domain]))
      ) {
        // Covering an own host would also cover the short links themselves.
        errors.domain = ['domain.ownDomain'];
      }
      const reason = isReason(input.reason) ? input.reason : null;
      if (reason === null) {
        errors.reason = ['reason.required'];
      }
      const note = input.note.trim();
      // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts
      if ([...note].length > blockedDomainNoteMaxLength) {
        errors.note = ['note.tooLong'];
      }
      if (!domain.ok || reason === null || Object.keys(errors).length > 0) {
        throw new ValidationError(errors);
      }
      const result = await domains.add(
        {
          domain: domain.domain,
          reason,
          note: note === '' ? null : note,
          createdBy: admin.id,
          at: now(),
        },
        maxEntries,
      );
      if (result !== 'added') {
        throw new ValidationError({
          domain: [result === 'exists' ? 'domain.exists' : 'domain.limit'],
        } satisfies { domain: BlockedDomainError[] });
      }
      return domain.domain;
    },

    async get(admin, id) {
      requireAdmin(admin);
      const entry = uuidPattern.test(id) ? await domains.find(id) : null;
      if (entry === null) {
        throw new NotFoundError('blockedDomain');
      }
      return entry;
    },

    async remove(admin, id) {
      requireAdmin(admin);
      // A malformed ID cannot exist; the database is not asked.
      const removed = uuidPattern.test(id) ? await domains.remove(id) : null;
      if (removed === null) {
        throw new NotFoundError('blockedDomain');
      }
      return removed;
    },
  };
}

export interface BlockedDomainListOptions {
  readonly source: BlockedDomainSource;
  /** `LINK_BLOCKED_DOMAINS`; always part of the list. */
  readonly configured: readonly string[];
  /** Called when reading the list fails; the last list read stays in use. */
  readonly onError: (error: unknown) => void;
  readonly refreshMs?: number;
}

/** The whole list in memory, for the redirect service, which checks it on every visit. */
export interface BlockedDomainList {
  /** Whether the target address leads to a domain on the list. */
  blocks(targetUrl: string): boolean;
  /** Reads the list now. Never throws: a failure goes to `onError`. */
  refresh(): Promise<void>;
  /** Stops reading the list. */
  close(): void;
}

/**
 * Keeps the list in memory and reads it again every `refreshMs` (one minute), so a new
 * entry stops the existing links to that domain within a minute. It starts with the
 * configured domains and reads the stored ones at once; when the database cannot be
 * reached, the last list read stays in use and the next attempt follows a minute later.
 */
export function createBlockedDomainList({
  source,
  configured,
  onError,
  refreshMs = blockedDomainRefreshMs,
}: BlockedDomainListOptions): BlockedDomainList {
  let domains: ReadonlySet<string> = new Set(configured);
  let running: Promise<void> | null = null;

  function refresh(): Promise<void> {
    // A slow database never piles up reads.
    running ??= source
      .domains()
      .then((stored) => {
        domains = new Set([...configured, ...stored]);
      })
      .catch(onError)
      .finally(() => {
        running = null;
      });
    return running;
  }

  const timer = setInterval(() => {
    void refresh();
  }, refreshMs);
  // The timer alone never keeps the process alive.
  timer.unref();
  void refresh();

  return {
    blocks(targetUrl) {
      const hostname = hostnameOf(targetUrl);
      return hostname !== null && isBlockedHostname(hostname, domains);
    },
    refresh,
    close() {
      clearInterval(timer);
    },
  };
}
