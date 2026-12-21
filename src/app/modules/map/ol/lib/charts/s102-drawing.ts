// Drawing an S-102 surface: the depth shades as an image, and the safety
// contour. Free of the page, so the S-102 worker runs it.
import type { CoverageImage } from '@dirkwa/s-100/coverage-fill';
import type { CoverageLookup } from '@dirkwa/s-100/instructions';
import type { S102Grid } from '@dirkwa/s-100/s102';

import {
  adjustedDepths,
  overlaps,
  reach,
  type WaterLevelSurface
} from './water-level-depths';

/** Where a grid lies and how its nodes are laid out, without its values. */
export type GridShape = Omit<S102Grid, 'depth' | 'uncertainty'>;

export function gridShape(grid: S102Grid): GridShape {
  const { bounds, origin, spacing, columns, rows } = grid;
  return { bounds, origin, spacing, columns, rows };
}

/** How a surface is drawn. */
export interface SurfaceStyle {
  /** The depth shades the catalogue's rules gave. */
  lookups: CoverageLookup[];
  palette: Record<string, string>;
  safetyDepth: number;
  /** The S-104 levels to draw the depths as the water stands; none draws them as charted. */
  levels: WaterLevelSurface[];
}

/** One grid of a surface, drawn. */
export interface GridDrawing {
  image: CoverageImage;
  /** West, south, east, north in degrees: where the image lies. */
  extent: [number, number, number, number];
  /** The safety contour, as lon/lat polylines. */
  contour: [number, number][][];
}

/** The library functions a drawing takes, from the chart provider's runtime. */
export interface DrawingLib {
  coverageImage: typeof import('@dirkwa/s-100/coverage-fill').coverageImage;
  depthContour: typeof import('@dirkwa/s-100/depth').depthContour;
  gridExtent: typeof import('@dirkwa/s-100/depth').gridExtent;
}

/** Draws each grid of a surface in `style`. */
export function drawGrids(
  lib: DrawingLib,
  grids: S102Grid[],
  verticalDatum: number,
  style: SurfaceStyle
): GridDrawing[] {
  return grids.map((grid) => {
    const depth = style.levels.length
      ? adjustedDepths(grid, verticalDatum, style.levels)
      : undefined;
    const drawn = depth ? { ...grid, depth } : grid;
    return {
      image: lib.coverageImage(
        drawn.depth,
        drawn.columns,
        drawn.rows,
        style.lookups,
        style.palette
      ),
      extent: lib.gridExtent(drawn),
      contour: lib.depthContour(drawn, style.safetyDepth)
    };
  });
}

/**
 * The water levels that can change a surface's depths: those on its
 * vertical datum that reach one of its grids. A surface no level reaches
 * need not be drawn again when the levels change.
 */
export function levelsReaching(
  grids: GridShape[],
  verticalDatum: number,
  levels: Iterable<WaterLevelSurface>
): WaterLevelSurface[] {
  return [...levels].filter(
    (level) =>
      level.verticalDatum === verticalDatum &&
      grids.some((grid) => overlaps(reach(level), grid.bounds))
  );
}
