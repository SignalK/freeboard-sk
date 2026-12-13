import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import type { CoverageGeometry } from '@dirkwa/s-100/coverage';
import type { S102Grid } from '@dirkwa/s-100/s102';
import type { ChartPlacement } from '../../../split-view/pane-charts';

/** One S-104 series at the time its chart shows. */
export interface WaterLevelSurface {
  chartId: string;
  bounds: [number, number, number, number];
  geometry: CoverageGeometry;
  /** Metres above `verticalDatum`, per node; NaN where there is no data. */
  height: Float32Array;
  /** The S-100 vertical datum code the heights are given above. */
  verticalDatum: number | undefined;
  /** The forecast time of the heights: surfaces of different times are not drawn together. */
  time: string;
}

/**
 * How far (degrees) from a grid the nearest station of an S-104 dataset of
 * stations may lie and still stand for its water level.
 */
const STATION_REACH_DEG = 0.05;

type Bounds = [number, number, number, number];

function overlaps(a: Bounds, b: Bounds): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** Stations reach this far beyond a grid; a grid of levels only covers its own bounds. */
function reach(surface: WaterLevelSurface): Bounds {
  const [w, s, e, n] = surface.bounds;
  const r = surface.geometry.kind === 'points' ? STATION_REACH_DEG : 0;
  return [w - r, s - r, e + r, n + r];
}

/** Each depth node takes the height of the nearest station within reach that has data. */
function adjustFromStations(
  grid: S102Grid,
  stations: CoverageGeometry & { kind: 'points' },
  height: Float32Array,
  depth: Float32Array,
  done: Uint8Array
): boolean {
  const [w, s, e, n] = grid.bounds;
  const near: number[] = [];
  for (let i = 0; i < stations.longitude.length; i++) {
    const lon = stations.longitude[i];
    const lat = stations.latitude[i];
    if (
      !Number.isNaN(height[i]) &&
      lon >= w - STATION_REACH_DEG &&
      lon <= e + STATION_REACH_DEG &&
      lat >= s - STATION_REACH_DEG &&
      lat <= n + STATION_REACH_DEG
    ) {
      near.push(i);
    }
  }
  let adjusted = false;
  if (near.length === 0) {
    return adjusted;
  }
  const maxGap = STATION_REACH_DEG * STATION_REACH_DEG;
  for (let row = 0; row < grid.rows; row++) {
    const lat = grid.origin[1] + row * grid.spacing[1];
    for (let col = 0; col < grid.columns; col++) {
      const i = row * grid.columns + col;
      if (done[i]) {
        continue;
      }
      const lon = grid.origin[0] + col * grid.spacing[0];
      let best = -1;
      let bestGap = maxGap;
      for (const k of near) {
        const gap =
          (stations.longitude[k] - lon) ** 2 +
          (stations.latitude[k] - lat) ** 2;
        if (gap <= bestGap) {
          best = k;
          bestGap = gap;
        }
      }
      if (best >= 0) {
        depth[i] += height[best];
        done[i] = 1;
        adjusted = true;
      }
    }
  }
  return adjusted;
}

/**
 * The grid's depths as the water stands (S-98 Annex C, water level
 * adjustment): each charted depth plus the S-104 height above the same
 * vertical datum at the nearest node. Undefined where no surface on the
 * grid's datum gives a node a height, or where the surfaces that do are for
 * different times, which leaves no one water level to draw;
 * nodes no surface covers keep their charted depth.
 */
export function adjustedDepths(
  grid: S102Grid,
  verticalDatum: number,
  surfaces: Iterable<WaterLevelSurface>
): Float32Array | undefined {
  const reaching = [...surfaces].filter(
    (surface) =>
      surface.verticalDatum === verticalDatum &&
      overlaps(reach(surface), grid.bounds)
  );
  const depth = Float32Array.from(grid.depth);
  const done = new Uint8Array(grid.depth.length);
  const times = new Set<string>();
  for (const surface of reaching) {
    const adjusted =
      surface.geometry.kind === 'grid'
        ? adjustFromGrid(grid, surface.geometry, surface.height, depth, done)
        : adjustFromStations(
            grid,
            surface.geometry,
            surface.height,
            depth,
            done
          );
    if (adjusted) {
      times.add(surface.time);
    }
  }
  return times.size === 1 ? depth : undefined;
}

function adjustFromGrid(
  grid: S102Grid,
  levels: CoverageGeometry & { kind: 'grid' },
  height: Float32Array,
  depth: Float32Array,
  done: Uint8Array
): boolean {
  let adjusted = false;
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
        adjusted = true;
      }
    }
  }
  return adjusted;
}

/**
 * The water levels the S-104 charts on the map show, for the S-102 charts
 * to draw their depths as the water stands.
 */
@Injectable({ providedIn: 'root' })
export class WaterLevelService {
  private placement?: ChartPlacement;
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
    this.notify();
  }

  /** A pane can change charts without a new forecast frame arriving. */
  setPlacement(placement: ChartPlacement) {
    this.placement = placement;
    if (this.surfaces.size) this.notify();
  }

  private notify() {
    this.version++;
    this.changed.next();
  }

  /** Shared depths may use only levels visible everywhere the depth chart is shown. */
  *list(depthId?: string): Iterable<WaterLevelSurface> {
    for (const surface of this.surfaces.values()) {
      if (this.placement && depthId !== undefined) {
        const { main, secondary } = this.placement;
        const left = main.has(depthId);
        const right = secondary?.has(depthId);
        if (
          (!left && !right) ||
          (left && !main.has(surface.chartId)) ||
          (right && !secondary?.has(surface.chartId))
        ) {
          continue;
        }
      }
      yield surface;
    }
  }
}
