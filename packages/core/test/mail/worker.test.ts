import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startMailWorker } from '../../src/index.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function fakeOutbox(results: (number | Error)[], batchSize = 2) {
  const deliverDue = vi.fn(() => {
    const result = results.shift() ?? 0;
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
  return { deliverDue, batchSize };
}

describe('mail worker', () => {
  it('delivers at start and then once per interval', async () => {
    const outbox = fakeOutbox([]);
    const worker = startMailWorker(outbox, { intervalMs: 1_000, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(2);
    await worker.stop();
  });

  it('continues right away after a full batch', async () => {
    const outbox = fakeOutbox([2, 2, 1]);
    const worker = startMailWorker(outbox, { intervalMs: 1_000, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(10);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(989);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(3);
    await worker.stop();
  });

  it('delivers soon after a nudge, also when a round is running', async () => {
    const outbox = fakeOutbox([]);
    const worker = startMailWorker(outbox, { intervalMs: 60_000, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);
    worker.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(2);

    const round = Promise.withResolvers<number>();
    outbox.deliverDue.mockImplementationOnce(() => round.promise);
    worker.nudge();
    await vi.advanceTimersByTimeAsync(0);
    worker.nudge();
    expect(outbox.deliverDue).toHaveBeenCalledTimes(3);
    round.resolve(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(4);
    await worker.stop();
  });

  it('reports failed rounds and keeps running', async () => {
    const failure = new Error('database unreachable');
    const outbox = fakeOutbox([failure]);
    const onError = vi.fn();
    const worker = startMailWorker(outbox, { intervalMs: 1_000, onError });
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(failure);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(2);
    await worker.stop();
  });

  it('stops after the current round and ignores later nudges', async () => {
    const outbox = fakeOutbox([]);
    const worker = startMailWorker(outbox, { intervalMs: 1_000, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);
    await worker.stop();
    worker.nudge();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(outbox.deliverDue).toHaveBeenCalledTimes(1);
  });
});
