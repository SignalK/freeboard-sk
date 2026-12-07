import { signal } from '@angular/core';

/**
 * Note counts for the rows a list shows, fetched only once the rows have
 * stayed the same for `delay` ms. Typing a filter or scrolling keeps
 * restarting the wait, so no count is fetched for a row that only flashed
 * by. There is no query that counts the notes of several resources at
 * once, so each row costs a request: a count is kept until `clear()`.
 */
export class LazyNoteCounts {
  private readonly _counts = signal<ReadonlyMap<string, number>>(new Map());
  readonly counts = this._counts.asReadonly();

  private shown: string[] = [];
  private pending = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  /** Bumped by clear(), so a count fetched before it is dropped. */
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

  /** Forget every count, e.g. once a note was added or deleted, and count
   * the rows on screen again after the wait. */
  clear() {
    this.generation++;
    this.pending = new Set();
    this._counts.set(new Map());
    this.restart();
  }

  destroy() {
    clearTimeout(this.timer);
  }

  private restart() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fetchShown(), this.delay);
  }

  private fetchShown() {
    const generation = this.generation;
    for (const id of this.shown) {
      if (this._counts().has(id) || this.pending.has(id)) {
        continue;
      }
      this.pending.add(id);
      this.fetchCount(id)
        .then((n) => {
          if (generation === this.generation) {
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
