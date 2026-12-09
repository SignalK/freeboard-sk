import { TestBed } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { CdkDrag, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Map as OlMap } from 'ol';
import { MatDialog } from '@angular/material/dialog';

import { ChartListComponent } from './chartlist';
import { SKResourceService } from '../../resources.service';
import { SKWorkerService } from 'src/app/modules/skstream/skstream.service';
import { AppFacade } from 'src/app/app.facade';
import { SKResourceGroupService } from '../groups/groups.service';
import { FBMapInteractService } from 'src/app/modules/map/fbmap-interact.service';
import type { FBChart, FBCharts } from 'src/app/types';
import { OverlayRegistry } from 'src/app/modules/plotterext/overlay-registry';
import { SplitViewService } from 'src/app/modules/map/split-view/split-view.service';
import { SPLIT_VIEW_STORAGE_KEY } from 'src/app/modules/map/split-view/split-view';

/**
 * The main chart list presents charts in the user-chosen layer order — top layer
 * first — matching the Re-order (Chart Order) screen. Both derive that order from
 * `skres.arrangeChartLayers(list).reverse()`, so the two screens agree. These
 * tests drive `doFilter()` with a stubbed `arrangeChartLayers` and assert the
 * observable order of the `filteredList` signal.
 *
 * `TestBed.inject` gives a real injection context for the constructor effects
 * without rendering the template.
 */
const chart = (id: string, name: string): FBChart =>
  [id, { name } as never, true] as FBChart;

const fullListOf = (c: ChartListComponent) =>
  (c as unknown as { fullList: FBCharts }).fullList;
const filteredSignalOf = (c: ChartListComponent) =>
  (c as unknown as { filteredList: WritableSignal<FBCharts> }).filteredList;
const doFilterOf = (c: ChartListComponent) =>
  (c as unknown as { doFilter: () => void }).doFilter();
const idsOf = (list: FBCharts) => list.map((c) => c[0]);

