import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyNoteCounts } from './lazy-note-counts';

/**
 * The Waypoints list badges each row's Notes button with a note count, but
 * fetches counts only for the rows on screen once they have stayed put for
 * 2 s, so typing a filter or scrolling spends no requests.
 */
function counter() {
  const asked: string[] = [];
  const answers = new Map<string, (n: number) => void>();
  const counts = new LazyNoteCounts((id) => {
    asked.push(id);
    return new Promise<number>((resolve) => answers.set(id, resolve));
  });
  const answer = async (id: string, n: number) => {
    answers.get(id)!(n);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { counts, asked, answer };
}

describe('LazyNoteCounts', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('counts the rows on screen after 2 s, not before', async () => {
    const { counts, asked, answer } = counter();
    counts.show(['a', 'b']);
    vi.advanceTimersByTime(1999);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(asked).toEqual(['a', 'b']);

    await answer('a', 3);
    await answer('b', 0);
    expect(counts.counts().get('a')).toBe(3);
    expect(counts.counts().get('b')).toBe(0);
  });

  it('fetches nothing while the rows keep changing', () => {
    const { counts, asked } = counter();
    for (const rows of [['a'], ['a', 'b'], ['c'], ['c', 'd']]) {
      counts.show(rows);
      vi.advanceTimersByTime(1500);
    }
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(asked).toEqual(['c', 'd']);
  });

  it('does not restart the wait for the same rows', () => {
    const { counts, asked } = counter();
    counts.show(['a']);
    vi.advanceTimersByTime(1500);
    counts.show(['a']);
    vi.advanceTimersByTime(500);
    expect(asked).toEqual(['a']);
  });

  it('fetches a row only once, even while its count is on the way', async () => {
    const { counts, asked, answer } = counter();
    counts.show(['a']);
    vi.advanceTimersByTime(2000);
    counts.show(['a', 'b']);
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual(['a', 'b']);

    await answer('a', 1);
    counts.show(['b', 'a']);
    vi.advanceTimersByTime(2000);
    expect(asked).toEqual(['a', 'b']);
  });

  it('counts again after clear(), dropping answers from before it', async () => {
    const { counts, asked, answer } = counter();
    counts.show(['a']);
    vi.advanceTimersByTime(2000);
    await answer('a', 1);

    counts.show(['a', 'b']);
    vi.advanceTimersByTime(2000);
    counts.clear();
    expect(counts.counts().size).toBe(0);
    await answer('b', 5);
    expect(counts.counts().has('b')).toBe(false);

    vi.advanceTimersByTime(2000);
    expect(asked).toEqual(['a', 'b', 'a', 'b']);
    await answer('a', 2);
    await answer('b', 6);
    expect([...counts.counts()]).toEqual([
      ['a', 2],
      ['b', 6]
    ]);
  });

  it('fetches nothing once destroyed', () => {
    const { counts, asked } = counter();
    counts.show(['a']);
    counts.destroy();
    vi.advanceTimersByTime(5000);
    expect(asked).toEqual([]);
  });
});
