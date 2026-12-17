import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { SignalKClient } from 'signalk-client-angular';

import { AppFacade } from 'src/app/app.facade';
import { FBRoute } from 'src/app/types';
import { InfoPanelFacade } from 'src/app/modules/info-panel/info-panel.facade';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import { RouteBufferRegistry } from 'src/app/modules/plotterext/route-buffer.registry';
import { SKResourceService } from 'src/app/modules/skresources/resources.service';
import { CourseService } from './course.service';
import {
  LEG_MOVED_MESSAGE,
  TemporaryRouteService
} from './temporary-route.service';
import {
  TEMPORARY_ROUTE_KEEP_MS,
  TemporaryRouteMarker,
  temporaryRouteMarker
} from './temporary-route';

const POINTS = [
  { position: [23.1, 60.1] as [number, number] },
  { position: [23.2, 60.2] as [number, number] },
  { position: [23.3, 60.3] as [number, number] }
];

const HOUR = 60 * 60 * 1000;

function storedRoute(
  id: string,
  opts: { temporary?: boolean; ageMs?: number; releasedAgoMs?: number } = {}
): FBRoute {
  const properties: { [name: string]: unknown } = {};
  if (opts.temporary) {
    const marker: TemporaryRouteMarker = temporaryRouteMarker(
      new Date(Date.now() - (opts.ageMs ?? 0))
    );
    if (opts.releasedAgoMs !== undefined) {
      marker.released = new Date(Date.now() - opts.releasedAgoMs).toISOString();
    }
    properties['temporary'] = marker;
  }
  return [
    id,
    {
      name: id,
      description: '',
      distance: 0,
      feature: {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [] },
        properties
      }
    },
    true
  ] as FBRoute;
}

/** Let the async cleanup (course GET, then deletes) run to completion. */
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

function setup() {
  const app = {
    data: { activeRoute: null as string | null, activeRouteReversed: false },
    skApiVersion: 2,
    debug: (): void => undefined,
    parseHttpErrorResponse: vi.fn(),
    showMessage: vi.fn()
  };
  let serverCourse: {
    activeRoute: {
      href: string;
      pointIndex?: number;
      reverse?: boolean;
    } | null;
    previousPoint?: {
      type: string;
      position: { latitude: number; longitude: number };
    } | null;
  } = {
    activeRoute: null
  };
  const signalk = {
    api: { get: vi.fn(() => of(serverCourse)) }
  };
  // Displayed routes (the cache) and every route stored on the server.
  const routes = signal<FBRoute[]>([]);
  const server = { routes: [] as FBRoute[] };
  const skres = {
    routes,
    fromCache: (_collection: string, id: string) =>
      routes().find((r) => r[0] === id),
    fromServer: vi.fn((): Promise<FBRoute[1]> =>
      Promise.reject(new Error('not found'))
    ),
    listFromServer: vi.fn(() => Promise.resolve(server.routes)),
    putToServer: vi.fn(() => Promise.resolve({})),
    deleteFromServer: vi.fn(() => Promise.resolve()),
    selectionRemove: vi.fn(),
    selectionAdd: vi.fn(),
    buildRoute: (coordinates: number[][]) =>
      [
        'new',
        {
          name: '',
          description: '',
          distance: 0,
          feature: {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates },
            properties: {}
          }
        },
        true
      ] as unknown as FBRoute,
    postToServer: vi.fn((): Promise<{ id?: string }> =>
      Promise.resolve({ id: 'copy-1' })
    )
  };
  const courseData = signal<{ pointIndex?: number }>({});
  const course = {
    courseData,
    activateRoute: vi.fn(() => Promise.resolve(true))
  };
  const registry = new RouteBufferRegistry();
  // Like the real save, the draft becomes a saved route backed by 'rte-1'.
  const plotterExt = {
    saveBuffer: vi.fn((routeId: string) => {
      registry.markSaved(routeId, 'rte-1');
      return Promise.resolve({ href: 'rte-1', rev: 2 });
    })
  };
  const infoPanel = {
    item: signal<{ id: string } | null>(null),
    open: vi.fn(),
    close: vi.fn()
  };

  TestBed.configureTestingModule({
    providers: [
      TemporaryRouteService,
      { provide: RouteBufferRegistry, useValue: registry },
      { provide: AppFacade, useValue: app },
      { provide: SignalKClient, useValue: signalk },
      { provide: SKResourceService, useValue: skres },
      { provide: CourseService, useValue: course },
      { provide: PlotterExtensionService, useValue: plotterExt },
      { provide: InfoPanelFacade, useValue: infoPanel }
    ]
  });
  const service = TestBed.inject(TemporaryRouteService);
  TestBed.tick();

  /** A course update from the stream: `activeRoute` is the local state. */
  const courseUpdate = (activeRoute: string | null) => {
    app.data.activeRoute = activeRoute;
    courseData.set({});
    TestBed.tick();
  };
  const setServerActiveRoute = (
    id: string | null,
    opts: {
      pointIndex?: number;
      reverse?: boolean;
      /** Set where a rejoin started the leg at the vessel. */
      legStart?: [number, number];
    } = {}
  ) => {
    const { legStart, ...active } = opts;
    serverCourse = {
      activeRoute: id ? { href: `/resources/routes/${id}`, ...active } : null,
      previousPoint: legStart
        ? {
            type: 'VesselPosition',
            position: { longitude: legStart[0], latitude: legStart[1] }
          }
        : { type: 'RoutePoint', position: { longitude: 23, latitude: 60 } }
    };
  };

  return {
    service,
    registry,
    signalk,
    skres,
    routes,
    server,
    course,
    plotterExt,
    infoPanel,
    app,
    courseUpdate,
    setServerActiveRoute
  };
}

