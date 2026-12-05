import { TestBed } from '@angular/core/testing';
import { effect, signal } from '@angular/core';
import { describe, it, expect, beforeEach } from 'vitest';

import { ResourceListBase, ResourceListEntry } from './resource-list-baseclass';
import type { SKResourceService } from '../resources.service';

/**
 * `doFilter()` writes the `filteredList` signal and then recomputes the select
 * all/some/none flags from it via `alignSelections()`. A tracked read there
 * would make any effect ending in `doFilter()` a dependent of its own write:
 * one such effect is harmless, but two re-trigger each other until the heap is
 * exhausted (#617).
 *
 * These tests stand up a minimal subclass with two effects that both call
 * `doFilter()` *without* an `untracked()` wrapper — the mistake the base class
 * has to survive — and assert that filtering settles and the selection flags
 * stay correct.
 *
 * `doFilter()` trips after a small number of calls so a regression fails as an
 * assertion rather than taking the vitest worker down with an out-of-memory
 * crash.
 */
const RUNAWAY = 25;

type Entry = ResourceListEntry;

const entry = (id: string, checked: boolean): Entry => [
  id,
  { name: id },
  checked
];

class TestList extends ResourceListBase {
  filterRuns = 0;
  readonly triggerA = signal(0);
  readonly triggerB = signal(0);

  constructor() {
    super('routes', {} as SKResourceService);
    // Deliberately untracked-free: the base class must make these safe.
    effect(() => {
      this.triggerA();
      this.doFilter();
    });
    effect(() => {
      this.triggerB();
      this.doFilter();
    });
  }

  seed(entries: Entry[]) {
    this.fullList.push(...entries);
  }

  checkAll() {
    this.fullList.forEach((e) => (e[2] = true));
  }

  get list(): Entry[] {
    return this.filteredList();
  }

  get flags() {
    return { all: this.allSel, some: this.someSel };
  }

  protected override doFilter() {
    if (++this.filterRuns > RUNAWAY) {
      throw new Error('doFilter() ran away — alignSelections() feedback loop');
    }
    super.doFilter();
  }
}

describe('ResourceListBase — alignSelections() takes no reactive dependency (#623)', () => {
  let comp: TestList;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    comp = TestBed.runInInjectionContext(() => new TestList());
    comp.seed([entry('a', true), entry('b', false)]);
  });

  it('settles after both effects have run once', () => {
    TestBed.tick();

    expect(comp.filterRuns).toBe(2);
  });

  it('re-filters once when a single effect is triggered', () => {
    TestBed.tick();
    comp.filterRuns = 0;

    comp.triggerA.set(1);
    TestBed.tick();

    expect(comp.filterRuns).toBe(1);
  });

  it('re-filters once per effect when both are triggered', () => {
    TestBed.tick();
    comp.filterRuns = 0;

    comp.triggerA.set(1);
    comp.triggerB.set(1);
    TestBed.tick();

    expect(comp.filterRuns).toBe(2);
  });

  it('still derives the select all/some/none flags from the filtered list', () => {
    TestBed.tick();

    // One of two entries selected → "some".
    expect(comp.list.map((e) => e[0])).toEqual(['a', 'b']);
    expect(comp.flags).toEqual({ all: false, some: true });
  });

  it('reports all-selected once every entry is checked', () => {
    TestBed.tick();
    expect(comp.flags).toEqual({ all: false, some: true });

    comp.checkAll();
    comp.triggerA.set(1);
    TestBed.tick();

    expect(comp.flags).toEqual({ all: true, some: false });
  });
});

describe('ResourceListBase — sorting', () => {
  it('sorts an entry without a name first instead of throwing', () => {
    TestBed.configureTestingModule({});
    const comp = TestBed.runInInjectionContext(() => new TestList());
    comp.seed([entry('b', false), ['x', {}, false]]);

    TestBed.tick();

    expect(comp.list.map((e) => e[0])).toEqual(['x', 'b']);
  });
});

/**
 * Select all acts on the rows the list shows. With the list narrowed by its
 * filter, only those rows change, as ticking each would; every other row's
 * "Show on map" is left alone (#1446). With nothing filtered out, it still
 * shows or hides the whole collection.
 */
describe('ResourceListBase — select all (#1446)', () => {
  // the selection list as the resource service keeps it: null is "show all"
  let selection: string[] | null;
  let comp: SelectList;

  class SelectList extends ResourceListBase {
    shownAll: boolean[] = [];
    shownListed: Array<[boolean, string[]]> = [];

    constructor() {
      super('routes', {
        selectionIsFiltered: () => Array.isArray(selection),
        selectionClear: () => (selection = []),
        selectionUnfilter: () => (selection = null),
        selectionAdd: (_c: string, ids: string[]) =>
          (selection = [...(selection ?? []), ...ids])
      } as unknown as SKResourceService);
    }

    seed(entries: Entry[]) {
      this.fullList.push(...entries);
      this.doFilter();
    }

    filter(text: string) {
      this.filterKeyUp(text);
    }

    selectAll(checked: boolean) {
      this.toggleAll(checked);
    }

    checked(): string[] {
      return this.fullList.filter((e) => e[2]).map((e) => e[0]);
    }

    get flags() {
      return { all: this.allSel, some: this.someSel };
    }

    protected override showAll(checked: boolean) {
      this.shownAll.push(checked);
    }

    protected override showListed(checked: boolean, entries: Entry[]) {
      this.shownListed.push([checked, entries.map((e) => e[0])]);
    }
  }

  const routes = (checked: boolean) => [
    entry('bahamas north', checked),
    entry('bahamas south', false),
    entry('florida keys', checked)
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({});
    comp = TestBed.runInInjectionContext(() => new SelectList());
  });

  it('shows only the listed rows while the list is filtered', () => {
    selection = ['florida keys'];
    comp.seed(routes(false));
    comp['fullList'][2][2] = true;
    comp.filter('bahamas');

    comp.selectAll(true);

    expect(comp.checked()).toEqual([
      'bahamas north',
      'bahamas south',
      'florida keys'
    ]);
    // only the rows that changed are shown; the rest of the collection
    // is not touched
    expect(comp.shownListed).toEqual([
      [true, ['bahamas north', 'bahamas south']]
    ]);
    expect(comp.shownAll).toEqual([]);
    expect(comp.flags).toEqual({ all: true, some: false });
  });

  it('hides only the listed rows while the list is filtered', () => {
    selection = null;
    comp.seed(routes(true));
    comp['fullList'][1][2] = true;
    comp.filter('bahamas');

    comp.selectAll(false);

    expect(comp.checked()).toEqual(['florida keys']);
    expect(comp.shownListed).toEqual([
      [false, ['bahamas north', 'bahamas south']]
    ]);
    expect(comp.shownAll).toEqual([]);
    // "show all" became the explicit list of what is still shown
    expect(selection).toEqual(['florida keys']);
  });

  it('goes back to "show all" once the listed rows complete the set', () => {
    selection = ['florida keys'];
    comp.seed(routes(false));
    comp['fullList'][2][2] = true;
    comp.filter('bahamas');

    comp.selectAll(true);

    expect(selection).toBeNull();
  });

  it('shows or hides the whole collection with nothing filtered out', () => {
    selection = ['florida keys'];
    comp.seed(routes(false));

    comp.selectAll(true);
    expect(comp.checked()).toHaveLength(3);
    expect(selection).toBeNull();

    comp.selectAll(false);
    expect(comp.checked()).toEqual([]);
    expect(selection).toEqual([]);

    expect(comp.shownAll).toEqual([true, false]);
    expect(comp.shownListed).toEqual([]);
  });
});
