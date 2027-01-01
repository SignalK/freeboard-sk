import { afterEach, describe, expect, it, vi } from 'vitest';

import { RUNTIME_LOAD_TIMEOUT_MS } from './deadline';
import { loadModule } from './s100-worker-lib';

describe('loadModule', () => {
  afterEach(() => vi.useRealTimers());

  it('gives up on a module of the runtime that never loads', async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    const loading = loadModule('http://boat.local/rt/', 's104', (url) => {
      asked.push(url);
      return new Promise(() => undefined);
    });
    const failed = expect(loading).rejects.toThrow('no answer');
    await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_TIMEOUT_MS);
    await failed;
    expect(asked).toEqual(['http://boat.local/rt/s104.js']);
  });
});
