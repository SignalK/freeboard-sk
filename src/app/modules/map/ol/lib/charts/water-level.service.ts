import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import type { CoverageGeometry } from '@dirkwa/s-100/coverage';
import type { S102Grid } from '@dirkwa/s-100/s102';

/** One S-104 series at the time its chart shows. */
export interface WaterLevelSurface {
  bounds: [number, number, number, number];
  geometry: CoverageGeometry;
  /** Metres above `verticalDatum`, per node; NaN where there is no data. */
  height: Float32Array;
  /** The S-100 vertical datum code the heights are given above. */
  verticalDatum: number | undefined;
}

/**
 * How far (degrees) from a grid the nearest station of an S-104 dataset of
 * stations may lie and still stand for its water level.
 */
const STATION_REACH_DEG = 0.05;

function overlaps(
  a: [number, number, number, number],
  b: [number, number, number, number]
): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** The height at the station nearest a position, NaN beyond reach or without data. */
function stationHeight(
  surface: WaterLevelSurface & { geometry: { kind: 'points' } },
  lon: number,
  lat: number
): number {
  const { longitude, latitude } = surface.geometry;
  let best = NaN;
  let bestGap = STATION_REACH_DEG * STATION_REACH_DEG;
  for (let i = 0; i < longitude.length; i++) {
    const gap = (longitude[i] - lon) ** 2 + (latitude[i] - lat) ** 2;
    if (gap <= bestGap && !Number.isNaN(surface.height[i])) {
      best = surface.height[i];
      bestGap = gap;
    }
  }
  return best;
}

/**
 * The grid's depths as the water stands (S-98 Annex C, water level
 * adjustment): each charted depth plus the S-104 height above the same
 * vertical datum at the nearest node. Undefined where no surface on the
 * grid's datum reaches it; nodes no surface covers keep their charted depth.
 */
export function adjustedDepths(
  grid: S102Grid,
  verticalDatum: number,
  surfaces: Iterable<WaterLevelSurface>
): Float32Array | undefined {
  let depth: Float32Array | undefined;
  const done = new Uint8Array(grid.depth.length);
  for (const surface of surfaces) {
    if (
      surface.verticalDatum !== verticalDatum ||
      !overlaps(surface.bounds, grid.bounds)
    ) {
      continue;
    }
    depth ??= Float32Array.from(grid.depth);
    if (surface.geometry.kind === 'grid') {
      adjustFromGrid(grid, surface.geometry, surface.height, depth, done);
    } else {
      const [w, s, e, n] = grid.bounds;
      const h = stationHeight(
        surface as WaterLevelSurface & { geometry: { kind: 'points' } },
        (w + e) / 2,
        (s + n) / 2
      );
      if (!Number.isNaN(h)) {
        for (let i = 0; i < depth.length; i++) {
          if (!done[i]) {
            depth[i] += h;
            done[i] = 1;
          }
        }
      }
    }
  }
  return depth;
}

function adjustFromGrid(
  grid: S102Grid,
  levels: CoverageGeometry & { kind: 'grid' },
  height: Float32Array,
  depth: Float32Array,
  done: Uint8Array
) {
  const index = (
    count: number,
    origin: number,
    spacing: number,
    to: { origin: number; spacing: number; count: number }
  ) =>
    Int32Array.from({ length: count }, (_, i) => {
      const at = Math.round((origin + i * spacing - to.origin) / to.spacing);
      return at >= 0 && at < to.count ? at : -1;
    });
  const columns = index(grid.columns, grid.origin[0], grid.spacing[0], {
    origin: levels.origin[0],
    spacing: levels.spacing[0],
    count: levels.columns
  });
  const rows = index(grid.rows, grid.origin[1], grid.spacing[1], {
    origin: levels.origin[1],
    spacing: levels.spacing[1],
    count: levels.rows
  });
  for (let row = 0; row < grid.rows; row++) {
    if (rows[row] < 0) {
      continue;
    }
    const levelRow = rows[row] * levels.columns;
    for (let col = 0; col < grid.columns; col++) {
      const i = row * grid.columns + col;
      if (done[i] || columns[col] < 0) {
        continue;
      }
      const h = height[levelRow + columns[col]];
      if (!Number.isNaN(h)) {
        depth[i] += h;
        done[i] = 1;
      }
    }
  }
}

/**
 * The water levels the S-104 charts on the map show, for the S-102 charts
 * to draw their depths as the water stands.
 */
@Injectable({ providedIn: 'root' })
export class WaterLevelService {
  private surfaces = new Map<object, WaterLevelSurface>();
  /** Counts the changes, so a drawing can tell it is out of date. */
  public version = 0;
  public readonly changed = new Subject<void>();

  /** Sets (or, with none, drops) the surface a chart shows for one of its series. */
  set(key: object, surface: WaterLevelSurface | undefined) {
    if (!surface && !this.surfaces.has(key)) {
      return;
    }
    if (surface) {
      this.surfaces.set(key, surface);
    } else {
      this.surfaces.delete(key);
    }
    this.version++;
    this.changed.next();
  }

  list(): Iterable<WaterLevelSurface> {
    return this.surfaces.values();
  }
}
