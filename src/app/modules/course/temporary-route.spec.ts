import { describe, it, expect } from 'vitest';
import {
  canEndRouteAt,
  followedRouteUpTo,
  isTemporaryRoute,
  samePoints,
  promoteTemporaryRoute,
  routeIdFromHref,
  TEMPORARY_ROUTE_GRACE_MS,
  TEMPORARY_ROUTE_KEEP_MS,
  temporaryRouteMarker,
  temporaryRoutesToDelete,
  withLegStart,
  LEG_START_NAME
} from './temporary-route';

const route = (properties: { [name: string]: unknown } | null) => ({
  feature: { properties }
});

const NOW = Date.parse('2026-09-30T12:00:00.000Z');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const iso = (t: number) => new Date(t).toISOString();

/** A temporary route stored `createdAgo` ago, optionally released `releasedAgo` ago. */
const temp = (createdAgo: number, releasedAgo?: number, source?: string) =>
  route({
    temporary: {
      created: iso(NOW - createdAgo),
      ...(releasedAgo !== undefined
        ? { released: iso(NOW - releasedAgo) }
        : {}),
      ...(source !== undefined ? { source } : {})
    }
  });

describe('temporary route marker', () => {
  it('records when the route was stored', () => {
    expect(temporaryRouteMarker(new Date(NOW))).toEqual({
      created: '2026-09-30T12:00:00.000Z'
    });
  });

  it('recognises a route carrying the marker', () => {
    expect(isTemporaryRoute(temp(0))).toBe(true);
  });

  it('does not treat other routes as temporary', () => {
    expect(isTemporaryRoute(route({}))).toBe(false);
    expect(isTemporaryRoute(route(null))).toBe(false);
    expect(isTemporaryRoute({})).toBe(false);
    expect(isTemporaryRoute(undefined)).toBe(false);
  });

  it("ignores another app's plain `temporary` flag", () => {
    expect(isTemporaryRoute(route({ temporary: true }))).toBe(false);
    expect(isTemporaryRoute(route({ temporary: null }))).toBe(false);
  });

  it('is removed when the route is promoted, leaving the rest', () => {
    const r = route({ temporary: { created: iso(NOW) }, coordinatesMeta: [] });
    promoteTemporaryRoute(r);
    expect(isTemporaryRoute(r)).toBe(false);
    expect(r.feature.properties).toEqual({ coordinatesMeta: [] });
  });
});

describe('temporaryRoutesToDelete', () => {
  it('keeps the route being followed', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['a', temp(3 * HOUR)],
      ['b', temp(2 * HOUR, HOUR)]
    ];
    expect(temporaryRoutesToDelete(routes, 'a', NOW)).toEqual([]);
  });

  it('keeps the most recent temporary route for a day after it stopped', () => {
    const released = TEMPORARY_ROUTE_KEEP_MS - MIN;
    expect(
      temporaryRoutesToDelete(
        [['a', temp(2 * TEMPORARY_ROUTE_KEEP_MS, released)]],
        null,
        NOW
      )
    ).toEqual([]);
  });

  it('deletes the most recent temporary route a day after it stopped', () => {
    expect(
      temporaryRoutesToDelete(
        [['a', temp(2 * TEMPORARY_ROUTE_KEEP_MS, TEMPORARY_ROUTE_KEEP_MS)]],
        null,
        NOW
      )
    ).toEqual(['a']);
  });

  it('counts from when it was stored if no Freeboard saw it stop', () => {
    expect(
      temporaryRoutesToDelete(
        [['a', temp(TEMPORARY_ROUTE_KEEP_MS - MIN)]],
        null,
        NOW
      )
    ).toEqual([]);
    expect(
      temporaryRoutesToDelete([['a', temp(TEMPORARY_ROUTE_KEEP_MS)]], null, NOW)
    ).toEqual(['a']);
  });

  it('deletes every older temporary route that is not followed', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['oldest', temp(5 * HOUR, 4 * HOUR)],
      ['older', temp(3 * HOUR)],
      ['latest', temp(2 * HOUR, HOUR)]
    ];
    expect(temporaryRoutesToDelete(routes, null, NOW)).toEqual([
      'oldest',
      'older'
    ]);
  });

  it('leaves a never-followed route inside the grace period', () => {
    // another Freeboard stored it and is about to start it
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['pending', temp(TEMPORARY_ROUTE_GRACE_MS - MIN)],
      ['latest', temp(TEMPORARY_ROUTE_GRACE_MS - 2 * MIN)]
    ];
    expect(temporaryRoutesToDelete(routes, 'latest', NOW)).toEqual([]);
  });

  it('does not apply the grace period to a route that has been followed', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['replaced', temp(2 * MIN, MIN)],
      ['latest', temp(MIN)]
    ];
    expect(temporaryRoutesToDelete(routes, 'latest', NOW)).toEqual([
      'replaced'
    ]);
  });

  it('never keeps a route with an unreadable creation time as the latest', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['damaged', route({ temporary: { created: 'soon' } })],
      ['latest', temp(HOUR)]
    ];
    expect(temporaryRoutesToDelete(routes, null, NOW)).toEqual(['damaged']);
  });

  it('keeps the temporary route a kept END HERE copy was cut from', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['older', temp(3 * HOUR, 2 * HOUR)],
      ['original', temp(HOUR, MIN)],
      ['copy', temp(MIN, undefined, 'original')]
    ];
    expect(temporaryRoutesToDelete(routes, 'copy', NOW)).toEqual(['older']);
  });

  it('keeps every route in a chain of END HERE copies', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['original', temp(3 * HOUR, 2 * HOUR)],
      ['first', temp(2 * HOUR, HOUR, 'original')],
      ['second', temp(HOUR, undefined, 'first')]
    ];
    expect(temporaryRoutesToDelete(routes, 'second', NOW)).toEqual([]);
  });

  it('deletes the source along with an END HERE copy that is due', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      [
        'original',
        temp(TEMPORARY_ROUTE_KEEP_MS + 2 * HOUR, TEMPORARY_ROUTE_KEEP_MS + HOUR)
      ],
      [
        'copy',
        temp(
          TEMPORARY_ROUTE_KEEP_MS + HOUR,
          TEMPORARY_ROUTE_KEEP_MS,
          'original'
        )
      ]
    ];
    expect(temporaryRoutesToDelete(routes, null, NOW)).toEqual([
      'original',
      'copy'
    ]);
  });

  it('ignores routes that are not temporary', () => {
    const routes: Array<[string, ReturnType<typeof route>]> = [
      ['passage', route({})],
      ['latest', temp(HOUR, MIN)]
    ];
    expect(temporaryRoutesToDelete(routes, null, NOW)).toEqual([]);
  });
});

