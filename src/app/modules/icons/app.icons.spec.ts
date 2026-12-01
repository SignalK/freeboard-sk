import { describe, it, expect } from 'vitest';
import { getAisIcon, getResourceIcon, waypointTypeKey } from './app.icons';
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

  it('keys a type case-insensitively', () => {
    expect(waypointTypeKey('Start-Pin')).toBe('start-pin');
    expect(waypointTypeKey(undefined)).toBe('');
  });
});
