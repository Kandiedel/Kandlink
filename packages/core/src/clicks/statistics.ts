import { NotFoundError } from '../errors.ts';
import { utcDay } from './visitors.ts';

import type { AccountUser } from '../accounts/index.ts';
import type { LinkService } from '../links/index.ts';

/** The time ranges of the statistics page, as they appear in its URL. */
export const statisticsRanges = ['24h', '7d', '30d', 'all'] as const;
export type StatisticsRange = (typeof statisticsRanges)[number];
export const defaultStatisticsRange: StatisticsRange = '30d';

/** Unknown or missing values fall back to the default instead of failing the page. */
export function parseStatisticsRange(value: string | null): StatisticsRange {
  return statisticsRanges.find((range) => range === value) ?? defaultStatisticsRange;
}

/** The properties clicks are broken down by, in the order the page shows them. */
export const statisticsDimensions = [
  'referrer',
  'country',
  'device_type',
  'browser',
  'os',
] as const;
export type StatisticsDimension = (typeof statisticsDimensions)[number];

/**
 * What to read: the raw clicks since an instant, counted per UTC hour (the last 24 hours,
 * always within the retention period), or every click since a UTC day (`null`: all of
 * them), counted per UTC day from raw clicks and daily aggregates together.
 */
export type StatisticsWindow =
  | { readonly unit: 'hour'; readonly since: Date }
  | { readonly unit: 'day'; readonly sinceDay: string | null };

export interface StoredStatistics {
  readonly clicks: number;
  /** Unique visitors of each UTC day, added up: a visitor on two days counts twice. */
  readonly uniqueVisitors: number;
  /**
   * Clicks per period that had any: `YYYY-MM-DDTHH` (UTC hour) or `YYYY-MM-DD` (UTC day).
   */
  readonly periods: readonly { readonly period: string; readonly clicks: number }[];
  /** Clicks per value of each dimension; the empty string stands for "unknown". */
  readonly breakdowns: readonly {
    readonly dimension: StatisticsDimension;
    readonly value: string;
    readonly clicks: number;
  }[];
}

/** Whose clicks to read: one link, or every link of one user. */
export type StatisticsScope = { readonly linkId: string } | { readonly userId: string };

/** A link of the user with its clicks in a window, for the overview. */
export interface TopLink {
  readonly id: string;
  readonly code: string;
  readonly title: string | null;
  readonly clicks: number;
}

/**
 * Reads click statistics. Ownership of a single link is checked before, by the service; a
 * user scope only ever covers that user's own links.
 */
export interface ClickStatisticsRepository {
  read(scope: StatisticsScope, window: StatisticsWindow): Promise<StoredStatistics>;
  /** The user's links with the most clicks in the window (none without clicks), most first. */
  topLinks(userId: string, window: StatisticsWindow, limit: number): Promise<readonly TopLink[]>;
}

export type StatisticsUnit = 'hour' | 'day' | 'week';

export interface StatisticsBucket {
  /** Start of the period as an ISO instant (UTC). */
  readonly start: string;
  readonly clicks: number;
}

export interface BreakdownEntry {
  /** The empty string stands for "unknown". */
  readonly value: string;
  readonly clicks: number;
}

export interface Breakdown {
  /** The values with the most clicks, most first. */
  readonly top: readonly BreakdownEntry[];
  /** Clicks of all other values together. */
  readonly otherClicks: number;
}

export interface LinkStatistics {
  readonly range: StatisticsRange;
  readonly unit: StatisticsUnit;
  readonly clicks: number;
  /** Unique visitors per UTC day, added up (see `StoredStatistics`). */
  readonly uniqueVisitors: number;
  /** Every period of the range in order, empty ones included. */
  readonly buckets: readonly StatisticsBucket[];
  readonly breakdowns: Readonly<Record<StatisticsDimension, Breakdown>>;
}

/** The statistics of all of a user's links together, with the most clicked ones. */
export interface AccountStatistics extends LinkStatistics {
  readonly topLinks: readonly TopLink[];
}

export interface LinkStatisticsService {
  /** Throws `NotFoundError` for unknown IDs and for links of other users alike. */
  get(user: AccountUser, linkId: string, range: StatisticsRange): Promise<LinkStatistics>;
  /** All links of the user together. */
  overview(user: AccountUser, range: StatisticsRange): Promise<AccountStatistics>;
}

export interface LinkStatisticsServiceOptions {
  /** Checks that the link exists and belongs to the user. */
  readonly links: Pick<LinkService, 'get'>;
  readonly statistics: ClickStatisticsRepository;
  readonly now?: () => Date;
}

/** Values shown per breakdown; the rest is added up as "other". */
export const breakdownSize = 8;
/** Links listed in the overview. */
export const topLinksSize = 5;
/** With more days than this, "all time" is shown per week instead of per day. */
export const maxDailyBuckets = 92;

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

