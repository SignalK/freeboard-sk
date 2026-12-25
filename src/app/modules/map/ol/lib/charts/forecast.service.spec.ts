import { describe, expect, it } from 'vitest';
import { nearestTime, type CoverageGeometry } from '@dirkwa/s-100/coverage';

import { chartInstant, drawnNodes, frameAt } from './forecast.service';

const times = [
  '2025-11-17T00:15:00Z',
  '2025-11-17T00:30:00Z',
  '2025-11-17T00:45:00Z'
];
const at = (iso: string) => Date.parse(iso);

const grid = (
  columns: number,
  rows: number,
  origin: [number, number] = [0, 0]
): CoverageGeometry => ({
  kind: 'grid',
  origin,
  spacing: [0.01, 0.01],
  columns,
  rows
});

describe('forecast times', () => {
  it('shows the picked instant, else the present', () => {
    const dim = {
      current: true,
      forecast: true,
      from: times[0],
      to: times[2]
    };
    const now = at('2026-01-01T00:00:00Z');
    expect(chartInstant(dim, times[1], now)).toBe(at(times[1]));
    expect(chartInstant(dim, null, now)).toBe(now);
    expect(chartInstant(undefined, undefined, now)).toBe(now);
  });

  it('takes the nearest time step within half a step of the times', () => {
    expect(frameAt(times, at('2025-11-17T00:20:00Z'), nearestTime)).toBe(0);
    expect(frameAt(times, at('2025-11-17T00:40:00Z'), nearestTime)).toBe(2);
    expect(frameAt(times, at('2025-11-17T00:52:00Z'), nearestTime)).toBe(2);
  });

  it('shows nothing for an instant the forecast does not reach', () => {
    expect(frameAt(times, at('2025-11-17T00:00:00Z'), nearestTime)).toBe(-1);
    expect(frameAt(times, at('2025-11-17T01:00:00Z'), nearestTime)).toBe(-1);
    expect(frameAt([], at(times[0]), nearestTime)).toBe(-1);
  });

  it('shows a single time for an hour either side', () => {
    expect(frameAt([times[0]], at('2025-11-17T01:00:00Z'), nearestTime)).toBe(
      0
    );
    expect(frameAt([times[0]], at('2025-11-17T01:30:00Z'), nearestTime)).toBe(
      -1
    );
  });
});

describe('forecast nodes', () => {
  it('draws the listed points in view, thinned to the given count', () => {
    const points: CoverageGeometry = {
      kind: 'points',
      longitude: Float64Array.from([0, 1, 2, 3, 10]),
      latitude: Float64Array.from([0, 0, 0, 0, 0])
    };
    expect(drawnNodes(points, 10, [[-1, -1, 5, 1]])).toEqual([0, 1, 2, 3]);
    expect(drawnNodes(points, 2, [[-1, -1, 5, 1]])).toEqual([0, 2]);
  });

  it('draws every node of a grid smaller than the view', () => {
    expect(drawnNodes(grid(3, 2), 100, [[-0.01, -0.01, 0.03, 0.02]])).toEqual([
      0, 1, 2, 3, 4, 5
    ]);
  });

  it('thins by the size of the view, not of the grid', () => {
    // The view is 20 by 20 nodes of a 1000 by 1000 grid: every node shows.
    const big = grid(1000, 1000);
    const zoomedIn = drawnNodes(big, 600, [[1, 1, 1.195, 1.195]]);
    expect(zoomedIn.length).toBe(21 * 21);
    expect(zoomedIn[0]).toBe(100 * 1000 + 100);
    // Fewer allowed: the step grows, and the count stays within it.
    expect(
      drawnNodes(big, 441, [[1, 1, 1.195, 1.195]]).length
    ).toBeLessThanOrEqual(441);
    // The whole grid in view: at most the given count.
    const zoomedOut = drawnNodes(big, 400, [[0, 0, 10, 10]]);
    expect(zoomedOut.length).toBeLessThanOrEqual(400);
    expect(zoomedOut.length).toBeGreaterThan(300);
  });

  it('keeps the drawn nodes in place while the view pans', () => {
    const big = grid(1000, 1000);
    const a = new Set(drawnNodes(big, 100, [[1, 1, 2, 2]]));
    const b = drawnNodes(big, 100, [[1.13, 1.11, 2.13, 2.11]]);
    const shared = b.filter((n) => a.has(n));
    expect(shared.length).toBeGreaterThan(b.length / 2);
    // The same size panned, its width differing in the last bit: the same step.
    const c = drawnNodes(big, 900, [[0, 1, 0.25, 1.27]]);
    const d = drawnNodes(big, 900, [[0.04, 1, 0.29, 1.27]]);
    expect(d.length).toBe(c.length);
  });

  it('finds a grid in a view one turn of the earth away', () => {
    expect(
      drawnNodes(grid(3, 2), 100, [[359.99, -0.01, 360.03, 0.02]]).length
    ).toBe(6);
  });

  it('finds a grid on either side of a view across the antimeridian', () => {
    const east = grid(3, 2, [179.98, 0]);
    const west = grid(3, 2, [-180, 0]);
    expect(drawnNodes(east, 100, [[179.95, -0.01, 180.05, 0.02]])).toEqual([
      0, 1, 2, 3, 4, 5
    ]);
    expect(drawnNodes(west, 100, [[179.95, -0.01, 180.05, 0.02]])).toEqual([
      0, 1, 2, 3, 4, 5
    ]);
    expect(
      drawnNodes(east, 100, [[-180.05, -0.01, -179.95, 0.02]]).length
    ).toBe(6);
  });

  it('keeps a view across the antimeridian within the count', () => {
    const world: CoverageGeometry = {
      kind: 'grid',
      origin: [-180, -90],
      spacing: [0.05, 0.05],
      columns: 7201,
      rows: 3601
    };
    const nodes = drawnNodes(world, 900, [
      [179.53125, 0.03125, 180.50625000000002, 1.90625]
    ]);
    expect(nodes.length).toBeLessThanOrEqual(900);
    expect(nodes.length).toBeGreaterThan(200);
  });

  it('draws what either of two panes shows, once', () => {
    const nodes = drawnNodes(grid(3, 2), 100, [
      [-0.01, -0.01, 0.015, 0.02],
      [0.005, -0.01, 0.03, 0.02]
    ]);
    expect(nodes).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('shows nothing of a grid out of view', () => {
    expect(drawnNodes(grid(3, 2), 10, [[5, 5, 6, 6]])).toEqual([]);
  });
});
