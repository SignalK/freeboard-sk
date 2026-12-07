import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { Collection, Feature } from 'ol';
import { Point, Polygon } from 'ol/geom';
import { fromLonLat } from 'ol/proj';

import { FBMapComponent } from './fb-map.component';
import { SKWaypoint } from '../skresources/resource-classes';
import { RouteBufferRegistry } from '../plotterext/route-buffer.registry';

// A click on a waypoint that lies inside a region lists both to pick from
// (#1513). The waypoint's entry carries the symbol it is drawn with, not a
// generic pin. Exercised on a bare prototype instance, as in
// fb-map.overlay-features.spec.ts.

const waypoint = (props: Record<string, unknown>, type?: string) =>
  new SKWaypoint({
    name: 'Sombrero Reef',
    type,
    feature: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-81.11, 24.63] },
      properties: props
    }
  } as never);

const bareComponent = (wpt: SKWaypoint) => {
  const cmp = Object.create(FBMapComponent.prototype);
  cmp.app = {
    data: { map: {}, atons: new Map() },
    config: { map: { popoverMulti: false }, display: { statusBar: {} } },
    uiCtrl: signal({ suppressContextMenu: false }),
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
  cmp.zoneEdit = { edit: (): null => null };
  cmp.overlay = signal({ show: false });
  cmp.popoverMap = signal(undefined);
  cmp.menuZoom = signal(0);
  cmp.mapZoomLevel = signal(10);
  cmp.modifyMode = false;
  cmp.clickWorldOffset = 0;
  cmp.mouse = signal({ pixel: [10, 10], coords: [-81.11, 24.63], xy: [1, 1] });
  cmp.contextMenu = { openMenu: vi.fn(), closeMenu: vi.fn(), menuData: null };
  cmp.contextMenuPosition = { x: '0px', y: '0px' };
  cmp.infoPanel = { opened: () => false };
  cmp.skres = {
    fromCache: (type: string, id: string) =>
      type === 'waypoints' && id === 'w1' ? ['w1', wpt] : undefined
  };
  cmp.routeBuffers = new RouteBufferRegistry();
  cmp.dfeat = { self: { name: 'Self', position: [0, 0] }, ais: new Map() };
  cmp.modifyFeature = vi.fn();
  cmp.plotterExt = {
    addableCellAt: (): null => null,
    actionsFor: (): [] => [],
    invokeAction: vi.fn(),
    overlays: { entry: (): undefined => undefined }
  };
  return cmp;
};

const wptFeature = () => {
  const f = new Feature(new Point(fromLonLat([-81.11, 24.63])));
  f.setId('waypoint.w1');
  return f;
};

const regionFeature = () => {
  const ring = [
    [-81.2, 24.5],
    [-81.0, 24.5],
    [-81.0, 24.7],
    [-81.2, 24.5]
  ].map((c) => fromLonLat(c));
  const f = new Feature(new Polygon([ring]));
  f.setId('region.r1');
  f.set('name', 'Sanctuary Preservation Area');
  return f;
};

const listedWaypointIcon = (wpt: SKWaypoint) => {
  const cmp = bareComponent(wpt);
  cmp.processMapClick({
    features: [wptFeature(), regionFeature()],
    overlayHits: [],
    lonlat: [-81.11, 24.63],
    worldOffset: 0
  });
  const po = cmp.overlay();
  expect(po.type).toBe('list');
  return po.content.find((f: { id: string }) => f.id === 'waypoint.w1').icon;
};

describe('FBMapComponent: waypoint entry in the feature pick list', () => {
  it('shows the symbol named by the waypoint’s skIcon', () => {
    expect(listedWaypointIcon(waypoint({ skIcon: 'whale' }))).toMatchObject({
      svgIcon: 'whale'
    });
  });

  it('shows its type’s icon when it names no skIcon', () => {
    expect(listedWaypointIcon(waypoint({}, 'pseudoaton'))).toMatchObject({
      svgIcon: 'pseudoaton'
    });
  });

  it('shows the plain waypoint symbol for a typeless waypoint', () => {
    expect(listedWaypointIcon(waypoint({}))).toMatchObject({
      svgIcon: 'waypoint'
    });
  });
});
