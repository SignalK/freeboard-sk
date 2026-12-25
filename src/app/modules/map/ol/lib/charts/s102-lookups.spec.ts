import { afterEach, describe, expect, it, vi } from 'vitest';

import { RUNTIME_LOAD_TIMEOUT_MS } from './deadline';
import type { S102WorkerLib } from './s100-worker-lib';
import { S102Lookups } from './s102-lookups';
import type { S102Rules } from './s102.worker';

const rules: S102Rules = {
  key: 'catalogue',
  rules: {},
  hostLua: '',
  fcLua: '',
  wasmUri: 'glue.wasm'
};

const never = () => new Promise<never>(() => undefined);
const LOOKUPS = [{ value: 1 }];

/** A runtime whose engines start and portray as `behaviour` says. */
function runtime(behaviour: {
  init?: () => Promise<void>;
  portray?: () => Promise<unknown>;
}) {
  const made: unknown[] = [];
  const lib = {
    Portrayer: class {
      constructor() {
        made.push(this);
      }
      init = behaviour.init ?? (() => Promise.resolve());
      portray =
        behaviour.portray ??
        (() =>
          Promise.resolve({ errors: [], instructions: new Map([['1', 'x']]) }));
    },
    coverageDatasetToLua: () => '',
    parseInstructions: () => [{ kind: 'coverage', lookups: LOOKUPS }]
  } as unknown as S102WorkerLib;
  return { lib, made };
}

describe('S102Lookups', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['its Lua engine never starts', { init: never }],
    ['its portrayal never ends', { portray: never }]
  ])('lets other charts portray when %s', async (_, behaviour) => {
    const lookups = new S102Lookups();
    const stalled = runtime(behaviour);
    const healthy = runtime({});
    vi.useFakeTimers();
    const first = lookups.portray(stalled.lib, 'stalled/', rules, []);
    const failed = expect(first).rejects.toThrow('no answer');
    const other = lookups.portray(healthy.lib, 'healthy/', rules, []);
    await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_TIMEOUT_MS);
    await failed;
    await expect(other).resolves.toEqual(LOOKUPS);
  });

  it('lets another runtime portray while one still loads', async () => {
    const lookups = new S102Lookups();
    const healthy = runtime({});
    const loading = lookups.portrayWith(never(), 'stalled/', rules, []);
    await expect(
      lookups.portrayWith(Promise.resolve(healthy.lib), 'healthy/', rules, [])
    ).resolves.toEqual(LOOKUPS);
    let settled = false;
    void loading.finally(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
  });

  it.each([
    ['its Lua engine never started', { init: never }],
    ['its portrayal never ended', { portray: never }]
  ])('makes the engine again when %s', async (_, behaviour) => {
    const lookups = new S102Lookups();
    const stalled = runtime(behaviour);
    vi.useFakeTimers();
    const first = lookups.portray(stalled.lib, 'stalled/', rules, []);
    const failed = expect(first).rejects.toThrow('no answer');
    await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_TIMEOUT_MS);
    await failed;

    void lookups.portray(stalled.lib, 'stalled/', rules, []);
    await vi.advanceTimersByTimeAsync(0);
    expect(stalled.made).toHaveLength(2);
  });
});
