/**
 * In-memory click statistics for tests of code that uses the statistics service. Never
 * import this from application code.
 */
import { statisticsDimensions } from './statistics.ts';
import { utcDay } from './visitors.ts';

import type {
  ClickStatisticsRepository,
  StatisticsDimension,
  StatisticsScope,
  StatisticsWindow,
  StoredStatistics,
  TopLink,
} from './statistics.ts';
import type { Link } from '../links/ports.ts';

/** A raw click as the statistics see it; `visitor` stands in for the visitor hash. */
export interface RecordedClick {
  readonly linkId: string;
  readonly clickedAt: Date;
  readonly visitor: string;
  readonly referrer?: string;
  readonly country?: string;
  readonly deviceType?: string;
  readonly browser?: string;
  readonly os?: string;
}

/** The links whose owners the user scope needs, e.g. `InMemoryLinks`. */
export interface LinkRows {
  readonly rows: readonly Pick<Link, 'id' | 'userId' | 'code' | 'title'>[];
}

/** Raw clicks in memory, read like PostgreSQL reads raw clicks (no daily aggregates). */
export class InMemoryClickStatistics implements ClickStatisticsRepository {
  readonly clicks: RecordedClick[] = [];

  private readonly links: LinkRows;

  constructor(links: LinkRows = { rows: [] }) {
    this.links = links;
  }

  add(...clicks: RecordedClick[]): void {
    this.clicks.push(...clicks);
  }

  private inWindow(click: RecordedClick, window: StatisticsWindow): boolean {
    return window.unit === 'hour'
      ? click.clickedAt >= window.since
      : window.sinceDay === null || utcDay(click.clickedAt) >= window.sinceDay;
  }

  private ownedBy(userId: string): Set<string> {
    return new Set(this.links.rows.filter((row) => row.userId === userId).map((row) => row.id));
  }

  topLinks(userId: string, window: StatisticsWindow, limit: number): Promise<readonly TopLink[]> {
    const owned = this.ownedBy(userId);
    const counts = new Map<string, number>();
    for (const click of this.clicks) {
      if (owned.has(click.linkId) && this.inWindow(click, window)) {
        counts.set(click.linkId, (counts.get(click.linkId) ?? 0) + 1);
      }
    }
    const top = this.links.rows
      .filter((row) => counts.has(row.id))
      .map((row) => ({
        id: row.id,
        code: row.code,
        title: row.title,
        clicks: counts.get(row.id) ?? 0,
      }))
      .sort((a, b) => b.clicks - a.clicks || a.code.localeCompare(b.code))
      .slice(0, limit);
    return Promise.resolve(top);
  }

  read(scope: StatisticsScope, window: StatisticsWindow): Promise<StoredStatistics> {
    const linkIds = 'linkId' in scope ? new Set([scope.linkId]) : this.ownedBy(scope.userId);
    const selected = this.clicks.filter(
      (click) => linkIds.has(click.linkId) && this.inWindow(click, window),
    );
    const periods = new Map<string, number>();
    const visitors = new Set<string>();
    const breakdowns = new Map<
      string,
      { dimension: StatisticsDimension; value: string; clicks: number }
    >();
    for (const click of selected) {
      const iso = click.clickedAt.toISOString();
      const period = window.unit === 'hour' ? iso.slice(0, 13) : iso.slice(0, 10);
      periods.set(period, (periods.get(period) ?? 0) + 1);
      visitors.add(`${iso.slice(0, 10)}|${click.visitor}`);
      for (const dimension of statisticsDimensions) {
        const value = valueOf(click, dimension);
        const key = `${dimension}|${value}`;
        const entry = breakdowns.get(key) ?? { dimension, value, clicks: 0 };
        entry.clicks += 1;
        breakdowns.set(key, entry);
      }
    }
    return Promise.resolve({
      clicks: selected.length,
      uniqueVisitors: visitors.size,
      periods: [...periods].map(([period, clicks]) => ({ period, clicks })),
      breakdowns: [...breakdowns.values()],
    });
  }
}

function valueOf(click: RecordedClick, dimension: StatisticsDimension): string {
  switch (dimension) {
    case 'referrer':
      return click.referrer ?? '';
    case 'country':
      return click.country ?? '';
    case 'device_type':
      return click.deviceType ?? 'other';
    case 'browser':
      return click.browser ?? '';
    case 'os':
      return click.os ?? '';
  }
}
