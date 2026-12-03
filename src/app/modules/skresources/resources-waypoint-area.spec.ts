import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';
import { SignalKClient } from 'signalk-client-angular';

import { SKResourceService } from './resources.service';
import { AppFacade } from '../../app.facade';
import { FBMapInteractService } from '../map/fbmap-interact.service';
import { SKWorkerService } from '../skstream/skstream.service';
import type { FBWaypoint } from '../../types/resources/freeboard';
import type { PathValue } from '../../types';
import type { DisplayChoices } from './waypoint-display';
import {
  AREA_RETRY_MS,
  BY_ID_BATCH,
  LARGE_PROVIDER_COUNT,
  type WaypointLoadOverride
} from './waypoint-area';

/**
 * Loading waypoints by provider (#1439): small providers in full, large ones
 * by area around the map centre, and the always-loaded waypoints by id. The
 * fake server below holds three providers:
 *
 * - `own`: a few waypoints, listed in full;
 * - `big`: more than N waypoints, in two clusters 2 degrees apart;
 * - `posonly`: refuses any list without an area.
 */
type Fake = [string, number, number]; // id, lon, lat

const cluster = (prefix: string, n: number, lon: number, lat: number): Fake[] =>
  Array.from({ length: n }, (_, i) => [`${prefix}${i}`, lon, lat] as Fake);

const OWN: Fake[] = [
  ['own1', -80, 25],
  ['own2', -70, 40]
];
const BIG: Fake[] = [
  ...cluster('bigA', LARGE_PROVIDER_COUNT, -80, 25),
  ...cluster('bigB', 10, -78, 25),
  ['bigFar', 10, 50]
];
const POSONLY: Fake[] = [
  ['posA', -80, 25],
  ['posB', -78, 25]
];

const toEntry = ([id, lon, lat]: Fake): FBWaypoint =>
  [
    id,
    {
      name: id,
      type: id.startsWith('bigA') ? 'Marina' : 'Anchorage',
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {}
      }
    },
    false
  ] as unknown as FBWaypoint;

const VIEW_A = {
  center: [-80, 25] as [number, number],
  zoom: 12,
  halfDiagonal: 20000
};
const VIEW_B = {
  center: [-78, 25] as [number, number],
  zoom: 12,
  halfDiagonal: 20000
};