export function createLinkStatisticsService({
  links,
  statistics,
  now = () => new Date(),
}: LinkStatisticsServiceOptions): LinkStatisticsService {
  async function summarize(
    range: StatisticsRange,
    scope: StatisticsScope,
    at: Date,
    since: Date,
  ): Promise<{ readonly statistics: LinkStatistics; readonly window: StatisticsWindow }> {
    const window = windowOf(range, at);
    const stored = await statistics.read(scope, window);
    const plan = planBuckets(range, window, at, since, stored.periods);
    return {
      window,
      statistics: {
        range,
        unit: plan.unit,
        clicks: stored.clicks,
        uniqueVisitors: stored.uniqueVisitors,
        buckets: fillBuckets(plan, stored.periods),
        breakdowns: breakdownsOf(stored.breakdowns),
      },
    };
  }

  return {
    async get(user, linkId, range) {
      const link = await links.get(user, linkId);
      if (link.userId !== user.id) {
        throw new NotFoundError('link');
      }
      const { statistics: result } = await summarize(
        range,
        { linkId: link.id },
        now(),
        link.createdAt,
      );
      return result;
    },

    async overview(user, range) {
      const at = now();
      // "All time" starts with the first click; an account without clicks shows a week.
      const { statistics: result, window } = await summarize(range, { userId: user.id }, at, at);
      const top = await statistics.topLinks(user.id, window, topLinksSize);
      return { ...result, topLinks: top };
    },
  };
}

interface BucketPlan {
  readonly unit: StatisticsUnit;
  /** Start of the first bucket and the number of buckets. */
  readonly first: number;
  readonly count: number;
}

function startOfUtcDay(instant: number): number {
  return Math.floor(instant / dayMs) * dayMs;
}

/** Monday of the instant's week (UTC). */
function startOfUtcWeek(instant: number): number {
  const day = startOfUtcDay(instant);
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  return day - weekday * dayMs;
}

/** What a range reads. Days are UTC, like the stored aggregates. */
export function windowOf(range: StatisticsRange, now: Date): StatisticsWindow {
  const at = now.getTime();
  if (range === '24h') {
    return { unit: 'hour', since: new Date(Math.floor(at / hourMs) * hourMs - 23 * hourMs) };
  }
  if (range === 'all') {
    return { unit: 'day', sinceDay: null };
  }
  const days = range === '7d' ? 7 : 30;
  return { unit: 'day', sinceDay: utcDay(new Date(startOfUtcDay(at) - (days - 1) * dayMs)) };
}

/**
 * The buckets of a range: 24 hours, 7 or 30 days, or for "all time" every day since the
 * link was created (or since its first click, if older) and at least the last week; with
 * more than `maxDailyBuckets` days, every week (from Monday) instead.
 */
export function planBuckets(
  range: StatisticsRange,
  window: StatisticsWindow,
  now: Date,
  createdAt: Date,
  periods: StoredStatistics['periods'],
): BucketPlan {
  if (window.unit === 'hour') {
    return { unit: 'hour', first: window.since.getTime(), count: 24 };
  }
  const today = startOfUtcDay(now.getTime());
  if (range !== 'all' && window.sinceDay !== null) {
    const first = periodStart(window.sinceDay);
    return { unit: 'day', first, count: (today - first) / dayMs + 1 };
  }
  const firstDay = Math.min(
    startOfUtcDay(createdAt.getTime()),
    today - 6 * dayMs,
    ...periods.map(({ period }) => startOfUtcDay(periodStart(period))),
  );
  const days = (today - firstDay) / dayMs + 1;
  if (days <= maxDailyBuckets) {
    return { unit: 'day', first: firstDay, count: days };
  }
  const first = startOfUtcWeek(firstDay);
  return { unit: 'week', first, count: (startOfUtcWeek(today) - first) / (7 * dayMs) + 1 };
}

function periodStart(period: string): number {
  // `YYYY-MM-DD` or `YYYY-MM-DDTHH`, both UTC.
  return Date.parse(period.length === 10 ? `${period}T00:00:00Z` : `${period}:00:00Z`);
}

function fillBuckets(
  plan: BucketPlan,
  periods: StoredStatistics['periods'],
): readonly StatisticsBucket[] {
  const step = plan.unit === 'hour' ? hourMs : plan.unit === 'day' ? dayMs : 7 * dayMs;
  const counts = new Array<number>(plan.count).fill(0);
  for (const { period, clicks } of periods) {
    const start = plan.unit === 'week' ? startOfUtcWeek(periodStart(period)) : periodStart(period);
    // Clicks outside the buckets (a clock that moved) go to the nearest one, so the bars
    // always add up to the total.
    const index = Math.min(Math.max(Math.floor((start - plan.first) / step), 0), plan.count - 1);
    counts[index] = (counts[index] ?? 0) + clicks;
  }
  return counts.map((clicks, index) => ({
    start: new Date(plan.first + index * step).toISOString(),
    clicks,
  }));
}

function breakdownsOf(
  rows: StoredStatistics['breakdowns'],
): Readonly<Record<StatisticsDimension, Breakdown>> {
  const breakdownOf = (dimension: StatisticsDimension): Breakdown => {
    const totals = new Map<string, number>();
    for (const row of rows) {
      if (row.dimension === dimension && row.clicks > 0) {
        totals.set(row.value, (totals.get(row.value) ?? 0) + row.clicks);
      }
    }
    const sorted = [...totals]
      .map(([value, clicks]) => ({ value, clicks }))
      // Most clicks first; "unknown" after known values with as many; then by name.
      .sort(
        (a, b) =>
          b.clicks - a.clicks ||
          Number(a.value === '') - Number(b.value === '') ||
          a.value.localeCompare(b.value),
      );
    const top = sorted.slice(0, breakdownSize);
    const otherClicks = sorted.slice(breakdownSize).reduce((sum, entry) => sum + entry.clicks, 0);
    return { top, otherClicks };
  };
  return {
    referrer: breakdownOf('referrer'),
    country: breakdownOf('country'),
    device_type: breakdownOf('device_type'),
    browser: breakdownOf('browser'),
    os: breakdownOf('os'),
  };
}
