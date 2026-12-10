import { signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Collection, Feature, Map as OlMap } from 'ol';
import { LineString } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import { FeatureLike } from 'ol/Feature';

import { FBMapComponent } from './fb-map.component';
import { WORLD_WIDTH_3857 } from './route-extend';

// A bare prototype instance, as in fb-map.zone-edit-click.spec.ts: the tap
// handlers read a few services, and a TestBed fixture would import the whole map.
const bareComponent = (secondPane: OlMap | null) => {
  const cmp = Object.create(FBMapComponent.prototype);
  cmp.app = {
    data: { map: {} },
    config: { map: { popoverMulti: false }, display: { statusBar: {} } },
    uiCtrl: () => ({ suppressContextMenu: false }),
    debug: (): void => undefined
  };
  cmp.mapInteract = {
    pick: (): null => null,
    isMeasuring: () => false,
    isDrawing: () => false,
    isModifying: () => false,
    isBoxSelecting: () => false,
    draw: { features: new Collection(), forSave: {} }
  };
  cmp.s57Features = {};
  cmp.zoneEdit = { edit: (): void => undefined };
  cmp.overlay = signal({ show: false });
  cmp.pointerType = 'mouse';
  cmp.cursorHidden = signal(false);
  cmp.cursorInfo = signal(null);
  cmp.popoverMap = signal(undefined);
  cmp.pinMap = signal(undefined);
  cmp.bearingMap = signal(undefined);
  cmp.menuZoom = signal(0);
  cmp.splitView = {
    secondaryMap: signal(secondPane),
    activate: vi.fn(),
    zoom: (): null => null,
    synced: () => false
  };
  cmp.mapZoomLevel = signal(10);
  // Stands in for a tap on a feature: it opens that feature's popover.
  cmp.processMapClick = vi.fn(() => cmp.formatPopover('s57.x', [23.5, 60.1]));
  cmp.pinCursorAtTap = vi.fn();
  cmp.mouse = signal({ pixel: null, coords: [0, 0], xy: null });
  cmp.updateCursorInfo = vi.fn();
  cmp.plotterExt = {
    addableCellAt: (): null => null,
    actionsFor: (): unknown[] => []
  };
  return cmp;
};

const tap = {
  features: [] as FeatureLike[],
  lonlat: [23.5, 60.1],
  worldOffset: 0
};
const paneTap = (map: OlMap, event = tap) => ({
  kind: 'click',
  event,
  map,
  pressedAt: Date.now()
});

