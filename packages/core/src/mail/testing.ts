/**
 * In-memory mail storage and a recording mailer for tests. Never import this from
 * application code.
 */
import { randomUUID } from 'node:crypto';

import type {
  Mailer,
  MailOutboxRepository,
  MailQueue,
  MailRequest,
  OutgoingMail,
  QueuedMail,
} from './ports.ts';

/** Collects queued requests without delivering them. */
export class RecordingMailQueue implements MailQueue {
  readonly requests: MailRequest[] = [];

  enqueue(request: MailRequest) {
    this.requests.push(request);
    return Promise.resolve();
  }
}

interface OutboxRow extends QueuedMail {
  readonly nextAttemptAt: Date;
}

/** The outbox in memory, with the same claim semantics as the PostgreSQL version. */
export class InMemoryMailOutbox implements MailOutboxRepository {
  readonly rows = new Map<string, OutboxRow>();

  add(request: MailRequest, now: Date) {
    const id = randomUUID();
    this.rows.set(id, { ...request, id, attempts: 0, admitted: false, nextAttemptAt: now });
    return Promise.resolve();
  }

  claimDue({ now, leaseUntil, limit }: { now: Date; leaseUntil: Date; limit: number }) {
    const due = [...this.rows.values()]
      .filter((row) => row.nextAttemptAt <= now)
      .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())
      .slice(0, limit);
    return Promise.resolve(
      due.map(({ nextAttemptAt: _due, ...row }) => {
        const claimed = { ...row, attempts: row.attempts + 1 };
        this.rows.set(row.id, { ...claimed, nextAttemptAt: leaseUntil });
        return claimed;
      }),
    );
  }

  remove(id: string) {
    this.rows.delete(id);
    return Promise.resolve();
  }

  reschedule(id: string, nextAttemptAt: Date) {
    const row = this.rows.get(id);
    if (row !== undefined) {
      this.rows.set(id, { ...row, nextAttemptAt });
    }
    return Promise.resolve();
  }

  admit(id: string) {
    const row = this.rows.get(id);
    if (row !== undefined) {
      this.rows.set(id, { ...row, admitted: true });
    }
    return Promise.resolve();
  }
}

/** Accepts every mail and keeps it; `fail` makes the next sends throw instead. */
export class RecordingMailer implements Mailer {
  readonly sent: OutgoingMail[] = [];
  readonly failures: Error[] = [];

  fail(error: Error): void {
    this.failures.push(error);
  }

  send(mail: OutgoingMail) {
    const failure = this.failures.shift();
    if (failure !== undefined) {
      return Promise.reject(failure);
    }
    this.sent.push(mail);
    return Promise.resolve();
  }
}
