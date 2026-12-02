import { describe, it, expect } from 'vitest';
import {
  WAYPOINT_CATEGORIES,
  getAisIcon,
  getResourceIcon,
  selListWaypointIcons,
  setSymbolRegistry,
  waypointCategory
} from './app.icons';
import { SKWaypoint } from '../skresources/resource-classes';
import type { WaypointResource } from 'src/app/types';

// The AIS list and the vessel properties dialog show this icon (#1236).
describe('getAisIcon', () => {
  it('returns the fishing icon for AIS type 30', () => {
    expect(getAisIcon(30).svgIcon).toBe('ais_fishing');
  });

  it('returns the type 30 icon for sailing and pleasure craft', () => {
    expect(getAisIcon(36).svgIcon).toBe('ais_active');
    expect(getAisIcon(37).svgIcon).toBe('ais_active');
  });

  it('returns the special craft icon for towing, dredging, diving and military vessels', () => {
    for (const t of [31, 32, 33, 34, 35]) {
      expect(getAisIcon(t).svgIcon).toBe('ais_special');
    }
  });

  it('buckets other types by tens', () => {
    expect(getAisIcon(74).svgIcon).toBe('ais_cargo');
  });
});

describe('waypoint type lookups', () => {
  const wpt = (type: string) =>
    new SKWaypoint({
      type,
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [0, 0] },
        properties: {}
      }
    } as unknown as WaypointResource);

  it('matches a legacy mixed-case built-in type to its built-in icon', () => {
    expect(getResourceIcon('waypoints', wpt('pseudoAtoN')).svgIcon).toBe(
      'pseudoaton'
    );
  });

  it('shows the default waypoint icon for an unrecognised type', () => {
    expect(getResourceIcon('waypoints', wpt('custom:marina')).svgIcon).toBe(
      'waypoint'
    );
  });

  it('puts a type in its category case-insensitively, anything else under waypoint', () => {
    expect(waypointCategory('Start-Pin')).toBe('start-pin');
    expect(waypointCategory('custom:marina')).toBe('waypoint');
    expect(waypointCategory(undefined)).toBe('waypoint');
  });

  it('lists the same categories the waypoint dialog offers', () => {
    expect(Object.keys(selListWaypointIcons())).toEqual([
      ...WAYPOINT_CATEGORIES
    ]);
  });

  it('resolves a symbol chosen for a waypoint whose type it does not know', () => {
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) =>
        ref === 'acme:fuel' ? { svgIcon: 'sym-acme-fuel' } : null,
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => []
    });
    try {
      const w = wpt('custom:marina');
      w.feature.properties = { skIcon: 'acme:fuel' };
      expect(getResourceIcon('waypoints', w).svgIcon).toBe('sym-acme-fuel');
    } finally {
      setSymbolRegistry(null);
    }
  });
});
