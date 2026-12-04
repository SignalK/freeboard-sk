import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppFacade } from '../../../app.facade';
import { SKStreamFacade } from '../../skstream/skstream.facade';
import { PlotterExtensionService } from '../../plotterext/plotterext.service';
import type { HostResourceFilter } from '../../plotterext/types';
import { ResourceTemplatesService } from './resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  mergeTemplates
} from './resource-templates';
import { FALLBACK_BASE_UNITS } from './template-units';
import {
  DISTANCE_RECHECK_MS,
  MAP_NAME_DELAY_MS,
  WaypointSearchService
} from './waypoint-search.service';

/**
 * The Waypoints list's filter (#1461): one test for the list and the map,
 * put on the map while it is active, following the boat for a distance.
 */
describe('WaypointSearchService', () => {
  let setHostResourceFilter: ReturnType<
    typeof vi.fn<(type: string, f: HostResourceFilter | null) => void>
  >;
  let self: { position: [number, number] | null; positionReceived: boolean };
  let stale: ReturnType<typeof signal<boolean>>;
  let search: WaypointSearchService;

  const at = (name: string, lon: number, lat: number) => ({
    name,
    feature: { properties: {}, geometry: { coordinates: [lon, lat] } }
  });
  const near = at('Near', -80.45, 25.01);
  const far = at('Far', -80.45, 25.1);

  beforeEach(() => {
    setHostResourceFilter = vi.fn();
    self = { position: [-80.45, 25.0], positionReceived: true };
    stale = signal(false);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            data: { vessels: { self } },
            config: { units: { distance: 'naut-mile' } }
          }
        },
        { provide: SKStreamFacade, useValue: { selfPositionStale: stale } },
        {
          provide: PlotterExtensionService,
          useValue: { setHostResourceFilter }
        },
        {
          provide: ResourceTemplatesService,
          useValue: {
            waypointTemplates: signal(
              mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [])
            ),
            baseUnits: signal(FALLBACK_BASE_UNITS)
          }
        }
      ]
    });
    search = TestBed.inject(WaypointSearchService);
  });

  afterEach(() => vi.useRealTimers());

  const within = (withinMetres: number) =>
    search.set({ templateId: null, criteria: [], withinMetres });

  it('matches the name filter in any case', () => {
    search.setName('NEA');
    expect(search.filtering()).toBe(true);
    expect(search.matches(near)).toBe(true);
    expect(search.matches(far)).toBe(false);
  });

  it('puts itself on the map once while active, and takes itself off', () => {
    vi.useFakeTimers();
    TestBed.tick();
    expect(setHostResourceFilter).not.toHaveBeenCalled();

    search.setName('a');
    vi.advanceTimersByTime(MAP_NAME_DELAY_MS);
    TestBed.tick();
    search.setName('ab');
    vi.advanceTimersByTime(MAP_NAME_DELAY_MS);
    TestBed.tick();
    expect(setHostResourceFilter).toHaveBeenCalledOnce();
    const [type, entry] = setHostResourceFilter.mock.calls[0];
    expect(type).toBe('waypoints');
    expect(entry?.label()).toBe('Waypoints: "ab"');

    search.clear();
    TestBed.tick();
    expect(setHostResourceFilter).toHaveBeenLastCalledWith('waypoints', null);
  });

  it("clears the whole filter from the map chip's ✕", () => {
    within(2000);
    search.setName('n');
    TestBed.tick();
    setHostResourceFilter.mock.calls[0][1]?.onClear();
    expect(search.active()).toBeNull();
    expect(search.name()).toBe('');
  });

  it('keeps the same position while the boat is still, so nothing redraws', () => {
    vi.useFakeTimers();
    within(2000);
    TestBed.tick();
    const before = search.vesselAt();
    vi.advanceTimersByTime(DISTANCE_RECHECK_MS);
    expect(search.vesselAt()).toBe(before);
  });

  it('follows the boat for a distance, checking again every 10 s', () => {
    vi.useFakeTimers();
    within(2000);
    TestBed.tick();
    expect(search.matches(near)).toBe(true);
    expect(search.matches(far)).toBe(false);

    self.position = [-80.45, 25.1];
    vi.advanceTimersByTime(DISTANCE_RECHECK_MS - 1);
    expect(search.matches(near)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(search.matches(near)).toBe(false);
    expect(search.matches(far)).toBe(true);

    // No timer is left running once the distance is dropped.
    search.removeDistance();
    TestBed.tick();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('matches nothing by distance without a fix, and says so on the chip', () => {
    within(2000);
    stale.set(true);
    expect(search.matches(near)).toBe(false);
    expect(search.mapLabel()).toMatch(/^Waypoints: Within .* \(no position\)$/);
  });
});
