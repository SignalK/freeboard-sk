import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  CdkDrag,
  CdkDragHandle,
  CdkDragPlaceholder
} from '@angular/cdk/drag-drop';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import {
  MatBottomSheetRef,
  MAT_BOTTOM_SHEET_DATA
} from '@angular/material/bottom-sheet';

import { ActiveResourcePropertiesModal } from './active-resource-dialog';
import { AppFacade } from 'src/app/app.facade';
import { CourseService } from '../../course';
import { SKResourceService } from '../resources.service';
import { RouteBufferRegistry } from '../../plotterext/route-buffer.registry';
import { buildRoutePoints } from './route-reorder.util';

/**
 * The route points sheet lists the points in the order the route is stored,
 * and flags the one the active route is heading for. The Course API's
 * `pointIndex` counts in the order the route is followed (#871).
 */
describe('ActiveResourcePropertiesModal flagged route point', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
  const route = {
    name: 'Reverse test',
    feature: {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [24.95, 60.15],
          [24.955, 60.16],
          [24.95, 60.17],
          [24.955, 60.18]
        ]
      },
      properties: { coordinatesMeta: names.map((name) => ({ name })) }
    }
  };

  const flagged = (pointIndex: number, reverse: boolean) => {
    TestBed.configureTestingModule({
      providers: [
        ActiveResourcePropertiesModal,
        {
          provide: AppFacade,
          useValue: {
            data: {
              activeRoute: 'rte-1',
              activeRouteReversed: reverse,
              vessels: { self: { position: [24.95, 60.1712], heading: 0 } }
            },
            formatValueForDisplay: () => ''
          }
        },
        {
          provide: CourseService,
          useValue: { courseData: () => ({ pointIndex }) }
        },
        { provide: SKResourceService, useValue: {} },
        { provide: RouteBufferRegistry, useValue: {} },
        {
          provide: MatBottomSheetRef,
          useValue: { dismiss: (): void => undefined }
        },
        {
          provide: MAT_BOTTOM_SHEET_DATA,
          useValue: {
            title: 'Route Properties',
            type: 'route',
            resource: ['rte-1', route, false],
            noButtons: true
          }
        }
      ]
    });
    const modal = TestBed.inject(ActiveResourcePropertiesModal);
    modal.ngOnInit();
    const view = modal as unknown as {
      selIndex: () => number;
      pointMeta: Array<{ name: string }>;
    };
    return view.pointMeta[view.selIndex()]?.name;
  };

  it('flags the point being headed for on a route followed in reverse', () => {
    expect(flagged(0, true)).toBe('Delta');
    TestBed.resetTestingModule();
    expect(flagged(1, true)).toBe('Charlie');
  });

  it('flags the point being headed for on a route followed forwards', () => {
    expect(flagged(1, false)).toBe('Bravo');
  });

  it('flags no point when the course has no point index', () => {
    expect(flagged(-1, true)).toBeUndefined();
  });
});

/**
 * A route point's `coordinatesMeta` entry may reference a saved waypoint
 * (`{ href }`) instead of naming the point. The sheet lists such a point by the
 * waypoint's name, marked `*`, and names a point that has no name (#875).
 */