describe('FBMapComponent: taps on the split view second pane', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('handles the tap as its own and opens the popover in that pane', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);

    cmp.onSecondaryTap(paneTap(pane));

    expect(cmp.processMapClick).toHaveBeenCalledWith(tap);
    expect(cmp.popoverPane()).toBe(pane);
  });

  it('opens popovers on the main chart again after a tap there', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.onSecondaryTap(paneTap(pane));

    cmp.onMapSingleClick(tap);

    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('keeps an open popover in its pane when a tap opens nothing', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.app.config.map.popoverMulti = true;
    cmp.onSecondaryTap(paneTap(pane));
    // A tap in open water on the main chart opens no popover.
    cmp.processMapClick = vi.fn();

    cmp.onMapSingleClick(tap);

    expect(cmp.popoverPane()).toBe(pane);
  });

  it('opens a feature picked from a list where the list was, after other taps', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.app.config.map.popoverMulti = true;
    // The list opens on the pane, in its copy of the world one to the east.
    cmp.onSecondaryTap(
      paneTap(pane, { ...tap, worldOffset: WORLD_WIDTH_3857 })
    );
    // A tap in open water on the main chart leaves the list open.
    cmp.processMapClick = vi.fn();
    cmp.onMapSingleClick(tap);

    cmp.featureListSelection({ id: 's57.y', coord: [23.6, 60.1] });

    expect(cmp.popoverPane()).toBe(pane);
    expect(cmp.overlay().worldOffset).toBe(WORLD_WIDTH_3857);
  });

  it('keeps an open popover on its chart when a pane tap opens none', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.app.config.map.popoverMulti = true;
    cmp.onMapSingleClick(tap);
    // A tap on the anchor goes straight to Modify, which has nothing to edit.
    cmp.processMapClick = vi.fn(() =>
      cmp.formatPopover('anchor', [23.5, 60.1])
    );

    cmp.onSecondaryTap(paneTap(pane));

    expect(cmp.overlay().show).toBe(true);
    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('opens a route made from a track where the track was, after other taps', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.app.config.map.popoverMulti = true;
    cmp.app.useInfoPanel = () => false;
    cmp.infoPanel = { opened: () => false };
    cmp.routeBuffers = { create: () => ({ routeId: 'r1' }) };
    cmp.getUnsavedRouteBuffer = () => ({});
    cmp.bufferToFBRoute = () => ['r1', { name: 'Track of T' }];
    // The track's popover is on the main chart...
    cmp.overlay.set({
      show: true,
      type: 'trackHistory',
      position: [23.5, 60.1],
      worldOffset: 0,
      trackHistory: {
        name: 'T',
        route: [
          [23.4, 60.1],
          [23.6, 60.1]
        ]
      }
    });
    // ...and a tap in open water on the pane, one world east, leaves it open.
    cmp.processMapClick = vi.fn();
    cmp.onSecondaryTap(
      paneTap(pane, { ...tap, worldOffset: WORLD_WIDTH_3857 })
    );

    cmp.routeFromTrack();

    expect(cmp.overlay()).toMatchObject({ type: 'route', worldOffset: 0 });
    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('opens popovers on the main chart again once the pane has closed', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.onSecondaryTap(paneTap(pane));

    cmp.splitView.secondaryMap.set(null);

    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('opens the Measure label on the main chart once a pane popover is hidden', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.onSecondaryTap(paneTap(pane));
    // A tap in open water on the main chart hides the popover.
    cmp.processMapClick = vi.fn();
    cmp.onMapSingleClick(tap);
    expect(cmp.overlay().show).toBe(false);

    cmp.onMeasureStart({
      feature: new Feature(
        new LineString([fromLonLat([23.5, 60.1]), fromLonLat([23.6, 60.1])])
      )
    });

    expect(cmp.overlay()).toMatchObject({ show: true, type: 'measure' });
    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('leaves the tap where it was when the pane menu cannot open', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.contextMenu = { openMenu: vi.fn() };
    cmp.overlay.set({ show: true });

    cmp.onSecondaryTap({
      kind: 'contextmenu',
      event: { clientX: 300, clientY: 200, preventDefault: vi.fn() },
      features: [],
      lonlat: [23.5, 60.1],
      worldOffset: WORLD_WIDTH_3857,
      map: pane,
      zoom: 15
    });

    expect(cmp.contextMenu.openMenu).not.toHaveBeenCalled();
    // A popover picked next from the open list still opens on the main chart.
    cmp.formatPopover('s57.x', [23.5, 60.1]);
    expect(cmp.popoverPane()).toBeUndefined();
  });

  it('lets go of everything it showed on the pane when the pane closes', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.cursorPin = { release: vi.fn() };
    cmp.olMap = {
      getMap: () => ({ getView: () => ({ getCenter: () => [1000, 0] }) })
    };
    cmp.mapInteract.bearingDistance = signal({
      origin: [23.4, 60.1],
      target: [23.5, 60.1],
      fixed: true,
      worldOffset: WORLD_WIDTH_3857
    });
    cmp.onSecondaryTap(paneTap(pane));
    cmp.pinMap.set(pane);
    cmp.bearingMap.set(pane);

    cmp.onPaneChanged(null);

    expect(cmp.overlay().show).toBe(false);
    expect(cmp.popoverPane()).toBeUndefined();
    expect(cmp.pinMap()).toBeUndefined();
    expect(cmp.cursorPin.release).toHaveBeenCalled();
    expect(cmp.bearingMap()).toBeUndefined();
    // Into the world copy the main chart shows, not the one the pane did.
    expect(cmp.mapInteract.bearingDistance().worldOffset).toBe(0);
    expect(cmp.clickMap).toBeUndefined();
  });

  it('times the tap from the press on the pane', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.pointerDownAt = 0;

    cmp.onSecondaryTap({ ...paneTap(pane), pressedAt: 12345 });

    expect(cmp.pointerDownAt).toBe(12345);
  });

  it('opens the chart menu for the pressed point, wherever the pointer was', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.mouse = signal({ pixel: null, coords: [0, 0], xy: null });
    cmp.contextMenu = { openMenu: vi.fn(), closeMenu: vi.fn(), menuData: null };
    cmp.contextMenuPosition = { x: '0px', y: '0px' };
    cmp.modifyMode = false;
    const backdrop = document.createElement('div');
    backdrop.className = 'cdk-overlay-backdrop';
    document.body.appendChild(backdrop);
    const event = { clientX: 300, clientY: 200, preventDefault: vi.fn() };

    cmp.onSecondaryTap({
      kind: 'contextmenu',
      event,
      features: [],
      lonlat: [23.5, 60.1],
      worldOffset: 0,
      map: pane,
      zoom: 15
    });

    expect(cmp.contextMenu.openMenu).toHaveBeenCalled();
    // "Add Note here" goes by the zoom of the pane the menu opened on.
    expect(cmp.menuZoom()).toBe(15);
    expect(cmp.contextMenu.menuData).toEqual({
      item: [23.5, 60.1],
      host: true,
      ext: []
    });
    expect(cmp.contextMenuPosition).toEqual({ x: '300px', y: '200px' });
    expect(cmp.app.data.map.atClick.lonlat).toEqual([23.5, 60.1]);
  });

  it('shows a Bearing & Distance from the pane menu in that pane', () => {
    const pane = new OlMap();
    const cmp = bareComponent(pane);
    cmp.mapInteract.showBearingDistanceFromVessel = vi.fn();
    cmp.onMapRightClick(tap, pane);

    cmp.onContextMenuAction('bearing_dist', [23.5, 60.1]);

    expect(cmp.bearingPane()).toBe(pane);
  });
});

