import { describe, it, expect } from 'vitest';
import { signal } from '@angular/core';
import { SKResourceService } from './resources.service';
import { FBRoute, FBRoutes } from 'src/app/types/resources/freeboard';

/**
 * The route being followed stays on the map when routes are hidden from the
 * Route list: its line and direction chevrons show the way ahead. The hide
 * is still recorded in the selection, so it applies once following ends. Exercised on a bare prototype with a mock app,
 * as in resources-route-hide.spec.
 */
const route = (id: string): FBRoute => [id, {}, true] as unknown as FBRoute;

function svc(
  selections: string[] | null,
  cache: FBRoutes,
  activeRoute: string | null
): SKResourceService {
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  Object.assign(s as unknown as Record<string, unknown>, {
    app: {
      config: { selections: { routes: selections } },
      data: { activeRoute },
      saveConfig: (): void => undefined,
      debug: (): void => undefined
    },
    routeCacheSignal: signal<FBRoutes>(cache)
  });
  return s;
}

const cacheIds = (s: SKResourceService) =>
  (s as unknown as { routeCacheSignal: () => FBRoutes })
    .routeCacheSignal()
    .map((r) => r[0]);

const selectionOf = (s: SKResourceService) =>
  (
    s as unknown as {
      app: { config: { selections: { routes: string[] | null } } };
    }
  ).app.config.selections.routes;

describe('SKResourceService.routeRemove()', () => {
  it('keeps the active route when every route is hidden', () => {
    const s = svc(null, [route('r1'), route('r2')], 'r2');
    s.routeRemove();
    expect(cacheIds(s)).toEqual(['r2']);
    // the hide is recorded, so the route goes once following ends
    expect(selectionOf(s)).toEqual([]);
  });

  it('keeps the active route when it is hidden on its own', () => {
    const s = svc(['r1', 'r2'], [route('r1'), route('r2')], 'r2');
    s.routeRemove(['r1', 'r2']);
    expect(cacheIds(s)).toEqual(['r2']);
    expect(selectionOf(s)).toEqual([]);
  });

  it('hides every route when none is active', () => {
    const s = svc(null, [route('r1'), route('r2')], null);
    s.routeRemove();
    expect(cacheIds(s)).toEqual([]);
    expect(selectionOf(s)).toEqual([]);
  });
});

describe('SKResourceService.refreshRoutes() and the followed route', () => {
  const served = (selected: Record<string, boolean>): FBRoutes =>
    Object.entries(selected).map(
      ([id, shown]) => [id, {}, shown] as unknown as FBRoute
    );

  it('shows the followed route without adding it to the selection', async () => {
    const s = svc([], [], 'r2');
    Object.assign(s as unknown as Record<string, unknown>, {
      listFromServer: async () => served({ r1: false, r2: false })
    });
    await s.refreshRoutes();
    expect(cacheIds(s)).toEqual(['r2']);
    expect(
      (
        s as unknown as { routeCacheSignal: () => FBRoutes }
      ).routeCacheSignal()[0][2]
    ).toBe(true);
    expect(selectionOf(s)).toEqual([]);
  });

  it('leaves out a hidden route whose following ended during the fetch', async () => {
    const s = svc([], [], 'r2');
    Object.assign(s as unknown as Record<string, unknown>, {
      listFromServer: async () => {
        (
          s as unknown as { app: { data: { activeRoute: string | null } } }
        ).app.data.activeRoute = null;
        return served({ r1: false, r2: false });
      }
    });
    await s.refreshRoutes();
    expect(cacheIds(s)).toEqual([]);
  });

  it('shows only the selected routes when none is followed', async () => {
    const s = svc(['r1'], [], null);
    Object.assign(s as unknown as Record<string, unknown>, {
      listFromServer: async () => served({ r1: true, r2: false })
    });
    await s.refreshRoutes();
    expect(cacheIds(s)).toEqual(['r1']);
  });
});

// The active route stays cached after it is hidden, so showing it again from
// the Route list (one row, or select all on a filtered list) must not cache it
// twice (#1446).
describe('SKResourceService.routeAdd()', () => {
  it('replaces a route that is still cached instead of adding it again', () => {
    const s = svc([], [route('r2')], 'r2');
    Object.assign(s as unknown as Record<string, unknown>, {
      loadAlwaysLoadedWaypoints: (): void => undefined
    });
    s.routeAdd([route('r1'), route('r2')]);
    expect(cacheIds(s).sort()).toEqual(['r1', 'r2']);
    expect(selectionOf(s)).toEqual(['r1', 'r2']);
  });
});