describe('ActiveResourcePropertiesModal point names', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const waypoints: Record<
    string,
    [string, { name: string; description: string }]
  > = {
    'wpt-1': ['wpt-1', { name: 'Harbour entrance', description: 'Red buoy' }]
  };

  const listed = (
    coordinatesMeta: Array<{
      name?: string;
      description?: string;
      href?: string;
    }>
  ) => {
    const route = {
      name: 'Harbour run',
      feature: {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [24.95, 60.15],
            [24.955, 60.16],
            [24.95, 60.17]
          ]
        },
        properties: { coordinatesMeta }
      }
    };
    TestBed.configureTestingModule({
      providers: [
        ActiveResourcePropertiesModal,
        {
          provide: AppFacade,
          useValue: {
            data: {
              activeRoute: null,
              activeRouteReversed: false,
              vessels: { self: { position: [24.95, 60.14], heading: 0 } }
            },
            formatValueForDisplay: () => ''
          }
        },
        {
          provide: CourseService,
          useValue: { courseData: () => ({ pointIndex: -1 }) }
        },
        {
          provide: SKResourceService,
          useValue: {
            fromCache: (collection: string, id: string) =>
              collection === 'waypoints' ? waypoints[id] : undefined
          }
        },
        { provide: RouteBufferRegistry, useValue: {} },
        {
          provide: MatBottomSheetRef,
          useValue: { dismiss: (): void => undefined }
        },
        {
          provide: MAT_BOTTOM_SHEET_DATA,
          useValue: {
            title: 'Route Properties',
            type: 'route',
            resource: ['rte-1', route, false],
            noButtons: true
          }
        }
      ]
    });
    const modal = TestBed.inject(ActiveResourcePropertiesModal);
    modal.ngOnInit();
    return (
      modal as unknown as {
        pointMeta: Array<{ name: string; description: string }>;
      }
    ).pointMeta;
  };

  it('lists a point that references a saved waypoint by the waypoint name', () => {
    const points = listed([
      { name: 'One' },
      { href: '/resources/waypoints/wpt-1' },
      { name: 'Three' }
    ]);
    expect(points.map((p) => p.name)).toEqual([
      'One',
      '* Harbour entrance',
      'Three'
    ]);
    expect(points[1].description).toBe('* Red buoy');
  });

  it('names a point that has no name', () => {
    const points = listed([
      { name: 'One' },
      { description: 'No name here' },
      { name: 'Three' }
    ]);
    expect(points.map((p) => p.name)).toEqual(['One', 'RtePt-002', 'Three']);
  });
});

const routeCoordinates = [
  [24.95, 60.15],
  [24.955, 60.16],
  [24.95, 60.17]
];

function mountRoutePoints(
  services: { skres?: object; routeBuffers?: object } = {},
  noButtons = true
) {
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AppFacade,
        useValue: {
          data: {
            activeRoute: null,
            vessels: { self: { position: [24.95, 60.1712], heading: 0 } }
          },
          formatValueForDisplay: () => ''
        }
      },
      { provide: CourseService, useValue: {} },
      { provide: SKResourceService, useValue: services.skres ?? {} },
      { provide: RouteBufferRegistry, useValue: services.routeBuffers ?? {} },
      {
        provide: MatBottomSheetRef,
        useValue: { dismiss: (): void => undefined }
      },
      {
        provide: MAT_BOTTOM_SHEET_DATA,
        useValue: {
          title: 'Route Properties',
          type: 'route',
          resource: [
            'rte-1',
            {
              name: 'Route points',
              feature: {
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: routeCoordinates },
                properties: {
                  coordinatesMeta: routeCoordinates.map((_, i) => ({
                    name: `P${i}`
                  }))
                }
              }
            },
            false
          ],
          noButtons
        }
      }
    ]
  });
  const fixture = TestBed.createComponent(ActiveResourcePropertiesModal);
  fixture.detectChanges();
  return fixture;
}

/**
 * A swipe over the route points has to scroll the list. Each point is a
 * `cdkDrag`; without a live handle a drag starts anywhere on the point and
 * claims the gesture, so on a touchscreen a swipe re-ordered points instead of
 * scrolling. Only the drag indicator may start a re-order.
 */
describe('ActiveResourcePropertiesModal re-order handles', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('re-orders a point only from its drag indicator', () => {
    const fixture = mountRoutePoints();

    const handles = fixture.debugElement.queryAll(By.directive(CdkDragHandle));
    expect(handles).toHaveLength(routeCoordinates.length);
    for (const h of handles) {
      expect(h.nativeElement.textContent).toContain('drag_indicator');
    }
  });
});

/**
 * While a point is dragged, the gap it will drop into is drawn as the styled
 * `.point-drop-placeholder` box. Without a live `*cdkDragPlaceholder` the CDK
 * falls back to cloning the dragged card, so the point shows twice (#990).
 */
