import { describe, expect, it } from 'vitest';
import type { S102Grid } from '@dirkwa/s-100/s102';

import {
  adjustedDepths,
  WaterLevelService,
  type WaterLevelSurface
} from './water-level.service';

const LAT = 23;
const LLWLT = 27;

// 3 x 2 nodes, 0.01 deg apart, from (0, 0).
const grid = (): S102Grid => ({
  bounds: [0, 0, 0.02, 0.01],
  origin: [0, 0],
  spacing: [0.01, 0.01],
  columns: 3,
  rows: 2,
  depth: Float32Array.from([1, 2, 3, 4, NaN, -0.5]),
  uncertainty: new Float32Array(6)
});

// 2 x 1 nodes, 0.02 deg apart: west node 0.5 m, east node 1.5 m.
const levels = (verticalDatum: number | undefined): WaterLevelSurface => ({
  bounds: [0, 0, 0.02, 0],
  geometry: {
    kind: 'grid',
    origin: [0, 0],
    spacing: [0.02, 0.02],
    columns: 2,
    rows: 1
  },
  height: Float32Array.from([0.5, 1.5]),
  verticalDatum
});

describe('water level adjustment', () => {
  it('adds the height at the nearest level node to each depth on the same datum', () => {
    const depth = adjustedDepths(grid(), LAT, [levels(LAT)]);
    // Row 1 lies half a level spacing north: its nearest level row would be
    // the next one, which the level grid does not have, so it keeps its depths.
    expect(Array.from(depth ?? [])).toEqual([1.5, 3.5, 4.5, 4, NaN, -0.5]);
  });

  it('leaves the depths alone for a water level on another datum', () => {
    expect(adjustedDepths(grid(), LAT, [levels(LLWLT)])).toBeUndefined();
    expect(adjustedDepths(grid(), LAT, [levels(undefined)])).toBeUndefined();
  });

  it('keeps charted depths where the water level has no data, and the grid unchanged', () => {
    const surface = levels(LAT);
    surface.height = Float32Array.from([NaN, 1.5]);
    const original = grid();
    const depth = adjustedDepths(original, LAT, [surface]);
    expect(Array.from(depth ?? [])).toEqual([1, 3.5, 4.5, 4, NaN, -0.5]);
    expect(original.depth[0]).toBe(1);
  });

  it('ignores a water level that does not reach the grid', () => {
    const away = {
      ...levels(LAT),
      bounds: [5, 5, 6, 6] as WaterLevelSurface['bounds']
    };
    expect(adjustedDepths(grid(), LAT, [away])).toBeUndefined();
  });

  it('takes the nearest station within reach for the whole grid', () => {
    const stations: WaterLevelSurface = {
      bounds: [0, 0, 1, 1],
      geometry: {
        kind: 'points',
        longitude: Float64Array.from([0.01, 1]),
        latitude: Float64Array.from([0.02, 1])
      },
      height: Float32Array.from([2, 9]),
      verticalDatum: LAT
    };
    const depth = adjustedDepths(grid(), LAT, [stations]);
    expect(Array.from(depth ?? [])).toEqual([3, 4, 5, 6, NaN, 1.5]);
  });

  it('tells its listeners when a chart shows or drops a water level', () => {
    const service = new WaterLevelService();
    let changes = 0;
    service.changed.subscribe(() => changes++);
    const key = {};
    service.set(key, levels(LAT));
    expect([...service.list()]).toHaveLength(1);
    service.set(key, undefined);
    service.set(key, undefined);
    expect([...service.list()]).toHaveLength(0);
    expect(changes).toBe(2);
  });
});
