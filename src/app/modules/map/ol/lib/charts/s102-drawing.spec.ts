import { describe, expect, it } from 'vitest';
import type { S102Grid } from '@dirkwa/s-100/s102';

import { coverageImage } from '@dirkwa/s-100/coverage-fill';
import { depthContour, gridExtent } from '@dirkwa/s-100/depth';
import { drawGrids, gridShape, levelsReaching } from './s102-drawing';
import type { WaterLevelSurface } from './water-level-depths';

const lib = { coverageImage, depthContour, gridExtent };

// Two columns of nodes, 1 m and 3 m deep, on datum 12 (MLLW).
const grid: S102Grid = {
  bounds: [0, 0, 0.01, 0.01],
  origin: [0, 0],
  spacing: [0.01, 0.01],
  columns: 2,
  rows: 2,
  depth: Float32Array.of(1, 3, 1, 3),
  uncertainty: new Float32Array(0)
};

const tide = (
  verticalDatum: number,
  bounds: [number, number, number, number] = [0, 0, 0.01, 0.01]
): WaterLevelSurface => ({
  chartId: 'level',
  bounds,
  geometry: {
    kind: 'grid',
    origin: [bounds[0], bounds[1]],
    spacing: [0.01, 0.01],
    columns: 2,
    rows: 2
  },
  verticalDatum,
  time: '2026-01-01T12:00:00Z',
  height: new Float32Array(4).fill(2)
});

// Red shallower than 2 m, blue from 2 m on.
const style = (safetyDepth: number, levels: WaterLevelSurface[] = []) => ({
  lookups: [
    {
      label: 'shallow',
      upper: 2,
      closure: 'ltSemiInterval' as const,
      color: 'DEPVS'
    },
    {
      label: 'deep',
      lower: 2,
      closure: 'geSemiInterval' as const,
      color: 'DEPDW'
    }
  ],
  palette: { DEPVS: '#ff0000', DEPDW: '#0000ff' },
  safetyDepth,
  levels
});
const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];

describe('drawGrids', () => {
  it('draws one pixel per node and the safety contour of the charted depths', () => {
    const [drawn] = drawGrids(lib, [grid], 12, style(2));
    expect([drawn.image.width, drawn.image.height]).toEqual([2, 2]);
    expect([...drawn.image.data]).toEqual([...red, ...blue, ...red, ...blue]);
    expect(drawn.contour).toHaveLength(1);
  });

  it('draws the depths as the water stands where a level is given', () => {
    // 2 m of water on top: 3 m and 5 m, so nothing is shallower than 2 m.
    const [drawn] = drawGrids(lib, [grid], 12, style(2, [tide(12)]));
    expect([...drawn.image.data]).toEqual([...blue, ...blue, ...blue, ...blue]);
    expect(drawn.contour).toHaveLength(0);
  });

  it('keeps the grid as it was', () => {
    drawGrids(lib, [grid], 12, style(2, [tide(12)]));
    expect([...grid.depth]).toEqual([1, 3, 1, 3]);
  });
});

describe('levelsReaching', () => {
  const shapes = [gridShape(grid)];

  it('takes the levels on the surface datum that reach its grids', () => {
    expect(levelsReaching(shapes, 12, [tide(12)])).toHaveLength(1);
  });

  it('leaves out levels on another datum or elsewhere', () => {
    expect(levelsReaching(shapes, 12, [tide(23)])).toHaveLength(0);
    expect(
      levelsReaching(shapes, 12, [tide(12, [10, 10, 10.01, 10.01])])
    ).toHaveLength(0);
  });
});

describe('gridShape', () => {
  it('keeps where the grid lies and drops its values', () => {
    expect(gridShape(grid)).toEqual({
      bounds: grid.bounds,
      origin: grid.origin,
      spacing: grid.spacing,
      columns: 2,
      rows: 2
    });
  });
});
