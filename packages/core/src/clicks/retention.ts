import { z } from 'zod';

import { utcDay } from './visitors.ts';

/** Days of raw clicks kept by default before they are reduced to daily aggregates. */
export const defaultClickRetentionDays = 90;

/**
 * At least two days, so that the last 24 hours always come from raw clicks (they can span
 * two UTC days); at most a year, the longest period the statistics show in full detail.
 */
export const clickRetentionDaysSchema = z.coerce
  .number({ error: 'must be a number of days' })
  .int('must be a whole number of days')
  .min(2, 'must be 2 or more')
  .max(365, 'must be 365 or less')
  .default(defaultClickRetentionDays);

const DAY_MS = 86_400_000;

/**
 * The first UTC day whose raw clicks are kept: today and the `retentionDays` full days before
 * it stay raw, every earlier day is aggregated. Whole days only, so a day is never split
 * between raw clicks and aggregates.
 */
export function retentionCutoffDay(now: Date, retentionDays: number): string {
  const today = Date.parse(`${utcDay(now)}T00:00:00Z`);
  return utcDay(new Date(today - retentionDays * DAY_MS));
}

/** What one run of the aggregation did. */
export interface ClickAggregationResult {
  /** UTC days whose raw clicks were aggregated and removed. */
  readonly days: number;
  /** Raw clicks that went into the aggregates. */
  readonly clicks: number;
  /** `true` when another run held the lock, so this one stopped early. */
  readonly busy: boolean;
}

export interface ClickAggregator {
  /**
   * Turns the raw clicks of every UTC day before `cutoffDay` (`YYYY-MM-DD`) into daily
   * aggregates and removes them, one day at a time. Safe to run again and in parallel.
   */
  aggregateBefore(cutoffDay: string): Promise<ClickAggregationResult>;
}