describe('SKResourceService waypoint loading by area', () => {
  let s: SKResourceService;
  let config: {
    selections: { waypoints: string[]; waypointDisplay: DisplayChoices };
    resources: {
      waypoints: {
        minZoom: number;
        providers: Record<string, WaypointLoadOverride>;
      };
    };
  };
  let appData: { activeWaypoint: string | null; activeRoute: string | null };
  let stores: Record<string, Fake[]>;
  /** How the server answers `_providers`: a list, 404 (old server), or 503. */
  let providersAnswer: 'list' | 'missing' | 'down';
  /** Providers whose area queries fail. */
  let areaFails: Set<string>;
  /** When set, area answers wait for it. */
  let areaGate: Promise<void> | null;
  /** When set, probe answers wait for it. */
  let probeGate: Promise<void> | null;
  /** When set, answers by id wait for it. */
  let byIdGate: Promise<void> | null;
  /** The clock (ms) the service reads. */
  let clock: number;
  let queries: string[];
  let byId: string[];
  /** Routes as the server stores them: [id, resource, shown]. */
  let routes: Array<[string, unknown, boolean]>;
  /** Providers whose probe waits for its gate. */
  let probeGates: Map<string, Promise<void>>;
  /** When set, a list of every waypoint (no provider) waits for it. */
  let fullGate: Promise<void> | null;
  /** A list of every waypoint fails. */
  let fullFails: boolean;

  beforeEach(() => {
    appData = { activeWaypoint: null, activeRoute: null };
    config = {
      selections: {
        waypoints: [],
        waypointDisplay: { baseline: 'all', rules: [] }
      },
      resources: { waypoints: { minZoom: 10, providers: {} } }
    };
    stores = { own: [...OWN], big: [...BIG], posonly: [...POSONLY] };
    providersAnswer = 'list';
    areaFails = new Set();
    areaGate = null;
    probeGate = null;
    probeGates = new Map();
    fullGate = null;
    fullFails = false;
    byIdGate = null;
    clock = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    queries = [];
    byId = [];
    routes = [];
    TestBed.configureTestingModule({
      providers: [
        SKResourceService,
        {
          provide: AppFacade,
          useValue: {
            config,
            data: appData,
            skApiVersion: 2,
            saveConfig: () => {},
            debug: () => {}
          }
        },
        { provide: MatDialog, useValue: {} },
        {
          provide: SignalKClient,
          useValue: {
            api: {
              get: (_v: number, path: string) =>
                path !== '/resources/waypoints/_providers' ||
                providersAnswer === 'missing'
                  ? throwError(() => ({ status: 404 }))
                  : providersAnswer === 'down'
                    ? throwError(() => ({ status: 503 }))
                    : of(Object.keys(stores))
            }
          }
        },
        {
          provide: SKWorkerService,
          useValue: { resource$: () => new Subject() }
        },
        { provide: FBMapInteractService, useValue: {} }
      ]
    });
    s = TestBed.inject(SKResourceService);
    vi.spyOn(s, 'listFromServer').mockImplementation((async (
      collection: string,
      query?: string
    ) => {
      if (collection === 'routes') {
        // Through the same transform as a server answer.
        return routes.map(([id, raw, shown]) => [
          id,
          s.transform('routes', structuredClone(raw) as never, id),
          shown
        ]);
      }
      queries.push(query ?? '');
      const params = new URLSearchParams(query ?? '');
      if ((query ?? '').includes('limit=')) {
        await (probeGates.get(params.get('provider') ?? '') ?? probeGate);
      }
      if (fullGate && !params.get('provider')) {
        await fullGate;
      }
      if (fullFails && !params.get('provider')) {
        throw new Error('offline');
      }
      if ((query ?? '').includes('position=')) {
        const provider = new URLSearchParams(query).get('provider') ?? '';
        // The answer as the server has it when asked, delivered later.
        const answer = listWaypoints(query ?? '');
        if (areaGate) {
          await areaGate;
        }
        if (areaFails.has(provider)) {
          throw new Error('503');
        }
        return answer;
      }
      return listWaypoints(query ?? '');
    }) as never);
    vi.spyOn(s, 'fromServer').mockImplementation((async (
      _collection: string,
      id: string
    ) => {
      byId.push(id);
      if (byIdGate) {
        await byIdGate;
      }
      const found = Object.values(stores)
        .flat()
        .find((w) => w[0] === id);
      if (!found) {
        throw new Error('404');
      }
      return toEntry(found)[1];
    }) as never);
  });

  /** The fake server's list: by provider, limit and square area. */
  function listWaypoints(query: string): FBWaypoint[] {
    const q = new URLSearchParams(query.replace(/^\?/, ''));
    const provider = q.get('provider');
    const all = provider
      ? (stores[provider] ?? [])
      : Object.entries(stores)
          .filter(([p]) => p !== 'posonly')
          .flatMap(([, w]) => w);
    const position = q.get('position');
    let list = all;
    if (position) {
      const [lon, lat] = JSON.parse(position) as number[];
      const half = Number(q.get('distance')) / 111000;
      list = all.filter(
        (w) => Math.abs(w[1] - lon) <= half && Math.abs(w[2] - lat) <= half
      );
    } else if (provider === 'posonly') {
      // What the server answers when a provider refuses the list.
      throw { status: 404, message: 'Error retrieving resources!' };
    }
    const limit = q.get('limit');
    return list.slice(0, limit ? Number(limit) : undefined).map(toEntry);
  }

  /** A displayed route whose points link to the waypoints `ids`. */
  const routeLinking = (...ids: string[]): [string, unknown, boolean] => [
    'r1',
    {
      name: 'r1',
      distance: 0,
      feature: {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: ids.map((_id, i) => [-80 + i, 25])
        },
        properties: {
          coordinatesMeta: ids.map((id) => ({
            href: `/resources/waypoints/${id}`
          }))
        }
      }
    },
    true
  ];

  const cached = () => s.waypoints().map((w) => w[0]);
  const has = (id: string) => cached().includes(id);
  const areaQueries = () => queries.filter((q) => q.includes('position='));
  const flush = () => new Promise((r) => setTimeout(r));

  describe('provider classification', () => {
    it('loads a small provider in full with the probe alone', async () => {
      await s.refreshWaypoints();

      expect(queries).toContain(
        `provider=own&limit=${LARGE_PROVIDER_COUNT + 1}`
      );
      expect(queries.filter((q) => q.startsWith('provider=own'))).toHaveLength(
        1
      );
      expect(has('own1') && has('own2')).toBe(true);
      expect(s.waypointProviders()).toContainEqual({
        id: 'own',
        detected: 'full',
        mode: 'full',
        count: 2
      });
    });

    it('finds a provider large when the probe returns more than N, and keeps none of its sample', async () => {
      const result = await s.refreshWaypoints();

      expect(s.waypointProviders()).toContainEqual({
        id: 'big',
        detected: 'area',
        mode: 'area'
      });
      expect(s.waypointsLoadedByArea()).toBe(true);
      expect(cached().some((id) => id.startsWith('big'))).toBe(false);
      expect(result).toEqual({ ok: true, complete: false });
    });

    it('finds a provider large when it refuses a list with no area, and probes it again', async () => {
      await s.refreshWaypoints();
      expect(s.waypointProviders()).toContainEqual({
        id: 'posonly',
        detected: 'area',
        mode: 'area'
      });

      await s.refreshWaypoints();
      expect(
        queries.filter(
          (q) => q === `provider=posonly&limit=${LARGE_PROVIDER_COUNT + 1}`
        )
      ).toHaveLength(2);
    });

    it('does not probe a large provider again in the session', async () => {
      await s.refreshWaypoints();
      await s.refreshWaypoints();

      expect(
        queries.filter((q) => q.startsWith('provider=big&limit'))
      ).toHaveLength(1);
    });

    it('follows an override to load in full', async () => {
      config.resources.waypoints.providers['big'] = 'full';
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();

      expect(queries).toContain('provider=big');
      expect(queries.some((q) => q.startsWith('provider=big&position'))).toBe(
        false
      );
      expect(has('bigFar')).toBe(true);
    });

    it('follows an override to load by area without a probe', async () => {
      config.resources.waypoints.providers['own'] = 'area';
      await s.refreshWaypoints();

      expect(queries.some((q) => q.startsWith('provider=own&limit'))).toBe(
        false
      );
      expect(s.waypointProviders()).toContainEqual({
        id: 'own',
        detected: undefined,
        mode: 'area'
      });
    });

    it('reads every waypoint in one request from a server that cannot list its providers', async () => {
      providersAnswer = 'missing';
      // Such a server has no area-only providers to leave out of the list.
      delete stores['posonly'];
      const result = await s.refreshWaypoints();

      expect(queries).toEqual(['']);
      expect(s.waypointsLoadedByArea()).toBe(false);
      expect(result).toEqual({ ok: true, complete: true });
      expect(cached().sort()).toEqual([...OWN, ...BIG].map((w) => w[0]).sort());
    });

    it('reports a probe that fails, rather than taking the provider for area-only', async () => {
      probeGates.set('own', Promise.reject({ status: 503 }));
      probeGates.get('own')?.catch(() => undefined);
      const result = await s.refreshWaypoints();

      expect(result.ok).toBe(false);
      expect(s.waypointProviders()).toContainEqual({
        id: 'own',
        detected: undefined,
        mode: 'full',
        failed: true
      });
    });

    it('lets a later refresh decide when an earlier one answers last', async () => {
      let open!: () => void;
      probeGates.set('big', new Promise((r) => (open = r)));
      const first = s.refreshWaypoints();
      await flush();

      config.resources.waypoints.providers['big'] = 'full';
      await s.refreshWaypoints();
      open();
      await first;

      expect(s.waypointProviders()).toContainEqual({
        id: 'big',
        detected: undefined,
        mode: 'full',
        count: BIG.length
      });
    });

    it('keeps what is loaded when the provider list fails, rather than read every provider', async () => {
      s.setWaypointView(VIEW_A);
      await s.refreshWaypoints();
      expect(has('posA')).toBe(true);
      queries = [];
      providersAnswer = 'down';

      const result = await s.refreshWaypoints();

      expect(result).toEqual({ ok: false, complete: false });
      expect(queries).toEqual([]);
      expect(has('posA') && has('own1')).toBe(true);
      expect(s.waypointsLoadedByArea()).toBe(true);
    });
  });

  describe('loading by area', () => {
    it('asks each large provider for the area around the map centre', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();

      expect(areaQueries()).toEqual([
        'provider=big&position=[-80,25]&distance=40000',
        'provider=posonly&position=[-80,25]&distance=40000'
      ]);
      expect(has('posA')).toBe(true);
      expect(has('posB')).toBe(false);
    });

    it('loads the area on refresh when the map has reported its view', async () => {
      s.setWaypointView(VIEW_A);
      await s.refreshWaypoints();

      expect(areaQueries()).toHaveLength(2);
      expect(has('posA')).toBe(true);
    });

    it('asks nothing until the centre moves half the radius', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();
      s.setWaypointView({ ...VIEW_A, center: [-80, 25.1] });
      await flush();

      expect(areaQueries()).toHaveLength(2);
    });

    it('loads the next area past half the radius, keeping what was loaded', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();
      s.setWaypointView(VIEW_B);
      await flush();

      expect(areaQueries()).toHaveLength(4);
      expect(has('posA') && has('posB') && has('bigB0')).toBe(true);
    });

    it('asks nothing below the minimum zoom and keeps what is loaded', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();
      s.setWaypointView({ ...VIEW_B, zoom: 9 });
      await flush();

      expect(areaQueries()).toHaveLength(2);
      expect(has('posA')).toBe(true);
      expect(has('posB')).toBe(false);
    });

    it('asks only a provider whose area request failed again, and not before the retry wait', async () => {
      await s.refreshWaypoints();
      areaFails.add('posonly');
      s.setWaypointView(VIEW_A);
      await flush();
      expect(has('posA')).toBe(false);
      expect(has('bigA0')).toBe(true);
      areaFails.clear();
      const nudge = () =>
        s.setWaypointView({ ...VIEW_A, center: [-80, 25.01] });

      // Within the wait: no one is asked, however often the view changes.
      clock += AREA_RETRY_MS - 1;
      nudge();
      nudge();
      await flush();
      expect(areaQueries()).toHaveLength(2);

      clock += 1;
      nudge();
      await flush();
      expect(areaQueries().slice(2)).toEqual([
        'provider=posonly&position=[-80,25.01]&distance=40000'
      ]);
      expect(has('posA')).toBe(true);
    });

    it('keeps a delta that lands while an area request is under way', async () => {
      await s.refreshWaypoints();
      let open!: () => void;
      areaGate = new Promise((r) => (open = r));
      s.setWaypointView(VIEW_A);
      await flush();

      const moved = toEntry(['posA', -79, 24])[1];
      (
        s as unknown as { processResourceMessage(msg: PathValue[]): void }
      ).processResourceMessage([
        { path: 'resources.waypoints.posA', value: moved }
      ] as PathValue[]);
      open();
      await flush();

      const posA = s.waypoints().find((w) => w[0] === 'posA');
      expect(posA?.[1].feature.geometry.coordinates).toEqual([-79, 24]);
    });

    it('keeps an untick when an area is loaded again', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();
      s.setWaypointsShown(['posA'], false);

      s.setWaypointView(VIEW_B);
      await flush();
      s.setWaypointView(VIEW_A);
      await flush();

      expect(areaQueries()).toHaveLength(6);
      expect(s.waypoints().find((w) => w[0] === 'posA')?.[2]).toBe(false);
      expect(s.waypoints().find((w) => w[0] === 'posB')?.[2]).toBe(true);
    });
  });

  describe('a full reload of a small provider', () => {
    it('drops the waypoints it no longer has, and nothing loaded by area', async () => {
      await s.refreshWaypoints();
      s.setWaypointView(VIEW_A);
      await flush();
      stores['own'] = [OWN[0]];

      await s.refreshWaypoints();

      expect(has('own2')).toBe(false);
      expect(has('own1') && has('posA')).toBe(true);
    });

    it('drops the waypoints of a provider that is gone', async () => {
      await s.refreshWaypoints();
      delete stores['own'];

      await s.refreshWaypoints();

      expect(has('own1')).toBe(false);
    });

    it('says the cache is the whole store only when every provider was read in full, and cleans no shows itself', async () => {
      config.selections.waypoints = ['own1', 'gone'];
      expect(await s.refreshWaypoints()).toEqual({ ok: true, complete: false });

      delete stores['big'];
      delete stores['posonly'];
      expect(await s.refreshWaypoints()).toEqual({ ok: true, complete: true });
      expect(config.selections.waypoints).toEqual(['own1', 'gone']);
    });
  });

  describe('always-loaded waypoints', () => {
    it('loads the active waypoint by id, whatever the zoom or distance', async () => {
      appData.activeWaypoint = 'bigFar';
      s.setWaypointView({ ...VIEW_A, zoom: 3 });
      await s.refreshWaypoints();

      expect(byId).toEqual(['bigFar']);
      expect(s.waypoints().find((w) => w[0] === 'bigFar')?.[2]).toBe(true);
    });

    it('loads the waypoints a displayed route links to by href', async () => {
      await s.refreshWaypoints();
      routes = [routeLinking('posB', 'own1')];

      await s.refreshRoutes();
      await flush();

      // own1 is loaded already: only posB is asked for.
      expect(byId).toEqual(['posB']);
      expect(has('posB')).toBe(true);
    });

    it('shows a waypoint shown by id, loading it from wherever it is', async () => {
      config.selections.waypointDisplay = { baseline: 'none', rules: [] };
      await s.refreshWaypoints();

      s.waypointAddFromServer(['bigFar']);
      await flush();

      expect(byId).toEqual(['bigFar']);
      expect(s.waypoints().find((w) => w[0] === 'bigFar')?.[2]).toBe(true);
    });
  });

  describe('loads and deltas under way together', () => {
    const delta = (id: string, value: unknown) =>
      (
        s as unknown as { processResourceMessage(msg: PathValue[]): void }
      ).processResourceMessage([
        { path: `resources.waypoints.${id}`, value }
      ] as PathValue[]);

    it('keeps a delta that lands while a provider is read in full', async () => {
      let open!: () => void;
      probeGate = new Promise((r) => (open = r));
      const refresh = s.refreshWaypoints();
      await flush();

      delta('own1', toEntry(['own1', -79, 24])[1]);
      open();
      await refresh;

      const own1 = s.waypoints().find((w) => w[0] === 'own1');
      expect(own1?.[1].feature.geometry.coordinates).toEqual([-79, 24]);
    });

    it('loads a waypoint again when a partial delta lands while it is loading by id', async () => {
      await s.refreshWaypoints();
      let open!: () => void;
      byIdGate = new Promise((r) => (open = r));
      const load = s.loadWaypointsById(['posB']);
      await flush();

      // Moved on the server; the delta carries only part of it.
      stores['posonly'] = [POSONLY[0], ['posB', -77, 26]];
      delta('posB', { name: 'renamed' });
      byIdGate = null;
      open();
      await load;
      await flush();

      expect(byId).toEqual(['posB', 'posB']);
      const posB = s.waypoints().find((w) => w[0] === 'posB');
      expect(posB?.[1].feature.geometry.coordinates).toEqual([-77, 26]);
    });

    it('keeps a waypoint a delta recreated while its provider was read without it', async () => {
      await s.refreshWaypoints();
      stores['own'] = [OWN[0]];
      let open!: () => void;
      probeGates.set('own', new Promise((r) => (open = r)));
      const refresh = s.refreshWaypoints();
      await flush();

      delta('own2', toEntry(['own2', -70, 40])[1]);
      open();
      await refresh;

      expect(has('own2')).toBe(true);
    });

    it('drops a waypoint no provider lists once every provider was read in full', async () => {
      delete stores['big'];
      delete stores['posonly'];
      // Known only from a delta, its delete missed.
      delta('ghost', toEntry(['ghost', -80, 25])[1]);
      expect(has('ghost')).toBe(true);

      await s.refreshWaypoints();

      expect(has('ghost')).toBe(false);
    });

    it('keeps a delta that lands while a server without providers is read in full', async () => {
      providersAnswer = 'missing';
      await s.refreshWaypoints();
      let open!: () => void;
      fullGate = new Promise((r) => (open = r));
      const refresh = s.refreshWaypoints();
      await flush();

      delta('own1', null);
      delta('new1', toEntry(['new1', -80, 25])[1]);
      open();
      await refresh;

      expect(has('own1')).toBe(false);
      expect(has('new1')).toBe(true);
    });

    it('drops an area answer from a provider that is gone by the time it arrives', async () => {
      await s.refreshWaypoints();
      let open!: () => void;
      areaGate = new Promise((r) => (open = r));
      s.setWaypointView(VIEW_A);
      await flush();

      delete stores['posonly'];
      const refresh = s.refreshWaypoints();
      await flush();
      open();
      await refresh;
      await flush();

      expect(has('posA')).toBe(false);
      expect(has('bigA0')).toBe(true);
    });

    it('waits for a load by id already under way', async () => {
      await s.refreshWaypoints();
      let open!: () => void;
      byIdGate = new Promise((r) => (open = r));
      void s.loadWaypointsById(['posB']);
      await flush();

      let done = false;
      const second = s.loadWaypointsById(['posB']).then(() => (done = true));
      await flush();
      expect(done).toBe(false);

      open();
      await second;
      expect(byId).toEqual(['posB']);
      expect(has('posB')).toBe(true);
    });

    it('reports an area read that failed during a refresh', async () => {
      s.setWaypointView(VIEW_A);
      areaFails.add('posonly');

      expect(await s.refreshWaypoints()).toEqual({
        ok: false,
        complete: false
      });
    });

    it('keeps a newer read of a waypoint when an older area answer arrives last', async () => {
      await s.refreshWaypoints();
      let openFirst!: () => void;
      areaGate = new Promise((r) => (openFirst = r));
      s.setWaypointView(VIEW_A);
      await flush();

      // Moved on the server; a by-id read, started later, answers first.
      stores['posonly'] = [['posA', -79.9, 25.1], POSONLY[1]];
      areaGate = null;
      await s.loadWaypointsById(['posA'], true);
      openFirst();
      await flush();

      const posA = s.waypoints().find((w) => w[0] === 'posA');
      expect(posA?.[1].feature.geometry.coordinates).toEqual([-79.9, 25.1]);
    });

    it('shows in settings that an area source could not be read, until it can', async () => {
      await s.refreshWaypoints();
      areaFails.add('posonly');
      s.setWaypointView(VIEW_A);
      await flush();
      expect(s.waypointProviders()).toContainEqual({
        id: 'posonly',
        detected: 'area',
        mode: 'area',
        failed: true
      });

      areaFails.clear();
      clock += AREA_RETRY_MS;
      s.setWaypointView({ ...VIEW_A, center: [-80, 25.01] });
      await flush();
      expect(s.waypointProviders()).toContainEqual({
        id: 'posonly',
        detected: 'area',
        mode: 'area'
      });
    });

    it('keeps the cache when an older full read on a server without providers answers last', async () => {
      providersAnswer = 'missing';
      delete stores['posonly'];
      let open!: () => void;
      fullGate = new Promise((r) => (open = r));
      const older = s.refreshWaypoints();
      await flush();

      fullGate = null;
      stores['own'] = [...OWN, ['own3', -80, 26]];
      await s.refreshWaypoints();
      open();
      await older;

      const all = [...OWN, ...BIG, ['own3']].map((w) => w[0]);
      expect(cached().sort()).toEqual(all.sort());
    });

    it('keeps what a delta brought when a full read on a server without providers fails', async () => {
      providersAnswer = 'missing';
      await s.refreshWaypoints();
      let open!: () => void;
      fullGate = new Promise((r) => (open = r));
      fullFails = true;
      const refresh = s.refreshWaypoints();
      await flush();

      delta('new1', toEntry(['new1', -80, 25])[1]);
      open();
      await refresh;

      expect(cached()).toEqual(['new1']);
    });

    it('loads by id a few at a time', async () => {
      await s.refreshWaypoints();
      let open!: () => void;
      byIdGate = new Promise((r) => (open = r));
      const ids = BIG.slice(0, 20).map((w) => w[0]);
      const load = s.loadWaypointsById(ids);
      await flush();

      expect(byId).toHaveLength(BY_ID_BATCH);
      open();
      await load;
      expect(byId).toHaveLength(20);
      expect(ids.every(has)).toBe(true);
    });

    it('waits for a refresh under way before loading route waypoints by id', async () => {
      routes = [routeLinking('own1', 'posB')];
      let open!: () => void;
      probeGate = new Promise((r) => (open = r));
      const refresh = s.refreshWaypoints();
      await s.refreshRoutes();
      await flush();
      expect(byId).toEqual([]);

      open();
      await refresh;
      await flush();

      // own1 came with the refresh; only posB, which it can't load, is asked.
      expect(byId).toEqual(['posB']);
      expect(has('own1') && has('posB')).toBe(true);
    });
  });

  describe('waypoint deltas', () => {
    const deltas = (values: Array<[string, unknown]>) =>
      (
        s as unknown as { processResourceMessage(msg: PathValue[]): void }
      ).processResourceMessage(
        values.map(([id, value]) => ({
          path: `resources.waypoints.${id}`,
          value
        })) as PathValue[]
      );

    it('merges a waypoint with a value and removes one without, without a list', async () => {
      await s.refreshWaypoints();
      const before = queries.length;

      deltas([
        ['new1', toEntry(['new1', -80, 25])[1]],
        ['own2', null]
      ]);
      await flush();

      expect(queries.length).toBe(before);
      expect(has('new1')).toBe(true);
      expect(has('own2')).toBe(false);
    });

    it('loads by id a waypoint whose delta is not the whole waypoint', async () => {
      await s.refreshWaypoints();

      deltas([['own1', { name: 'renamed' }]]);
      await flush();

      expect(byId).toEqual(['own1']);
    });
  });
});
