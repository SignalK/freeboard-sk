import { signal, untracked } from '@angular/core';
import { SKResourceService, SKSelection } from '../resources.service';

/**
 * A list entry: `[id, resource, selected?]`. Subclasses narrow the resource;
 * the base only needs its name to filter and sort on.
 */
export type ResourceListEntry = [string, { name?: string | null }, boolean?];

/**
 * Base class for Resource Lists. `T` is the list's own entry type, so its
 * template can read the resource's fields.
 */
export class ResourceListBase<T extends ResourceListEntry = ResourceListEntry> {
  protected collection!: SKSelection;
  protected filterText = '';
  protected someSel = false;
  protected allSel = false;
  protected fullList: Array<T> = [];
  protected filteredList = signal<T[]>([]);

  constructor(
    collection: SKSelection,
    protected skres: SKResourceService
  ) {
    this.collection = collection;
  }

  /**
   * Handle filter key event
   * @param value Text used to filter the fullList
   */
  protected filterKeyUp(value: string) {
    this.filterText = value ?? '';
    this.doFilter();
  }

  /** Whether an entry is listed, beyond the name filter. A list's search. */
  protected includeItem(_item: T): boolean {
    return true;
  }

  /**
   * filter & sort resource entries
   */
  protected doFilter() {
    const sortList = () => {
      fl.sort((a, b) => (a[1].name ?? '').localeCompare(b[1].name ?? ''));
    };
    const text = this.filterText.toLowerCase();
    const fl: Array<T> = this.fullList.filter(
      (item) =>
        this.includeItem(item) &&
        (text.length === 0 || !!item[1].name?.toLowerCase().includes(text))
    );
    sortList();
    this.filteredList.update(() => fl.slice(0));
    this.alignSelections();
  }

  /**
   * Align select all / some / none checkbox with entry selections
   *
   * The list is read non-reactively. Callers invoke this immediately after
   * writing filteredList, so the value is already in hand — and a tracked read
   * would make any effect on the call stack a dependent of that write. Two such
   * effects then re-trigger each other until the heap is exhausted, so
   * untracked() is load bearing here (#617).
   */
  protected alignSelections() {
    let c = false;
    let u = false;
    untracked(() => this.filteredList()).forEach((i) => {
      c = i[2] ? true : c;
      u = !i[2] ? true : u;
    });
    this.allSel = c && !u ? true : false;
    this.someSel = c && u ? true : false;
  }

  /**
   * @description Toggle selections on / off. While the filter narrows the
   * list, only the listed rows change, as ticking each one would. Otherwise
   * every entry does, and "all" stays the unfiltered state that also shows
   * resources created later.
   * @param checked Determines if all checkboxes are checked or unchecked
   */
  protected toggleAll(checked: boolean) {
    const listed = untracked(this.filteredList);
    if (listed.length < this.fullList.length) {
      // the listed rows are the fullList entries themselves
      const changed = listed.filter((item) => !!item[2] !== checked);
      changed.forEach((item) => (item[2] = checked));
      this.alignSelections();
      this.syncSelections();
      if (changed.length) {
        this.showListed(checked, changed);
      }
      return;
    }
    this.markAll(checked);
    if (checked) {
      this.skres.selectionUnfilter(this.collection);
    } else {
      this.skres.selectionClear(this.collection);
    }
    this.showAll(checked);
  }

  /**
   * Show or hide every resource of the collection: select all with nothing
   * filtered out.
   * @override
   */
  protected showAll(_checked: boolean) {
    // overridable
  }

  /**
   * Show or hide `entries`, the listed rows select all just changed.
   * @override
   */
  protected showListed(_checked: boolean, _entries: T[]) {
    // overridable
  }

  /** Check or uncheck every entry, leaving the selections alone. */
  protected markAll(checked: boolean) {
    // fullList update
    this.fullList.forEach((item) => (item[2] = checked));
    // filteredList update
    this.filteredList.update((fl) => {
      fl.forEach((item) => (item[2] = checked));
      return fl;
    });
    this.someSel = false;
    this.allSel = checked ? true : false;
  }

  /**
   * @description Toggle item selection
   * @param checked Item is checked
   */
  protected toggleItem(checked: boolean, id: string): number {
    const idx = this.markItem(checked, id);
    this.syncSelections();
    return idx;
  }

  /**
   * Bring the selection list in line with the entries' checks: an explicit
   * list once some entry is unchecked, unfiltered again once all are checked.
   */
  private syncSelections() {
    const fullSel = this.fullList.every((item) => item[2]);
    if (!this.skres.selectionIsFiltered(this.collection) && !fullSel) {
      // update selections array to contain selected items
      const sel = this.fullList
        .filter((item) => item[2])
        .map((item) => item[0]);
      this.skres.selectionClear(this.collection);
      this.skres.selectionAdd(this.collection, sel);
    } else if (this.skres.selectionIsFiltered(this.collection) && fullSel) {
      this.skres.selectionUnfilter(this.collection);
    }
  }

  /**
   * Check or uncheck one entry, leaving the selections alone.
   * @returns the entry's index in the filtered list, or -1
   */
  protected markItem(checked: boolean, id: string): number {
    let idx: number;
    // fullList update
    idx = this.fullList.findIndex((item) => item[0] === id);
    if (idx !== -1) {
      this.fullList[idx][2] = checked;
    }
    // filteredList update
    this.filteredList.update((fl) => {
      idx = fl.findIndex((item) => item[0] === id);
      if (idx !== -1) {
        fl[idx][2] = checked;
      }
      return fl;
    });
    this.alignSelections();
    return idx;
  }
}
