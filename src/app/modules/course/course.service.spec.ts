import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';

import { CourseService } from './course.service';
import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { SKResourceService, SKVessel } from '../skresources';
import { DistanceUnitDef, SKCourseApi } from 'src/app/types';
import type { CoursePointType } from '@signalk/server-api';

/**
 * Minimal harness to drive parseSelf() with a chosen distance unit. The course
 * calc fields used are `distance` (to next point) and `route.distance`
 * (remaining along the whole route); they must map to courseData.dtg and
 * courseData.route.dtg respectively.
 */
function setup(distanceUnit: DistanceUnitDef) {
  const app = {
    config: { units: { distance: distanceUnit } },
    useMagnetic: false
  };
  TestBed.configureTestingModule({
    providers: [
      CourseService,
      { provide: SignalKClient, useValue: {} },
      { provide: AppFacade, useValue: app },
      { provide: SKResourceService, useValue: { routes: signal(null) } }
    ]
  });
  return TestBed.inject(CourseService);
}

function vesselWith(distance: number, routeDistance: number): SKVessel {
  return {
    courseCalcs: { distance, 'route.distance': routeDistance }
  } as unknown as SKVessel;
}

describe('CourseService route DTG (#414)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('derives route.dtg from route.distance, not the next-point distance', () => {
    const service = setup('kilometer');
    // 200 m to next point, 5000 m remaining on the route.
    service.parseSelf(vesselWith(200, 5000));

    const c = service.courseData();
    expect(c.dtg).toBe(200);
    expect(c.route.dtg).toBe(5000);
  });
});

// The route bar formats these through formatValueForDisplay(), so the
// service keeps them as the server sends them (#1542).
describe('CourseService course values in SI units (#1542)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const calcs = (courseCalcs: SKVessel['courseCalcs']) =>
    ({ courseCalcs }) as unknown as SKVessel;

  for (const unit of ['kilometer', 'naut-mile'] as const) {
    it(`keeps metres and radians whatever the distance unit (${unit})`, () => {
      const service = setup(unit);
      service.parseSelf(
        calcs({
          crossTrackError: -25,
          bearingTrue: 1.5,
          distance: 200,
          'route.distance': 5000
        })
      );

      const c = service.courseData();
      expect(c.xte).toBe(-25);
      expect(c.bearing).toEqual({ value: 1.5, type: 'T' });
      expect(c.bearingTrue).toBe(1.5);
      expect(c.dtg).toBe(200);
      expect(c.route.dtg).toBe(5000);
    });
  }

  it('keeps a value of 0, which is not a missing one', () => {
    const service = setup('naut-mile');
    service.parseSelf(
      calcs({
        crossTrackError: 0,
        bearingTrue: 0,
        distance: 0,
        'route.distance': 0
      })
    );

    const c = service.courseData();
    expect(c.xte).toBe(0);
    expect(c.bearing.value).toBe(0);
    expect(c.dtg).toBe(0);
    expect(c.route.dtg).toBe(0);
  });

  it('clears a value the server sends as null', () => {
    const service = setup('naut-mile');
    service.parseSelf(calcs({ crossTrackError: 25, distance: 200 }));
    service.parseSelf(
      calcs({
        crossTrackError: null,
        distance: null
      } as unknown as SKVessel['courseCalcs'])
    );

    const c = service.courseData();
    expect(c.xte).toBeNull();
    expect(c.dtg).toBeNull();
  });

  it('takes the magnetic bearing when the heading setting is magnetic', () => {
    const service = setup('naut-mile');
    (
      TestBed.inject(AppFacade) as unknown as { useMagnetic: boolean }
    ).useMagnetic = true;
    service.parseSelf(calcs({ bearingTrue: 1, bearingMagnetic: 0.9 }));

    expect(service.courseData().bearing).toEqual({ value: 0.9, type: 'M' });
  });
});

/**
 * parseSelf() also folds the vessel's Course API state (`navigation.course.*`
 * deltas, typed as SKCourseApi — #755) and the ISO ETA strings from
 * `calcValues` into courseData.
 */
