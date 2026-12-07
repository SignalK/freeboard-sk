import { signal } from '@angular/core';

/** What a screen reader says for a Notes badge. */
export function noteCountLabel(n: number): string {
  return n === 1 ? '1 note' : `${n} notes`;
}

/**
 * Note counts for the rows a list shows, fetched only once the rows have
 * stayed the same for `delay` ms. Typing a filter or scrolling keeps
 * restarting the wait, so no count is fetched for a row that only flashed
 * by. There is no query that counts the notes of several resources at
 * once, so each row costs a request: a count is kept until `invalidate()`.
 * A failed fetch leaves the row uncounted, to be tried again when the rows
 * on screen or the notes next change.
 */
export class LazyNoteCounts {
  private readonly _counts = signal<ReadonlyMap<string, number>>(new Map());
  readonly counts = this._counts.asReadonly();

  private shown: string[] = [];
  private pending = new Set<string>();
  /** Counted before the last invalidate(): shown until counted again. */
  private stale = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  /** Bumped by invalidate(), so a count fetched before it is dropped. */
  private generation = 0;

  constructor(
    private fetchCount: (id: string) => Promise<number>,
    private delay = 2000
  ) {}

  /** The ids of the rows on screen now. */
  show(ids: string[]) {
    if (
      ids.length === this.shown.length &&
      ids.every((id, i) => id === this.shown[i])
    ) {
      return;
    }
    this.shown = ids;
    this.restart();
  }

  /** The notes changed: count the rows on screen again after the wait,
   * and every other row once it is shown. Until then the old counts stay.
   * Unlike show(), it never puts off a count already waiting, so notes
   * changing again and again can't keep the counts from coming. */
  invalidate() {
    this.generation++;
    this.pending = new Set();
    this.stale = new Set(this._counts().keys());
    if (this.timer === undefined) {
      this.restart();
    }
  }

  destroy() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private restart() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fetchShown(), this.delay);
  }

  private fetchShown() {
    this.timer = undefined;
    const generation = this.generation;
    for (const id of this.shown) {
      if (
        (this._counts().has(id) && !this.stale.has(id)) ||
        this.pending.has(id)
      ) {
        continue;
      }
      this.pending.add(id);
      this.fetchCount(id)
        .then((n) => {
          if (generation === this.generation) {
            this.stale.delete(id);
            this._counts.update((m) => new Map(m).set(id, n));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (generation === this.generation) {
            this.pending.delete(id);
          }
        });
    }
  }
}
