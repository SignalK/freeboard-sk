import { describe, expect, it } from 'vitest';

import { LatestByKey, TaskQueue } from './portrayal-queue';

describe('portrayal queue', () => {
  it('runs a task only once the one before has finished', async () => {
    const queue = new TaskQueue();
    const log: string[] = [];
    const task = (name: string) => async () => {
      log.push(`${name} start`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`${name} end`);
      return name;
    };
    const results = await Promise.all([
      queue.run(task('a')),
      queue.run(task('b'))
    ]);
    expect(results).toEqual(['a', 'b']);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);
  });

  it('goes on after a failed task', async () => {
    const queue = new TaskQueue();
    await expect(
      queue.run(() => Promise.reject(new Error('no')))
    ).rejects.toThrow('no');
    await expect(queue.run(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it('skips a task no longer wanted when its turn comes', async () => {
    const queue = new TaskQueue();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = queue.run(() => gate);
    let wanted = true;
    let ran = false;
    const second = queue.runIfWanted(
      () => wanted,
      async () => {
        ran = true;
        return 1;
      }
    );
    wanted = false;
    release();
    await first;
    await expect(second).resolves.toBeUndefined();
    expect(ran).toBe(false);
    await expect(
      queue.runIfWanted(
        () => true,
        async () => 2
      )
    ).resolves.toBe(2);
  });

  it('makes a key once, and again after it failed', async () => {
    const kept = new LatestByKey<number>();
    let made = 0;
    const fail = () => {
      made++;
      return Promise.reject(new Error('init failed'));
    };
    const succeed = () => {
      made++;
      return Promise.resolve(made);
    };
    await expect(kept.get('a', fail)).rejects.toThrow('init failed');
    await expect(kept.get('a', succeed)).resolves.toBe(2);
    await expect(kept.get('a', succeed)).resolves.toBe(2);
    expect(made).toBe(2);
    await expect(kept.get('b', succeed)).resolves.toBe(3);
  });
});
