import { TestBed } from '@angular/core/testing';
import { effect, signal, type Provider } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';
import type { MethodHandler, RpcError } from 'signalk-plotterext-bus/host';

import {
  HOST_FILTER_SOURCE,
  PlotterExtensionService
} from './plotterext.service';
import { RouteBufferRegistry } from './route-buffer.registry';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { CourseService } from '../course/course.service';
import { MapService } from '../map/ol/lib/map.service';
import { SKStreamFacade } from '../skstream/skstream.facade';
import { ResourceTemplatesService } from '../skresources/templates/resource-templates.service';
import {
  MAP_NAME_DELAY_MS,
  WaypointSearchService
} from '../skresources/templates/waypoint-search.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  mergeTemplates
} from '../skresources/templates/resource-templates';
import { FALLBACK_BASE_UNITS } from '../skresources/templates/template-units';
import type {
  FBNote,
  FBNotes,
  FBRoute,
  FBWaypoint,
  FBWaypoints
} from '../../types/resources/freeboard';

/**
 * `resources.setFilter` display filters (issue #1431): applied to the
 * waypoints drawn on the map as they are to notes, composed by intersection
 * across extensions, never hiding the active waypoint, and refused for types
 * Freeboard does not filter.
 */
const waypoint = (
  id: string,
  type: string,
  properties: Record<string, unknown> = {}
): FBWaypoint =>
  [
    id,
    {
      name: id,
      description: '',
      type,
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [0, 0] },
        properties,
        id: ''
      }
    },
    true
  ] as unknown as FBWaypoint;

const note = (id: string, skIcon: string): FBNote =>
  [id, { name: id, properties: { skIcon } }, true] as unknown as FBNote;

const WAYPOINTS: FBWaypoints = [
  waypoint('wpt-a', 'custom:marina', { diesel: true, minDepth: 3 }),
  waypoint('wpt-b', 'custom:marina', { diesel: false, minDepth: 4 }),
  waypoint('wpt-c', 'custom:marina', { diesel: true, minDepth: 1.8 }),
  waypoint('wpt-d', 'anchorage')
];

const MARINA_TEMPLATE: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: { diesel: { type: 'boolean', title: 'Diesel' } }
  }
};

const MARINAS_WITH_DIESEL = {
  mode: 'include',
  match: [
    { path: 'type', op: 'eq', value: 'custom:marina', exact: true },
    { path: 'feature.properties.diesel', op: 'eq', value: true },
    { path: 'feature.properties.minDepth', op: 'gte', value: 2.5 }
  ]
};

