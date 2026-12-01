import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { SKResourceService } from './resources.service';
import { SKWaypoint } from './resource-classes';
import { FBWaypoints, WaypointResource } from 'src/app/types';

/**
 * A waypoint's root `type` may be a value Freeboard doesn't know, written by
 * another app (a Structured Resources template id such as `custom:marina`).
 * The loader keeps it exactly as received, since the loaded object is what a
 * later save sends back. Exercised on a bare prototype instance with the
 * server call stubbed, as in resources-route-coords.spec.ts.
 */
describe('SKResourceService waypoint type', () => {
  const resource = (type: string) =>
    ({
      name: 'Marina',
      type,
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-80.1, 25.7] },
        properties: {}
      }
    }) as unknown as WaypointResource;

  const service = () => {
    const svc = Object.create(SKResourceService.prototype) as SKResourceService;
    const putToServer = vi.fn(async () => ({}));
    Object.assign(svc as unknown as Record<string, unknown>, {
      app: { parseHttpErrorResponse: vi.fn(), debug: vi.fn() },
      waypointCacheSignal: signal([] as FBWaypoints),
      putToServer
    });
    return { svc, putToServer };
  };

  const load = (svc: SKResourceService, type: string) =>
    svc.transform('waypoints', resource(type), 'wpt-1') as SKWaypoint;

  it.each(['custom:marina', 'MyApp:Dive-Site', 'pseudoAtoN'])(
    'loads type %s exactly as received',
    (type) => {
      expect(load(service().svc, type).type).toBe(type);
    }
  );

  it('still takes a legacy skType property as the type, unchanged', () => {
    const r = resource('');
    (r.feature.properties as Record<string, unknown>).skType = 'Whale';
    const { svc } = service();
    expect((svc.transform('waypoints', r, 'wpt-1') as SKWaypoint).type).toBe(
      'Whale'
    );
  });

  it('sends the type back unchanged when the waypoint is dragged', () => {
    const { svc, putToServer } = service();
    const wpt = load(svc, 'MyApp:Dive-Site');
    (
      svc as unknown as { waypointCacheSignal: ReturnType<typeof signal> }
    ).waypointCacheSignal.set([['wpt-1', wpt, true]]);

    svc.updateWaypointPosition('wpt-1', [-80.2, 25.8]);

    expect(putToServer).toHaveBeenCalledWith(
      'waypoints',
      'wpt-1',
      expect.objectContaining({ type: 'MyApp:Dive-Site' })
    );
  });
});
