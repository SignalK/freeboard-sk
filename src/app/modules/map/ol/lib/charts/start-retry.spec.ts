import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StartRetry, START_RETRY_MAX_MS, START_RETRY_MS } from './start-retry';

describe('StartRetry', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits twice as long after each failure, up to the most', () => {
    const retry = new StartRetry();
    const again = vi.fn();
    let waited = 0;
    for (const delay of [
      START_RETRY_MS,
      2 * START_RETRY_MS,
      4 * START_RETRY_MS,
      8 * START_RETRY_MS,
      START_RETRY_MAX_MS,
      START_RETRY_MAX_MS
    ]) {
      retry.failed(again);
      vi.advanceTimersByTime(delay - 1);
      expect(again).toHaveBeenCalledTimes(waited);
      vi.advanceTimersByTime(1);
      expect(again).toHaveBeenCalledTimes(++waited);
    }
  });

  it('starts again with the shortest wait once a start succeeded or the list moved', () => {
    const retry = new StartRetry();
    const again = vi.fn();
    retry.failed(again);
    retry.failed(again);
    retry.started();
    retry.failed(again);
    vi.advanceTimersByTime(START_RETRY_MS);
    expect(again).toHaveBeenCalledTimes(1);
    retry.failed(again);
    retry.reset();
    vi.advanceTimersByTime(START_RETRY_MAX_MS);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('counts failures while a retry is due as one round', () => {
    const retry = new StartRetry();
    const again = vi.fn();
    retry.failedInRound(again);
    vi.advanceTimersByTime(10_000);
    retry.failedInRound(again);
    vi.advanceTimersByTime(START_RETRY_MS - 10_000);
    expect(again).toHaveBeenCalledTimes(1);
    retry.failedInRound(again);
    vi.advanceTimersByTime(2 * START_RETRY_MS);
    expect(again).toHaveBeenCalledTimes(2);
  });
});
