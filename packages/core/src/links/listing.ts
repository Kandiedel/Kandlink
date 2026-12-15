import { z } from 'zod';

import type { Link } from './ports.ts';

/** Links per page of the dashboard. */
export const linkPageSize = 25;
/** Days shown in the sparkline of each link, ending today (UTC). */
export const linkTrendDays = 14;
/** Longer search terms are cut; nobody types more to find a link. */
export const linkSearchMaxLength = 200;

export const linkStateFilters = ['all', 'active', 'expired', 'disabled', 'blocked'] as const;
export type LinkStateFilter = (typeof linkStateFilters)[number];

export const linkSorts = ['newest', 'oldest', 'clicks', 'code'] as const;
export type LinkSort = (typeof linkSorts)[number];

export interface LinkListQuery {
  /** Matched case-insensitively against code, target URL and title; `null` for none. */
  readonly search: string | null;
  readonly state: LinkStateFilter;
  readonly sort: LinkSort;
  /** 1-based. */
  readonly page: number;
}

export const defaultLinkListQuery: LinkListQuery = {
  search: null,
  state: 'all',
  sort: 'newest',
  page: 1,
};

/** One field of a query string; anything unusable counts as missing. */
const lenient = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const linkListParamsSchema = z.object({
  q: lenient(z.string()),
  status: lenient(z.enum(linkStateFilters)),
  sort: lenient(z.enum(linkSorts)),
  page: lenient(z.coerce.number().int().min(1).max(1_000_000)),
});

/**
 * Reads the list options from query parameters (`q`, `status`, `sort`, `page`). Invalid
 * values fall back to the defaults instead of failing: these come from shared or edited URLs.
 */
export function parseLinkListQuery(params: Readonly<Record<string, string | undefined>>) {
  const parsed = linkListParamsSchema.parse(params);
  const search = parsed.q?.trim().slice(0, linkSearchMaxLength) ?? '';
  return {
    search: search === '' ? null : search,
    state: parsed.status ?? defaultLinkListQuery.state,
    sort: parsed.sort ?? defaultLinkListQuery.sort,
    page: parsed.page ?? defaultLinkListQuery.page,
  } satisfies LinkListQuery;
}

/** What storage answers for one page: the links with their click counts. */
export interface StoredLinkPage {
  /** All links of the owner that match search and filter, on every page. */
  readonly total: number;
  readonly links: readonly ListedStoredLink[];
}

export interface ListedStoredLink extends Link {
  /** All clicks ever: raw clicks plus the daily aggregates. */
  readonly clicks: number;
  /** Clicks per UTC day (`YYYY-MM-DD`) since the start of the trend; days without clicks are missing. */
  readonly dailyClicks: readonly { readonly day: string; readonly clicks: number }[];
}

export interface OwnedLinkPageQuery {
  readonly search: string | null;
  readonly state: LinkStateFilter;
  readonly sort: LinkSort;
  readonly offset: number;
  readonly limit: number;
  /** Decides which links count as expired. */
  readonly now: Date;
  /** Start of the first trend day (UTC midnight). */
  readonly trendSince: Date;
}

export interface ListedLink extends Link {
  readonly clicks: number;
  /** Clicks of the last `linkTrendDays` UTC days, oldest first, today last. */
  readonly trend: readonly number[];
}

/** A window of the user's links by position, for the API: `offset` links skipped, `limit` at most. */
export interface LinkSliceQuery {
  readonly search: string | null;
  readonly state: LinkStateFilter;
  readonly sort: LinkSort;
  readonly offset: number;
  readonly limit: number;
}

export interface LinkSlice {
  readonly links: readonly ListedLink[];
  /** All links of the owner that match search and filter. */
  readonly total: number;
}

/** Most links of one slice. */
export const linkSliceMaxLimit = 100;

export interface LinkPage {
  readonly links: readonly ListedLink[];
  readonly total: number;
  /** The page shown: the requested one, or the last one when it asked for more. */
  readonly page: number;
  /** At least 1, also without links. */
  readonly pageCount: number;
  readonly pageSize: number;
}

const dayMs = 24 * 60 * 60 * 1000;

/** The UTC days of the trend, oldest first: `YYYY-MM-DD`. */
export function trendDays(now: Date, days = linkTrendDays): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: days }, (_, index) =>
    new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
  );
}

/** Puts the clicks per day onto the trend days; missing days count zero. */
export function toTrend(
  dailyClicks: ListedStoredLink['dailyClicks'],
  days: readonly string[],
): number[] {
  const byDay = new Map(dailyClicks.map(({ day, clicks }) => [day, clicks]));
  return days.map((day) => byDay.get(day) ?? 0);
}

/** Escapes `%`, `_` and `\` for a `LIKE` pattern (with the default escape character). */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}