describe('ChartListComponent — list ordered by chart layer order (#550)', () => {
  let comp: ChartListComponent;
  let arrangeChartLayers: ReturnType<typeof vi.fn>;
  // Bottom (base layer) → top, as arrangeChartLayers returns it. Mutable so a
  // test can simulate the user re-ordering charts.
  let layerBottomFirst: string[];

  const NAMES: Record<string, string> = {
    a: 'Zulu',
    b: 'Bravo',
    c: 'Alpha',
    osm: 'World'
  };

  const seed = (ids: string[]) => {
    const entries = ids.map((id) => chart(id, NAMES[id]));
    fullListOf(comp).length = 0;
    fullListOf(comp).push(...entries.map((e) => [...e] as FBChart));
  };

  beforeEach(() => {
    // Names are deliberately NOT in this order so an alphabetical sort differs.
    layerBottomFirst = ['osm', 'c', 'b', 'a'];
    arrangeChartLayers = vi.fn((list: FBCharts) =>
      [...list].sort(
        (x, y) =>
          layerBottomFirst.indexOf(x[0]) - layerBottomFirst.indexOf(y[0])
      )
    );
    TestBed.configureTestingModule({
      providers: [
        ChartListComponent,
        { provide: SKResourceService, useValue: { arrangeChartLayers } },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        { provide: AppFacade, useValue: { mapExtent: signal(null) } },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    comp = TestBed.inject(ChartListComponent);
  });

  it('presents charts top-layer-first, matching the Re-order screen', () => {
    // Seed in fetch order (not layer order, not alphabetical).
    seed(['osm', 'a', 'b', 'c']);
    doFilterOf(comp);

    // arrangeChartLayers(fullList).reverse() → top layer first.
    expect(idsOf(filteredSignalOf(comp)())).toEqual(['a', 'b', 'c', 'osm']);
    // A copy of fullList is passed, never the original array.
    expect(arrangeChartLayers).toHaveBeenCalled();
    expect(arrangeChartLayers.mock.calls[0][0]).not.toBe(fullListOf(comp));
  });

  it('does not fall back to alphabetical name order', () => {
    seed(['osm', 'a', 'b', 'c']);
    doFilterOf(comp);

    const alphabetical = ['c', 'b', 'osm', 'a']; // Alpha, Bravo, World, Zulu
    expect(idsOf(filteredSignalOf(comp)())).not.toEqual(alphabetical);
  });

  it('preserves layer order when filtering by text', () => {
    seed(['osm', 'a', 'b', 'c']);
    (comp as unknown as { filterText: string }).filterText = 'a';
    doFilterOf(comp);

    // 'a' matches Bravo (b) and Alpha (c); layer order keeps b before c.
    expect(idsOf(filteredSignalOf(comp)())).toEqual(['b', 'c']);
  });
});

/**
 * Dragging a row hands the whole visible order to `skres.setChartsOrder()`, which
 * owns persistence. The stub here stands in for that method with its documented
 * behaviour (takes topmost-first, stores bottom-first), and `arrangeChartLayers`
 * derives the layer order from what was stored — so a test that asserts the
 * re-rendered list is reading back the drop's own effect rather than an order the
 * test seeded. `resources-charts-order.spec.ts` covers the real method.
 */
describe('ChartListComponent — re-ordering by dragging a row', () => {
  let comp: ChartListComponent;
  let config: { selections: { chartOrder: string[] } };
  let setChartsOrder: ReturnType<typeof vi.fn>;

  const seed = (ids: string[]) => {
    fullListOf(comp).length = 0;
    fullListOf(comp).push(...ids.map((id) => chart(id, id.toUpperCase())));
  };
  const dropOf = (c: ChartListComponent, from: number, to: number) =>
    (
      c as unknown as {
        drop: (e: { previousIndex: number; currentIndex: number }) => void;
      }
    ).drop({ previousIndex: from, currentIndex: to });
  const canReorderOf = (c: ChartListComponent) =>
    (c as unknown as { canReorder: () => boolean }).canReorder();

  beforeEach(() => {
    config = { selections: { chartOrder: ['osm', 'c', 'b', 'a'] } };
    setChartsOrder = vi.fn((topmostFirst: string[]) => {
      config.selections.chartOrder = topmostFirst.slice().reverse();
    });
    TestBed.configureTestingModule({
      providers: [
        ChartListComponent,
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: vi.fn((list: FBCharts) =>
              [...list].sort(
                (x, y) =>
                  config.selections.chartOrder.indexOf(x[0]) -
                  config.selections.chartOrder.indexOf(y[0])
              )
            ),
            setChartsOrder
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: { mapExtent: signal(null), config }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    comp = TestBed.inject(ChartListComponent);
    seed(['osm', 'a', 'b', 'c']);
    doFilterOf(comp);
  });

  it('lists the charts top layer first', () => {
    expect(idsOf(filteredSignalOf(comp)())).toEqual(['a', 'b', 'c', 'osm']);
  });

  it('hands the whole visible order over, topmost first', () => {
    // Drag the top chart (a) down one place.
    dropOf(comp, 0, 1);

    // Every listed chart is named, not just the moved one — that is what lets
    // setChartsOrder() tell a chart the user left alone from one it cannot see.
    expect(setChartsOrder).toHaveBeenCalledExactlyOnceWith([
      'b',
      'a',
      'c',
      'osm'
    ]);
  });

  it('stores the new order base layer first when a row is dragged', () => {
    dropOf(comp, 0, 1);

    expect(config.selections.chartOrder).toEqual(['osm', 'c', 'a', 'b']);
  });

  it('re-renders the list in the new order', () => {
    dropOf(comp, 0, 1);

    expect(idsOf(filteredSignalOf(comp)())).toEqual(['b', 'a', 'c', 'osm']);
  });

  it('does nothing when a row is dropped where it started', () => {
    dropOf(comp, 2, 2);

    expect(setChartsOrder).not.toHaveBeenCalled();
  });

  it('refuses to re-order while the list is filtered', () => {
    // A filtered list is a subset, so a drop within it says nothing about
    // where the hidden charts belong.
    (comp as unknown as { filterText: string }).filterText = 'a';
    expect(canReorderOf(comp)).toBe(false);

    dropOf(comp, 0, 1);
    expect(setChartsOrder).not.toHaveBeenCalled();
  });

  it('refuses to re-order while the in-view filter is on', () => {
    (comp as unknown as { inViewOnly: boolean }).inViewOnly = true;
    expect(canReorderOf(comp)).toBe(false);

    dropOf(comp, 0, 1);
    expect(setChartsOrder).not.toHaveBeenCalled();
  });
});

/**
 * The drag tests above call `drop()` directly, which proves the handler and
 * nothing about the template that has to reach it. These render the real view and
 * assert the CDK directives are instantiated on it, so removing `cdkDropList`,
 * `cdkDrag` or `cdkDragHandle` from the markup fails here rather than shipping a
 * list whose rows cannot be dragged at all.
 */
describe('ChartListComponent — drag wiring in the rendered list', () => {
  const CHARTS = ['osm', 'a', 'b'];

  const makeFixture = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    const comp = fixture.componentInstance;
    fullListOf(comp).push(...CHARTS.map((id) => chart(id, id.toUpperCase())));
    doFilterOf(comp);
    fixture.detectChanges();
    return { fixture, comp };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => [...list],
            setChartsOrder: vi.fn(),
            // The rendered row reads the charts drawn for its not-live marker
            // and asks whether each chart has a time dimension.
            mapCharts: signal([]),
            chartIsTemporal: () => false
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent: signal(null),
            // true → initItems() bails out, leaving the seeded fullList alone
            sIsFetching: signal(true),
            featureFlags: signal({ resourceGroups: false }),
            debug: vi.fn(),
            hostDef: { name: 'localhost' },
            data: { chartBounds: { show: false, charts: [] } },
            config: { selections: { chartsInViewOnly: false } },
            saveConfig: vi.fn()
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
  });

  it('renders a drop list holding one draggable row per chart', () => {
    const { fixture } = makeFixture();

    expect(
      fixture.debugElement.queryAll(By.directive(CdkDropList))
    ).toHaveLength(1);
    expect(fixture.debugElement.queryAll(By.directive(CdkDrag))).toHaveLength(
      CHARTS.length
    );
  });

  it('gives every row a drag handle', () => {
    const { fixture } = makeFixture();

    expect(
      fixture.debugElement.queryAll(By.directive(CdkDragHandle))
    ).toHaveLength(CHARTS.length);
  });

  it('withdraws the handles and disables the drop list while filtered', () => {
    const { fixture, comp } = makeFixture();
    (comp as unknown as { filterText: string }).filterText = 'a';
    doFilterOf(comp);
    fixture.detectChanges();

    expect(
      fixture.debugElement.queryAll(By.directive(CdkDragHandle))
    ).toHaveLength(0);
    expect(
      fixture.debugElement
        .query(By.directive(CdkDropList))
        .injector.get(CdkDropList).disabled
    ).toBe(true);
  });

  it('labels which end of the list draws on top', () => {
    const { fixture } = makeFixture();
    const captions = fixture.nativeElement.querySelectorAll('.stack-caption');

    expect(captions).toHaveLength(2);
    expect(captions[0].textContent).toContain('Top Layer');
    expect(captions[1].textContent).toContain('Base Layer');
  });

  it('says why the handles are gone rather than dropping them silently', () => {
    const { fixture, comp } = makeFixture();
    expect(
      fixture.nativeElement.querySelector('.stack-caption-hint').textContent
    ).toContain('drag to re-order');

    (comp as unknown as { filterText: string }).filterText = 'a';
    doFilterOf(comp);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('.stack-caption-hint').textContent
    ).toContain('clear the filter');
  });

  it('names the In view switch when that is what hides the handles', () => {
    const { fixture, comp } = makeFixture();
    (comp as unknown as { inViewOnly: boolean }).inViewOnly = true;
    doFilterOf(comp);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('.stack-caption-hint').textContent
    ).toContain('turn off In view');
  });

  it('names both filters when both hide the handles', () => {
    const { fixture, comp } = makeFixture();
    (comp as unknown as { inViewOnly: boolean }).inViewOnly = true;
    (comp as unknown as { filterText: string }).filterText = 'a';
    doFilterOf(comp);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('.stack-caption-hint').textContent
    ).toContain('turn off In view and clear the filter');
  });

  it('saves the choice when the user flips the In view switch', () => {
    const { fixture } = makeFixture();
    const app = TestBed.inject(AppFacade) as unknown as {
      config: { selections: { chartsInViewOnly: boolean } };
      saveConfig: ReturnType<typeof vi.fn>;
    };
    const inViewSwitch = fixture.debugElement
      .queryAll(By.css('mat-slide-toggle'))
      .find((t) => t.nativeElement.textContent.includes('In view'));

    inViewSwitch!.nativeElement.querySelector('button[role="switch"]').click();
    fixture.detectChanges();

    expect(app.config.selections.chartsInViewOnly).toBe(true);
    expect(app.saveConfig).toHaveBeenCalledTimes(1);
    expect(
      fixture.nativeElement.querySelector('.stack-caption-hint').textContent
    ).toContain('turn off In view');

    const reopened = TestBed.createComponent(ChartListComponent);
    reopened.detectChanges();
    expect(
      (reopened.componentInstance as unknown as { inViewOnly: boolean })
        .inViewOnly
    ).toBe(true);
  });
});

/**
 * The Time control on a chart-list row: offered only for time-varying charts,
 * it hands the chart to the service's palette; while the cached chart shows a
 * past frame the row says so, since a ticked chart drawing old weather is
 * otherwise indistinguishable from a live one.
 */
describe('ChartListComponent — Time control on temporal rows', () => {
  const T0 = '2026-09-18T12:00:00.000Z';
  let openChartTime: ReturnType<typeof vi.fn>;
  let cached: WritableSignal<FBCharts>;

  const temporal = (id: string, timeValue: string | null): FBChart =>
    [
      id,
      {
        name: id.toUpperCase(),
        type: 'tilelayer',
        time: { current: true, from: T0, to: T0 },
        timeValue
      } as never,
      true
    ] as FBChart;

  const makeFixture = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    const comp = fixture.componentInstance;
    fullListOf(comp).push(temporal('radar', null), chart('plain', 'PLAIN'));
    doFilterOf(comp);
    fixture.detectChanges();
    return { fixture, comp };
  };

  const timeButtons = (fixture: { nativeElement: unknown }) =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button')
    ).filter((b) => b.textContent?.includes('schedule'));

  beforeEach(() => {
    openChartTime = vi.fn();
    cached = signal<FBCharts>([temporal('radar', null)]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => [...list],
            setChartsOrder: vi.fn(),
            mapCharts: cached,
            chartIsTemporal: (c: FBChart) =>
              !!(c[1] as unknown as { time?: unknown })?.time,
            openChartTime
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent: signal(null),
            sIsFetching: signal(true),
            featureFlags: signal({ resourceGroups: false }),
            debug: vi.fn(),
            hostDef: { name: 'localhost' },
            data: { chartBounds: { show: false, charts: [] } },
            config: { selections: { chartsInViewOnly: false } }
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
  });

  it('offers the Time action on the temporal row only, opening the palette', () => {
    const { fixture } = makeFixture();
    const buttons = timeButtons(fixture);
    expect(buttons).toHaveLength(1);

    buttons[0].click();
    expect(openChartTime).toHaveBeenCalledTimes(1);
    expect(openChartTime.mock.calls[0][0][0]).toBe('radar');
  });

  it('marks the row while the cached chart shows a past frame', () => {
    const { fixture } = makeFixture();
    const host = fixture.nativeElement as HTMLElement;
    const marker = () =>
      Array.from(host.querySelectorAll('mat-icon')).find(
        (i) => i.textContent?.trim() === 'history'
      );
    expect(marker()).toBeUndefined();

    cached.set([temporal('radar', T0)]);
    fixture.detectChanges();
    const shown = marker();
    expect(shown).toBeDefined();
    expect(shown?.parentElement?.textContent).toContain('at ');

    cached.set([temporal('radar', null)]);
    fixture.detectChanges();
    expect(marker()).toBeUndefined();
    expect(timeButtons(fixture)).toHaveLength(1);
  });
});

