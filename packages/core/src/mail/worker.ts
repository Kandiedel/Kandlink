import type { MailOutbox } from './outbox.ts';

export interface MailWorkerOptions {
  /** How often the outbox is checked when nothing nudges the worker. */
  readonly intervalMs?: number;
  /** A round failed as a whole, e.g. because the database is unreachable. */
  readonly onError: (error: unknown) => void;
}

export interface MailWorker {
  /** Delivers soon, e.g. right after a request queued a mail in this process. */
  nudge(): void;
  /** Stops the worker after the current round. */
  stop(): Promise<void>;
}

const defaultIntervalMs = 5_000;

/**
 * Delivers queued mails in the background of an app process, one round at a time. A full
 * round is followed by the next one right away; otherwise the worker waits for the interval
 * or a nudge. Several processes may run a worker: the outbox hands each mail to only one.
 */
export function startMailWorker(
  outbox: Pick<MailOutbox, 'deliverDue' | 'batchSize'>,
  { intervalMs = defaultIntervalMs, onError }: MailWorkerOptions,
): MailWorker {
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  let nudged = false;

  function schedule(delayMs: number): void {
    clearTimeout(timer);
    if (stopped) {
      return;
    }
    timer = setTimeout(run, delayMs);
    // The worker alone never keeps the process alive.
    timer.unref();
  }

  function run(): void {
    if (running !== undefined) {
      nudged = true;
      return;
    }
    running = (async () => {
      let claimed = 0;
      try {
        claimed = await outbox.deliverDue();
      } catch (error) {
        onError(error);
      }
      const again = claimed === outbox.batchSize || nudged;
      nudged = false;
      running = undefined;
      schedule(again ? 0 : intervalMs);
    })();
  }

  schedule(0);

  return {
    nudge() {
      if (running === undefined) {
        schedule(0);
      } else {
        nudged = true;
      }
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
