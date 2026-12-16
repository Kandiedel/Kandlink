import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { checkAlias, generateCode, normalizeAlias } from './codes.ts';
import {
  defaultLinkListQuery,
  linkPageSize,
  linkSliceMaxLimit,
  toTrend,
  trendDays,
} from './listing.ts';
import { hostnameOf } from './blocked-domains.ts';
import { checkTargetUrl } from './target-url.ts';

import type { AccountUser } from '../accounts/ports.ts';
import type { BlockedDomainLookup } from './blocked-domains.ts';
import type { AliasError, RandomIndex } from './codes.ts';
import type { LinkListQuery, LinkPage, LinkSlice, LinkSliceQuery } from './listing.ts';
import type { Link, LinkChanges, LinkRepository, LinkStatus } from './ports.ts';
import type { LinkCacheInvalidation } from './redirects.ts';
import type { TargetUrlError, TargetUrlPolicy, TargetUrlResult } from './target-url.ts';

export const linkTitleMaxLength = 200;
/** Generated codes tried before giving up; see `createLinkService`. */
export const codeAttempts = 5;

export type TitleError = 'title.tooLong';
export type ExpiresAtError = 'expiresAt.past';

export type LinkFieldErrors = Partial<{
  targetUrl: readonly TargetUrlError[];
  alias: readonly AliasError[];
  title: readonly TitleError[];
  expiresAt: readonly ExpiresAtError[];
}>;

export interface CreateLinkInput {
  readonly targetUrl: string;
  /** Empty or missing: a random code is generated. */
  readonly alias?: string | undefined;
  readonly title?: string | undefined;
  readonly expiresAt?: Date | null | undefined;
  /** Missing: the link starts active. */
  readonly status?: LinkStatus | undefined;
}

export interface UpdateLinkInput {
  readonly targetUrl?: string | undefined;
  readonly title?: string | undefined;
  readonly status?: LinkStatus | undefined;
  readonly expiresAt?: Date | null | undefined;
}

/**
 * What a visitor of the short link gets: derived from block, status and expiry, in this
 * order. A block, of the link or of its target's domain, overrides everything the owner set.
 */
export type LinkState = 'active' | 'disabled' | 'expired' | 'blocked';

/** Refused change of a blocked link, or of one whose target is blocked (`ConflictError` reason). */
export const linkBlockedConflict = 'link_blocked';

export function linkState(
  link: Pick<Link, 'status' | 'expiresAt' | 'blockedAt' | 'targetBlocked'>,
  now: Date,
): LinkState {
  if (link.blockedAt !== null || link.targetBlocked) {
    return 'blocked';
  }
  if (link.status === 'disabled') {
    return 'disabled';
  }
  return link.expiresAt !== null && link.expiresAt <= now ? 'expired' : 'active';
}

export interface LinkService {
  /**
   * Creates a link for a user with a confirmed address. Throws `ForbiddenError` for an
   * unconfirmed address and `ValidationError` with `LinkFieldErrors` for invalid input,
   * including a taken alias.
   */
  create(user: AccountUser, input: CreateLinkInput): Promise<Link>;
  /**
   * One page of the user's links with their clicks. A page beyond the last one answers the
   * last page instead.
   */
  list(user: AccountUser, query?: LinkListQuery): Promise<LinkPage>;
  /**
   * The user's links from `offset` on, at most `limit` (1 to `linkSliceMaxLimit`). An offset
   * beyond the last link answers no links.
   */
  listSlice(user: AccountUser, query: LinkSliceQuery): Promise<LinkSlice>;
  /** Throws `NotFoundError` for unknown IDs and for links of other users alike. */
  get(user: AccountUser, id: string): Promise<Link>;
  /**
   * Like `get`; validates changed fields like `create`. The code never changes. A blocked
   * link, or one whose target is blocked, cannot be changed at all (`ConflictError` with
   * `linkBlockedConflict`).
   */
  update(user: AccountUser, id: string, input: UpdateLinkInput): Promise<Link>;
  /** Like `get`, also for a blocked link. The code is retired and never given out again. */
  delete(user: AccountUser, id: string): Promise<void>;
}

