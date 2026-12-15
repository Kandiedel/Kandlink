import { linkState } from '@kandlink/core';

import type { LinkJson, ListedLinkJson, StatisticsJson } from './schemas.ts';
import type { Breakdown, Link, LinkStatistics, ListedLink } from '@kandlink/core';

/**
 * The JSON shapes of the API (see `schemas.ts`). Times are ISO 8601 instants in UTC; names
 * are camelCase. Owner IDs, the alias flag and other internals are left out.
 */

/** `shortUrl` turns a code into its short link (`shortLinkUrl` of the site config). */
export type ShortUrl = (code: string) => string;

export function linkResource(link: Link, shortUrl: ShortUrl, now: Date): LinkJson {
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
export function listedLinkResource(
  link: ListedLink,
  shortUrl: ShortUrl,
  now: Date,
): ListedLinkJson {
  return { ...linkResource(link, shortUrl, now), clicks: link.clicks };
}

function breakdownResource({ top, otherClicks }: Breakdown) {
  return {
    // An empty value stands for "unknown" inside the app; the API says `null`.
    top: top.map(({ value, clicks }) => ({ value: value === '' ? null : value, clicks })),
    otherClicks,
  };
}

export function statisticsResource(statistics: LinkStatistics): StatisticsJson {
  return {
    range: statistics.range,
    unit: statistics.unit,
    clicks: statistics.clicks,
    uniqueVisitors: statistics.uniqueVisitors,
    buckets: statistics.buckets.map(({ start, clicks }) => ({ start, clicks })),
    breakdowns: {
      referrer: breakdownResource(statistics.breakdowns.referrer),
      country: breakdownResource(statistics.breakdowns.country),
      deviceType: breakdownResource(statistics.breakdowns.device_type),
      browser: breakdownResource(statistics.breakdowns.browser),
      os: breakdownResource(statistics.breakdowns.os),
    },
  };
}