describe('CourseService course API data (#755)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const point = (lon: number, lat: number, href?: string) => ({
    href,
    type: 'Location' as CoursePointType,
    position: { longitude: lon, latitude: lat }
  });

  function setupWithData(signalk: object = {}) {
    const app = {
      config: { units: { distance: 'naut-mile' } },
      useMagnetic: false,
      data: {
        activeWaypoint: null as string | null,
        activeRoute: null as string | null
      }
    };
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: signalk },
        { provide: AppFacade, useValue: app },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal(null),
            fromCache: (): void => undefined,
            waypointAddFromServer: (): void => undefined,
            refreshRoutes: (): void => undefined
          }
        }
      ]
    });
    return { service: TestBed.inject(CourseService), app };
  }

  const vesselWithCourse = (courseApi: SKCourseApi): SKVessel =>
    ({ courseApi, courseCalcs: {} }) as unknown as SKVessel;

  it('maps next / previous point positions and the active waypoint href', () => {
    const { service, app } = setupWithData();
    service.parseSelf(
      vesselWithCourse({
        arrivalCircle: 250,
        activeRoute: null,
        nextPoint: point(-80.1, 25.1, '/resources/waypoints/wpt-1'),
        previousPoint: point(-80.2, 25.2)
      })
    );

    const c = service.courseData();
    expect(c.arrivalCircle).toBe(250);
    expect(c.position).toEqual([-80.1, 25.1]);
    expect(c.startPosition).toEqual([-80.2, 25.2]);
    expect(app.data.activeWaypoint).toBe('wpt-1');
    expect(c.pointIndex).toBe(-1); // no active route
  });

  it('takes the active route point index / total and clears the waypoint', () => {
    const { service, app } = setupWithData();
    service.parseSelf(
      vesselWithCourse({
        arrivalCircle: 250,
        activeRoute: {
          href: '/resources/routes/rte-1',
          pointIndex: 2,
          pointTotal: 5,
          reverse: true,
          name: 'Home'
        },
        nextPoint: point(-80.1, 25.1, '/resources/routes/rte-1'),
        previousPoint: point(-80.2, 25.2)
      })
    );

    const c = service.courseData();
    expect(app.data.activeRoute).toBe('rte-1');
    expect(app.data.activeWaypoint).toBeNull();
    expect(c.pointIndex).toBe(2);
    expect(c.pointTotal).toBe(5);
  });

  it("reads the server's route advance setting", async () => {
    const answer = async (course: object | Error) => {
      const get = vi.fn(() =>
        course instanceof Error ? throwError(() => course) : of(course)
      );
      const { service } = setupWithData({ api: { get } });
      const mode = await service.getAutoAdvance();
      TestBed.resetTestingModule();
      return mode;
    };

    expect(await answer({ autoAdvance: 'perpendicular' })).toBe(
      'perpendicular'
    );
    expect(await answer({ autoAdvance: 'off' })).toBe('off');
    expect(await answer({ autoAdvance: 'sometimes' })).toBeUndefined();
    expect(await answer({})).toBeUndefined();
    expect(await answer(new Error('offline'))).toBeUndefined();
  });

  it('clears the course when the destination is removed', () => {
    const { service, app } = setupWithData();
    service.parseSelf(
      vesselWithCourse({
        arrivalCircle: 250,
        activeRoute: null,
        nextPoint: point(-80.1, 25.1, '/resources/waypoints/wpt-1'),
        previousPoint: point(-80.2, 25.2)
      })
    );
    service.parseSelf(
      vesselWithCourse({
        arrivalCircle: 250,
        activeRoute: null,
        nextPoint: null,
        previousPoint: null
      })
    );

    const c = service.courseData();
    expect(c.position).toBeNull();
    expect(c.startPosition).toBeNull();
    expect(app.data.activeWaypoint).toBeNull();
  });

  it('leaves no destination once the course data is cleared', () => {
    const { service } = setupWithData();
    service.parseSelf(
      vesselWithCourse({
        arrivalCircle: 250,
        activeRoute: null,
        nextPoint: point(-80.1, 25.1, '/resources/waypoints/wpt-1'),
        previousPoint: point(-80.2, 25.2)
      })
    );

    service.initCourseData();

    // the menu, the nav panel and the map take a position as a destination
    const c = service.courseData();
    expect(c.position).toBeNull();
    expect(c.startPosition).toBeNull();
  });

  it('parses ISO ETA strings and rejects unparseable ones', () => {
    const { service } = setupWithData();
    service.parseSelf({
      courseCalcs: {
        estimatedTimeOfArrival: '2026-09-18T12:00:00.000Z',
        'route.estimatedTimeOfArrival': 'not-a-date'
      }
    } as unknown as SKVessel);

    const c = service.courseData();
    expect(c.eta).toBeInstanceOf(Date);
    expect(c.eta?.toISOString()).toBe('2026-09-18T12:00:00.000Z');
    expect(c.route.eta).toBeNull();
  });
});