describe('TemporaryRouteService — starting a drawn route', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('stores the drawn route as a temporary route and follows it', async () => {
    const t = setup();
    const draft = t.registry.create({ points: POINTS });

    const id = await t.service.start(draft.routeId, 2);

    expect(id).toBe('rte-1');
    expect(t.plotterExt.saveBuffer).toHaveBeenCalledWith(draft.routeId, {
      name: 'Temporary route',
      temporary: true
    });
    expect(t.course.activateRoute).toHaveBeenCalledWith('rte-1', 2);
  });

  it('keeps the name a draft already has', async () => {
    const t = setup();
    const draft = t.registry.create({ name: 'Harbour exit', points: POINTS });

    await t.service.start(draft.routeId);

    expect(t.plotterExt.saveBuffer).toHaveBeenCalledWith(draft.routeId, {
      name: 'Harbour exit',
      temporary: true
    });
    expect(t.course.activateRoute).toHaveBeenCalledWith('rte-1', 0);
  });

  it('moves an info panel showing the draft to the stored route', async () => {
    const t = setup();
    const draft = t.registry.create({ points: POINTS });
    t.infoPanel.item.set({ id: draft.routeId });

    await t.service.start(draft.routeId);

    expect(t.infoPanel.open).toHaveBeenCalledWith('routes', 'rte-1');
  });

  it('does not start a route that is already saved', async () => {
    const t = setup();
    t.registry.show({ routeId: 'saved', href: 'saved', points: POINTS });

    expect(t.service.isDraft('saved')).toBe(false);
    expect(await t.service.start('saved')).toBeNull();
    expect(t.plotterExt.saveBuffer).not.toHaveBeenCalled();
    expect(t.course.activateRoute).not.toHaveBeenCalled();
  });

  it('does not navigate when the route could not be stored', async () => {
    const t = setup();
    const draft = t.registry.create({ points: POINTS });
    t.plotterExt.saveBuffer.mockRejectedValueOnce(new Error('forbidden'));

    expect(await t.service.start(draft.routeId)).toBeNull();
    expect(t.course.activateRoute).not.toHaveBeenCalled();
  });

  it('gives the drawing back as a draft when the server will not follow it', async () => {
    const t = setup();
    const draft = t.registry.create({ name: 'Harbour exit', points: POINTS });
    t.infoPanel.item.set({ id: draft.routeId });
    t.course.activateRoute.mockResolvedValueOnce(false);

    expect(await t.service.start(draft.routeId)).toBeNull();

    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'rte-1');
    const drafts = t.registry.all().filter((b) => !b.saved);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].name).toBe('Harbour exit');
    expect(drafts[0].points.map((p) => p.position)).toEqual(
      POINTS.map((p) => p.position)
    );
    expect(t.infoPanel.close).toHaveBeenCalled();
    expect(t.infoPanel.open).not.toHaveBeenCalled();
  });

  it('keeps the stored copy as the drawing when it cannot be deleted', async () => {
    const t = setup();
    const draft = t.registry.create({ points: POINTS });
    t.course.activateRoute.mockResolvedValueOnce(false);
    t.skres.deleteFromServer.mockRejectedValueOnce(new Error('offline'));

    expect(await t.service.start(draft.routeId)).toBeNull();

    // no second copy: the stored route is still the only one
    expect(t.registry.all()).toHaveLength(1);
    expect(t.registry.all()[0].href).toBe('rte-1');
  });
});