describe('routeIdFromHref', () => {
  it('takes the id from a Course API route href', () => {
    expect(routeIdFromHref('/resources/routes/abc-123')).toBe('abc-123');
  });

  it('returns null without an href', () => {
    expect(routeIdFromHref(undefined)).toBeNull();
    expect(routeIdFromHref(null)).toBeNull();
    expect(routeIdFromHref('')).toBeNull();
  });
});

describe('ending a route at a point', () => {
  it('ends at the point headed for or any point after it, short of the last', () => {
    expect(canEndRouteAt(2, 2, 5)).toBe(true);
    expect(canEndRouteAt(3, 2, 5)).toBe(true);
    expect(canEndRouteAt(1, 2, 5)).toBe(false);
    expect(canEndRouteAt(4, 2, 5)).toBe(false);
  });

  it('keeps at least two points', () => {
    expect(canEndRouteAt(0, 0, 5)).toBe(false);
    expect(canEndRouteAt(1, 0, 5)).toBe(true);
  });

  it('takes the points up to the end point in the order they are followed', () => {
    expect(followedRouteUpTo(['a', 'b', 'c', 'd'], 1, false)).toEqual([
      'a',
      'b'
    ]);
    expect(followedRouteUpTo(['a', 'b', 'c', 'd'], 1, true)).toEqual([
      'd',
      'c'
    ]);
  });
});

describe('samePoints', () => {
  it('matches the same positions in the same order only', () => {
    expect(
      samePoints(
        [
          [1, 2],
          [3, 4]
        ],
        [
          [1, 2],
          [3, 4]
        ]
      )
    ).toBe(true);
    expect(
      samePoints(
        [
          [1, 2],
          [3, 4]
        ],
        [
          [3, 4],
          [1, 2]
        ]
      )
    ).toBe(false);
    expect(
      samePoints(
        [[1, 2]],
        [
          [1, 2],
          [3, 4]
        ]
      )
    ).toBe(false);
  });

  it('matches a longitude a whole turn away', () => {
    expect(samePoints([[181, 2]], [[-179, 2]])).toBe(true);
    expect(samePoints([[181.2, 2]], [[-178.8, 2]])).toBe(true);
    expect(samePoints([[181, 2]], [[-178, 2]])).toBe(false);
    expect(samePoints([[181, 3]], [[-179, 2]])).toBe(false);
  });
});

describe('withLegStart', () => {
  const start: [number, number] = [9, 9];

  it('inserts the leg start before the point headed for', () => {
    const { coordinates, meta } = withLegStart(
      [
        [0, 0],
        [1, 1],
        [2, 2]
      ],
      [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
      1,
      start
    );
    expect(coordinates).toEqual([[0, 0], start, [1, 1], [2, 2]]);
    expect(meta.map((m) => m.name)).toEqual(['A', LEG_START_NAME, 'B', 'C']);
  });

  it('keeps the generated names of unnamed points', () => {
    const { meta } = withLegStart(
      [
        [0, 0],
        [1, 1],
        [2, 2]
      ],
      undefined,
      2,
      start
    );
    expect(meta.map((m) => m.name)).toEqual([
      'RtePt-001',
      'RtePt-002',
      LEG_START_NAME,
      'RtePt-003'
    ]);
  });

  it('keeps the fallback names of waypoint references', () => {
    const { meta } = withLegStart(
      [
        [0, 0],
        [1, 1],
        [2, 2]
      ],
      [
        { href: '/resources/waypoints/w1', name: 'Harbour' },
        {},
        { href: '/resources/waypoints/w3' }
      ],
      1,
      start
    );
    expect(meta).toEqual([
      { href: '/resources/waypoints/w1', name: 'Harbour' },
      { name: LEG_START_NAME },
      { name: 'RtePt-002' },
      { href: '/resources/waypoints/w3', name: 'RtePt-003' }
    ]);
  });
});
