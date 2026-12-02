import { describe, expect, it } from 'vitest';
import {
  chosen,
  mergeIntoCache,
  nextShown,
  reasonsFor,
  ruleIdentity,
  selectionKey,
  selects,
  type DisplayChoices,
  type DisplayEntry,
  type Reasons
} from './waypoint-display';

const marina = { type: 'custom:marina', feature: { properties: {} } };
const anchorage = { type: 'custom:anchorage', feature: { properties: {} } };
const isMarina = [{ path: 'type', op: 'eq' as const, value: 'custom:marina' }];
const none: DisplayChoices = { baseline: 'none', rules: [] };

describe('selects', () => {
  it('ANDs ids and match', () => {
    const sel = { ids: ['m1'], match: isMarina };
    expect(selects(sel, 'm1', marina)).toBe(true);
    expect(selects(sel, 'm2', marina)).toBe(false);
    expect(selects(sel, 'm1', anchorage)).toBe(false);
  });

  it('applies the shared condition grammar (symbol-reference tolerance)', () => {
    const sel = {
      match: [{ path: 'type', op: 'eq' as const, value: 'marina' }]
    };
    expect(selects(sel, 'm1', marina)).toBe(true);
  });
});

describe('chosen', () => {
  const explicit = new Set(['e1']);

  it('shows an explicit show, a rule match, or what the baseline selects', () => {
    const choices: DisplayChoices = {
      baseline: 'none',
      rules: [{ match: isMarina }]
    };
    expect(chosen(choices, explicit, 'e1', anchorage)).toBe(true);
    expect(chosen(choices, explicit, 'm1', marina)).toBe(true);
    expect(chosen(choices, explicit, 'a1', anchorage)).toBe(false);
  });

  it('follows the baseline', () => {
    expect(
      chosen({ baseline: 'all', rules: [] }, explicit, 'a1', anchorage)
    ).toBe(true);
    expect(chosen(none, explicit, 'a1', anchorage)).toBe(false);
    const exactly: DisplayChoices = {
      baseline: { match: isMarina },
      rules: []
    };
    expect(chosen(exactly, explicit, 'm1', marina)).toBe(true);
    expect(chosen(exactly, explicit, 'a1', anchorage)).toBe(false);
  });

  it('displays nothing for a baseline a later release added', () => {
    const later = {
      baseline: 'nearby',
      rules: []
    } as unknown as DisplayChoices;
    expect(chosen(later, new Set(), 'a1', anchorage)).toBe(false);
  });
});

describe('nextShown', () => {
  const r = (over: Partial<Reasons> = {}): Reasons => ({
    explicit: false,
    baseline: false,
    rules: [],
    ...over
  });

  it('shows a waypoint a choice newly selects, over an earlier untick', () => {
    expect(
      nextShown(
        false,
        r({ baseline: true }),
        r({ baseline: true, rules: ['m'] })
      )
    ).toBe(true);
    expect(nextShown(false, r(), r({ explicit: true }))).toBe(true);
  });

  it('hides a waypoint nothing selects any more', () => {
    expect(nextShown(true, r({ rules: ['m'] }), r())).toBe(false);
  });

  it('otherwise keeps the flag, so an untick lasts', () => {
    expect(nextShown(false, r({ baseline: true }), r({ baseline: true }))).toBe(
      false
    );
    expect(
      nextShown(
        false,
        r({ rules: ['m'], baseline: true }),
        r({ baseline: true })
      )
    ).toBe(false);
    expect(nextShown(true, r({ baseline: true }), r({ baseline: true }))).toBe(
      true
    );
  });
});

describe('mergeIntoCache', () => {
  const choices: DisplayChoices = {
    baseline: 'none',
    rules: [{ match: isMarina }]
  };
  const reasonsOf = (id: string, res: unknown) =>
    reasonsFor(choices, new Set(), id, res);
  const entry = (id: string, r: unknown, shown?: boolean): DisplayEntry => [
    id,
    r,
    shown
  ];
  const merge = (
    cache: DisplayEntry[],
    batch: DisplayEntry[],
    prior: Record<string, Reasons> = {},
    keepUnloaded = false
  ) => mergeIntoCache(cache, batch, reasonsOf, (id) => prior[id], keepUnloaded);

  it('decides the flag of a waypoint new to the cache', () => {
    const { entries, reasons } = merge(
      [],
      [entry('m1', marina, false), entry('a1', anchorage, true)]
    );
    expect(entries).toEqual([
      entry('m1', marina, true),
      entry('a1', anchorage, false)
    ]);
    expect(reasons.get('m1')?.rules).toHaveLength(1);
  });

  it('keeps the flag of a cached waypoint, so an untick survives a refetch', () => {
    const { entries } = merge(
      [entry('m1', marina, false)],
      [entry('m1', marina)],
      { m1: reasonsOf('m1', marina) }
    );
    expect(entries[0][2]).toBe(false);
  });

  it('decides again from the prior reasons when an edit changes what selects it', () => {
    // The cached resource may already hold the edit: the prior reasons decide.
    const { entries } = merge(
      [entry('a1', marina, false), entry('m1', anchorage, true)],
      [entry('a1', marina), entry('m1', anchorage)],
      { a1: reasonsOf('a1', anchorage), m1: reasonsOf('m1', marina) }
    );
    expect(entries.map((e) => e[2])).toEqual([true, false]);
  });

  it('treats a waypoint hidden before it was loaded as cached and hidden', () => {
    const { entries } = merge([], [entry('m1', marina)], {
      m1: {
        explicit: false,
        baseline: true,
        rules: [ruleIdentity({ match: isMarina })]
      }
    });
    expect(entries[0][2]).toBe(false);
  });

  it('replaces the cache with a whole-store load', () => {
    const { entries } = merge(
      [entry('gone', marina, true)],
      [entry('m1', marina)]
    );
    expect(entries.map((e) => e[0])).toEqual(['m1']);
  });

  it('keeps unloaded entries for a partial (area) load', () => {
    const { entries } = merge(
      [entry('far', anchorage, true), entry('m1', marina, false)],
      [entry('m1', marina), entry('m2', marina)],
      { m1: reasonsOf('m1', marina) },
      true
    );
    expect(entries).toEqual([
      entry('far', anchorage, true),
      entry('m1', marina, false),
      entry('m2', marina, true)
    ]);
  });
});

describe('selectionKey', () => {
  it('ignores the order of object keys, and drops absent fields', () => {
    expect(
      selectionKey({
        ids: undefined,
        match: [{ path: 'type', op: 'eq', value: 'custom:marina' }]
      })
    ).toBe(
      selectionKey({
        match: [{ value: 'custom:marina', op: 'eq', path: 'type' }]
      } as never)
    );
  });

  it('tells different selections apart', () => {
    expect(selectionKey({ ids: ['a'] })).not.toBe(selectionKey({ ids: ['b'] }));
  });
});