describe('TemporaryRouteService — cleaning up', () => {
  beforeEach(() => TestBed.resetTestingModule());

  /** Displayed and stored on the server. */
  const store = (t: ReturnType<typeof setup>, ...rtes: FBRoute[]) => {
    t.routes.set(rtes);
    t.server.routes = rtes;
  };

  it('keeps the most recent temporary route when it stops being followed', async () => {
    const t = setup();
    store(t, storedRoute('rte-1', { temporary: true, ageMs: HOUR }));
    t.courseUpdate('rte-1');

    t.courseUpdate(null);
    await settle();

    expect(t.skres.deleteFromServer).not.toHaveBeenCalled();
    // stamped with when it stopped, so it expires a day after that
    expect(t.skres.putToServer).toHaveBeenCalledTimes(1);
    const [collection, id, route] = t.skres.putToServer.mock
      .calls[0] as unknown as [string, string, FBRoute[1]];
    expect([collection, id]).toEqual(['routes', 'rte-1']);
    const marker = route.feature.properties?.[
      'temporary'
    ] as TemporaryRouteMarker;
    expect(Date.now() - Date.parse(marker.released ?? '')).toBeLessThan(5000);
  });

  it('deletes the previous temporary route once a new one replaces it', async () => {
    const t = setup();
    // started a minute ago: the grace period does not protect a route that
    // has been followed
    store(
      t,
      storedRoute('rte-old', { temporary: true, ageMs: 60_000 }),
      storedRoute('rte-new', { temporary: true })
    );
    t.courseUpdate('rte-old');
    t.infoPanel.item.set({ id: 'rte-old' });

    t.setServerActiveRoute('rte-new');
    t.courseUpdate('rte-new');
    await settle();

    expect(t.skres.deleteFromServer).toHaveBeenCalledTimes(1);
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'rte-old');
    expect(t.skres.selectionRemove).toHaveBeenCalledWith('routes', 'rte-old');
    expect(t.infoPanel.close).toHaveBeenCalled();
    expect(t.skres.putToServer).not.toHaveBeenCalled();
  });

  it('deletes the previous temporary route when a new one is started', async () => {
    const t = setup();
    // stopped a while ago and kept as the most recent one
    const previous = storedRoute('rte-prev', {
      temporary: true,
      ageMs: 2 * HOUR,
      releasedAgoMs: HOUR
    });
    const draft = t.registry.create({ points: POINTS });
    t.server.routes = [previous, storedRoute('rte-1', { temporary: true })];
    t.setServerActiveRoute('rte-1');

    await t.service.start(draft.routeId);
    await settle();

    expect(t.skres.deleteFromServer).toHaveBeenCalledTimes(1);
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'rte-prev');
  });

  it('does nothing while the server still reports it as the active route', async () => {
    const t = setup();
    store(t, storedRoute('rte-1', { temporary: true }));
    t.courseUpdate('rte-1');
    t.setServerActiveRoute('rte-1');

    // e.g. switching the active vessel resets the local course state
    t.courseUpdate(null);
    await settle();

    expect(t.skres.putToServer).not.toHaveBeenCalled();
    expect(t.skres.deleteFromServer).not.toHaveBeenCalled();
  });

  it('leaves a saved route alone when it stops being followed', async () => {
    const t = setup();
    store(t, storedRoute('passage'));
    t.courseUpdate('passage');

    t.courseUpdate(null);
    await settle();

    expect(t.skres.listFromServer).not.toHaveBeenCalled();
    expect(t.skres.deleteFromServer).not.toHaveBeenCalled();
  });

  it('sweeps older temporary routes the user has not selected', async () => {
    const t = setup();
    t.server.routes = [
      storedRoute('rte-older', { temporary: true, ageMs: 3 * HOUR }),
      storedRoute('rte-latest', {
        temporary: true,
        ageMs: 2 * HOUR,
        releasedAgoMs: HOUR
      }),
      storedRoute('passage')
    ];

    await t.service.sweep();

    expect(t.skres.listFromServer).toHaveBeenCalledWith('routes');
    expect(t.skres.deleteFromServer).toHaveBeenCalledTimes(1);
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith(
      'routes',
      'rte-older'
    );
  });

  it('sweeps the most recent temporary route a day after it stopped', async () => {
    const t = setup();
    t.server.routes = [
      storedRoute('rte-latest', {
        temporary: true,
        ageMs: TEMPORARY_ROUTE_KEEP_MS + 2 * HOUR,
        releasedAgoMs: TEMPORARY_ROUTE_KEEP_MS + HOUR
      })
    ];

    await t.service.sweep();

    expect(t.skres.deleteFromServer).toHaveBeenCalledWith(
      'routes',
      'rte-latest'
    );
  });

  it('sweeps nothing when the server state is unavailable', async () => {
    const t = setup();
    t.skres.listFromServer.mockRejectedValue(new Error('unauthorized'));

    await t.service.sweep();

    expect(t.skres.deleteFromServer).not.toHaveBeenCalled();
  });

  const due = () => [
    storedRoute('rte-older', { temporary: true, ageMs: 3 * HOUR }),
    storedRoute('rte-latest', { temporary: true, ageMs: HOUR })
  ];

  it('does not retry a delete the server refused this user', async () => {
    const t = setup();
    // a read-only user: every attempt is refused the same way
    t.skres.deleteFromServer.mockRejectedValue({ status: 403 });
    t.server.routes = due();

    await t.service.sweep();
    await t.service.sweep();

    expect(t.skres.deleteFromServer).toHaveBeenCalledTimes(1);
  });

  it('retries a delete that failed for another reason on the next sweep', async () => {
    const t = setup();
    t.skres.deleteFromServer
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce(undefined);
    t.server.routes = due();

    await t.service.sweep();
    await t.service.sweep();

    expect(t.skres.deleteFromServer).toHaveBeenCalledTimes(2);
    expect(t.skres.deleteFromServer).toHaveBeenLastCalledWith(
      'routes',
      'rte-older'
    );
  });
});