/**
 * Two constructor effects — one on `selectedCharts`, one on `app.mapExtent()` —
 * both end in `doFilter()`, which writes the `filteredList` signal and then reads
 * it back (via `alignSelections()`). Tracked, that read made each effect a
 * dependent of the other's write: with the "In view" filter on, a single map move
 * ping-ponged them forever and Freeboard locked up on zoom/pan (#617).
 *
 * Both inputs must be present to reproduce it, so these tests use a real
 * component fixture (`setInput` needs a `ComponentRef`) with the template
 * overridden away — the loop is in the effects, not the view.
 *
 * `arrangeChartLayers` trips after a small number of calls so a regression fails
 * as an assertion rather than running the vitest worker out of memory.
 */
describe('ChartListComponent — "In view" filter does not loop on map move (#617)', () => {
  const RUNAWAY = 25;
  let filterRuns: number;
  let mapExtent: WritableSignal<number[]>;

  const makeComponent = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    fixture.componentRef.setInput('selectedCharts', ['a']);
    const comp = fixture.componentInstance;
    (comp as unknown as { fullList: FBCharts }).fullList.push(
      chart('a', 'Alpha'),
      chart('b', 'Bravo')
    );
    fixture.detectChanges();
    return { fixture, comp };
  };

  const setInViewOnly = (comp: ChartListComponent, on: boolean) =>
    (
      comp as unknown as { toggleInViewOnly: (c: boolean) => void }
    ).toggleInViewOnly(on);

  beforeEach(() => {
    filterRuns = 0;
    mapExtent = signal<number[]>([0, 0, 1, 1]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => {
              if (++filterRuns > RUNAWAY) {
                throw new Error('doFilter() ran away — effect feedback loop');
              }
              return [...list];
            }
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent,
            // true → initItems() bails out, leaving the seeded fullList alone
            sIsFetching: signal(true),
            debug: vi.fn(),
            data: { chartBounds: { show: false, charts: [] } },
            config: { selections: { chartsInViewOnly: false } },
            saveConfig: vi.fn()
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    // The loop lives in the constructor effects; the view is not needed.
    TestBed.overrideComponent(ChartListComponent, { set: { template: '' } });
  });

  it('re-filters once, not forever, when the map view changes', () => {
    const { fixture, comp } = makeComponent();
    // Charts carry no bounds, so they are treated as global and stay in view —
    // this is about how often the filter runs, not what it keeps.
    setInViewOnly(comp, true);
    fixture.detectChanges();
    filterRuns = 0;

    mapExtent.set([1, 1, 2, 2]);
    fixture.detectChanges();

    expect(filterRuns).toBe(1);
  });

  it('does not re-filter on a map view change while the filter is off', () => {
    const { fixture, comp } = makeComponent();
    setInViewOnly(comp, false);
    fixture.detectChanges();
    filterRuns = 0;

    mapExtent.set([1, 1, 2, 2]);
    fixture.detectChanges();

    expect(filterRuns).toBe(0);
  });
});

