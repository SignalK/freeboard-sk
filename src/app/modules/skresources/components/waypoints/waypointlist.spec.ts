import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WaypointListComponent } from './waypointlist';
import { AppFacade } from '../../../../app.facade';
import { SKResourceService } from '../../resources.service';
import { SKResourceGroupService } from '../groups/groups.service';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import type { FBWaypoint } from '../../../../types/resources/freeboard';
import type { WaypointRefresh } from '../../waypoint-area';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  mergeTemplates
} from '../../templates/resource-templates';
import { FALLBACK_BASE_UNITS } from '../../templates/template-units';
import { WaypointSearchService } from '../../templates/waypoint-search.service';
import { PlotterExtensionService } from '../../../plotterext/plotterext.service';
import { SKStreamFacade } from 'src/app/modules/skstream/skstream.facade';
import type { DisplayChoices, DisplayBaseline } from '../../waypoint-display';
import {
  WaypointSearchDialog,
  WaypointSearchDialogResult
} from './waypoint-search-dialog';

const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: { diesel: { type: 'boolean', title: 'Diesel' } }
  }
};

/**
 * The Waypoints list reads the waypoint cache (#1439). With a provider loaded
 * by area the cache holds only what has been loaded, so explicit shows of
 * waypoints missing from it are dropped only when the cache holds every
 * stored waypoint.
 */