/** A stored route through `n` points named P1, P2, ... */
function namedRoute(id: string, n: number): FBRoute {
  const route = storedRoute(id);
  route[1].name = 'Old track';
  route[1].feature.geometry.coordinates = Array.from({ length: n }, (_, i) => [
    23 + i / 10,
    60
  ]);
  route[1].feature.properties = {
    coordinatesMeta: Array.from({ length: n }, (_, i) => ({
      name: `P${i + 1}`
    }))
  };
  return route;
}

describe('TemporaryRouteService — ending the active route at a point', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const following = (
    opts: {
      reversed?: boolean;
      nextIndex?: number;
      temporary?: boolean;
      legStart?: [number, number];
    } = {}
  ) => {
    const t = setup();
    const old = () => {
      const route = namedRoute('old', 5);
      if (opts.temporary) {
        route[1].feature.properties!['temporary'] = temporaryRouteMarker(
          new Date(Date.now() - HOUR)
        );
      }
      return route;
    };
    t.routes.set([old()]);
    t.server.routes = [old()];
    t.app.data.activeRoute = 'old';
    t.app.data.activeRouteReversed = opts.reversed ?? false;
    t.course.courseData.set({ pointIndex: opts.nextIndex ?? 1 });
    t.skres.fromServer.mockImplementation(() => Promise.resolve(old()[1]));
    t.setServerActiveRoute('old', {
      pointIndex: opts.nextIndex ?? 1,
      reverse: opts.reversed ?? false,
      legStart: opts.legStart
    });
    return t;
  };
  const posted = (t: ReturnType<typeof setup>) =>
    (t.skres.postToServer.mock.calls[0] as unknown[])[1] as FBRoute[1];

  it('follows a temporary copy that ends at the point, from the point headed for', async () => {
    const t = following({ nextIndex: 1 });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBe('copy-1');

    const copy = posted(t);
    expect(copy.feature.geometry.coordinates).toEqual([
      [23, 60],
      [23.1, 60],
      [23.2, 60],
      [23.3, 60]
    ]);
    expect(
      (copy.feature.properties?.coordinatesMeta as { name: string }[]).map(
        (m) => m.name
      )
    ).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(copy.feature.properties?.['temporary']).toBeTruthy();
    expect(copy.name).toBe('Old track → P4');
    expect(t.course.activateRoute).toHaveBeenCalledWith('copy-1', 1);
    expect(t.skres.putToServer).not.toHaveBeenCalled();
    expect(t.routes()[0]).toEqual(namedRoute('old', 5));
  });

  it('keeps the start of a leg a rejoin or skip began at the vessel', async () => {
    const t = following({ nextIndex: 1, legStart: [23.05, 60.01] });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBe('copy-1');

    const copy = posted(t);
    expect(copy.feature.geometry.coordinates).toEqual([
      [23, 60],
      [23.05, 60.01],
      [23.1, 60],
      [23.2, 60],
      [23.3, 60]
    ]);
    expect(
      (copy.feature.properties?.coordinatesMeta as { name: string }[]).map(
        (m) => m.name
      )
    ).toEqual(['P1', 'Rejoin', 'P2', 'P3', 'P4']);
    expect(copy.name).toBe('Old track → P4');
    expect(t.course.activateRoute).toHaveBeenCalledWith('copy-1', 2);
  });

  it('drops the copy when the leg is started elsewhere while it is stored', async () => {
    const t = following({ nextIndex: 1, legStart: [23.05, 60.01] });
    t.skres.postToServer.mockImplementationOnce(() => {
      t.setServerActiveRoute('old', { pointIndex: 1, legStart: [23.06, 60] });
      return Promise.resolve({ id: 'copy-1' });
    });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    await settle();

    expect(t.course.activateRoute).not.toHaveBeenCalled();
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'copy-1');
    expect(t.app.showMessage).toHaveBeenCalledWith(LEG_MOVED_MESSAGE);
  });

  it('lays a reversed route out in the order it is followed', async () => {
    const t = following({ reversed: true, nextIndex: 0 });

    await t.service.endActiveRouteAt('old', 0, 2);

    const copy = posted(t);
    expect(copy.feature.geometry.coordinates).toEqual([
      [23.4, 60],
      [23.3, 60],
      [23.2, 60]
    ]);
    expect(
      (copy.feature.properties?.coordinatesMeta as { name: string }[]).map(
        (m) => m.name
      )
    ).toEqual(['P5', 'P4', 'P3']);
    expect(copy.name).toBe('Old track → P3');
  });

  it('does not end at a point behind the vessel or at the last point', async () => {
    const t = following({ nextIndex: 2 });

    expect(await t.service.endActiveRouteAt('old', 2, 1)).toBeNull();
    expect(await t.service.endActiveRouteAt('old', 2, 4)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
  });

  it('does nothing once another route is followed than the one shown', async () => {
    const t = following();

    expect(await t.service.endActiveRouteAt('other', 1, 3)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
  });

  it('does nothing once the point headed for is not the one shown', async () => {
    const t = following({ nextIndex: 2 });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
  });

  it('drops the copy when the course changes while it is stored', async () => {
    const t = following({ nextIndex: 1 });
    t.skres.postToServer.mockImplementationOnce(() => {
      t.course.courseData.set({ pointIndex: 2 });
      return Promise.resolve({ id: 'copy-1' });
    });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    await settle();

    expect(t.course.activateRoute).not.toHaveBeenCalled();
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'copy-1');
  });

  it('does nothing when the route on the server is not the one shown', async () => {
    const t = following();
    const edited = namedRoute('old', 5)[1];
    edited.feature.geometry.coordinates.splice(2, 0, [23.15, 60.01]);
    t.skres.fromServer.mockImplementation(() => Promise.resolve(edited));

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
  });

  it('does nothing when the route cannot be read from the server', async () => {
    const t = following();
    const refused = new HttpErrorResponse({
      status: 403,
      statusText: 'Forbidden',
      url: '/signalk/v2/api/resources/routes/old'
    });
    t.skres.fromServer.mockImplementation(() => Promise.reject(refused));

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
    expect(t.app.parseHttpErrorResponse).toHaveBeenCalledWith(refused);
    expect((t.app.parseHttpErrorResponse.mock.calls[0] as unknown[])[0]).toBe(
      refused
    );
  });

  it('follows nothing when the server stores the copy without an id', async () => {
    const t = following();
    t.skres.postToServer.mockImplementationOnce(() => Promise.resolve({}));

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    expect(t.course.activateRoute).not.toHaveBeenCalled();
  });

  it('does nothing when the server course has moved on', async () => {
    const t = following({ nextIndex: 1 });
    t.setServerActiveRoute('old', { pointIndex: 2, reverse: false });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    expect(t.skres.postToServer).not.toHaveBeenCalled();
  });

  it('drops the copy when the server course changes while it is stored', async () => {
    const t = following({ nextIndex: 1 });
    t.skres.postToServer.mockImplementationOnce(() => {
      t.setServerActiveRoute(null);
      return Promise.resolve({ id: 'copy-1' });
    });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    await settle();

    expect(t.course.activateRoute).not.toHaveBeenCalled();
    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'copy-1');
  });

  it('removes the copy again when the server will not follow it', async () => {
    const t = following();
    t.course.activateRoute.mockResolvedValueOnce(false);

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBeNull();
    await settle();

    expect(t.skres.deleteFromServer).toHaveBeenCalledWith('routes', 'copy-1');
  });

  it('moves an info panel showing the route to the copy', async () => {
    const t = following();
    t.infoPanel.item.set({ id: 'old' });

    await t.service.endActiveRouteAt('old', 1, 3);

    expect(t.infoPanel.open).toHaveBeenCalledWith('routes', 'copy-1');
  });

  it('keeps a temporary route that END HERE was cut from', async () => {
    const t = following({ temporary: true });
    t.course.activateRoute.mockImplementationOnce(() => {
      t.server.routes = [...t.server.routes, ['copy-1', posted(t), true]];
      t.setServerActiveRoute('copy-1', { pointIndex: 1 });
      return Promise.resolve(true);
    });

    expect(await t.service.endActiveRouteAt('old', 1, 3)).toBe('copy-1');
    await settle();

    expect(
      (posted(t).feature.properties?.['temporary'] as TemporaryRouteMarker)
        .source
    ).toBe('old');
    expect(t.skres.listFromServer).toHaveBeenCalled();
    expect(t.skres.deleteFromServer).not.toHaveBeenCalled();
  });

  it('names no source when the route END HERE was cut from is saved', async () => {
    const t = following();

    await t.service.endActiveRouteAt('old', 1, 3);

    expect(
      (posted(t).feature.properties?.['temporary'] as TemporaryRouteMarker)
        .source
    ).toBeUndefined();
  });
});
