import { describe, it, expect, vi } from 'vitest';
import { RpcError } from 'signalk-plotterext-bus/host';
import { createResourceDisplayMethods } from './resource-display-methods';

const MARINA = [{ path: 'type', op: 'eq', value: 'custom:marina' }];

function setup() {
  const deps = {
    setVisible: vi.fn(async () => undefined),
    setAllVisible: vi.fn(async () => undefined),
    addShowRule: vi.fn(),
    showExactly: vi.fn(),
    setNotesLayer: vi.fn()
  };
  const methods = createResourceDisplayMethods(deps);
  // The bus dispatches handlers as (params, ctx); ctx is unused here.
  const show = (params?: unknown) =>
    Promise.resolve(methods['resources.show'](params, {} as never));
  const hide = (params?: unknown) =>
    Promise.resolve(methods['resources.hide'](params, {} as never));
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: RpcError) => e
    );
  const untouched = () => {
    for (const dep of Object.values(deps)) {
      expect(dep).not.toHaveBeenCalled();
    }
  };
  return { deps, show, hide, failure, untouched };
}

describe('resources.show / resources.hide', () => {
  it.each(['routes', 'waypoints', 'regions', 'charts'])(
    'passes %s through to the per-item display',
    async (type) => {
      const { deps, show, hide } = setup();
      expect(await show({ type, ids: ['a', 'b'] })).toEqual({});
      expect(deps.setVisible).toHaveBeenLastCalledWith(type, ['a', 'b'], true);
      expect(await hide({ type, ids: ['a'] })).toEqual({});
      expect(deps.setVisible).toHaveBeenLastCalledWith(type, ['a'], false);
    }
  );

  it('shows notes by turning the notes layer on', async () => {
    const { deps, show } = setup();
    expect(await show({ type: 'notes', ids: ['n1'] })).toEqual({});
    expect(deps.setNotesLayer).toHaveBeenCalledExactlyOnceWith(true);
    expect(deps.setVisible).not.toHaveBeenCalled();
  });

  it('refuses to hide notes by id, which have no per-note display', async () => {
    const { hide, failure, untouched } = setup();
    const err = await failure(hide({ type: 'notes', ids: ['n1'] }));
    expect(err?.reason).toBe('resources.typeNotSupported');
    expect(err?.data).toMatchObject({ type: 'notes' });
    untouched();
  });

  it('refuses a type Freeboard does not display', async () => {
    const { show, hide, failure, untouched } = setup();
    for (const p of [
      show({ type: 'tracks', ids: ['t1'] }),
      show({ type: 'tracks', all: true }),
      hide({ type: 'tracks', all: true })
    ]) {
      expect((await failure(p))?.reason).toBe('resources.typeNotSupported');
    }
    untouched();
  });

  it('rejects malformed params with resources.badRequest', async () => {
    const { show, hide, failure, untouched } = setup();
    const shows = [
      undefined,
      {},
      { type: 'waypoints' },
      { type: 'waypoints', ids: [] },
      { type: 'waypoints', ids: [7] },
      { type: 'waypoints', ids: [''] },
      { type: '', ids: ['a'] },
      // displayMatch
      { type: 'waypoints', exclusive: true },
      { type: 'waypoints', match: [] },
      { type: 'waypoints', match: [{}] },
      { type: 'waypoints', match: [{ path: 'type', op: 'like' }] },
      { type: 'waypoints', all: false },
      { type: 'waypoints', all: true, ids: ['a'] },
      { type: 'waypoints', all: true, match: MARINA },
      { type: 'waypoints', all: true, exclusive: true },
      { type: 'waypoints', all: true, exclusive: false }
    ];
    for (const params of shows) {
      expect(
        (await failure(show(params)))?.reason,
        JSON.stringify(params)
      ).toBe('resources.badRequest');
    }
    for (const params of [
      { type: 'waypoints', match: MARINA },
      { type: 'waypoints', ids: ['a'], exclusive: true },
      { type: 'waypoints', ids: ['a'], exclusive: false }
    ]) {
      expect(
        (await failure(hide(params)))?.reason,
        JSON.stringify(params)
      ).toBe('resources.badRequest');
    }
    untouched();
  });

  it('checks params before the type', async () => {
    const { hide, failure } = setup();
    const err = await failure(hide({ type: 'charts', match: MARINA }));
    expect(err?.reason).toBe('resources.badRequest');
  });
});

describe('resources.displayMatch', () => {
  it('adds a waypoint show rule for match, with any ids', async () => {
    const { deps, show } = setup();
    expect(await show({ type: 'waypoints', match: MARINA })).toEqual({});
    expect(deps.addShowRule).toHaveBeenLastCalledWith('waypoints', {
      ids: undefined,
      match: MARINA
    });
    await show({ type: 'waypoints', ids: ['a'], match: MARINA });
    expect(deps.addShowRule).toHaveBeenLastCalledWith('waypoints', {
      ids: ['a'],
      match: MARINA
    });
    expect(deps.showExactly).not.toHaveBeenCalled();
  });

  it('shows exactly the selection for exclusive, ids AND match', async () => {
    const { deps, show } = setup();
    await show({
      type: 'waypoints',
      ids: ['a'],
      match: MARINA,
      exclusive: true
    });
    expect(deps.showExactly).toHaveBeenCalledExactlyOnceWith('waypoints', {
      ids: ['a'],
      match: MARINA
    });
    await show({ type: 'waypoints', ids: ['b'], exclusive: true });
    expect(deps.showExactly).toHaveBeenLastCalledWith('waypoints', {
      ids: ['b'],
      match: undefined
    });
    expect(deps.addShowRule).not.toHaveBeenCalled();
    expect(deps.setVisible).not.toHaveBeenCalled();
  });

  it('treats exclusive: false as a plain show', async () => {
    const { deps, show } = setup();
    await show({ type: 'waypoints', ids: ['a'], exclusive: false });
    expect(deps.setVisible).toHaveBeenCalledExactlyOnceWith(
      'waypoints',
      ['a'],
      true
    );
  });

  it.each(['routes', 'waypoints', 'regions', 'charts'])(
    'resets %s with all',
    async (type) => {
      const { deps, show, hide } = setup();
      expect(await show({ type, all: true })).toEqual({});
      expect(deps.setAllVisible).toHaveBeenLastCalledWith(type, true);
      expect(await hide({ type, all: true })).toEqual({});
      expect(deps.setAllVisible).toHaveBeenLastCalledWith(type, false);
    }
  );

  it.each(['routes', 'regions', 'charts'])(
    'refuses match and exclusive on %s',
    async (type) => {
      const { show, failure, untouched } = setup();
      for (const params of [
        { type, match: MARINA },
        { type, ids: ['a'], exclusive: true }
      ]) {
        const err = await failure(show(params));
        expect(err?.reason).toBe('resources.typeNotSupported');
        expect(err?.data).toMatchObject({ type });
      }
      untouched();
    }
  );

  it('turns the notes layer on or off, as a coarser host', async () => {
    const { deps, show, hide, failure } = setup();
    await show({ type: 'notes', match: MARINA });
    await show({ type: 'notes', all: true });
    await hide({ type: 'notes', all: true });
    expect(deps.setNotesLayer.mock.calls).toEqual([[true], [true], [false]]);
    const err = await failure(
      show({ type: 'notes', ids: ['n1'], exclusive: true })
    );
    expect(err?.reason).toBe('resources.typeNotSupported');
  });
});