describe('ChartListComponent — "In view" filter is remembered', () => {
  let app: {
    mapExtent: WritableSignal<number[]>;
    sIsFetching: WritableSignal<boolean>;
    debug: ReturnType<typeof vi.fn>;
    data: { chartBounds: { show: boolean; charts: FBCharts } };
    config: { selections: { chartsInViewOnly: boolean } };
    saveConfig: ReturnType<typeof vi.fn>;
  };

  const inViewOnlyOf = (c: ChartListComponent) =>
    (c as unknown as { inViewOnly: boolean }).inViewOnly;

  const open = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    fixture.componentRef.setInput('selectedCharts', []);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  beforeEach(() => {
    app = {
      mapExtent: signal<number[]>([0, 0, 1, 1]),
      // true → initItems() bails out; the list content is not under test
      sIsFetching: signal(true),
      debug: vi.fn(),
      data: { chartBounds: { show: false, charts: [] } },
      config: { selections: { chartsInViewOnly: true } },
      saveConfig: vi.fn()
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: { arrangeChartLayers: (list: FBCharts) => [...list] }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        { provide: AppFacade, useValue: app },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    TestBed.overrideComponent(ChartListComponent, { set: { template: '' } });
  });

  it('opens with the filter as last saved', () => {
    expect(inViewOnlyOf(open())).toBe(true);

    app.config.selections.chartsInViewOnly = false;
    expect(inViewOnlyOf(open())).toBe(false);
  });

  it('lists only the charts in view once the charts have loaded', async () => {
    const inView = chart('inview', 'Here');
    inView[1].bounds = [0, 0, 1, 1];
    const away = chart('away', 'Elsewhere');
    away[1].bounds = [100, 50, 101, 51];
    app.sIsFetching.set(false);
    TestBed.overrideProvider(SKResourceService, {
      useValue: {
        arrangeChartLayers: (list: FBCharts) => [...list],
        listChartsFromServer: () => Promise.resolve([inView, away]),
        appendOSM: (list: FBCharts) => list,
        selectionClean: vi.fn()
      }
    });

    const comp = open();
    await vi.waitFor(() =>
      expect(filteredSignalOf(comp)().length).toBeGreaterThan(0)
    );

    expect(idsOf(filteredSignalOf(comp)())).toEqual(['inview']);
  });
});

describe('ChartListComponent — plugin layer settings button', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => [...list],
            mapCharts: signal([]),
            chartIsTemporal: () => false
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent: signal(null),
            sIsFetching: signal(true),
            featureFlags: signal({ resourceGroups: false }),
            debug: vi.fn(),
            hostDef: { name: 'localhost' },
            data: { chartBounds: { show: false, charts: [] } },
            config: { selections: { chartsInViewOnly: false } },
            saveConfig: vi.fn()
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    const panel = {
      id: 'cfg',
      title: 'Settings',
      type: 'iframe' as const,
      url: '/cfg.html'
    };
    TestBed.inject(OverlayRegistry).setDefinitions(
      ['with', 'without'].map((id) => ({
        extension: 'ext-a',
        extensionName: 'Ext A',
        def: {
          id,
          title: id,
          type: 'image' as const,
          runtime: 'renderer',
          ...(id === 'with' ? { configPanel: 'cfg' } : {})
        },
        panels: [panel]
      }))
    );
  });

  const rows = (fixture: ReturnType<typeof render>) =>
    [...fixture.nativeElement.querySelectorAll('.plugin-layers mat-card')].map(
      (card: Element) => ({
        title: card.querySelector('b')?.textContent,
        settings: card.querySelector('.plugin-layer-settings')
      })
    );

  const render = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('shows a settings button only for a layer with a usable config panel', () => {
    // rows list the top layer first
    expect(rows(render()).map((r) => [r.title, r.settings !== null])).toEqual([
      ['without', false],
      ['with', true]
    ]);
  });

  it('opens the layer’s config panel through the extension host', () => {
    const opener = vi.fn();
    TestBed.inject(OverlayRegistry).setConfigOpener(opener);
    const fixture = render();
    const row = rows(fixture).find((r) => r.title === 'with')!;
    (row.settings as HTMLElement).click();
    expect(opener).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'ext-a/with', configPanel: 'cfg' })
    );
  });
});

