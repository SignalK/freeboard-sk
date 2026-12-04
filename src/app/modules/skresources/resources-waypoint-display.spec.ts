import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';

import { SKResourceService } from './resources.service';
import { AppFacade } from '../../app.facade';
import { FBMapInteractService } from '../map/fbmap-interact.service';
import { SKWorkerService } from '../skstream/skstream.service';
import type { FBWaypoint, FBWaypoints } from '../../types/resources/freeboard';
import type { DisplayChoices } from './waypoint-display';
import { defaultConfig } from '../../app.config';

/**
 * Waypoint display choices (`resources.displayMatch`): show rules and a
 * baseline, saved as a short list and never expanded into ids, applied to
 * waypoints as they enter the cache. A large source is loaded by area, so
 * nothing here may read the whole store to carry out a choice.
 */
const MARINA = [{ path: 'type', op: 'eq' as const, value: 'custom:marina' }];
const wpt = (id: string, type: string): FBWaypoint =>
  [
    id,
    { name: id, type, feature: { properties: {} } },
    false
  ] as unknown as FBWaypoint;

// The "server": two areas of a source too large to read in full.
const NORTH = [wpt('m1', 'custom:marina'), wpt('a1', 'custom:anchorage')];
const SOUTH = [wpt('m2', 'custom:marina'), wpt('a2', 'custom:anchorage')];