describe('ActiveResourcePropertiesModal drop placeholder', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('gives each point the styled drop placeholder', () => {
    const fixture = mountRoutePoints();

    const placeholders = fixture.debugElement
      .queryAllNodes(By.directive(CdkDragPlaceholder))
      .map((n) => n.injector.get(CdkDragPlaceholder));
    expect(placeholders).toHaveLength(routeCoordinates.length);
    for (const p of placeholders) {
      const view = p.templateRef.createEmbeddedView(null);
      expect(
        (view.rootNodes[0] as HTMLElement).classList.contains(
          'point-drop-placeholder'
        )
      ).toBe(true);
      view.destroy();
    }
  });
});

/**
 * A re-order in the route Points sheet saves straight away, so Undo has to put
 * the previous order back and save it the same way: a PUT for a stored route,
 * the edit buffer for an unsaved draft (#596).
 */
describe('ActiveResourcePropertiesModal re-order undo', () => {
  beforeEach(() => TestBed.resetTestingModule());

  type Sheet = {
    points: number[][];
    pointMeta: Array<{ name: string }>;
    coordsMeta?: Array<{ name: string }>;
    data: {
      resource: [
        string,
        {
          feature: { properties: { coordinatesMeta: Array<{ name: string }> } };
        }
      ];
    };
    drop: (e: { previousIndex: number; currentIndex: number }) => void;
    undo: () => void;
    canUndo: () => boolean;
    onDocumentKeydown: (e: KeyboardEvent) => void;
  };

  const names = (sheet: Sheet) => ({
    points: sheet.points.map((p) => routeCoordinates.indexOf(p)),
    pointMeta: sheet.pointMeta.map((m) => m.name),
    coordinatesMeta: (sheet.coordsMeta ?? []).map((m) => m.name)
  });
  const routeMetaNames = (sheet: Sheet) =>
    sheet.data.resource[1].feature.properties.coordinatesMeta.map(
      (m) => m.name
    );
  const saves = (...results: boolean[]) => {
    const fn = vi.fn();
    for (const r of results) {
      fn.mockResolvedValueOnce(r);
    }
    return fn.mockResolvedValue(true);
  };
  /** Lets a mocked save finish, and the sheet act on its result. */
  const saveSettled = () => new Promise((resolve) => setTimeout(resolve));
  const original = {
    points: [0, 1, 2],
    pointMeta: ['P0', 'P1', 'P2'],
    coordinatesMeta: ['P0', 'P1', 'P2']
  };

  it('puts back and re-saves a stored route', async () => {
    const updateRouteCoords = saves();
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;
    const meta = sheet.data.resource[1].feature.properties.coordinatesMeta;

    sheet.drop({ previousIndex: 0, currentIndex: 2 });
    expect(names(sheet).points).toEqual([1, 2, 0]);
    expect(sheet.canUndo()).toBe(true);
    // The save changes the cached route, so it can put it back if the write
    // fails; the sheet leaves the route's own array alone.
    expect(routeMetaNames(sheet)).toEqual(['P0', 'P1', 'P2']);
    expect(
      updateRouteCoords.mock.calls[0][2].map((m: { name: string }) => m.name)
    ).toEqual(['P1', 'P2', 'P0']);
    await saveSettled();

    sheet.undo();
    expect(names(sheet)).toEqual(original);
    expect(sheet.data.resource[1].feature.properties.coordinatesMeta).toBe(
      meta
    );
    expect(routeMetaNames(sheet)).toEqual(['P0', 'P1', 'P2']);
    expect(updateRouteCoords).toHaveBeenCalledTimes(2);
    const [id, coords, coordsMeta] = updateRouteCoords.mock.calls[1];
    expect(id).toBe('rte-1');
    expect(coords).toEqual(routeCoordinates);
    expect(coordsMeta.map((m: { name: string }) => m.name)).toEqual([
      'P0',
      'P1',
      'P2'
    ]);
    expect(sheet.canUndo()).toBe(false);
  });

  it('puts back a draft route through its edit buffer', () => {
    const replace = vi.fn();
    const updateRouteCoords = saves();
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: () => ({ saved: false, dirty: true }), replace }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;

    sheet.drop({ previousIndex: 2, currentIndex: 0 });
    sheet.undo();

    expect(updateRouteCoords).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace.mock.calls[1][0]).toBe('rte-1');
    expect(replace.mock.calls[1][1]).toEqual(
      buildRoutePoints(
        routeCoordinates as never,
        sheet.data.resource[1].feature.properties.coordinatesMeta as never
      )
    );
    expect(names(sheet)).toEqual(original);
    expect(routeMetaNames(sheet)).toEqual(['P0', 'P1', 'P2']);
  });

  it("keeps a draft route's own metadata in the order its buffer has", () => {
    const fixture = mountRoutePoints({
      skres: {
        updateRouteCoords: saves(),
        fromCache: (): undefined => undefined
      },
      routeBuffers: {
        get: () => ({ saved: false, dirty: true }),
        replace: vi.fn()
      }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;

    sheet.drop({ previousIndex: 2, currentIndex: 0 });

    expect(routeMetaNames(sheet)).toEqual(['P2', 'P0', 'P1']);
  });

  it('shows the order again and drops the undo step when a re-order fails to save', async () => {
    const updateRouteCoords = saves(false);
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;

    sheet.drop({ previousIndex: 0, currentIndex: 2 });
    expect(names(sheet).points).toEqual([1, 2, 0]);
    await saveSettled();

    expect(names(sheet)).toEqual(original);
    expect(sheet.canUndo()).toBe(false);
    expect(routeMetaNames(sheet)).toEqual(['P0', 'P1', 'P2']);
  });

  it('keeps the undo step when an undo fails to save, so it can be tried again', async () => {
    const updateRouteCoords = saves(true, false);
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;

    sheet.drop({ previousIndex: 0, currentIndex: 2 });
    await saveSettled();
    sheet.undo();
    expect(names(sheet)).toEqual(original);
    await saveSettled();

    expect(names(sheet).points).toEqual([1, 2, 0]);
    expect(names(sheet).coordinatesMeta).toEqual(['P1', 'P2', 'P0']);
    expect(sheet.canUndo()).toBe(true);

    sheet.undo();
    await saveSettled();
    expect(names(sheet)).toEqual(original);
    expect(sheet.canUndo()).toBe(false);
    expect(updateRouteCoords).toHaveBeenCalledTimes(3);
  });

  it('takes no re-order or undo while a save is in progress', async () => {
    let finishSave: (saved: boolean) => void = () => undefined;
    const updateRouteCoords = saves(true).mockReturnValueOnce(
      new Promise<boolean>((resolve) => (finishSave = resolve))
    );
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;
    const undoButton = () =>
      fixture.debugElement
        .queryAll(By.css('button'))
        .find((b) => b.nativeElement.textContent.includes('undo'))
        ?.nativeElement as HTMLButtonElement | undefined;
    const dragsDisabled = () =>
      fixture.debugElement
        .queryAll(By.directive(CdkDrag))
        .map((d) => d.injector.get(CdkDrag).disabled);

    sheet.drop({ previousIndex: 0, currentIndex: 1 });
    await saveSettled();
    sheet.drop({ previousIndex: 1, currentIndex: 2 });
    fixture.detectChanges();
    expect(names(sheet).points).toEqual([1, 2, 0]);
    expect(undoButton()?.disabled).toBe(true);
    expect(dragsDisabled()).toEqual([true, true, true]);

    sheet.drop({ previousIndex: 0, currentIndex: 2 });
    sheet.undo();
    expect(names(sheet).points).toEqual([1, 2, 0]);
    expect(updateRouteCoords).toHaveBeenCalledTimes(2);

    // Only the re-order that failed is put back; the saved one can be undone.
    finishSave(false);
    await saveSettled();
    fixture.detectChanges();
    expect(names(sheet).points).toEqual([1, 0, 2]);
    expect(undoButton()?.disabled).toBe(false);
    expect(dragsDisabled()).toEqual([false, false, false]);

    sheet.undo();
    await saveSettled();
    expect(names(sheet)).toEqual(original);
    expect(sheet.canUndo()).toBe(false);
  });

  it('holds Start and Go to until the new order is saved', async () => {
    let finishSave: (saved: boolean) => void = () => undefined;
    const updateRouteCoords = saves(true).mockReturnValueOnce(
      new Promise<boolean>((resolve) => (finishSave = resolve))
    );
    const fixture = mountRoutePoints(
      {
        skres: { updateRouteCoords, fromCache: (): undefined => undefined },
        routeBuffers: { get: (): undefined => undefined }
      },
      false
    );
    const sheet = fixture.componentInstance as unknown as Sheet;
    const navigationDisabled = () =>
      fixture.debugElement
        .queryAll(By.css('button'))
        .map((b) => b.nativeElement as HTMLButtonElement)
        .filter((b) => b.textContent?.includes('near_me'))
        .map((b) => b.disabled);
    expect(navigationDisabled()).toEqual([false, false, false, false]);

    sheet.drop({ previousIndex: 0, currentIndex: 1 });
    await saveSettled();
    sheet.undo();
    fixture.detectChanges();
    expect(navigationDisabled()).toEqual([true, true, true, true]);

    finishSave(true);
    await saveSettled();
    fixture.detectChanges();
    expect(navigationDisabled()).toEqual([false, false, false, false]);
  });

  it('undoes several re-orders one at a time', async () => {
    const fixture = mountRoutePoints({
      skres: {
        updateRouteCoords: saves(),
        fromCache: (): undefined => undefined
      },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;

    sheet.drop({ previousIndex: 0, currentIndex: 1 });
    await saveSettled();
    sheet.drop({ previousIndex: 2, currentIndex: 0 });
    await saveSettled();
    expect(names(sheet).points).toEqual([2, 1, 0]);

    sheet.undo();
    await saveSettled();
    expect(names(sheet).points).toEqual([1, 0, 2]);
    expect(names(sheet).coordinatesMeta).toEqual(['P1', 'P0', 'P2']);
    expect(sheet.canUndo()).toBe(true);

    sheet.undo();
    expect(names(sheet)).toEqual(original);
    expect(sheet.canUndo()).toBe(false);
  });

  it('shows Undo only after a re-order, and Ctrl-Z uses it', async () => {
    const updateRouteCoords = saves();
    const fixture = mountRoutePoints({
      skres: { updateRouteCoords, fromCache: (): undefined => undefined },
      routeBuffers: { get: (): undefined => undefined }
    });
    const sheet = fixture.componentInstance as unknown as Sheet;
    const undoButton = () =>
      fixture.debugElement
        .queryAll(By.css('button'))
        .find((b) => b.nativeElement.textContent.includes('undo'));
    const ctrlZ = () =>
      new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        cancelable: true
      });

    expect(undoButton()).toBeUndefined();
    const ignored = ctrlZ();
    document.dispatchEvent(ignored);
    expect(ignored.defaultPrevented).toBe(false);
    expect(updateRouteCoords).not.toHaveBeenCalled();

    sheet.drop({ previousIndex: 1, currentIndex: 1 });
    expect(sheet.canUndo()).toBe(false);

    sheet.drop({ previousIndex: 0, currentIndex: 2 });
    await saveSettled();
    fixture.detectChanges();
    expect(undoButton()).toBeDefined();

    const handled = ctrlZ();
    document.dispatchEvent(handled);
    expect(handled.defaultPrevented).toBe(true);
    expect(names(sheet)).toEqual(original);
    fixture.detectChanges();
    expect(undoButton()).toBeUndefined();
  });
});
