import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextKind } from 'signalk-plotterext-bus/host';
import { createReloadMethods } from './reload-methods';

function setup(kind: ContextKind = 'widget') {
  const reload = vi.fn();
  const methods = createReloadMethods({ kind, reload });
  // The bus dispatches handlers as (params, ctx); ctx is unused here.
  const call = async (params?: unknown) =>
    methods['ui.reload'](params, {} as never);
  return { reload, call };
}

describe('ui.reload', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('answers before it reloads the page', async () => {
    const { reload, call } = setup();
    expect(await call()).toEqual({});
    expect(reload).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('accepts hard: true as a reload', async () => {
    const { reload, call } = setup('panel');
    expect(await call({ hard: true })).toEqual({});
    vi.runAllTimers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('lets an embedding host reload the plotter', async () => {
    const { reload, call } = setup('embedding-host');
    await call({});
    vi.runAllTimers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-boolean hard with ui.badRequest', async () => {
    const { reload, call } = setup();
    await expect(call({ hard: 'yes' })).rejects.toMatchObject({
      reason: 'ui.badRequest'
    });
    vi.runAllTimers();
    expect(reload).not.toHaveBeenCalled();
  });

  it('refuses a background runtime with ui.notAllowed', async () => {
    const { reload, call } = setup('background');
    await expect(call()).rejects.toMatchObject({ reason: 'ui.notAllowed' });
    vi.runAllTimers();
    expect(reload).not.toHaveBeenCalled();
  });
});