describe('FBMapComponent: Modify picked on the second pane', () => {
  // A route around 23.5E, picked in the pane's copy of the world one to the east.
  const route = () =>
    new Feature(
      new LineString([fromLonLat([23.4, 60.1]), fromLonLat([23.6, 60.1])])
    );
  const editable = (pane: OlMap, worldOffset: number) => {
    const cmp = bareComponent(pane);
    const feature = route();
    cmp.mapInteract.draw = {
      features: new Collection([feature]),
      forSave: {}
    };
    cmp.mapInteract.startModifying = vi.fn();
    cmp.routeBuffers = { has: () => false };
    cmp.mapCenterPositon = signal([0, 0]);
    cmp.movingMap = false;
    cmp.onSecondaryTap(paneTap(pane, { ...tap, worldOffset }));
    cmp.overlay.set({ show: true, position: [23.5, 60.1], type: 'waypoint' });
    return { cmp, feature };
  };

  it('brings the main chart to the feature', () => {
    const { cmp } = editable(new OlMap(), 0);

    cmp.modifyFeature();

    expect(cmp.mapCenterPositon()).toEqual([23.5, 60.1]);
  });

  it('edits in the primary world, where the main chart is centred', () => {
    const { cmp, feature } = editable(new OlMap(), WORLD_WIDTH_3857);
    const before = feature.getGeometry()?.getExtent();

    cmp.modifyFeature();

    expect(feature.getGeometry()?.getExtent()).toEqual(before);
  });

  it('makes the main chart active, at least as close in as the pane', () => {
    const { cmp } = editable(new OlMap(), 0);
    cmp.app.config.map.zoomLevel = 10;
    cmp.splitView.zoom = () => 15;

    cmp.modifyFeature();

    expect(cmp.splitView.activate).toHaveBeenCalledWith('main');
    expect(cmp.mapZoomLevel()).toBe(15);
    expect(cmp.app.config.map.zoomLevel).toBe(15);
  });

  it("keeps the main chart's zoom while synced, whatever the pane had set aside", () => {
    const { cmp } = editable(new OlMap(), 0);
    cmp.app.config.map.zoomLevel = 10;
    cmp.splitView.zoom = () => 15;
    cmp.splitView.synced = () => true;

    cmp.modifyFeature();

    expect(cmp.mapZoomLevel()).toBe(10);
    expect(cmp.app.config.map.zoomLevel).toBe(10);
  });

  it('makes the main chart active before it stops following, so keys go to it', () => {
    const { cmp } = editable(new OlMap(), 0);
    cmp.movingMap = true;
    const active = signal('secondary');
    cmp.splitView.activate = (pane: string) => active.set(pane);
    let activeWhenFollowStops: string | undefined;
    cmp.exitMovingMap = { emit: () => (activeWhenFollowStops = active()) };

    cmp.modifyFeature();

    expect(activeWhenFollowStops).toBe('main');
  });

  it('centres on the tapped point for a feature with no popover', () => {
    const pane = new OlMap();
    const { cmp } = editable(pane, 0);
    cmp.overlay.set({ show: false, position: [0, 0] });

    cmp.modifyFeature('anchor', [23.55, 60.12]);

    expect(cmp.mapCenterPositon()).toEqual([23.55, 60.12]);
  });
});

