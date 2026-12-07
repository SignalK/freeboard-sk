/**
 * Runs one task at a time, in the order given: a catalogue's Lua state
 * holds one portrayal's output, so two may not interleave.
 */
export class TaskQueue {
  private last: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.last.then(task);
    this.last = result.catch(() => undefined);
    return result;
  }
}

/** Keeps what was made for the latest key; a failed attempt is forgotten, so the next asks again. */
export class LatestByKey<T> {
  private entry?: { key: string; ready: Promise<T> };

  get(key: string, make: () => Promise<T>): Promise<T> {
    if (this.entry?.key !== key) {
      const entry = { key, ready: make() };
      this.entry = entry;
      entry.ready.catch(() => {
        if (this.entry === entry) {
          this.entry = undefined;
        }
      });
    }
    return this.entry.ready;
  }
}