/**
 * With the split view's second chart pressed last and not synced, the list
 * acts on a chart with a view of its own: "In view" and the hidden-at-zoom
 * notice go by that view, not the main chart's.
 */
describe("ChartListComponent — the second chart's own view", () => {
  const bounded = (id: string, bounds: number[]): FBChart =>
    [id, { name: id, bounds, displayMinZoom: 9 } as never, true] as FBChart;
  const mapExtent = signal<number[]>([0, 0, 1, 1]);
  const mapZoom = signal(5);

  const open = () => {
    const split = TestBed.inject(SplitViewService);
    split.toggle();
    split.setSecondaryMap(new OlMap());
    split.rememberView(12, [20.5, 20.5], false);
    split.setSecondaryExtent([20, 20, 21, 21]);
    const fixture = TestBed.createComponent(ChartListComponent);
    fixture.componentRef.setInput('selectedCharts', ['near', 'far']);
    const comp = fixture.componentInstance;
    fullListOf(comp).push(
      bounded('near', [0.2, 0.2, 0.8, 0.8]),
      bounded('far', [20.2, 20.2, 20.8, 20.8])
    );
    (comp as unknown as { inViewOnly: boolean }).inViewOnly = true;
    fixture.detectChanges();
    doFilterOf(comp);
    return { fixture, comp, split };
  };
  const boundedOut = (comp: ChartListComponent, c: FBChart) =>
    (comp as unknown as { isBoundedOut: (c: FBChart) => boolean }).isBoundedOut(
      c
    );

  beforeEach(() => {
    localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => [...list],
            secondaryChartSelection: (): null => null
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent,
            mapZoom,
            MAP_ZOOM_EXTENT: { min: 2, max: 24 },
            sIsFetching: signal(true),
            debug: vi.fn(),
            data: { chartBounds: { show: false, charts: [] } },
            config: {
              map: { overZoomTiles: true },
              selections: { chartsInViewOnly: true, charts: ['near', 'far'] }
            },
            saveConfig: vi.fn()
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    TestBed.overrideComponent(ChartListComponent, { set: { template: '' } });
  });

  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it("lists the charts in the second chart's view", () => {
    const { comp } = open();
    expect(idsOf(filteredSignalOf(comp)())).toEqual(['far']);
  });

  it("lists the main chart's again while synced", () => {
    const { fixture, comp, split } = open();
    split.toggleSync();
    fixture.detectChanges();
    expect(idsOf(filteredSignalOf(comp)())).toEqual(['near']);
  });

  it('marks a chart hidden by the zoom of the chart it acts on', () => {
    const { comp, split } = open();
    const far = fullListOf(comp)[1];
    expect(boundedOut(comp, far)).toBe(false);

    split.toggleSync();
    expect(boundedOut(comp, far)).toBe(true);
  });
});