describe('PlotterExtensionService resource display filters', () => {
  let service: PlotterExtensionService;
  let waypoints: ReturnType<typeof signal<FBWaypoints>>;
  let notes: ReturnType<typeof signal<FBNotes>>;
  let appData: { activeWaypoint: string | null };
  let courseData: ReturnType<typeof signal<object>>;
  let routes: ReturnType<typeof signal<FBRoute[]>>;

  const configure = (course: Provider) => {
    TestBed.configureTestingModule({
      providers: [
        PlotterExtensionService,
        RouteBufferRegistry,
        {
          provide: AppFacade,
          useValue: {
            // Deep enough for the constructor effects, which these async tests
            // flush (see plotterext.embedding-host.spec).
            config: {
              plotterExtensions: { widgets: [] },
              display: { nightMode: false },
              map: { center: [0, 0], zoomLevel: 10 }
            },
            data: appData,
            mapExtent: signal([]),
            mapViewRotation: signal(0),
            saveConfig: () => {},
            debug: () => {},
            isTopWindow: () => false,
            uiCtrl: signal({ forceNightMode: false }),
            uiConfig: signal({ showNotes: true })
          }
        },
        { provide: SignalKClient, useValue: {} },
        { provide: MatDialog, useValue: {} },
        {
          provide: SKResourceService,
          useValue: {
            waypoints: waypoints.asReadonly(),
            notes: notes.asReadonly(),
            routes: routes.asReadonly(),
            charts: signal([]).asReadonly()
          }
        },
        course,
        { provide: MapService, useValue: {} },
        {
          provide: ResourceTemplatesService,
          useValue: {
            waypointTemplates: signal(
              mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [MARINA_TEMPLATE])
            ),
            baseUnits: signal(FALLBACK_BASE_UNITS)
          }
        },
        {
          provide: SKStreamFacade,
          useValue: {
            selfNightMode: signal(false),
            refreshSelfNightMode: () => {}
          }
        }
      ]
    });
    service = TestBed.inject(PlotterExtensionService);
  };

  beforeEach(() => {
    waypoints = signal<FBWaypoints>(WAYPOINTS);
    notes = signal<FBNotes>([note('n1', 'anchorage'), note('n2', 'fuel')]);
    appData = { activeWaypoint: null };
    courseData = signal<object>({});
    routes = signal<FBRoute[]>([]);
    configure({ provide: CourseService, useValue: { courseData } });
  });

  const methodsFor = (extension: string) =>
    (
      service as unknown as {
        resourcesMethods: (ext: string) => Record<string, MethodHandler>;
      }
    ).resourcesMethods(extension);
  const call = (extension: string, method: string, params: unknown) =>
    Promise.resolve(methodsFor(extension)[method](params, {} as never));
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: RpcError) => e
    );
  const shownWaypoints = () => service.visibleWaypoints().map(([id]) => id);

  it('shows only the waypoints an include filter matches', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    expect(shownWaypoints()).toEqual(['wpt-a']);
  });

  it('draws only the cached waypoints that are shown, and the active one', () => {
    const hide = new Set(['wpt-b', 'wpt-d']);
    waypoints.set(
      WAYPOINTS.map(([id, w]) => [id, w, !hide.has(id)] as FBWaypoint)
    );
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-c']);

    appData.activeWaypoint = 'wpt-d';
    courseData.set({});
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-c', 'wpt-d']);
  });

  it('still hides a waypoint a display choice shows', async () => {
    // Every cached waypoint is shown (a "show all" choice); the filter wins.
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-a'] }
    });
    expect(shownWaypoints()).toEqual(['wpt-b', 'wpt-c', 'wpt-d']);
  });

  it('hides the waypoints an exclude filter lists', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-b', 'wpt-d'] }
    });
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-c']);
  });

  it("composes two extensions' waypoint filters by intersection", async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: {
        mode: 'include',
        match: [{ path: 'type', op: 'eq', value: 'custom:marina' }]
      }
    });
    await call('ext-b', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-a'] }
    });
    expect(shownWaypoints()).toEqual(['wpt-b', 'wpt-c']);

    await call('ext-a', 'resources.clearFilter', { type: 'waypoints' });
    expect(shownWaypoints()).toEqual(['wpt-b', 'wpt-c', 'wpt-d']);
  });

  it('shows every displayed waypoint again once the filter is cleared', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    await call('ext-a', 'resources.clearFilter', { type: 'waypoints' });
    // the cache itself, so the unfiltered layer is not redrawn
    expect(service.visibleWaypoints()).toBe(waypoints());
    expect(service.filterChips()).toEqual([]);
  });

  it('applies a filter to waypoints added to the display later', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    waypoints.update((list) => [
      ...list,
      waypoint('wpt-e', 'custom:marina', { diesel: true, minDepth: 2.5 }),
      waypoint('wpt-f', 'custom:marina', { diesel: true, minDepth: 2 })
    ]);
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-e']);
  });

  it('never hides the active waypoint, and follows it as the course changes', async () => {
    appData.activeWaypoint = 'wpt-d';
    courseData.set({});
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-d']);

    // the course service updates the id, then publishes courseData
    appData.activeWaypoint = 'wpt-b';
    courseData.set({});
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-b']);

    appData.activeWaypoint = null;
    courseData.set({});
    expect(shownWaypoints()).toEqual(['wpt-a']);
  });

  it('always shows the waypoints a displayed route links to, through filters too', async () => {
    const hide = new Set(['wpt-b', 'wpt-c', 'wpt-d']);
    waypoints.set(
      WAYPOINTS.map(([id, w]) => [id, w, !hide.has(id)] as FBWaypoint)
    );
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    expect(shownWaypoints()).toEqual(['wpt-a']);

    routes.set([
      [
        'r1',
        {
          feature: {
            properties: {
              coordinatesMeta: [
                { href: '/resources/waypoints/wpt-b' },
                { name: 'Point 2' },
                { href: '/resources/waypoints/wpt-c' }
              ]
            }
          }
        },
        true
      ] as unknown as FBRoute
    ]);
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-b', 'wpt-c']);

    // The route no longer displayed: its waypoints follow the choices again.
    routes.set([]);
    expect(shownWaypoints()).toEqual(['wpt-a']);
  });

  it('keeps filtering notes', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'notes',
      filter: {
        mode: 'include',
        match: [{ path: 'properties.skIcon', op: 'eq', value: 'fuel' }]
      }
    });
    expect(service.visibleNotes().map(([id]) => id)).toEqual(['n2']);
    // a notes filter leaves the waypoints alone
    expect(service.visibleWaypoints()).toBe(waypoints());
  });

  it('shows a chip for an active waypoint filter', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { ...MARINAS_WITH_DIESEL, label: 'Diesel marinas' }
    });
    expect(service.filterChips()).toEqual([
      {
        type: 'waypoints',
        extension: 'ext-a',
        label: 'Diesel marinas',
        compact: false
      }
    ]);
  });

  it('shrinks a chip on request, until a different filter is set (#1512)', async () => {
    const setDiesel = () =>
      call('ext-a', 'resources.setFilter', {
        type: 'waypoints',
        filter: { ...MARINAS_WITH_DIESEL, label: 'Diesel marinas' }
      });
    await setDiesel();
    service.compactFilterChip('ext-a', 'waypoints');
    expect(service.filterChips()[0].compact).toBe(true);
    // the filter itself is untouched
    expect(service.resourceFilters()['waypoints']?.['ext-a']).toBeDefined();

    // re-sending the same filter keeps the chip small, whatever its key order
    await setDiesel();
    expect(service.filterChips()[0].compact).toBe(true);
    const { mode, match } = MARINAS_WITH_DIESEL;
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { label: 'Diesel marinas', match, mode }
    });
    expect(service.filterChips()[0].compact).toBe(true);

    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-a'], label: 'Diesel marinas' }
    });
    expect(service.filterChips()[0].compact).toBe(false);
  });

  it('shrinks only the chip asked for (#1512)', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-a'] }
    });
    await call('ext-a', 'resources.setFilter', {
      type: 'notes',
      filter: { mode: 'exclude', ids: ['n1'] }
    });
    service.compactFilterChip('ext-a', 'notes');
    expect(service.filterChips().map((c) => [c.type, c.compact])).toEqual([
      ['waypoints', false],
      ['notes', true]
    ]);
    // a chip with no filter behind it is ignored
    expect(() => service.compactFilterChip('ext-b', 'notes')).not.toThrow();
  });

  it('names the resource type in the chip of an unlabelled filter', async () => {
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: { mode: 'exclude', ids: ['wpt-a'] }
    });
    await call('ext-a', 'resources.setFilter', {
      type: 'notes',
      filter: { mode: 'exclude', ids: ['n1'] }
    });
    expect(service.filterChips().map((c) => c.label)).toEqual([
      'ext-a waypoints filter',
      'ext-a notes filter'
    ]);
  });

  it('can create CourseService on first use, inside the computed', async () => {
    // As in the app, CourseService's constructor creates an effect, which
    // Angular refuses inside a reactive context. The lazy lookup runs while
    // visibleWaypoints is computing, so this pins down that constructing the
    // service there (outside the reactive context, in the injector) works.
    class EffectfulCourseService {
      courseData = courseData.asReadonly();
      constructor() {
        effect(() => undefined);
      }
    }
    TestBed.resetTestingModule();
    configure({ provide: CourseService, useClass: EffectfulCourseService });
    appData.activeWaypoint = 'wpt-d';
    await call('ext-a', 'resources.setFilter', {
      type: 'waypoints',
      filter: MARINAS_WITH_DIESEL
    });
    expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-d']);
  });

  it.each(['routes', 'regions', 'charts', 'tracks'])(
    'refuses a %s filter rather than storing one it would not apply',
    async (type) => {
      const err = await failure(
        call('ext-a', 'resources.setFilter', {
          type,
          filter: { mode: 'include', ids: ['x'] }
        })
      );
      expect(err?.reason).toBe('resources.typeNotSupported');
      expect(err?.data).toMatchObject({ type });
      expect(service.resourceFilters()).toEqual({});
      expect(service.filterChips()).toEqual([]);
    }
  );

  it('reports a malformed filter as invalid before checking its type', async () => {
    const err = await failure(
      call('ext-a', 'resources.setFilter', {
        type: 'routes',
        filter: { mode: 'sometimes', ids: ['x'] }
      })
    );
    expect(err?.reason).toBe('INVALID_FILTER');
  });
  describe("the Waypoints list's filter (#1461)", () => {
    let search: WaypointSearchService;
    const DIESEL_MARINAS = {
      templateId: 'custom:marina',
      criteria: [{ key: 'diesel', kind: 'boolean' as const, equals: true }]
    };

    beforeEach(() => {
      vi.useFakeTimers();
      search = TestBed.inject(WaypointSearchService);
    });
    afterEach(() => vi.useRealTimers());

    /** Type a name into the list, and let the map catch up. */
    const typeName = (name: string) => {
      search.setName(name);
      vi.advanceTimersByTime(MAP_NAME_DELAY_MS);
      TestBed.tick();
    };

    it('filters the map as it filters the list, with a chip and no extension told', () => {
      const publish = vi.spyOn(
        service as unknown as { publishToExtension: () => void },
        'publishToExtension'
      );
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-c']);
      expect(service.filterChips()).toEqual([
        {
          type: 'waypoints',
          extension: HOST_FILTER_SOURCE,
          label: 'Waypoints: Marina, Diesel: yes',
          compact: false
        }
      ]);
      expect(publish).not.toHaveBeenCalled();
    });

    it('keeps a shrunk chip small until the filter changes (#1512)', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      service.compactFilterChip(HOST_FILTER_SOURCE, 'waypoints');
      expect(service.filterChips()[0].compact).toBe(true);
      TestBed.tick();
      expect(service.filterChips()[0].compact).toBe(true);

      search.set({ templateId: 'custom:marina', criteria: [] });
      TestBed.tick();
      expect(service.filterChips()[0].compact).toBe(false);
    });

    it('keeps the chip large once changed, even when changed back (#1512)', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      service.compactFilterChip(HOST_FILTER_SOURCE, 'waypoints');
      TestBed.tick();
      typeName('wpt');
      expect(service.filterChips()[0].compact).toBe(false);
      typeName('');
      expect(service.filterChips()[0].compact).toBe(false);
    });

    it('shows the chip large again when the list sets a new filter (#1512)', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      service.compactFilterChip(HOST_FILTER_SOURCE, 'waypoints');
      search.clear();
      TestBed.tick();
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      expect(service.filterChips()[0].compact).toBe(false);
    });

    it('follows a change to the filter, its name filter included', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      const entry = service.resourceFilters()['waypoints'][HOST_FILTER_SOURCE];

      typeName('WPT-C');
      expect(shownWaypoints()).toEqual(['wpt-c']);
      expect(service.filterChips()[0].label).toBe(
        'Waypoints: Marina, Diesel: yes, "WPT-C"'
      );

      search.removeCriterion('diesel');
      search.setName('');
      TestBed.tick();
      expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-b', 'wpt-c']);
      // Followed through its signals, not by replacing the entry.
      expect(service.resourceFilters()['waypoints'][HOST_FILTER_SOURCE]).toBe(
        entry
      );
    });

    it('filters by name alone', () => {
      typeName('b');
      expect(shownWaypoints()).toEqual(['wpt-b']);
      expect(service.filterChips()[0].label).toBe('Waypoints: "b"');
    });

    it('redraws the map once a typed name settles, not on every key', () => {
      search.setName('w');
      vi.advanceTimersByTime(MAP_NAME_DELAY_MS - 1);
      search.setName('wpt-');
      vi.advanceTimersByTime(MAP_NAME_DELAY_MS - 1);
      search.setName('wpt-d');
      TestBed.tick();
      expect(service.visibleWaypoints()).toBe(waypoints());
      expect(service.filterChips()).toEqual([]);

      vi.advanceTimersByTime(MAP_NAME_DELAY_MS);
      TestBed.tick();
      expect(shownWaypoints()).toEqual(['wpt-d']);

      // Clearing the name reaches the map at once.
      search.setName('');
      TestBed.tick();
      expect(service.visibleWaypoints()).toBe(waypoints());
    });

    it("stacks with an extension's filter and never hides the active waypoint", async () => {
      await call('ext-a', 'resources.setFilter', {
        type: 'waypoints',
        filter: { mode: 'exclude', ids: ['wpt-a'] }
      });
      search.set({ templateId: 'custom:marina', criteria: [] });
      TestBed.tick();
      expect(shownWaypoints()).toEqual(['wpt-b', 'wpt-c']);
      expect(service.filterChips().map((c) => c.extension)).toEqual([
        'ext-a',
        HOST_FILTER_SOURCE
      ]);

      appData.activeWaypoint = 'wpt-d';
      courseData.set({});
      expect(shownWaypoints()).toEqual(['wpt-b', 'wpt-c', 'wpt-d']);
    });

    it('filters waypoints loaded later', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      waypoints.update((list) => [
        ...list,
        waypoint('wpt-e', 'custom:marina', { diesel: true }),
        waypoint('wpt-f', 'custom:marina', { diesel: false })
      ]);
      expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-c', 'wpt-e']);
    });

    it("clears the list's filter from the chip's ✕, and can be set again", () => {
      search.set(DIESEL_MARINAS);
      typeName('wpt');

      service.clearResourceFilter(HOST_FILTER_SOURCE, 'waypoints');
      expect(search.filtering()).toBe(false);
      expect(search.name()).toBe('');
      expect(service.filterChips()).toEqual([]);
      expect(service.visibleWaypoints()).toBe(waypoints());

      // Filtering again before the effects run still reaches the map.
      search.set({ templateId: 'custom:marina', criteria: [] });
      TestBed.tick();
      expect(shownWaypoints()).toEqual(['wpt-a', 'wpt-b', 'wpt-c']);
    });

    it('removes the chip when the list clears its filter', () => {
      search.set(DIESEL_MARINAS);
      TestBed.tick();
      search.clear();
      TestBed.tick();
      expect(service.filterChips()).toEqual([]);
      expect(service.visibleWaypoints()).toBe(waypoints());
    });
  });
});
