import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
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
      waypointsLoadedByArea: signal(false)
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SKResourceService, useValue: skres },
        {
          provide: AppFacade,
          useValue: {
            sIsFetching: signal(false),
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
        }
    );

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
});