describe('SKResourceService waypoint display choices', () => {
  let s: SKResourceService;
  let config: {
    selections: { waypoints: string[]; waypointDisplay: DisplayChoices };
  };
  let listFromServer: ReturnType<typeof vi.spyOn>;
  let appData: { activeWaypoint: string | null };
  let server: FBWaypoints;
  let saveConfig: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    appData = { activeWaypoint: null };
    saveConfig = vi.fn();
    config = {
      selections: {
        waypoints: [],
        waypointDisplay: { baseline: 'none', rules: [] }
      }
    };
    TestBed.configureTestingModule({
      providers: [
        SKResourceService,
        {
          provide: AppFacade,
          useValue: {
            config,
            data: appData,
            // a server read in one list: no providers to load one by one
            skApiVersion: 1,
            saveConfig,
            debug: () => {}
          }
        },
        { provide: MatDialog, useValue: {} },
        { provide: SignalKClient, useValue: {} },
        {
          provide: SKWorkerService,
          useValue: { resource$: () => new Subject() }
        },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    s = TestBed.inject(SKResourceService);
    server = [...NORTH, ...SOUTH].map(copy);
    listFromServer = vi
      .spyOn(s, 'listFromServer')
      .mockImplementation(async () => server.map(copy) as never);
    vi.spyOn(s, 'fromServer').mockImplementation((async (
      _collection: string,
      id: string
    ) => {
      const found = server.find((w) => w[0] === id);
      if (!found) {
        throw new Error('404');
      }
      return copy(found)[1];
    }) as never);
  });

  const copy = (w: FBWaypoint): FBWaypoint => [w[0], { ...w[1] }, w[2]];
  /** Edit a waypoint's type on the server, as another client would. */
  const editOnServer = (id: string, type: string) =>
    (server = server.map((w) =>
      w[0] === id ? ([id, { ...w[1], type }, false] as FBWaypoint) : w
    ));
  /** Load one area, as area loading (#1439) will. */
  const loadArea = (area: FBWaypoints) =>
    s.mergeWaypoints(area.map(copy), true);
  const shown = () =>
    s
      .waypoints()
      .filter((w) => w[2])
      .map((w) => w[0])
      .sort();

  it('shows every loaded waypoint under the default choices, an untick only for the session', async () => {
    config.selections.waypointDisplay =
      defaultConfig().selections.waypointDisplay;
    await s.refreshWaypoints();
    expect(shown()).toEqual(['a1', 'a2', 'm1', 'm2']);

    s.setWaypointsShown(['a1'], false);
    expect(shown()).toEqual(['a2', 'm1', 'm2']);
    await s.refreshWaypoints();
    expect(shown()).toEqual(['a2', 'm1', 'm2']);
    // Nothing saved: an app reload shows it again.
    expect(config.selections.waypointDisplay).toEqual({
      baseline: 'all',
      rules: []
    });
    expect(config.selections.waypoints).toEqual([]);
  });

  it('shows a matching waypoint loaded after the rule, with no store read', () => {
    loadArea(NORTH);
    s.addWaypointShowRule({ match: MARINA });
    expect(shown()).toEqual(['m1']);

    loadArea(SOUTH);
    expect(shown()).toEqual(['m1', 'm2']);
    expect(listFromServer).not.toHaveBeenCalled();
    // The rule is saved as a rule, never as the ids it selects.
    expect(config.selections.waypoints).toEqual([]);
    expect(config.selections.waypointDisplay.rules).toEqual([
      { match: MARINA }
    ]);
  });

  it('keeps an untick across a refetch of its area, until a new match shows it again', () => {
    s.addWaypointShowRule({ match: MARINA });
    loadArea(NORTH);
    s.setWaypointsShown(['m1'], false);

    loadArea(NORTH);
    expect(shown()).toEqual([]);

    s.addWaypointShowRule({ match: MARINA });
    expect(shown()).toEqual(['m1']);
    // A repeated rule is not saved twice.
    expect(config.selections.waypointDisplay.rules).toHaveLength(1);
  });

  it('leaves a waypoint the new rule does not select as the user left it', () => {
    s.addWaypointShowRule({ match: MARINA });
    loadArea(NORTH);
    s.setWaypointsShown(['m1'], false);
    s.addWaypointShowRule({
      match: [{ path: 'type', op: 'eq', value: 'custom:anchorage' }]
    });
    expect(shown()).toEqual(['a1']);
  });

  it('saves a tick and resources.show({ ids }) as explicit shows', async () => {
    loadArea(NORTH);
    s.setWaypointsShown(['a1'], true);
    await s.showStored('waypoints', ['a2']);
    expect(config.selections.waypoints).toEqual(['a1', 'a2']);
    expect(shown()).toEqual(['a1', 'a2']);

    s.hideStored('waypoints', ['a1']);
    expect(config.selections.waypoints).toEqual(['a2']);
    expect(shown()).toEqual(['a2']);
  });

  it('shows a cached waypoint the user hid when resources.show lists it', async () => {
    s.addWaypointShowRule({ match: MARINA });
    await s.refreshWaypoints();
    s.setWaypointsShown(['m1'], false);
    await s.showStored('waypoints', ['m1']);
    expect(shown()).toEqual(['m1', 'm2']);
  });

  it.each([
    [
      'show all',
      () => s.setAllStoredVisible('waypoints', true),
      ['a1', 'a2', 'm1', 'm2']
    ],
    ['hide all', () => s.setAllStoredVisible('waypoints', false), []]
  ])(
    '%s clears earlier rules and explicit shows',
    async (_name, reset, expected) => {
      await s.refreshWaypoints();
      s.addWaypointShowRule({ match: MARINA });
      s.setWaypointsShown(['a1'], true);

      await reset();

      expect(config.selections.waypointDisplay.rules).toEqual([]);
      expect(config.selections.waypoints).toEqual([]);
      expect(shown()).toEqual(expected);
    }
  );

  it('makes exclusive a reset to none plus one show rule', async () => {
    await s.refreshWaypoints();
    s.resetWaypointDisplay('all');
    s.addWaypointShowRule({ match: MARINA });
    s.setWaypointsShown(['a1'], true);

    saveConfig.mockClear();
    s.showWaypointsExactly({ ids: ['a2'] });

    // one save, so a failed one leaves the previous choices saved
    expect(saveConfig).toHaveBeenCalledOnce();
    expect(config.selections.waypointDisplay).toEqual({
      baseline: 'none',
      rules: [{ ids: ['a2'] }]
    });
    expect(config.selections.waypoints).toEqual([]);
    expect(shown()).toEqual(['a2']);
  });

  it('ANDs ids and match under exclusive, now and for waypoints loaded later', () => {
    loadArea(NORTH);
    s.showWaypointsExactly({ ids: ['m1', 'a1', 'm2'], match: MARINA });
    expect(shown()).toEqual(['m1']);
    loadArea(SOUTH);
    expect(shown()).toEqual(['m1', 'm2']);
  });

  it('answers the list checkbox from the cached flag, or the choices for an unloaded waypoint', () => {
    s.addWaypointShowRule({ match: MARINA });
    loadArea(NORTH);
    s.setWaypointsShown(['m1'], false);
    expect(s.waypointShown('m1', NORTH[0][1])).toBe(false);
    expect(s.waypointShown('m2', SOUTH[0][1])).toBe(true);
    expect(s.waypointShown('a2', SOUTH[1][1])).toBe(false);
  });

  it('keeps a hide made before the waypoint was loaded, until a later rule selects it', () => {
    s.resetWaypointDisplay('all');
    loadArea(NORTH);
    // The list holds the whole store: untick a waypoint of an unloaded area.
    s.setWaypointsShown(['m2', 'a2'], false);
    expect(s.waypointShown('m2', SOUTH[0][1])).toBe(false);

    s.addWaypointShowRule({ match: MARINA });
    loadArea(SOUTH);
    expect(shown()).toEqual(['a1', 'm1', 'm2']);

    // Once loaded, the flag carries the choice: a refetch keeps it.
    loadArea(SOUTH);
    expect(shown()).toEqual(['a1', 'm1', 'm2']);
  });

  it('keeps one rule per match, merging listed ids', () => {
    s.addWaypointShowRule({ ids: ['m1'], match: MARINA });
    s.addWaypointShowRule({ ids: ['m2'], match: MARINA });
    expect(config.selections.waypointDisplay.rules).toEqual([
      { ids: ['m1', 'm2'], match: MARINA }
    ]);
    s.addWaypointShowRule({ match: MARINA });
    s.addWaypointShowRule({ ids: ['m3'], match: MARINA });
    expect(config.selections.waypointDisplay.rules).toEqual([
      { match: MARINA }
    ]);
  });

  it('shows the active waypoint on a refresh, even one the user hid', async () => {
    await s.refreshWaypoints();
    s.setWaypointsShown(['a1'], false);
    appData.activeWaypoint = 'a1';
    await s.refreshWaypoints();
    expect(shown()).toEqual(['a1']);
    expect(config.selections.waypoints).toEqual(['a1']);
  });

  it('shows a waypoint unticked under show all once an edit makes a later rule select it', async () => {
    s.resetWaypointDisplay('all');
    await s.refreshWaypoints();
    s.setWaypointsShown(['a1'], false);
    s.addWaypointShowRule({ match: MARINA });
    expect(shown()).not.toContain('a1');

    editOnServer('a1', 'custom:marina');
    await s.refreshWaypoints();
    expect(shown()).toContain('a1');
  });

  it('keeps an untick under show all through an edit that a rule does not select', async () => {
    s.resetWaypointDisplay('all');
    await s.refreshWaypoints();
    s.setWaypointsShown(['a1'], false);
    editOnServer('a1', 'custom:fuel');
    await s.refreshWaypoints();
    expect(shown()).not.toContain('a1');
  });

  it('hides a waypoint an edit takes out of its rule, even one edited in place', async () => {
    s.addWaypointShowRule({ match: MARINA });
    await s.refreshWaypoints();
    // A local edit changes the cached resource before the server has it.
    const cached = s.waypoints().find((w) => w[0] === 'm1') as FBWaypoint;
    (cached[1] as unknown as { type: string }).type = 'custom:anchorage';
    editOnServer('m1', 'custom:anchorage');
    await s.refreshWaypoints();
    expect(shown()).toEqual(['m2']);
  });

  it('keeps the session hides through a failed refresh', async () => {
    s.addWaypointShowRule({ match: MARINA });
    await s.refreshWaypoints();
    s.setWaypointsShown(['m1'], false);

    listFromServer.mockRejectedValueOnce(new Error('offline'));
    await s.refreshWaypoints();
    expect(s.waypoints()).toEqual([]);

    await s.refreshWaypoints();
    expect(shown()).toEqual(['m2']);
  });

  it('shows an unticked waypoint edited in place into a rule, at the next choice', async () => {
    s.resetWaypointDisplay('all');
    s.addWaypointShowRule({ match: MARINA });
    await s.refreshWaypoints();
    s.setWaypointsShown(['a1'], false);
    // A local edit moves it into the marina rule before the server has it.
    const cached = s.waypoints().find((w) => w[0] === 'a1') as FBWaypoint;
    (cached[1] as unknown as { type: string }).type = 'custom:marina';

    s.addWaypointShowRule({
      match: [{ path: 'type', op: 'eq', value: 'custom:fuel' }]
    });
    expect(shown()).toContain('a1');
  });

  it('treats a filtered refresh as a partial load, keeping what it leaves out', async () => {
    s.addWaypointShowRule({ match: MARINA });
    await s.refreshWaypoints();
    s.setWaypointsShown(['m1'], false);

    listFromServer.mockResolvedValueOnce(SOUTH.map(copy) as never);
    await s.refreshWaypoints('position=[0,0]&distance=1000');
    expect(s.waypoints().map((w) => w[0])).toContain('m1');

    await s.refreshWaypoints();
    expect(shown()).toEqual(['m2']);
  });
});