export interface LinkServiceOptions {
  readonly links: LinkRepository;
  readonly policy: TargetUrlPolicy;
  /** The domains admins listed, in addition to `policy.blockedDomains`. */
  readonly listedDomains: BlockedDomainLookup;
  /** Additional reserved aliases, e.g. the brand names from the site config. */
  readonly extraReservedAliases?: ReadonlySet<string>;
  readonly randomIndex?: RandomIndex;
  readonly now?: () => Date;
  /**
   * Told about every created, changed and deleted code, so the redirect service drops its
   * cached copy. A failure is reported and otherwise ignored: the change is saved, and the
   * cached copy expires on its own after a few minutes.
   */
  readonly cache?: LinkCacheInvalidation;
  readonly onCacheError?: (error: unknown) => void;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createLinkService({
  links,
  policy,
  listedDomains,
  extraReservedAliases = new Set(),
  randomIndex,
  now = () => new Date(),
  cache,
  onCacheError = () => undefined,
}: LinkServiceOptions): LinkService {
  async function invalidate(code: string): Promise<void> {
    try {
      await cache?.invalidate(code);
    } catch (error) {
      onCacheError(error);
    }
  }

  /** A new code may be cached as unknown, from a visit before it existed. */
  async function created(link: Link): Promise<Link> {
    await invalidate(link.code);
    return link;
  }

  /** `checkTargetUrl` plus the domains admins listed. */
  async function checkTarget(input: string): Promise<TargetUrlResult> {
    const target = checkTargetUrl(input, policy);
    if (!target.ok) {
      return target;
    }
    const hostname = hostnameOf(target.url);
    return hostname !== null && (await listedDomains.isListed(hostname))
      ? { ok: false, error: 'targetUrl.blocked' }
      : target;
  }

  async function owned(user: AccountUser, id: string): Promise<Link> {
    // A malformed ID cannot exist; the database is not asked.
    const link = uuidPattern.test(id) ? await links.findOwned(user.id, id) : null;
    if (link === null) {
      throw new NotFoundError('link');
    }
    return link;
  }

  async function slice(user: AccountUser, query: LinkSliceQuery): Promise<LinkSlice> {
    const at = now();
    const days = trendDays(at);
    const stored = await links.pageOwned(user.id, {
      search: query.search,
      state: query.state,
      sort: query.sort,
      offset: query.offset,
      limit: query.limit,
      now: at,
      trendSince: new Date(`${days[0] ?? ''}T00:00:00.000Z`),
    });
    return {
      links: stored.links.map(({ dailyClicks, ...link }) => ({
        ...link,
        trend: toTrend(dailyClicks, days),
      })),
      total: stored.total,
    };
  }

  return {
    async create(user, input) {
      if (user.emailVerifiedAt === null) {
        throw new ForbiddenError();
      }
      const errors: LinkFieldErrors = {};
      const target = await checkTarget(input.targetUrl);
      if (!target.ok) {
        errors.targetUrl = [target.error];
      }
      const alias = normalizeAlias(input.alias ?? '');
      const aliasError = alias === '' ? undefined : checkAlias(alias, extraReservedAliases);
      if (aliasError !== undefined) {
        errors.alias = [aliasError];
      }
      const title = normalizeTitle(input.title, errors);
      const expiresAt = input.expiresAt ?? null;
      checkFutureExpiry(expiresAt, now(), errors);
      if (!target.ok || hasErrors(errors)) {
        throw new ValidationError(errors);
      }

      const fields = {
        userId: user.id,
        targetUrl: target.url,
        title,
        expiresAt,
        ...(input.status === undefined ? {} : { status: input.status }),
      };
      if (alias !== '') {
        const result = await links.create({ ...fields, code: alias, isAlias: true });
        if (!result.created) {
          throw new ValidationError({ alias: ['alias.taken'] } satisfies LinkFieldErrors);
        }
        return created(result.link);
      }
      // About 1.95 trillion codes: a collision is rare but certain to happen eventually, so
      // a taken code is simply replaced. Five collisions in a row are practically impossible
      // (and would point to a broken random source), so that ends with an error.
      for (let attempt = 0; attempt < codeAttempts; attempt++) {
        const result = await links.create({
          ...fields,
          code: generateCode(randomIndex),
          isAlias: false,
        });
        if (result.created) {
          return created(result.link);
        }
      }
      throw new Error(`No free short code after ${String(codeAttempts)} attempts`);
    },

    async list(user, query = defaultLinkListQuery) {
      const fetch = (page: number) =>
        slice(user, { ...query, offset: (page - 1) * linkPageSize, limit: linkPageSize });
      let page = query.page;
      let found = await fetch(page);
      const pageCount = Math.max(1, Math.ceil(found.total / linkPageSize));
      if (page > pageCount) {
        page = pageCount;
        found = await fetch(page);
      }
      return { ...found, page, pageCount, pageSize: linkPageSize };
    },

    async listSlice(user, query) {
      if (
        !Number.isInteger(query.offset) ||
        query.offset < 0 ||
        !Number.isInteger(query.limit) ||
        query.limit < 1 ||
        query.limit > linkSliceMaxLimit
      ) {
        throw new RangeError('offset or limit out of range');
      }
      return slice(user, query);
    },

    get: owned,

    async update(user, id, input) {
      const current = await owned(user, id);
      if (current.blockedAt !== null || current.targetBlocked) {
        throw new ConflictError(linkBlockedConflict);
      }
      const errors: LinkFieldErrors = {};
      const changes: { -readonly [Key in keyof LinkChanges]: LinkChanges[Key] } = {};
      if (input.targetUrl !== undefined) {
        const target = await checkTarget(input.targetUrl);
        if (target.ok) {
          changes.targetUrl = target.url;
        } else {
          errors.targetUrl = [target.error];
        }
      }
      if (input.title !== undefined) {
        changes.title = normalizeTitle(input.title, errors);
      }
      if (input.status !== undefined) {
        changes.status = input.status;
      }
      if (input.expiresAt !== undefined) {
        // An expiry in the past that is kept as it is stays allowed (the link stays expired).
        if (input.expiresAt?.getTime() !== current.expiresAt?.getTime()) {
          checkFutureExpiry(input.expiresAt, now(), errors);
        }
        changes.expiresAt = input.expiresAt;
      }
      if (hasErrors(errors)) {
        throw new ValidationError(errors);
      }
      const updated = await links.updateOwned(user.id, id, changes);
      if (updated === null) {
        // Deleted or blocked in the meantime.
        const again = await links.findOwned(user.id, id);
        throw (again?.blockedAt ?? null) === null
          ? new NotFoundError('link')
          : new ConflictError(linkBlockedConflict);
      }
      await invalidate(updated.code);
      return updated;
    },

    async delete(user, id) {
      const { code } = await owned(user, id);
      if (!(await links.deleteOwned(user.id, id))) {
        throw new NotFoundError('link');
      }
      await invalidate(code);
    },
  };
}

function normalizeTitle(title: string | undefined, errors: LinkFieldErrors): string | null {
  const trimmed = (title ?? '').trim();
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts, like the password length
  if ([...trimmed].length > linkTitleMaxLength) {
    errors.title = ['title.tooLong'];
  }
  return trimmed === '' ? null : trimmed;
}

function checkFutureExpiry(expiresAt: Date | null, now: Date, errors: LinkFieldErrors): void {
  if (expiresAt !== null && expiresAt <= now) {
    errors.expiresAt = ['expiresAt.past'];
  }
}

function hasErrors(errors: LinkFieldErrors): boolean {
  return Object.values(errors).some((list) => list.length > 0);
}