/**
 * In the split view the list's title names the pane it acts on by where it
 * is on screen, and a second chart with charts of its own can match the
 * main chart's again.
 */
describe('ChartListComponent — which pane the list acts on', () => {
  const display = { splitView: true };

  const open = () => {
    const fixture = TestBed.createComponent(ChartListComponent);
    fixture.detectChanges();
    return fixture;
  };
  const text = (fixture: { nativeElement: HTMLElement }, css: string) =>
    fixture.nativeElement.querySelector(css)?.textContent?.trim();
  const title = (fixture: { nativeElement: HTMLElement }) =>
    text(fixture, '.title-block div:nth-child(2)');
  const match = (fixture: { nativeElement: HTMLElement }) =>
    text(fixture, '.pane-match button');
  const secondPressed = () => {
    const split = TestBed.inject(SplitViewService);
    split.toggle();
    split.setSecondaryMap(new OlMap());
    split.activate('secondary');
    return split;
  };

  beforeEach(() => {
    localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY);
    display.splitView = true;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SKResourceService,
          useValue: {
            arrangeChartLayers: (list: FBCharts) => [...list],
            secondaryChartSelection: (): null => null,
            mapCharts: signal([]),
            chartIsTemporal: () => false
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resourceUpdate: signal({ path: '' }) }
        },
        {
          provide: AppFacade,
          useValue: {
            mapExtent: signal(null),
            mapZoom: signal(10),
            sIsFetching: signal(true),
            featureFlags: signal({ resourceGroups: false }),
            debug: vi.fn(),
            hostDef: { name: 'localhost' },
            data: { chartBounds: { show: false, charts: [] } },
            config: { display, selections: { chartsInViewOnly: false } },
            saveConfig: vi.fn()
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
  });

  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('is plain Charts without the split view', () => {
    expect(title(open())).toBe('Charts');
  });

  it('names the main chart by its side', () => {
    TestBed.inject(SplitViewService).toggle();
    expect(title(open())).toBe('Charts - left side');
  });

  it('names the second chart by its side, and offers to match the other', () => {
    const split = secondPressed();
    split.setCharts(['a']);
    const fixture = open();

    expect(title(fixture)).toBe('Charts - right side');
    expect(match(fixture)).toBe('Match left side');

    (
      fixture.nativeElement.querySelector(
        '.pane-match button'
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(split.ownCharts()).toBe(false);
    expect(match(fixture)).toBeUndefined();
  });

  it('follows a swap of the sides and stacked panes', () => {
    const split = secondPressed();
    split.setCharts(['a']);
    split.swapSides();
    const fixture = open();
    expect(title(fixture)).toBe('Charts - left side');
    expect(match(fixture)).toBe('Match right side');

    split.setPanelSize(400, 800);
    fixture.detectChanges();
    expect(title(fixture)).toBe('Charts - top');
    expect(match(fixture)).toBe('Match bottom');
  });

  it('starts the list below the match row while it shows', () => {
    const split = secondPressed();
    split.setCharts(['a']);
    const fixture = open();
    const list = () =>
      fixture.nativeElement.querySelector('.resources.charts') as HTMLElement;
    expect(list().classList).toContain('with-match');

    split.sameChartsAsMain();
    fixture.detectChanges();
    expect(list().classList).not.toContain('with-match');
  });

  it("offers no match while the second chart shows the main chart's", () => {
    secondPressed();
    expect(match(open())).toBeUndefined();
  });
});
