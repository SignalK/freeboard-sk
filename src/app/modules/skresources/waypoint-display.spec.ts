import { describe, expect, it } from 'vitest';
import {
  chosen,
  mergeIntoCache,
  nextShown,
  reasonsFor,
  ruleIdentity,
  selectionKey,
  selects,
  showModeOf,
  liftSelectionBaseline,
  withRule,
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

describe('showModeOf', () => {
  it('maps the two baselines the Waypoints list offers', () => {
    expect(showModeOf('all')).toBe('all');
    expect(showModeOf('none')).toBe('none');
  });

  it('reads a missing or unknown baseline as none, as reasonsFor does', () => {
    expect(showModeOf(undefined)).toBe('none');
    expect(showModeOf('nearby' as unknown as 'all')).toBe('none');
  });
});

describe('withRule', () => {
  const isFuel = [{ path: 'type', op: 'eq' as const, value: 'custom:fuel' }];

  it('adds a rule with a new match', () => {
    expect(withRule([{ match: isMarina }], { match: isFuel })).toEqual([
      { match: isMarina },
      { match: isFuel }
    ]);
  });

  it('merges the ids of rules with the same match', () => {
    expect(
      withRule([{ ids: ['a'], match: isMarina }], {
        ids: ['b', 'a'],
        match: isMarina
      })
    ).toEqual([{ ids: ['a', 'b'], match: isMarina }]);
  });

  it('lets a rule without ids cover every listed subset', () => {
    expect(
      withRule([{ ids: ['a'], match: isMarina }], { match: isMarina })
    ).toEqual([{ match: isMarina }]);
    expect(
      withRule([{ match: isMarina }], { ids: ['a'], match: isMarina })
    ).toEqual([{ match: isMarina }]);
  });

  it('leaves the rules it was given unchanged', () => {
    const rules = [{ ids: ['a'], match: isMarina }];
    withRule(rules, { ids: ['b'], match: isMarina });
    expect(rules).toEqual([{ ids: ['a'], match: isMarina }]);
  });
});

describe('liftSelectionBaseline', () => {
  it('turns a selection baseline into none plus a rule', () => {
    expect(
      liftSelectionBaseline({ baseline: { match: isMarina }, rules: [] })
    ).toEqual({ baseline: 'none', rules: [{ match: isMarina }] });
  });

  it('displays the same waypoints afterwards', () => {
    const saved = { baseline: { ids: ['m1'], match: isMarina }, rules: [] };
    const lifted = liftSelectionBaseline(saved);
    for (const [id, resource] of [
      ['m1', marina],
      ['m2', marina],
      ['a1', anchorage]
    ] as const) {
      expect(chosen(lifted, new Set(), id, resource)).toBe(
        selects(saved.baseline, id, resource)
      );
    }
  });

  it('leaves the other baselines alone', () => {
    expect(liftSelectionBaseline({ baseline: 'all', rules: [] })).toEqual({
      baseline: 'all',
      rules: []
    });
  });
});
