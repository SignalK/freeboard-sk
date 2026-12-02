import { describe, expect, it } from 'vitest';
import {
  chosen,
  mergeIntoCache,
  selectionKey,
  selects,
  type DisplayChoices,
  type DisplayEntry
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

describe('mergeIntoCache', () => {
  const byMarina = (_id: string, r: unknown) => r === marina;
  const entry = (id: string, r: unknown, shown?: boolean): DisplayEntry => [
    id,
    r,
    shown
  ];

  it('decides the flag of a waypoint new to the cache', () => {
    const merged = mergeIntoCache(
      [],
      [entry('m1', marina, false), entry('a1', anchorage, true)],
      byMarina
    );
    expect(merged).toEqual([
      entry('m1', marina, true),
      entry('a1', anchorage, false)
    ]);
  });

  it('keeps the flag of a cached waypoint, so an untick survives a refetch', () => {
    const merged = mergeIntoCache(
      [entry('m1', marina, false)],
      [entry('m1', marina)],
      byMarina
    );
    expect(merged[0][2]).toBe(false);
  });

  it('decides again when an edit changes whether the choices select it', () => {
    const merged = mergeIntoCache(
      [entry('a1', anchorage, false), entry('m1', marina, true)],
      [entry('a1', marina), entry('m1', anchorage)],
      byMarina
    );
    expect(merged.map((e) => e[2])).toEqual([true, false]);
  });

  it('replaces the cache with a whole-store load', () => {
    const merged = mergeIntoCache(
      [entry('gone', marina, true)],
      [entry('m1', marina)],
      byMarina
    );
    expect(merged.map((e) => e[0])).toEqual(['m1']);
  });

  it('keeps unloaded entries for a partial (area) load', () => {
    const merged = mergeIntoCache(
      [entry('far', anchorage, true), entry('m1', marina, false)],
      [entry('m1', marina), entry('m2', marina)],
      byMarina,
      true
    );
    expect(merged).toEqual([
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
