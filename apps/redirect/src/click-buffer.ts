import { parseUserAgent, referrerHost, utcDay, visitorHash } from '@kandlink/core';

import type { DailySalts } from './daily-salt.ts';
import type { ClickWriter, CountryLookup, NewClick } from '@kandlink/core';
import type { Logger } from '@kandlink/logger';

/** A counted redirect as the request saw it. Kept in memory only until it is written. */
export interface PendingClick {
  readonly linkId: string;
  readonly clickedAt: Date;
  readonly referer: string | null;
  readonly userAgent: string | null;
  readonly clientAddress: string | null;
}

export interface ClickRecorder {
  /** Never waits and never fails: a redirect must not depend on statistics. */
  record(click: PendingClick): void;
}

export interface ClickBuffer extends ClickRecorder {
  /** Writes everything pending; a failed batch stays pending for the next attempt. */
  flush(): Promise<void>;
  /** Stops the timer and writes what is left (graceful shutdown). */
  close(): Promise<void>;
}

export interface ClickBufferOptions {
  readonly writer: ClickWriter;
  readonly salts: DailySalts;
  readonly logger: Pick<Logger, 'warn' | 'error'>;
  /** Without it, the country of clicks stays empty. */
  readonly country?: CountryLookup;
  readonly flushIntervalMs?: number;
  readonly batchSize?: number;
  /** Clicks beyond this many pending ones are dropped (and counted) while the DB lags. */
  readonly capacity?: number;
}

export const clickFlushIntervalMs = 1000;
export const clickBatchSize = 200;
export const clickBufferCapacity = 10_000;

/** Problems are logged at most this often, with the totals since the last log. */
const logIntervalMs = 60_000;

/**
 * Collects clicks in memory and writes them in batches: every second, or as soon as a full
 * batch is waiting, with one statement each. Redirects therefore never wait for the
 * database. The visitor hash and the country are computed when writing (the hash with the
 * salt of the click's day); the client address is never written.
 */
export function createClickBuffer({
  writer,
  salts,
  logger,
  country,
  flushIntervalMs = clickFlushIntervalMs,
  batchSize = clickBatchSize,
  capacity = clickBufferCapacity,
}: ClickBufferOptions): ClickBuffer {
  let pending: PendingClick[] = [];
  let running: Promise<void> | undefined;
  let closed = false;
  let dropped = 0;
  let lastDropLog = Number.NEGATIVE_INFINITY;
  let lastErrorLog = Number.NEGATIVE_INFINITY;

  const timer = setInterval(() => {
    void flush();
  }, flushIntervalMs);
  timer.unref();

  function drop(count: number): void {
    dropped += count;
    const now = performance.now();
    if (now - lastDropLog >= logIntervalMs) {
      lastDropLog = now;
      logger.warn({ dropped, capacity }, 'Click buffer full; clicks were dropped');
      dropped = 0;
    }
  }

  async function toNewClick(click: PendingClick): Promise<NewClick> {
    const salt = await salts.forDay(utcDay(click.clickedAt));
    return {
      linkId: click.linkId,
      clickedAt: click.clickedAt,
      referrerHost: referrerHost(click.referer),
      country:
        country === undefined || click.clientAddress === null ? null : country(click.clientAddress),
      ...parseUserAgent(click.userAgent),
      visitorHash: visitorHash(salt, click.clientAddress, click.userAgent),
    };
  }

  async function writeAll(): Promise<void> {
    while (pending.length > 0) {
      const batch = pending.slice(0, batchSize);
      pending = pending.slice(batch.length);
      try {
        await writer.insertMany(await Promise.all(batch.map(toNewClick)));
      } catch (error) {
        // Back to the front, so the next attempt keeps the order; over capacity is dropped.
        const kept = [...batch, ...pending];
        pending = kept.slice(0, capacity);
        if (kept.length > capacity) {
          drop(kept.length - capacity);
        }
        const now = performance.now();
        if (now - lastErrorLog >= logIntervalMs) {
          lastErrorLog = now;
          logger.error({ err: error, pending: pending.length }, 'Clicks could not be written');
        }
        return;
      }
    }
  }

  function flush(): Promise<void> {
    running ??= writeAll().finally(() => {
      running = undefined;
    });
    return running;
  }

  return {
    record(click) {
      if (closed) {
        return;
      }
      if (pending.length >= capacity) {
        drop(1);
        return;
      }
      pending.push(click);
      if (pending.length >= batchSize && running === undefined) {
        void flush();
      }
    },

    flush,

    async close() {
      closed = true;
      clearInterval(timer);
      await running;
      await flush();
      if (pending.length > 0) {
        logger.error({ lost: pending.length }, 'Clicks could not be written before shutdown');
      }
    },
  };
}