/**
 * The destination flag and its popover are labelled with the name of the point
 * the route is heading for. Point names are in the order the route is stored,
 * while the Course API's `pointIndex` counts in the order it is followed (#871).
 */
describe('CourseService destination point name', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
  const route = [
    'rte-1',
    {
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
    }
  ];
  const point = (lon: number, lat: number) => ({
    type: 'RoutePoint' as CoursePointType,
    position: { longitude: lon, latitude: lat }
  });

  const destinationName = (pointIndex: number, reverse: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: {} },
        {
          provide: AppFacade,
          useValue: {
            config: { units: { distance: 'naut-mile' } },
            useMagnetic: false,
            data: {
              activeWaypoint: null,
              activeRoute: null,
              activeRouteReversed: false
            }
          }
        },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal(null),
            fromCache: () => route,
            refreshRoutes: (): void => undefined
          }
        }
      ]
    });
    const service = TestBed.inject(CourseService);
    service.parseSelf({
      courseApi: {
        arrivalCircle: 100,
        activeRoute: {
          href: '/resources/routes/rte-1',
          pointIndex,
          pointTotal: names.length,
          reverse,
          name: 'Reverse test'
        },
        nextPoint: point(24.95, 60.17),
        previousPoint: point(24.955, 60.18)
      },
      courseCalcs: {}
    } as unknown as SKVessel);
    return service.courseData().destPointName;
  };

  it('names the point being headed for on a route followed in reverse', () => {
    expect(destinationName(0, true)).toBe('Delta');
    expect(destinationName(1, true)).toBe('Charlie');
    expect(destinationName(3, true)).toBe('Alpha');
  });

  it('names the point being headed for on a route followed forwards', () => {
    expect(destinationName(0, false)).toBe('Alpha');
    expect(destinationName(1, false)).toBe('Bravo');
    expect(destinationName(3, false)).toBe('Delta');
  });
});

/**
 * Rejoin the route at a point: the Course API measures cross-track error along
 * the route's leg into the new point, so the course is restarted from the
 * vessel afterwards to head straight for it.
 */
describe('CourseService rejoin the route at a point', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const setup = (failPointIndex = false) => {
    const puts: Array<{ path: string; body: unknown }> = [];
    const putWithContext = vi.fn(
      (_version: number, _context: string, path: string, body: unknown) => {
        puts.push({ path, body });
        return failPointIndex && path.endsWith('pointIndex')
          ? throwError(() => ({ status: 400 }))
          : of({});
      }
    );
    const parseHttpErrorResponse = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: { api: { putWithContext } } },
        {
          provide: AppFacade,
          useValue: { skApiVersion: 2, parseHttpErrorResponse }
        },
        { provide: SKResourceService, useValue: { routes: signal(null) } }
      ]
    });
    return {
      service: TestBed.inject(CourseService),
      puts,
      parseHttpErrorResponse
    };
  };

  it('sets the point, then restarts the course from the vessel', async () => {
    const { service, puts } = setup();

    expect(await service.rejoinRouteAt(3)).toBe(true);

    expect(puts).toEqual([
      {
        path: 'navigation/course/activeRoute/pointIndex',
        body: { value: 3 }
      },
      { path: 'navigation/course/restart', body: null }
    ]);
  });

  it('does not restart when the point is refused', async () => {
    const { service, puts, parseHttpErrorResponse } = setup(true);

    expect(await service.rejoinRouteAt(3)).toBe(false);

    expect(puts.map((p) => p.path)).toEqual([
      'navigation/course/activeRoute/pointIndex'
    ]);
    expect(parseHttpErrorResponse).toHaveBeenCalled();
  });

  it('skips to the point after the one shown', async () => {
    const { service, puts } = setup();

    await service.skipRoutePoint(1);

    expect(puts[0]).toEqual({
      path: 'navigation/course/activeRoute/pointIndex',
      body: { value: 2 }
    });
  });

  it('only re-targets when the course moved on before the skip landed', async () => {
    const { service, puts } = setup();
    // SKIP shown on point 1, but the vessel arrived and the course advanced
    (
      service as unknown as {
        _courseData: { update: (fn: (c: object) => object) => void };
      }
    )._courseData.update((c) => ({ ...c, pointIndex: 2 }));

    await service.skipRoutePoint(1);

    // point 2 again, not point 3: the new target is not skipped too
    expect(puts[0].body).toEqual({ value: 2 });
  });
});

