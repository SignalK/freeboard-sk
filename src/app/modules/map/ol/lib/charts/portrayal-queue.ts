/**
 * Runs one task at a time, in the order given: a catalogue's Lua state
 * holds one portrayal's output, so two may not interleave.
 */
export class TaskQueue {
  private last: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.last.then(task);
    // Waits for the task without holding on to what it gave.
    this.last = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  /**
   * Runs `task` in its turn unless `wanted` then says it is no longer
   * needed; it then gives undefined.
   */
  runIfWanted<T>(
    wanted: () => boolean,
    task: () => Promise<T>
  ): Promise<T | undefined> {
    return this.run(async () => (wanted() ? task() : undefined));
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

  /** Makes the next `get` for `key` make it again. */
  forget(key: string) {
    if (this.entry?.key === key) {
      this.entry = undefined;
    }
  }
}