describe('WaypointListComponent', () => {
  const entry = (id: string): FBWaypoint =>
    [id, { name: id }, true] as unknown as FBWaypoint;
  let complete: ReturnType<typeof signal<boolean>>;
  let refresh: WaypointRefresh;
  let skres: {
    waypoints: ReturnType<typeof signal<FBWaypoint[]>>;
    waypointsComplete: ReturnType<typeof signal<boolean>>;
    refreshWaypoints: ReturnType<typeof vi.fn>;
    selectionClean: ReturnType<typeof vi.fn>;
    setWaypointsShown: ReturnType<typeof vi.fn>;
    resetWaypointDisplay: ReturnType<typeof vi.fn>;
    waypointsLoadedByArea: ReturnType<typeof signal<boolean>>;
    notes: ReturnType<typeof signal<unknown[]>>;
    notesChanged: ReturnType<typeof signal<number>>;
    countRelatedNotes: ReturnType<typeof vi.fn>;
  };
  let alerts: string[];
  let self: { position: [number, number] | null; positionReceived: boolean };
  let stale: ReturnType<typeof signal<boolean>>;
  let templates: ReturnType<typeof signal<ResourceTemplate[]>>;
  let waypointDisplay: DisplayChoices;

  beforeEach(() => {
    complete = signal(false);
    refresh = { ok: true, complete: true };
    alerts = [];
    self = { position: [-80.45, 25.0], positionReceived: true };
    stale = signal(false);
    templates = signal(mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina]));
    waypointDisplay = { baseline: 'all', rules: [] };
    skres = {
      waypoints: signal([entry('w1')]),
      waypointsComplete: complete,
      refreshWaypoints: vi.fn(async () => refresh),
      selectionClean: vi.fn(),
      setWaypointsShown: vi.fn(),
      resetWaypointDisplay: vi.fn(),
      waypointsLoadedByArea: signal(false),
      notes: signal([]),
      notesChanged: signal(0),
      countRelatedNotes: vi.fn(async (_c: string, id: string) =>
        id === 'w2' ? 2 : 0
      )
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SKResourceService, useValue: skres },
        {
          provide: AppFacade,
          useValue: {
            sIsFetching: signal(false),
            activePaneFollows: signal(false),
            featureFlags: signal({}),
            showAlert: (_title: string, message: string) =>
              alerts.push(message),
            debug: () => {},
            data: { vessels: { self } },
            config: {
              units: { distance: 'naut-mile' },
              selections: {
                get waypointDisplay() {
                  return waypointDisplay;
                }
              }
            }
          }
        },
        { provide: SKStreamFacade, useValue: { selfPositionStale: stale } },
        { provide: MatDialog, useValue: {} },
        {
          provide: PlotterExtensionService,
          useValue: { setHostResourceFilter: () => {} }
        },
        { provide: SKResourceGroupService, useValue: {} },
        {
          provide: ResourceTemplatesService,
          useValue: {
            refresh: () => {},
            waypointTemplates: templates,
            waypointSummary: (w: { type?: string }) => `summary of ${w.type}`,
            baseUnits: signal(FALLBACK_BASE_UNITS)
          }
        }
      ]
    });
  });

  const create = () =>
    TestBed.runInInjectionContext(
      () =>
        new WaypointListComponent(
          skres as unknown as SKResourceService
        ) as unknown as {
          ngOnInit(): void;
          reload(): Promise<void>;
          doFilter(): void;
          filterKeyUp(value: string): void;
          checkListed(checked: boolean): void;
          isNarrowed(): boolean;
          showMode(): DisplayBaseline;
          setShowMode(mode: DisplayBaseline): void;
          filteredList(): FBWaypoint[];
          summaryOf(w: unknown): string;
        }
    );

  it('shows the template summary in the row', () => {
    const w = { type: 'custom:marina' };
    expect(create().summaryOf(w)).toBe('summary of custom:marina');
  });

  it('cleans explicit shows on opening only after a complete refresh', () => {
    create().ngOnInit();
    expect(skres.selectionClean).not.toHaveBeenCalled();

    complete.set(true);
    create().ngOnInit();
    expect(skres.selectionClean).toHaveBeenCalledExactlyOnceWith('waypoints', [
      'w1'
    ]);
  });

  it('cleans explicit shows on Reload only when every provider was read in full', async () => {
    refresh = { ok: true, complete: false };
    await create().reload();
    expect(skres.selectionClean).not.toHaveBeenCalled();

    refresh = { ok: true, complete: true };
    await create().reload();
    expect(skres.selectionClean).toHaveBeenCalledTimes(1);
  });

  it('says so on Reload when waypoints could not be loaded', async () => {
    refresh = { ok: false, complete: false };
    await create().reload();
    expect(alerts).toEqual([
      'Some waypoints could not be loaded from the server.'
    ]);
    expect(skres.selectionClean).not.toHaveBeenCalled();
  });

  describe('the Include dropdown', () => {
    it('shows the saved baseline', () => {
      const list = create();
      expect(list.showMode()).toBe('all');
      waypointDisplay = { baseline: 'none', rules: [] };
      expect(list.showMode()).toBe('none');
    });

    it('resets the display to the mode picked', () => {
      const list = create();
      list.setShowMode('none');
      list.setShowMode('all');
      expect(skres.resetWaypointDisplay.mock.calls).toEqual([
        ['none'],
        ['all']
      ]);
    });
  });

  describe('search and Check all / Clear all', () => {
    const typed = (
      id: string,
      type: string | undefined,
      properties: Record<string, unknown> = {},
      coordinates = [-80.45, 25.0]
    ): FBWaypoint =>
      [
        id,
        { name: id, type, feature: { properties, geometry: { coordinates } } },
        false
      ] as unknown as FBWaypoint;

    beforeEach(() => {
      skres.waypoints.set([
        typed('m1', 'custom:marina', { diesel: true }),
        typed('m2', 'custom:marina', { diesel: false }, [-80.45, 25.1]),
        typed('w1', undefined)
      ]);
    });

    const listed = (list: ReturnType<typeof create>) =>
      list.filteredList().map((w) => w[0]);

    it('lists only the waypoints the search matches', () => {
      const list = create();
      list.ngOnInit();
      expect(listed(list)).toEqual(['m1', 'm2', 'w1']);
      TestBed.inject(WaypointSearchService).set({
        templateId: 'custom:marina',
        criteria: [{ key: 'diesel', kind: 'boolean', equals: true }]
      });
      list.doFilter();
      expect(listed(list)).toEqual(['m1']);
    });

    it('combines the search with the name filter', () => {
      const list = create();
      list.ngOnInit();
      TestBed.inject(WaypointSearchService).set({
        templateId: 'custom:marina',
        criteria: []
      });
      list.filterKeyUp('2');
      expect(listed(list)).toEqual(['m2']);
    });

    it('keeps the name filter after the list is closed and opened again', () => {
      const first = create();
      first.ngOnInit();
      first.filterKeyUp('m');
      const reopened = create();
      reopened.ngOnInit();
      expect(listed(reopened)).toEqual(['m1', 'm2']);
      expect(reopened.isNarrowed()).toBe(true);
    });

    it("lists everything again when the map chip's ✕ clears the filter", () => {
      const list = create();
      list.ngOnInit();
      list.filterKeyUp('m');
      TestBed.inject(WaypointSearchService).set({
        templateId: 'custom:marina',
        criteria: [{ key: 'diesel', kind: 'boolean', equals: true }]
      });
      TestBed.tick();
      expect(listed(list)).toEqual(['m1']);
      TestBed.inject(WaypointSearchService).clear();
      TestBed.tick();
      expect(listed(list)).toEqual(['m1', 'm2', 'w1']);
      expect(list.isNarrowed()).toBe(false);
      expect((list as unknown as { filterText: string }).filterText).toBe('');
    });

    it('Check all shows only the listed rows while a search is on', () => {
      const list = create();
      list.ngOnInit();
      TestBed.inject(WaypointSearchService).set({
        templateId: 'custom:marina',
        criteria: []
      });
      list.doFilter();
      expect(list.isNarrowed()).toBe(true);
      list.checkListed(true);
      expect(skres.setWaypointsShown).toHaveBeenCalledExactlyOnceWith(
        ['m1', 'm2'],
        true
      );
      expect(skres.resetWaypointDisplay).not.toHaveBeenCalled();
      expect(list.filteredList().every((w) => w[2])).toBe(true);
    });

    it('Clear all hides only the rows a name filter lists', () => {
      const list = create();
      list.ngOnInit();
      list.filterKeyUp('w');
      expect(list.isNarrowed()).toBe(true);
      list.checkListed(false);
      expect(skres.setWaypointsShown).toHaveBeenCalledExactlyOnceWith(
        ['w1'],
        false
      );
      expect(skres.resetWaypointDisplay).not.toHaveBeenCalled();
    });

    it('offers Check all / Clear all only on a narrowed list', () => {
      const list = create();
      list.ngOnInit();
      expect(list.isNarrowed()).toBe(false);
      list.filterKeyUp('m');
      expect(list.isNarrowed()).toBe(true);
      list.filterKeyUp('');
      expect(list.isNarrowed()).toBe(false);
    });

    it('re-filters as the search changes, a chip removal widening it', () => {
      const list = create();
      list.ngOnInit();
      const search = TestBed.inject(WaypointSearchService);
      search.set({
        templateId: 'custom:marina',
        criteria: [{ key: 'diesel', kind: 'boolean', equals: true }]
      });
      TestBed.tick();
      expect(listed(list)).toEqual(['m1']);
      search.removeCriterion('diesel');
      TestBed.tick();
      expect(listed(list)).toEqual(['m1', 'm2']);
    });

    it('re-filters when a template arrives that a loaded waypoint names', () => {
      skres.waypoints.set([typed('w1', undefined), typed('d1', 'custom:dock')]);
      const list = create();
      list.ngOnInit();
      TestBed.inject(WaypointSearchService).set({
        templateId: 'waypoint',
        criteria: []
      });
      TestBed.tick();
      // No dock template yet, so d1 counts as a plain waypoint.
      expect(listed(list)).toEqual(['d1', 'w1']);
      templates.set(
        mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
          marina,
          { ...marina, id: 'custom:dock', name: 'Dock' }
        ])
      );
      TestBed.tick();
      expect(listed(list)).toEqual(['w1']);
    });

    describe('by distance', () => {
      afterEach(() => vi.useRealTimers());

      const within = (withinMetres: number) =>
        TestBed.inject(WaypointSearchService).set({
          templateId: null,
          criteria: [],
          withinMetres
        });

      it('lists the waypoints within the distance of the vessel', () => {
        const list = create();
        list.ngOnInit();
        within(2000);
        list.doFilter();
        expect(listed(list)).toEqual(['m1', 'w1']);
      });

      it('lists nothing without a position fix', () => {
        const list = create();
        list.ngOnInit();
        within(2000);
        stale.set(true);
        list.doFilter();
        expect(listed(list)).toEqual([]);
      });

      it('follows the boat, checking again every 10 s', () => {
        vi.useFakeTimers();
        const list = create();
        list.ngOnInit();
        within(2000);
        TestBed.tick();
        expect(listed(list)).toEqual(['m1', 'w1']);

        self.position = [-80.45, 25.1];
        vi.advanceTimersByTime(9_000);
        TestBed.tick();
        expect(listed(list)).toEqual(['m1', 'w1']);
        vi.advanceTimersByTime(1_000);
        TestBed.tick();
        expect(listed(list)).toEqual(['m2']);
      });
    });
  });

  /**
   * Filtering is one captioned Filter box (#1463): the name field, the
   * condition chips and Add condition. The Include dropdown and Reload are
   * not filters, so they sit outside it.
   */
  describe('the Filter box', () => {
    let dialogResult: WaypointSearchDialogResult | undefined;
    let open: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      skres.waypoints.set([]);
      dialogResult = undefined;
      open = vi.fn(() => ({ afterClosed: () => of(dialogResult) }));
      TestBed.overrideProvider(MatDialog, { useValue: { open } });
    });

    const render = () => {
      const fixture = TestBed.createComponent(WaypointListComponent);
      fixture.detectChanges();
      return fixture;
    };
    const box = (el: HTMLElement) =>
      el.querySelector('fieldset.filter-box') as HTMLElement;
    const texts = (el: Element, selector: string) =>
      Array.from(el.querySelectorAll(selector)).map((e) =>
        e.textContent?.replace(/\s+/g, ' ').trim()
      );
    const addCondition = (el: HTMLElement) =>
      box(el).querySelector('button.add-condition') as HTMLButtonElement;

    it('holds the name field and Add condition, with no filter set', () => {
      const el: HTMLElement = render().nativeElement;
      expect(box(el).querySelector('legend')?.textContent?.trim()).toBe(
        'Filter'
      );
      expect(
        box(el).querySelector('input[aria-label="Filter by name"]')
      ).not.toBeNull();
      expect(texts(box(el), 'mat-chip')).toEqual([]);
      // The icon is aria-hidden, so the label alone names the button.
      expect(addCondition(el).querySelector('span')?.textContent).toBe(
        'Add condition'
      );
      expect(
        addCondition(el).querySelector('mat-icon')?.getAttribute('aria-hidden')
      ).toBe('true');
      expect(texts(box(el), '.filter-actions button')).toEqual([]);
      expect(box(el).querySelector('.filter-hint')).toBeNull();
    });

    it('marks a filtered count from an area-loaded source with its icon', () => {
      skres.waypointsLoadedByArea.set(true);
      skres.waypoints.set([
        ['m1', { name: 'm1' }, false],
        ['w1', { name: 'w1' }, false]
      ] as unknown as FBWaypoint[]);
      TestBed.inject(WaypointSearchService).setName('w');
      const hint = box(render().nativeElement).querySelector(
        '.filter-hint'
      ) as HTMLElement;
      expect(hint.querySelector('mat-icon')?.textContent).toBe(
        'travel_explore'
      );
      expect(hint.textContent).toMatch(/1 of 2\s+loaded so far match/);
    });

    it('has no manage_search button; Include and Reload sit outside the box', () => {
      const el: HTMLElement = render().nativeElement;
      expect(texts(el, 'mat-icon')).not.toContain('manage_search');
      expect(box(el).querySelector('mat-select')).toBeNull();
      expect(el.querySelector('.show-row mat-select')).not.toBeNull();
      expect(
        el.querySelector('.show-row button[aria-label="Reload waypoints"]')
      ).not.toBeNull();
    });

    it('holds the conditions, the match count and Check all / Clear all', () => {
      skres.waypoints.set([
        ['m1', { name: 'm1', type: 'custom:marina' }, false],
        ['w1', { name: 'w1' }, false]
      ] as unknown as FBWaypoint[]);
      TestBed.inject(WaypointSearchService).set({
        templateId: 'custom:marina',
        criteria: [{ key: 'diesel', kind: 'boolean', equals: true }]
      });
      const fixture = render();
      const el: HTMLElement = fixture.nativeElement;
      const chips = texts(box(el), 'mat-chip');
      expect(chips).toHaveLength(2);
      expect(chips[0]).toContain('Marina');
      expect(chips[1]).toContain('Diesel');
      // Add condition comes after the chips, in the same wrapping set.
      const set = box(el).querySelector('mat-chip-set') as HTMLElement;
      expect(set.contains(addCondition(el))).toBe(true);
      expect(
        Array.from(set.querySelectorAll('mat-chip, button.add-condition'))
          .at(-1)
          ?.classList.contains('add-condition')
      ).toBe(true);
      expect(box(el).querySelector('.filter-hint')?.textContent).toMatch(
        /0 of 2\s+match/
      );
      expect(texts(box(el), '.filter-actions button')).toEqual([
        'Check all',
        'Clear all'
      ]);
    });

    it('counts the matches for a name filter alone', () => {
      skres.waypoints.set([
        ['m1', { name: 'm1' }, false],
        ['w1', { name: 'w1' }, false]
      ] as unknown as FBWaypoint[]);
      TestBed.inject(WaypointSearchService).setName('w');
      const el: HTMLElement = render().nativeElement;
      expect(box(el).querySelector('.filter-hint')?.textContent).toMatch(
        /1 of 2\s+match/
      );
      expect(texts(box(el), '.filter-actions button')).toEqual([
        'Check all',
        'Clear all'
      ]);
    });

    it('opens the search dialog from Add condition, and applies its result', () => {
      const fixture = render();
      dialogResult = {
        search: { templateId: 'custom:marina', criteria: [] }
      };
      addCondition(fixture.nativeElement).click();
      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][0]).toBe(WaypointSearchDialog);
      expect(TestBed.inject(WaypointSearchService).active()).toEqual({
        templateId: 'custom:marina',
        criteria: []
      });
      fixture.detectChanges();
      expect(texts(box(fixture.nativeElement), 'mat-chip')[0]).toContain(
        'Marina'
      );
    });

    describe('when the box changes height', () => {
      afterEach(() => vi.unstubAllGlobals());

      it('re-measures the list, so rows past its old height render', () => {
        let resized: (() => void) | undefined;
        const observed: Element[] = [];
        const disconnect = vi.fn();
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(cb: () => void) {
              resized = cb;
            }
            observe(el: Element) {
              observed.push(el);
            }
            disconnect = disconnect;
          }
        );
        const fixture = render();
        const scroller = fixture.debugElement.query(
          By.directive(CdkVirtualScrollViewport)
        );
        const measure = vi.spyOn(
          scroller.injector.get(CdkVirtualScrollViewport),
          'checkViewportSize'
        );
        expect(observed).toEqual([scroller.nativeElement]);
        resized?.();
        expect(measure).toHaveBeenCalledTimes(1);
        fixture.destroy();
        expect(disconnect).toHaveBeenCalled();
      });
    });

    it('is a real button, so the keyboard reaches it', () => {
      const fixture = render();
      document.body.appendChild(fixture.nativeElement);
      const button = addCondition(fixture.nativeElement);
      expect(button.tagName).toBe('BUTTON');
      expect(button.type).toBe('button');
      button.focus();
      expect(document.activeElement).toBe(button);
      fixture.nativeElement.remove();
    });

    it('still edits a chip on click and removes it with its ✕', () => {
      const search = TestBed.inject(WaypointSearchService);
      search.set({
        templateId: 'custom:marina',
        criteria: [{ key: 'diesel', kind: 'boolean', equals: true }]
      });
      const fixture = render();
      const el: HTMLElement = fixture.nativeElement;
      const diesel = Array.from(
        box(el).querySelectorAll<HTMLElement>('mat-chip')
      ).find((c) => c.textContent?.includes('Diesel')) as HTMLElement;
      diesel.click();
      expect(open).toHaveBeenCalledTimes(1);

      diesel
        .querySelector<HTMLElement>('button[aria-label^="Remove"]')!
        .click();
      expect(search.active()?.criteria).toEqual([]);
      // The ✕ removes; it doesn't also open the dialog.
      expect(open).toHaveBeenCalledTimes(1);
    });
  });

  describe('note counts on the rows', () => {
    afterEach(() => vi.useRealTimers());

    const render = async () => {
      const row = (id: string) =>
        [
          id,
          {
            name: id,
            feature: {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [-80.4, 25.0] },
              properties: {}
            }
          },
          true
        ] as unknown as FBWaypoint;
      skres.waypoints.set([row('w1'), row('w2')]);
      const fixture = TestBed.createComponent(WaypointListComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture;
    };
    const badges = (el: HTMLElement) =>
      Array.from(
        el.querySelectorAll<HTMLElement>('button[mattooltip="Waypoint notes"]')
      ).map((b) =>
        b.classList.contains('mat-badge-hidden')
          ? null
          : b.querySelector('.mat-badge-content')?.textContent?.trim()
      );

    it('badges the rows on screen once they have stayed put for 2 s', async () => {
      vi.useFakeTimers();
      const fixture = await render();
      expect(skres.countRelatedNotes).not.toHaveBeenCalled();
      expect(badges(fixture.nativeElement)).toEqual([null, null]);

      await vi.advanceTimersByTimeAsync(2000);
      fixture.detectChanges();
      expect(skres.countRelatedNotes.mock.calls).toEqual([
        ['waypoints', 'w1'],
        ['waypoints', 'w2']
      ]);
      expect(badges(fixture.nativeElement)).toEqual([null, '2']);
    });

    it('counts again once a note is added or deleted', async () => {
      vi.useFakeTimers();
      const fixture = await render();
      await vi.advanceTimersByTimeAsync(2000);
      skres.notesChanged.update((n) => n + 1);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(2000);
      expect(skres.countRelatedNotes).toHaveBeenCalledTimes(4);
    });

    it('keeps its counts when the map reloads its notes', async () => {
      vi.useFakeTimers();
      const fixture = await render();
      await vi.advanceTimersByTimeAsync(2000);
      skres.notes.set([['n3']]);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(2000);
      expect(skres.countRelatedNotes).toHaveBeenCalledTimes(2);
    });
  });

  /**
   * A check updates the cache, and the list rebuilds every row from it as a
   * new entry. Each row must keep its own checkbox through that rebuild (#1575).
   */
  describe('checking a row', () => {
    // The rows' note counts wait 2 s, which whenStable() would wait out.
    afterEach(() => vi.useRealTimers());
    const row = (name: string): FBWaypoint =>
      [
        `id-${name}`,
        {
          name,
          feature: {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-80.4, 25.0] },
            properties: {}
          }
        },
        false
      ] as unknown as FBWaypoint;

    beforeEach(() => {
      waypointDisplay = { baseline: 'none', rules: [] };
      // The scroller draws only Alpha, Bravo and Three Sisters here: the
      // viewport has no height. Without the fix the stale tick lands on Alpha,
      // not on the next row as in the issue, but it is the same fault.
      skres.waypoints.set(
        ['Alpha', 'Bravo', 'Three Sisters', 'Thunderbolt', 'Zulu'].map(row)
      );
      // As the service does: a changed entry is replaced, so the cache is new.
      skres.setWaypointsShown.mockImplementation(
        (ids: string[], shown: boolean) =>
          skres.waypoints.update((cache) =>
            cache.map((w) =>
              ids.includes(w[0]) && w[2] !== shown
                ? ([w[0], w[1], shown] as FBWaypoint)
                : w
            )
          )
      );
    });

    const render = async () => {
      const fixture = TestBed.createComponent(WaypointListComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture;
    };
    /** The names of the drawn rows whose checkbox is ticked. */
    const ticked = (el: HTMLElement) =>
      Array.from(el.querySelectorAll('mat-card-content'))
        .filter(
          (c) =>
            (c.querySelector('input[type="checkbox"]') as HTMLInputElement)
              .checked
        )
        .map((c) => c.querySelector('b')?.textContent?.trim());
    const click = async (
      fixture: Awaited<ReturnType<typeof render>>,
      name: string
    ) => {
      const content = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          'mat-card-content'
        )
      ).find((c) => c.querySelector('b')?.textContent?.trim() === name);
      expect(content).toBeDefined();
      (content?.querySelector('input[type="checkbox"]') as HTMLElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('ticks only the row checked, and clears only the row unchecked', async () => {
      vi.useFakeTimers();
      const fixture = await render();
      await click(fixture, 'Three Sisters');
      expect(ticked(fixture.nativeElement)).toEqual(['Three Sisters']);

      await click(fixture, 'Three Sisters');
      expect(ticked(fixture.nativeElement)).toEqual([]);
    });
  });
});