describe('CourseService arrival circle', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const setup = (fail = false) => {
    const putWithContext = vi.fn(() =>
      fail ? throwError(() => ({ status: 403 })) : of({})
    );
    const parseHttpErrorResponse = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: { api: { putWithContext } } },
        {
          provide: AppFacade,
          useValue: { skApiVersion: 2, parseHttpErrorResponse }
        },
        { provide: SKResourceService, useValue: { routes: signal(null) } }
      ]
    });
    return {
      service: TestBed.inject(CourseService),
      putWithContext,
      parseHttpErrorResponse
    };
  };

  it('sets the arrival circle of the course being followed', async () => {
    const { service, putWithContext } = setup();

    expect(await service.setArrivalCircle(50)).toBe(true);

    expect(putWithContext).toHaveBeenCalledWith(
      2,
      'self',
      'navigation/course/arrivalCircle',
      { value: 50 }
    );
  });

  it('reports a refusal', async () => {
    const { service, parseHttpErrorResponse } = setup(true);

    expect(await service.setArrivalCircle(50)).toBe(false);

    expect(parseHttpErrorResponse).toHaveBeenCalled();
  });

  it("sets the server's route advance", async () => {
    const { service, putWithContext } = setup();

    expect(await service.setAutoAdvance('off')).toBe(true);

    expect(putWithContext).toHaveBeenCalledWith(
      2,
      'self',
      'navigation/course/autoAdvance',
      { value: 'off' }
    );
  });

  it('sends route advance choices in turn, skipping those a newer one replaced', async () => {
    const { service, putWithContext } = setup();
    const first = new Subject<object>();
    putWithContext.mockReturnValueOnce(first);

    const off = service.setAutoAdvance('off');
    await vi.waitFor(() => expect(putWithContext).toHaveBeenCalledTimes(1));
    const later = [
      service.setAutoAdvance('perpendicular'),
      service.setAutoAdvance('either')
    ];
    await Promise.resolve();
    expect(putWithContext).toHaveBeenCalledTimes(1);
    first.next({});
    first.complete();

    expect(await Promise.all([off, ...later])).toEqual([true, undefined, true]);
    expect(putWithContext.mock.calls.map((c) => (c as unknown[])[3])).toEqual([
      { value: 'off' },
      { value: 'either' }
    ]);
  });

  it('fails a route advance write the server never answers, and sends the next', async () => {
    vi.useFakeTimers();
    try {
      const { service, putWithContext, parseHttpErrorResponse } = setup();
      putWithContext.mockReturnValueOnce(new Subject<object>());

      const stalled = service.setAutoAdvance('off');
      await vi.advanceTimersByTimeAsync(10000);
      expect(await stalled).toBe(false);
      expect(parseHttpErrorResponse).toHaveBeenCalled();

      expect(await service.setAutoAdvance('either')).toBe(true);
      expect(putWithContext).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a refused route advance setting', async () => {
    const { service, parseHttpErrorResponse } = setup(true);

    expect(await service.setAutoAdvance('either')).toBe(false);

    expect(parseHttpErrorResponse).toHaveBeenCalled();
  });
});

