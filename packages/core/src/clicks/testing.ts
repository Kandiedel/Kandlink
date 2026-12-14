/**
 * In-memory click statistics for tests of code that uses the statistics service. Never
 * import this from application code.
 */
import { statisticsDimensions } from './statistics.ts';
import { utcDay } from './visitors.ts';

import type {
  ClickStatisticsRepository,
  StatisticsDimension,
  StatisticsWindow,
  StoredStatistics,
} from './statistics.ts';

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

/** Raw clicks in memory, read like PostgreSQL reads raw clicks (no daily aggregates). */
export class InMemoryClickStatistics implements ClickStatisticsRepository {
  readonly clicks: RecordedClick[] = [];

  add(...clicks: RecordedClick[]): void {
    this.clicks.push(...clicks);
  }

  read(linkId: string, window: StatisticsWindow): Promise<StoredStatistics> {
    const selected = this.clicks.filter(
      (click) =>
        click.linkId === linkId &&
        (window.unit === 'hour'
          ? click.clickedAt >= window.since
          : window.sinceDay === null || utcDay(click.clickedAt) >= window.sinceDay),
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
