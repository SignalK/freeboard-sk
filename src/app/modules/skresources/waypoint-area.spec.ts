import { describe, expect, it } from 'vitest';

import {
  LARGE_PROVIDER_COUNT,
  MAX_AREA_RADIUS,
  MIN_AREA_RADIUS,
  alwaysLoadedWaypointIds,
  areaQuery,
  areaToLoad,
  classifyProbe,
  isWaypointValue,
  loadModeOf,
  probeQuery,
  waypointIdOf
} from './waypoint-area';
import type { FBRoute } from '../../types/resources/freeboard';

describe('waypoint area loading', () => {
  describe('provider classification', () => {
    it('loads a provider in full when the probe returns at most N', () => {
      expect(classifyProbe(0)).toBe('full');
      expect(classifyProbe(LARGE_PROVIDER_COUNT)).toBe('full');
    });

    it('loads a provider by area when the probe returns more than N', () => {
      expect(classifyProbe(LARGE_PROVIDER_COUNT + 1)).toBe('area');
    });

    it('loads a provider by area when it rejects a list with no area', () => {
      expect(classifyProbe('rejected')).toBe('area');
    });

    it('lets the override win over what was detected', () => {
      expect(loadModeOf('area', 'full')).toBe('full');
      expect(loadModeOf('full', 'area')).toBe('area');
      expect(loadModeOf('area', 'auto')).toBe('area');
      expect(loadModeOf('full', undefined)).toBe('full');
    });

    it('loads a provider in full until it has been probed', () => {
      expect(loadModeOf(undefined, 'auto')).toBe('full');
    });
  });

  describe('queries', () => {
    it('probes one provider for one more than N', () => {
      expect(probeQuery('synth-big')).toBe(
        `provider=synth-big&limit=${LARGE_PROVIDER_COUNT + 1}`
      );
    });

    it('asks one provider for a square around the centre, in whole metres', () => {
      expect(
        areaQuery('my provider', { center: [-80.5, 24.8], radius: 37040.2 })
      ).toBe('provider=my%20provider&position=[-80.5,24.8]&distance=37041');
    });
  });

  describe('when to load an area', () => {
    const view = (
      center: [number, number],
      zoom = 12,
      halfDiagonal = 20000
    ) => ({
      center,
      zoom,
      halfDiagonal
    });

    it('loads around the centre when nothing is loaded yet', () => {
      expect(areaToLoad(view([-80, 25]), null, 10)).toEqual({
        center: [-80, 25],
        radius: 40000
      });
    });

    it('asks for at least the minimum radius at a high zoom', () => {
      expect(areaToLoad(view([-80, 25], 17, 300), null, 10)?.radius).toBe(
        MIN_AREA_RADIUS
      );
    });

    it('loads nothing below the minimum zoom', () => {
      expect(areaToLoad(view([-80, 25], 9), null, 10)).toBeNull();
    });

    it('loads nothing while the centre has moved less than half the radius', () => {
      const loaded = { center: [-80, 25] as [number, number], radius: 40000 };
      // ~0.15 degrees of latitude is ~16.7 km
      expect(areaToLoad(view([-80, 25.15]), loaded, 10)).toBeNull();
    });

    it('loads again once the centre has moved half the radius', () => {
      const loaded = { center: [-80, 25] as [number, number], radius: 40000 };
      // ~0.2 degrees of latitude is ~22.2 km
      expect(areaToLoad(view([-80, 25.2]), loaded, 10)).toEqual({
        center: [-80, 25.2],
        radius: 40000
      });
    });

    it('loads again on a zoom out past what the loaded area covers', () => {
      const loaded = { center: [-80, 25] as [number, number], radius: 40000 };
      expect(areaToLoad(view([-80, 25], 11, 40000), loaded, 10)).toEqual({
        center: [-80, 25],
        radius: 80000
      });
    });

    it('asks for at most the maximum radius on a wide view', () => {
      const wide = view([-80, 25], 10, 150000);
      expect(areaToLoad(wide, null, 10)?.radius).toBe(MAX_AREA_RADIUS);
      // Already loaded at the maximum: zooming out further loads nothing.
      const loaded = {
        center: [-80, 25] as [number, number],
        radius: MAX_AREA_RADIUS
      };
      expect(areaToLoad(view([-80, 25], 10, 300000), loaded, 10)).toBeNull();
    });

    it('does not load on a zoom back up through the gate over a loaded area', () => {
      const loaded = { center: [-80, 25] as [number, number], radius: 40000 };
      expect(areaToLoad(view([-80, 25], 9), loaded, 10)).toBeNull();
      expect(areaToLoad(view([-80, 25], 12), loaded, 10)).toBeNull();
    });

    it('loads on a zoom back up through the gate after panning away', () => {
      const loaded = { center: [-80, 25] as [number, number], radius: 40000 };
      expect(areaToLoad(view([-81, 25], 9), loaded, 10)).toBeNull();
      expect(areaToLoad(view([-81, 25], 12), loaded, 10)?.center).toEqual([
        -81, 25
      ]);
    });
  });

  describe('delta values', () => {
    it('takes a value with a point geometry for a whole waypoint', () => {
      expect(
        isWaypointValue({
          name: 'w',
          feature: {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [1, 2] }
          }
        })
      ).toBe(true);
    });

    it('does not take part of a waypoint for a whole one', () => {
      expect(
        isWaypointValue({ feature: { geometry: { coordinates: [1, 2] } } })
      ).toBe(false);
      expect(isWaypointValue({ name: 'renamed' })).toBe(false);
      expect(
        isWaypointValue({
          feature: { geometry: { type: 'Point', coordinates: [1, 2] } }
        })
      ).toBe(false);
      expect(isWaypointValue(null)).toBe(false);
    });
  });

  describe('always-loaded waypoints', () => {
    const route = (shown: boolean, meta: unknown[] | undefined): FBRoute =>
      [
        'r',
        { feature: { properties: meta ? { coordinatesMeta: meta } : {} } },
        shown
      ] as unknown as FBRoute;

    it('reads the waypoint id from an href', () => {
      expect(waypointIdOf('/resources/waypoints/abc-1')).toBe('abc-1');
      expect(waypointIdOf('/resources/notes/abc-1')).toBeUndefined();
      expect(waypointIdOf(undefined)).toBeUndefined();
    });

    it('holds the active waypoint', () => {
      expect([...alwaysLoadedWaypointIds('w1', [])]).toEqual(['w1']);
    });

    it('holds the waypoints a displayed route links to by href', () => {
      const ids = alwaysLoadedWaypointIds(null, [
        route(true, [
          { href: '/resources/waypoints/w2' },
          { name: 'Point 2' },
          { name: 'Fuel', href: '/resources/waypoints/w3' }
        ])
      ]);
      expect([...ids]).toEqual(['w2', 'w3']);
    });

    it('skips routes that are not displayed and routes without metadata', () => {
      const ids = alwaysLoadedWaypointIds(null, [
        route(false, [{ href: '/resources/waypoints/w4' }]),
        route(true, undefined)
      ]);
      expect(ids.size).toBe(0);
    });
  });
});
