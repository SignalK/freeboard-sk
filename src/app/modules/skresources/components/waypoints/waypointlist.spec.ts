import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WaypointListComponent } from './waypointlist';
import { AppFacade } from '../../../../app.facade';
import { SKResourceService } from '../../resources.service';
import { SKResourceGroupService } from '../groups/groups.service';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import type { FBWaypoint } from '../../../../types/resources/freeboard';
import type { WaypointRefresh } from '../../waypoint-area';

/**
 * The Waypoints list reads the waypoint cache (#1439). With a provider loaded
 * by area the cache holds only what has been loaded, so explicit shows of
 * waypoints missing from it are dropped only when the cache holds every
 * stored waypoint.
 */
describe('WaypointListComponent', () => {
  const entry = (id: string): FBWaypoint =>
    [id, { name: id }, true] as unknown as FBWaypoint;
  let complete: ReturnType<typeof signal<boolean>>;
  let refresh: WaypointRefresh;
  let skres: {
    waypoints: ReturnType<typeof signal<FBWaypoint[]>>;
    waypointsComplete: ReturnType<typeof signal<boolean>>;
    refreshWaypoints: ReturnType<typeof vi.fn>;
    selectionClean: ReturnType<typeof vi.fn>;
  };
  let alerts: string[];

  beforeEach(() => {
    complete = signal(false);
    refresh = { ok: true, complete: true };
    alerts = [];
    skres = {
      waypoints: signal([entry('w1')]),
      waypointsComplete: complete,
      refreshWaypoints: vi.fn(async () => refresh),
      selectionClean: vi.fn()
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SKResourceService, useValue: skres },
        {
          provide: AppFacade,
          useValue: {
            sIsFetching: signal(false),
            showAlert: (_title: string, message: string) =>
              alerts.push(message),
            debug: () => {}
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SKResourceGroupService, useValue: {} },
        { provide: ResourceTemplatesService, useValue: { refresh: () => {} } }
      ]
    });
  });

  const create = () =>
    TestBed.runInInjectionContext(
      () =>
        new WaypointListComponent(
          skres as unknown as SKResourceService
        ) as unknown as {
          ngOnInit(): void;
          reload(): Promise<void>;
        }
    );

  it('cleans explicit shows on opening only after a complete refresh', () => {
    create().ngOnInit();
    expect(skres.selectionClean).not.toHaveBeenCalled();

    complete.set(true);
    create().ngOnInit();
    expect(skres.selectionClean).toHaveBeenCalledExactlyOnceWith('waypoints', [
      'w1'
    ]);
  });

  it('cleans explicit shows on Reload only when every provider was read in full', async () => {
    refresh = { ok: true, complete: false };
    await create().reload();
    expect(skres.selectionClean).not.toHaveBeenCalled();

    refresh = { ok: true, complete: true };
    await create().reload();
    expect(skres.selectionClean).toHaveBeenCalledTimes(1);
  });

  it('says so on Reload when waypoints could not be loaded', async () => {
    refresh = { ok: false, complete: false };
    await create().reload();
    expect(alerts).toEqual([
      'Some waypoints could not be loaded from the server.'
    ]);
    expect(skres.selectionClean).not.toHaveBeenCalled();
  });
});
