import { linkState, statisticsDimensions } from '@kandlink/core';

import type {
  Breakdown,
  Link,
  LinkStatistics,
  ListedLink,
  StatisticsDimension,
} from '@kandlink/core';

/**
 * The JSON shapes of the API. Times are ISO 8601 instants in UTC; names are camelCase.
 * Owner IDs, the alias flag and other internals are left out.
 */

/** `shortUrl` turns a code into its short link (`shortLinkUrl` of the site config). */
export type ShortUrl = (code: string) => string;

export function linkResource(link: Link, shortUrl: ShortUrl, now: Date) {
  return {
    id: link.id,
    code: link.code,
    shortUrl: shortUrl(link.code),
    targetUrl: link.targetUrl,
    title: link.title,
    status: link.status,
    state: linkState(link, now),
    expiresAt: link.expiresAt?.toISOString() ?? null,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

/** A link in a list: with all its clicks. */
export function listedLinkResource(link: ListedLink, shortUrl: ShortUrl, now: Date) {
  return { ...linkResource(link, shortUrl, now), clicks: link.clicks };
}

const dimensionNames: Record<StatisticsDimension, string> = {
  referrer: 'referrer',
  country: 'country',
  device_type: 'deviceType',
  browser: 'browser',
  os: 'os',
};

function breakdownResource({ top, otherClicks }: Breakdown) {
  return {
    // An empty value stands for "unknown" inside the app; the API says `null`.
    top: top.map(({ value, clicks }) => ({ value: value === '' ? null : value, clicks })),
    otherClicks,
  };
}

export function statisticsResource(statistics: LinkStatistics) {
  return {
    range: statistics.range,
    unit: statistics.unit,
    clicks: statistics.clicks,
    uniqueVisitors: statistics.uniqueVisitors,
    buckets: statistics.buckets.map(({ start, clicks }) => ({ start, clicks })),
    breakdowns: Object.fromEntries(
      statisticsDimensions.map((dimension) => [
        dimensionNames[dimension],
        breakdownResource(statistics.breakdowns[dimension]),
      ]),
    ),
  };
}