describe('CourseService when following a route ends', () => {
  beforeEach(() => TestBed.resetTestingModule());

  function setupFollowing(selection: string[] | null) {
    const app = {
      config: { units: { distance: 'naut-mile' } },
      useMagnetic: false,
      data: {
        activeWaypoint: null as string | null,
        activeRoute: 'rte-1' as string | null,
        activeRouteReversed: false
      }
    };
    const routeRemove = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: {} },
        { provide: AppFacade, useValue: app },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal(null),
            selectionIsFiltered: () => selection !== null,
            selectionHas: (_: string, id: string) =>
              selection?.includes(id) ?? false,
            routeRemove
          }
        }
      ]
    });
    const service = TestBed.inject(CourseService);
    service.parseSelf({
      courseApi: { arrivalCircle: 250, activeRoute: null, nextPoint: null },
      courseCalcs: {}
    } as unknown as SKVessel);
    return { app, routeRemove };
  }

  it('takes a route hidden while followed off the map when another is followed', () => {
    const app = {
      config: { units: { distance: 'naut-mile' } },
      useMagnetic: false,
      data: {
        activeWaypoint: null as string | null,
        activeRoute: 'rte-1' as string | null,
        activeRouteReversed: false
      }
    };
    const routeRemove = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: {} },
        { provide: AppFacade, useValue: app },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal(null),
            fromCache: (): void => undefined,
            waypointAddFromServer: (): void => undefined,
            refreshRoutes: (): void => undefined,
            selectionIsFiltered: () => true,
            selectionHas: (_: string, id: string) => id === 'rte-2',
            routeRemove
          }
        }
      ]
    });
    const pt = {
      href: '/resources/routes/rte-2',
      type: 'RoutePoint',
      position: { longitude: 1, latitude: 1 }
    };
    TestBed.inject(CourseService).parseSelf({
      courseApi: {
        arrivalCircle: 250,
        activeRoute: { href: '/resources/routes/rte-2', pointIndex: 0 },
        nextPoint: pt,
        previousPoint: pt
      },
      courseCalcs: {}
    } as unknown as SKVessel);
    expect(app.data.activeRoute).toBe('rte-2');
    expect(routeRemove).toHaveBeenCalledWith(['rte-1']);
  });

  it('fetches a hidden route it starts to follow without showing it again', () => {
    const app = {
      config: { units: { distance: 'naut-mile' } },
      useMagnetic: false,
      data: {
        activeWaypoint: null as string | null,
        activeRoute: null as string | null,
        activeRouteReversed: false
      }
    };
    const refreshRoutes = vi.fn();
    const routeAddFromServer = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        CourseService,
        { provide: SignalKClient, useValue: {} },
        { provide: AppFacade, useValue: app },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal(null),
            fromCache: (): void => undefined,
            waypointAddFromServer: (): void => undefined,
            refreshRoutes,
            routeAddFromServer,
            selectionIsFiltered: () => true,
            selectionHas: () => false,
            routeRemove: vi.fn()
          }
        }
      ]
    });
    const pt = {
      href: '/resources/routes/rte-2',
      type: 'RoutePoint',
      position: { longitude: 1, latitude: 1 }
    };
    TestBed.inject(CourseService).parseSelf({
      courseApi: {
        arrivalCircle: 250,
        activeRoute: { href: '/resources/routes/rte-2', pointIndex: 0 },
        nextPoint: pt,
        previousPoint: pt
      },
      courseCalcs: {}
    } as unknown as SKVessel);
    expect(app.data.activeRoute).toBe('rte-2');
    expect(refreshRoutes).toHaveBeenCalled();
    // adding it from the server would put it back in the saved selection
    expect(routeAddFromServer).not.toHaveBeenCalled();
  });

  it('takes a route hidden while followed off the map', () => {
    const { app, routeRemove } = setupFollowing([]);
    expect(app.data.activeRoute).toBeNull();
    expect(routeRemove).toHaveBeenCalledWith(['rte-1']);
  });

  it('leaves a route that is still selected on the map', () => {
    const { routeRemove } = setupFollowing(['rte-1']);
    expect(routeRemove).not.toHaveBeenCalled();
  });

  it('leaves the route on the map while every route is shown', () => {
    const { routeRemove } = setupFollowing(null);
    expect(routeRemove).not.toHaveBeenCalled();
  });
});
