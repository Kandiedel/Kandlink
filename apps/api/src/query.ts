/**
 * Unlike the dashboard, which falls back to defaults for odd links, the API refuses invalid
 * parameters, so a program learns about its mistake instead of getting other data.
 * Unknown parameters are ignored; a parameter given twice is invalid.
 */
import {
  linkSearchMaxLength,
  linkSliceMaxLimit,
  linkSorts,
  linkStateFilters,
  statisticsRanges,
} from '@kandlink/core';

import type { LinkSliceQuery, StatisticsRange } from '@kandlink/core';

/** One invalid query parameter, as in the example of RFC 9457. */
export interface InvalidParam {
  readonly name: string;
  readonly reason: string;
}

export type QueryResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly invalid: readonly InvalidParam[] };

/** Links per answer when `limit` is missing. */
export const defaultLinkLimit = 25;
/** Far beyond any real account; keeps the number an ordinary integer. */
export const maxLinkOffset = 1_000_000;

/** Query parameters with all their values, as `c.req.queries()` answers them. */
type Params = Readonly<Record<string, readonly string[] | undefined>>;

function single(params: Params, name: string, invalid: InvalidParam[]): string | undefined {
  const values = params[name];
  if (values === undefined || values.length === 0) {
    return undefined;
  }
  if (values.length > 1) {
    invalid.push({ name, reason: 'must be given once' });
    return undefined;
  }
  return values[0];
}

function integer(
  params: Params,
  name: string,
  { min, max, fallback }: { min: number; max: number; fallback: number },
  invalid: InvalidParam[],
): number {
  const value = single(params, name, invalid);
  if (value === undefined) {
    return fallback;
  }
  const number = /^\d{1,7}$/.test(value) ? Number(value) : Number.NaN;
  if (!(number >= min && number <= max)) {
    invalid.push({
      name,
      reason: `must be a whole number from ${String(min)} to ${String(max)}`,
    });
    return fallback;
  }
  return number;
}

function oneOf<const T extends string>(
  params: Params,
  name: string,
  allowed: readonly T[],
  fallback: T,
  invalid: InvalidParam[],
): T {
  const value = single(params, name, invalid);
  if (value === undefined) {
    return fallback;
  }
  const match = allowed.find((entry) => entry === value);
  if (match === undefined) {
    invalid.push({ name, reason: `must be one of ${allowed.join(', ')}` });
    return fallback;
  }
  return match;
}

/** `limit`, `offset`, `q`, `status` and `sort` of `GET /v1/links`. */
export function parseLinkListParams(params: Params): QueryResult<LinkSliceQuery> {
  const invalid: InvalidParam[] = [];
  const limit = integer(
    params,
    'limit',
    { min: 1, max: linkSliceMaxLimit, fallback: defaultLinkLimit },
    invalid,
  );
  const offset = integer(params, 'offset', { min: 0, max: maxLinkOffset, fallback: 0 }, invalid);
  const state = oneOf(params, 'status', linkStateFilters, 'all', invalid);
  const sort = oneOf(params, 'sort', linkSorts, 'newest', invalid);
  const q = single(params, 'q', invalid)?.trim() ?? '';
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts
  if ([...q].length > linkSearchMaxLength) {
    invalid.push({
      name: 'q',
      reason: `must be at most ${String(linkSearchMaxLength)} characters`,
    });
  }
  if (invalid.length > 0) {
    return { ok: false, invalid };
  }
  return { ok: true, value: { search: q === '' ? null : q, state, sort, limit, offset } };
}

/** `range` of `GET /v1/links/{id}/stats`, 30 days when missing. */
export function parseStatisticsParams(params: Params): QueryResult<StatisticsRange> {
  const invalid: InvalidParam[] = [];
  const range = oneOf(params, 'range', statisticsRanges, '30d', invalid);
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, value: range };
}