// Move from a resource's details (info panel or dialog) runs after the
// popover closed, which forgets the pane it was on: the map restores the tap's
// pane and world copy, so a feature tapped on the second pane is edited on the
// main chart as it is from the popover (#1479).
describe('FBMapComponent: Move from the details of a tapped feature', () => {
  const route = () =>
    new Feature(
      new LineString([fromLonLat([23.4, 60.1]), fromLonLat([23.6, 60.1])])
    );
  const tappedOn = (pane: OlMap, onPane: boolean, worldOffset: number) => {
    const cmp = bareComponent(pane);
    const feature = route();
    cmp.mapInteract.draw = { features: new Collection([feature]), forSave: {} };
    cmp.mapInteract.startModifying = vi.fn();
    cmp.routeBuffers = { has: () => false };
    cmp.mapCenterPositon = signal([0, 0]);
    cmp.movingMap = false;
    const event = { ...tap, worldOffset };
    if (onPane) {
      cmp.onSecondaryTap(paneTap(pane, event));
    } else {
      cmp.onMapSingleClick(event);
    }
    cmp.overlay.set({
      ...cmp.overlay(),
      show: true,
      position: [23.5, 60.1],
      type: 'note',
      worldOffset
    });
    // the details open: the popover closes
    cmp.popoverClosed();
    return { cmp, feature };
  };

  it('brings the main chart to a feature tapped on the second pane', () => {
    const { cmp, feature } = tappedOn(new OlMap(), true, WORLD_WIDTH_3857);
    const before = feature.getGeometry()?.getExtent().slice();

    cmp.moveTappedFeature();

    expect(cmp.splitView.activate).toHaveBeenCalledWith('main');
    expect(cmp.mapCenterPositon()).toEqual([23.5, 60.1]);
    // edited in the primary world, where the main chart is centred
    expect(feature.getGeometry()?.getExtent()).toEqual(before);
    expect(cmp.mapInteract.startModifying).toHaveBeenCalled();
  });

  it("edits a feature tapped on the main chart in that tap's world copy", () => {
    const { cmp, feature } = tappedOn(new OlMap(), false, WORLD_WIDTH_3857);
    const before = feature.getGeometry()?.getExtent().slice() as number[];
    // a later tap elsewhere doesn't move the edit
    cmp.clickMercX = 0;

    cmp.moveTappedFeature();

    expect(cmp.splitView.activate).not.toHaveBeenCalled();
    expect(feature.getGeometry()?.getExtent()[0]).toBeCloseTo(
      before[0] + WORLD_WIDTH_3857
    );
  });

  it('offers no Move once the pane the feature was tapped on closes', () => {
    const pane = new OlMap();
    const { cmp } = tappedOn(pane, true, 0);
    cmp.splitView.secondaryMap.set(null);

    cmp.onPaneChanged(null);

    expect(cmp.mapInteract.draw.features).toBeNull();
  });
});

describe('FBMapComponent: layers shown from some zoom on, with the chart split', () => {
  it('keeps the notes layer while either pane is zoomed in for notes', () => {
    const cmp = bareComponent(new OlMap());
    cmp.app.config.ui = { showNotes: true };
    cmp.app.config.resources = { notes: { minZoom: 12 } };

    cmp.paneZoomMax = () => 13;
    expect(cmp.notesShown()).toBe(true);
    cmp.paneZoomMax = () => 11;
    expect(cmp.notesShown()).toBe(false);
  });

  it('hides such a layer below its zoom on each map, that zoom included', () => {
    const cmp = bareComponent(null);
    cmp.zoomGates = new Map();

    const gate = cmp.shownFrom(12);

    expect(gate.minZoom).toBeLessThan(12);
    expect(gate.minZoom).toBeGreaterThan(11.99);
    // The same object every time, so the layer is not updated on every check.
    expect(cmp.shownFrom(12)).toBe(gate);
  });
});

describe('FBMapComponent: the position readout with the split view open', () => {
  it('follows the pointer over the second pane, keeping its own for the menu', () => {
    const cmp = bareComponent(new OlMap());
    cmp.mouse = signal({ pixel: [10, 20], xy: [1000, 2000], coords: [23, 60] });
    cmp.updateCursorInfo = vi.fn();

    // a pointer over a world copy east of the primary world
    cmp.onSecondaryPointer([383.5, 60.1]);

    expect(cmp.mouse()).toEqual({
      pixel: [10, 20],
      xy: [1000, 2000],
      coords: [23.5, 60.1]
    });
    // Bearing, distance and ETA go with the position shown.
    expect(cmp.updateCursorInfo).toHaveBeenCalledWith([23.5, 60.1]);
  });
});
