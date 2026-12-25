import { Injectable } from '@angular/core';
import {
  boundingExtent,
  containsXY,
  intersects as extentsIntersect,
  type Extent
} from 'ol/extent';
import type { Coordinate } from 'ol/coordinate';
import type Feature from 'ol/Feature';
import Circle from 'ol/geom/Circle';
import type Geometry from 'ol/geom/Geometry';
import LineString from 'ol/geom/LineString';
import MultiLineString from 'ol/geom/MultiLineString';
import MultiPoint from 'ol/geom/MultiPoint';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon, { fromCircle } from 'ol/geom/Polygon';
import type { PortrayalClient } from '@dirkwa/s-100/portray-client';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { ContextParameter } from '@dirkwa/s-100/portray';
import type { S101Dataset } from '@dirkwa/s-100/s101';
import type { GmlDataset } from '@dirkwa/s-100/gml';
import type { DrawItem } from '@dirkwa/s-100/instructions';

import type { Options as S57Options, S101PaletteSetting } from './s57.service';
import type { S100Lib, S100RuntimeRef } from './s100-runtime.service';
import {
  FILE_READ_TIMEOUT_MS,
  fetchWithin,
  RUNTIME_LOAD_TIMEOUT_MS,
  within
} from './deadline';

/** An S-101 chart's cell list, as the chart provider serves it. */
export interface S101CellList {
  product: string;
  /** The portrayal catalogue's URL, relative to the list's. */
  catalogue?: string;
  /** The library to draw with; missing from older chart providers. */
  runtime?: S100RuntimeRef;
  cells: S101CellEntry[];
}

/** A cell or dataset of a chart: where it lies and the scales it is made for. */
export interface ScaledEntry {
  name: string;
  bounds: [number, number, number, number];
  minimumDisplayScale?: number;
  maximumDisplayScale?: number;
}

export interface S101CellEntry extends ScaledEntry {
  optimumDisplayScale?: number;
  /** The base cell, then its updates in order; relative to the list's URL. */
  files: string[];
}

export interface PortrayedCell {
  ds: S101Dataset;
  instructions: Map<string, string>;
}

// The chart provider answers 503 while it downloads the catalogue.
const CATALOGUE_RETRY_MS = 30_000;
const CATALOGUE_ATTEMPTS = 20;

const DAY_PALETTE = 'Day';
// Night mode already dims the whole screen; the Night palette under that
// dimming is too dark to read, Dusk is not.
const NIGHT_MODE_PALETTE = 'Dusk';

/**
 * The catalogue palette S-101 charts are drawn in: the one chosen, or with
 * 'auto' Dusk while Freeboard's night mode is on and Day otherwise. A palette
 * the catalogue lacks falls back to Day.
 */
export function s101Palette(
  setting: S101PaletteSetting | undefined,
  night: boolean,
  palettes: Catalogue['palettes']
): string {
  const wanted =
    !setting || setting === 'auto'
      ? night
        ? NIGHT_MODE_PALETTE
        : DAY_PALETTE
      : setting;
  return palettes[wanted] ? wanted : DAY_PALETTE;
}

/**
 * The context parameters of the S-101 portrayal from Freeboard's S-57
 * settings, so both kinds of chart show the same depths.
 */
export function s101Context(
  defaults: Catalogue['context'],
  options: Pick<
    S57Options,
    | 'shallowDepth'
    | 'safetyDepth'
    | 'deepDepth'
    | 'colors'
    | 'boundaries'
    | 'graphicsStyle'
    | 'shallowWaterDangers'
    | 'fullLightLines'
    | 'ignoreScaleMinimum'
  >
): ContextParameter[] {
  const values: Record<string, string> = {
    SafetyDepth: String(options.safetyDepth),
    SafetyContour: String(options.safetyDepth),
    ShallowContour: String(options.shallowDepth),
    DeepContour: String(options.deepDepth),
    FourShades: String(options.colors === 4),
    PlainBoundaries: String(options.boundaries === 'Plain'),
    SimplifiedSymbols: String(options.graphicsStyle === 'Simplified'),
    ShallowWaterDangers: String(options.shallowWaterDangers),
    FullLightLines: String(options.fullLightLines),
    IgnoreScaleMinimum: String(options.ignoreScaleMinimum)
  };
  return defaults.map((p) =>
    p.name in values ? { ...p, value: values[p.name] } : { ...p }
  );
}

// Freeboard's S-57 "other" layers and the S-101 viewing groups of the
// Other display category that draw the same objects.
const OTHER_LAYER_GROUPS: Record<string, number[]> = {
  SOUNDG: [33010],
  DEPCNT: [33020],
  OBSTRN: [34050, 34051],
  UWTROC: [34050, 34051],
  WRECKS: [34050, 34051],
  CBLSUB: [34030, 34070],
  PIPSOL: [34030, 34070],
  BERTHS: [32440],
  MORFAC: [32440],
  LNDMRK: [32220],
  BUISGL: [32220],
  CURENT: [33060],
  MAGVAR: [31080],
  RIVERS: [32050],
  LAKARE: [32050],
  LNDELV: [32010],
  WEDKLP: [34020],
  SBDARE: [34010],
  VEGATN: [32030],
  PRDARE: [32270],
  HRBFAC: [32410],
  SMCFAC: [38210]
};

/**
 * The S-101 viewing groups that no S-57 layer draws, by the setting that
 * draws them. The catalogue puts them beyond the Other display category.
 */
export const S101_LAYER_GROUPS: Record<string, number[]> = {
  contourLabels: [90030, 90031],
  shallowPattern: [90000],
  dataQuality: [90010, 90011],
  infoMarkers: [90020, 90021, 90022]
};

/** The S-101 text groups (viewing groups below 100), by the setting that draws them. */
export const S101_TEXT_GROUPS: Record<string, number[]> = {
  important: [11],
  names: [21],
  lights: [23],
  supplementary: [24],
  seabed: [25],
  geographic: [26],
  magvar: [27],
  heights: [28],
  berths: [29],
  currents: [30],
  otherNames: [32]
};

const TEXT_GROUPS_BELOW = 100;
const OTHER_CATEGORY_FROM = 30000;

/** The viewing groups the settings let an S-101 chart draw beyond Base and Standard. */
export interface ShownGroups {
  other: Set<number>;
  text: Set<number>;
}

const groupsOf = (table: Record<string, number[]>, keys: string[]) =>
  keys.flatMap((k) => table[k] ?? []);

// The features whose fills S-102 surfaces replace where they lie (IHO S-98).
const DEPTH_FILL_FEATURES = new Set(['DepthArea', 'DredgedArea']);

/**
 * Whether a draw item fills a depth area: what an S-102 surface lies over.
 * The area's edges, symbols and text stay above the surface.
 */
export function isDepthFill(code: string, kind: DrawItem['kind']): boolean {
  return (
    (kind === 'fill' || kind === 'pattern') && DEPTH_FILL_FEATURES.has(code)
  );
}

/**
 * The Other viewing groups from the S-57 Layers setting, so S-101 charts show
 * what S-57 charts show, with those only S-101 has, and the text groups.
 */
export function shownGroups(
  options: Pick<S57Options, 'otherLayers' | 's101Layers' | 's101Text'>
): ShownGroups {
  return {
    other: new Set([
      ...groupsOf(OTHER_LAYER_GROUPS, options.otherLayers),
      ...groupsOf(S101_LAYER_GROUPS, options.s101Layers)
    ]),
    text: new Set(groupsOf(S101_TEXT_GROUPS, options.s101Text))
  };
}

/**
 * Whether an item of these viewing groups shows: Base and Standard always,
 * as on S-57 charts; a text only with its text group, and every other group
 * only while a setting draws it. A text carries the group of the object it
 * names too, so it goes with that object.
 */
export function viewingGroupShown(
  groups: number[],
  shown: ShownGroups
): boolean {
  return groups.every((g) =>
    g < TEXT_GROUPS_BELOW
      ? shown.text.has(g)
      : g < OTHER_CATEGORY_FROM || shown.other.has(g)
  );
}

// How far past its smallest display scale a cell is still drawn where no
// cell suits the view; beyond it, its full content only clutters the view.
const FALLBACK_SCALE_FACTOR = 4;

/**
 * The cells to draw at `scale` in `view` (lon/lat): those reaching into the
 * view that are not too small in scale for it. Where none is, the cells of
 * the smallest scale, so a chart zoomed out still shows, up to
 * `FALLBACK_SCALE_FACTOR` times their scale.
 */
export function cellsInView<T extends ScaledEntry>(
  cells: T[],
  view: Extent,
  scale: number
): T[] {
  return viewCells(cells, view, scale).drawn;
}

/**
 * The cells whose coverage outline alone shows at `scale` in `view`: those
 * the fallback would draw, once the view is beyond its limit.
 */
export function outlinesInView<T extends ScaledEntry>(
  cells: T[],
  view: Extent,
  scale: number
): T[] {
  return viewCells(cells, view, scale).outlined;
}

function viewCells<T extends ScaledEntry>(
  cells: T[],
  view: Extent,
  scale: number
): { drawn: T[]; outlined: T[] } {
  const inView = cells.filter((c) => reaches(c.bounds, view));
  const fitting = inView.filter(
    (c) => c.minimumDisplayScale === undefined || scale <= c.minimumDisplayScale
  );
  if (fitting.length > 0 || inView.length === 0) {
    return { drawn: fitting, outlined: [] };
  }
  const smallest = Math.max(...inView.map((c) => c.minimumDisplayScale ?? 0));
  const fallback = inView.filter(
    (c) => (c.minimumDisplayScale ?? 0) === smallest
  );
  return scale > smallest * FALLBACK_SCALE_FACTOR
    ? { drawn: [], outlined: fallback }
    : { drawn: fallback, outlined: [] };
}

/** A map pane's view: its extent in lon/lat and the scale it shows. */
export interface PaneView {
  extent: Extent;
  scale: number;
}

/** The cells any of the panes draws (see `cellsInView`), each once. */
export function cellsInPanes<T extends ScaledEntry>(
  cells: T[],
  panes: PaneView[]
): T[] {
  const wanted = new Set(
    panes.flatMap((p) => cellsInView(cells, p.extent, p.scale))
  );
  return cells.filter((c) => wanted.has(c));
}

/**
 * A cell's data coverage, as the catalogue would fill it: the library builds
 * map geometry only for drawn features, so the coverage is drawn with a fill.
 */
const COVERAGE_FILL = 'ColorFill:NODTA';

export function dataCoverage(
  ds: S101Dataset,
  build: (instructions: Map<string, string>) => Feature[]
): Polygon[] {
  const coverage = new Map(
    [...ds.features.values()]
      .filter((f) => f.code === 'DataCoverage')
      .map((f) => [String(f.id), COVERAGE_FILL])
  );
  if (coverage.size === 0) {
    return [];
  }
  return build(coverage).flatMap((f) => {
    const g = f.getGeometry();
    if (g instanceof Polygon) {
      return [g];
    }
    return g instanceof MultiPolygon ? g.getPolygons() : [];
  });
}

/**
 * For each drawn cell, the data coverage of the drawn cells of a larger
 * scale (a smaller minimum display scale) that are loaded: there an ECDIS
 * shows only the larger-scale cell. A cell still loading, failed, or without
 * a data coverage takes nothing away, so the smaller-scale cell still shows
 * there.
 */
export function largerScaleCoverage<T extends ScaledEntry>(
  cells: T[],
  drawn: Set<string>,
  coverageOf: (name: string) => Polygon[] | undefined
): Map<string, Polygon[]> {
  const shown = cells.filter((c) => drawn.has(c.name));
  const result = new Map<string, Polygon[]>();
  for (const cell of shown) {
    const scale = cell.minimumDisplayScale ?? Infinity;
    const areas = shown
      .filter((c) => (c.minimumDisplayScale ?? Infinity) < scale)
      .flatMap((c) => coverageOf(c.name) ?? []);
    if (areas.length > 0) {
      result.set(cell.name, areas);
    }
  }
  return result;
}

function covered(x: number, y: number, areas: Polygon[]): boolean {
  return areas.some(
    (a) => containsXY(a.getExtent(), x, y) && a.intersectsCoordinate([x, y])
  );
}

/**
 * What of a smaller-scale cell's feature to draw beside `areas`, the
 * coverage of larger-scale cells: nothing where all of it lies inside, the
 * points outside of a multipoint (a cell's soundings), else all of it. A
 * line or area reaching out of the coverage, or over a hole in it, stays
 * whole, so a cell's edge never leaves a gap.
 */
export function outsideCoverage(
  geometry: Geometry,
  areas: Polygon[]
): Geometry | undefined {
  const extent = geometry.getExtent();
  if (!areas.some((a) => extentsIntersect(a.getExtent(), extent))) {
    return geometry;
  }
  if (geometry instanceof Point) {
    const [x, y] = geometry.getCoordinates();
    return covered(x, y, areas) ? undefined : geometry;
  }
  if (geometry instanceof MultiPoint) {
    const points = geometry.getCoordinates();
    const outside = points.filter(([x, y]) => !covered(x, y, areas));
    if (outside.length === points.length) {
      return geometry;
    }
    return outside.length > 0
      ? new MultiPoint(outside, geometry.getLayout())
      : undefined;
  }
  return insideCoverage(geometry, areas) ? undefined : geometry;
}

const CIRCLE_SIDES = 64;

/**
 * Whether all of a line or area lies inside `areas`: every vertex inside,
 * no edge crossing or touching the coverage's outline, and, for an area,
 * none of that outline inside it. What it cannot tell counts as outside.
 */
function insideCoverage(geometry: Geometry, areas: Polygon[]): boolean {
  if (geometry instanceof Circle) {
    // The polygon around the circle, not the one inside it, so no gap fits
    // between its edges and the arc.
    const around = new Circle(
      geometry.getCenter(),
      geometry.getRadius() / Math.cos(Math.PI / CIRCLE_SIDES)
    );
    return insideCoverage(fromCircle(around, CIRCLE_SIDES), areas);
  }
  let paths: Coordinate[][];
  if (geometry instanceof LineString) {
    paths = [geometry.getCoordinates()];
  } else if (
    geometry instanceof MultiLineString ||
    geometry instanceof Polygon
  ) {
    paths = geometry.getCoordinates();
  } else if (geometry instanceof MultiPolygon) {
    paths = geometry.getCoordinates().flat();
  } else {
    return false;
  }
  if (!paths.every((path) => path.every(([x, y]) => covered(x, y, areas)))) {
    return false;
  }
  const outline = coverageOutline(areas, geometry.getExtent());
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      if (outline.some(([r, s]) => segmentsMeet(path[i - 1], path[i], r, s))) {
        return false;
      }
    }
  }
  if (geometry instanceof Polygon || geometry instanceof MultiPolygon) {
    return !outline.some(([r]) => geometry.intersectsCoordinate(r));
  }
  return true;
}

type Edge = [Coordinate, Coordinate];

const outlines = new WeakMap<Polygon[], Edge[]>();

/** The coverage's outline, less what lies out of `extent`. */
function coverageOutline(areas: Polygon[], extent: Extent): Edge[] {
  let outline = outlines.get(areas);
  if (!outline) {
    outline = outlineOf(areas);
    outlines.set(areas, outline);
  }
  return outline.filter(([p, q]) =>
    extentsIntersect(boundingExtent([p, q]), extent)
  );
}

/**
 * The edges of the coverage's rings that bound it: each edge cut where
 * other edges meet it, keeping the pieces with coverage on one side only.
 * Pieces inside it, where neighbouring or overlapping cells meet, bound
 * nothing.
 */
function outlineOf(areas: Polygon[]): Edge[] {
  const edges: Edge[] = [];
  for (const area of areas) {
    for (const ring of area.getCoordinates()) {
      for (let i = 1; i < ring.length; i++) {
        edges.push([ring[i - 1], ring[i]]);
      }
    }
  }
  const outline: Edge[] = [];
  for (const [p, q] of edges) {
    const cuts = [0, 1];
    for (const [r, s] of edges) {
      cuts.push(...crossings(p, q, r, s));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      if (cuts[i] - cuts[i - 1] <= 0) {
        continue;
      }
      const from = along(p, q, cuts[i - 1]);
      const to = along(p, q, cuts[i]);
      if (!coveredBothSides(from, to, areas)) {
        outline.push([from, to]);
      }
    }
  }
  return outline;
}

/** Where on p-q, from 0 to 1, the edge r-s meets it. */
function crossings(
  p: Coordinate,
  q: Coordinate,
  r: Coordinate,
  s: Coordinate
): number[] {
  const d = [q[0] - p[0], q[1] - p[1]];
  const e = [s[0] - r[0], s[1] - r[1]];
  const denominator = d[0] * e[1] - d[1] * e[0];
  const length2 = d[0] * d[0] + d[1] * d[1];
  if (length2 === 0) {
    return [];
  }
  const inside = (t: number) => t > 0 && t < 1;
  if (denominator === 0) {
    if (side(p, q, r) !== 0) {
      return [];
    }
    return [r, s]
      .map((c) => ((c[0] - p[0]) * d[0] + (c[1] - p[1]) * d[1]) / length2)
      .filter(inside);
  }
  const f = [r[0] - p[0], r[1] - p[1]];
  const t = (f[0] * e[1] - f[1] * e[0]) / denominator;
  const u = (f[0] * d[1] - f[1] * d[0]) / denominator;
  return u >= 0 && u <= 1 && inside(t) ? [t] : [];
}

function along(p: Coordinate, q: Coordinate, t: number): Coordinate {
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

// How far beside an edge its sides are looked at, in map units (metres).
const BESIDE = 1e-3;

function coveredBothSides(
  p: Coordinate,
  q: Coordinate,
  areas: Polygon[]
): boolean {
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (length <= 2 * BESIDE) {
    return false;
  }
  const [mx, my] = along(p, q, 0.5);
  const nx = (-(q[1] - p[1]) / length) * BESIDE;
  const ny = ((q[0] - p[0]) / length) * BESIDE;
  return covered(mx + nx, my + ny, areas) && covered(mx - nx, my - ny, areas);
}

function segmentsMeet(
  p: Coordinate,
  q: Coordinate,
  r: Coordinate,
  s: Coordinate
): boolean {
  if (
    Math.max(p[0], q[0]) < Math.min(r[0], s[0]) ||
    Math.max(r[0], s[0]) < Math.min(p[0], q[0]) ||
    Math.max(p[1], q[1]) < Math.min(r[1], s[1]) ||
    Math.max(r[1], s[1]) < Math.min(p[1], q[1])
  ) {
    return false;
  }
  const d1 = side(r, s, p);
  const d2 = side(r, s, q);
  const d3 = side(p, q, r);
  const d4 = side(p, q, s);
  if (d1 * d2 < 0 && d3 * d4 < 0) {
    return true;
  }
  // Touching or collinear. A collinear pair that only shares a box counts
  // too, which keeps the feature whole: drawn twice, never left out.
  return d1 === 0 || d2 === 0 || d3 === 0 || d4 === 0;
}

function side(a: Coordinate, b: Coordinate, c: Coordinate): number {
  return Math.sign(
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  );
}

/** What a pane's cells depend on, besides the cell list. */
export interface PaneState {
  resolution: number;
  center: Coordinate | undefined;
  size: number[] | undefined;
  rotation: number;
}

/** The cells a pane draws whole, and those it shows only the outline of. */
export interface PaneSelection {
  drawn: Set<string>;
  outlined: Set<string>;
}

/**
 * One pane's cells, worked out again only when its view or the cell list
 * changes, since a pane's style asks for them for every feature.
 */
export class PaneCells {
  private cached?: {
    cells: S101CellEntry[];
    state: PaneState;
    selection: PaneSelection;
  };
  private atUpdate?: PaneSelection;

  get(
    cells: S101CellEntry[],
    state: PaneState,
    view: () => PaneView | undefined
  ): PaneSelection {
    const cached = this.cached;
    if (
      cached?.cells === cells &&
      cached.state.resolution === state.resolution &&
      cached.state.center === state.center &&
      cached.state.size === state.size &&
      cached.state.rotation === state.rotation
    ) {
      return cached.selection;
    }
    const pane = view();
    const names = (list: S101CellEntry[]) => new Set(list.map((c) => c.name));
    const selection = pane
      ? {
          drawn: names(cellsInView(cells, pane.extent, pane.scale)),
          outlined: names(outlinesInView(cells, pane.extent, pane.scale))
        }
      : { drawn: new Set<string>(), outlined: new Set<string>() };
    this.cached = { cells, state, selection };
    return selection;
  }

  /**
   * Whether the pane's selection differs from the one this last answered
   * for: the pane must then draw again, even where the source it shares
   * with other panes stays the same.
   */
  changedSinceLastCheck(selection: PaneSelection): boolean {
    const before = this.atUpdate;
    this.atUpdate = selection;
    return (
      !before ||
      !sameNames(before.drawn, selection.drawn) ||
      !sameNames(before.outlined, selection.outlined)
    );
  }
}

function sameNames(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((n) => b.has(n));
}

/**
 * Whether a cell reaches into the view in any world copy the view shows: a
 * view across the antimeridian has longitudes beyond ±180.
 */
export function reaches(bounds: Extent, view: Extent): boolean {
  const [w, s, e, n] = bounds;
  return [0, 360, -360].some((shift) =>
    extentsIntersect([w + shift, s, e + shift, n], view)
  );
}

/**
 * Portrays with the current context and, if the context changed while the
 * portrayal ran, again, so a result never shows settings already left.
 */
export async function portrayCurrent<T>(
  context: () => ContextParameter[],
  portray: (params: ContextParameter[]) => Promise<T>
): Promise<{ result: T; key: string }> {
  for (;;) {
    const params = context();
    const key = contextKey(params);
    const result = await portray(params);
    if (contextKey(context()) === key) {
      return { result, key };
    }
  }
}

// A slice of feature building stays well inside a frame.
const SLICE_MS = 8;

interface Yielding {
  scheduler?: { yield?: () => Promise<void> };
}

/** Lets the page draw and handle input before the work goes on. */
function yieldToPage(): Promise<void> {
  const scheduler = (globalThis as Yielding).scheduler;
  return scheduler?.yield
    ? scheduler.yield()
    : new Promise((resolve) => setTimeout(resolve));
}

/**
 * Builds a portrayed cell's features a few at a time, `build` taking one
 * feature's instructions, so a large cell never blocks the page for more
 * than a slice.
 */
export async function buildInSlices<F>(
  instructions: Map<string, string>,
  build: (one: Map<string, string>) => F[]
): Promise<F[]> {
  const features: F[] = [];
  let sliceStart = performance.now();
  for (const entry of instructions) {
    features.push(...build(new Map([entry])));
    if (performance.now() - sliceStart > SLICE_MS) {
      await yieldToPage();
      sliceStart = performance.now();
    }
  }
  return features;
}

/**
 * The loaded cells to drop to free their memory: the hidden ones beyond
 * the `keep` most recently hidden (larger `hiddenOrder`).
 */
export function hiddenCellsToDrop(
  cells: { name: string; shown: boolean; hiddenOrder: number }[],
  keep: number
): string[] {
  return cells
    .filter((c) => !c.shown)
    .sort((a, b) => b.hiddenOrder - a.hiddenOrder)
    .slice(keep)
    .map((c) => c.name);
}

export function contextKey(params: ContextParameter[]): string {
  return JSON.stringify(params);
}

/**
 * Loads the S-101 portrayal catalogue and runs the portrayal in one web
 * worker shared by every S-101 chart drawn with the same runtime.
 */
@Injectable({ providedIn: 'root' })
export class S101Service {
  private catalogues = new Map<string, Promise<Catalogue>>();
  /** The portrayal worker of each runtime, by its folder. */
  private clients = new Map<string, Promise<PortrayalClient>>();
  /** A worker per GML catalogue (S-122): its rules are not S-101's. */
  private gmlClients = new Map<string, Promise<PortrayalClient>>();

  /**
   * The catalogue at `url`, waiting while the server downloads it. The
   * chart provider packs it again with each runtime version it serves, at
   * the same URL, so it is kept per `runtimeVersion` too.
   */
  catalogue(url: string, runtimeVersion = ''): Promise<Catalogue> {
    const key = `${runtimeVersion}|${url}`;
    let cat = this.catalogues.get(key);
    if (!cat) {
      cat = fetchCatalogue(url);
      this.catalogues.set(key, cat);
      cat.catch(() => this.catalogues.delete(key));
    }
    return cat;
  }

  /** Parses a cell with its updates and portrays it. */
  async portray(
    lib: S100Lib,
    cat: Catalogue,
    files: Uint8Array[],
    params: ContextParameter[]
  ): Promise<PortrayedCell> {
    const client = await this.portrayer(lib, cat);
    const [base, ...updates] = files;
    const r = await client.load(base, cat.fcLua, params, updates);
    if (r.errors.length) {
      console.warn('S-101 portrayal errors', r.errors);
    }
    return { ds: r.ds, instructions: r.instructions };
  }

  /**
   * Reads a GML dataset (S-122) and portrays it with the Lua catalogue at
   * `key`, with the catalogue's own context parameters.
   */
  async portrayGml(
    lib: S100Lib,
    key: string,
    cat: Catalogue,
    text: string
  ): Promise<{ ds: GmlDataset; instructions: Map<string, string> }> {
    const id = `${lib.base}|${key}`;
    let client = this.gmlClients.get(id);
    if (!client) {
      client = this.startClient(lib, cat, (failed) => {
        if (this.gmlClients.get(id) === failed) {
          this.gmlClients.delete(id);
        }
      });
      this.gmlClients.set(id, client);
    }
    const r = await (await client).loadGml(text, cat.fcLua, cat.context);
    if (r.errors.length) {
      console.warn('S-122 portrayal errors', r.errors);
    }
    return { ds: r.ds, instructions: r.instructions };
  }

  private portrayer(lib: S100Lib, cat: Catalogue): Promise<PortrayalClient> {
    let client = this.clients.get(lib.base);
    if (!client) {
      client = this.startClient(lib, cat, (failed) => {
        if (this.clients.get(lib.base) === failed) {
          this.clients.delete(lib.base);
        }
      });
      this.clients.set(lib.base, client);
    }
    return client;
  }

  private startClient(
    lib: S100Lib,
    cat: Catalogue,
    retired: (client: Promise<PortrayalClient>) => void
  ): Promise<PortrayalClient> {
    const worker = new Worker(lib.workerUrl, { type: 'module' });
    const client = (async () => {
      const c = new lib.portrayClient.PortrayalClient(worker);
      // A worker that never starts would otherwise stay cached for good.
      await within(
        c.init(cat.rules, cat.hostLua, lib.luaWasm),
        RUNTIME_LOAD_TIMEOUT_MS,
        () =>
          new Error(
            `S-100 portrayal worker: no answer in ${RUNTIME_LOAD_TIMEOUT_MS / 1000} s`
          )
      );
      return c;
    })();
    // A worker that failed answers nothing again: the next portrayal starts a new one.
    const retire = () => {
      retired(client);
      worker.terminate();
    };
    worker.addEventListener('error', retire);
    client.catch(retire);
    return client;
  }
}

async function fetchCatalogue(url: string): Promise<Catalogue> {
  for (let attempt = 1; ; attempt++) {
    // Each answer has its deadline, so a request that hangs fails and is
    // not kept for every chart that asks again.
    const answer = await fetchWithin(
      url,
      FILE_READ_TIMEOUT_MS,
      'portrayal catalogue',
      async (res) => ({
        catalogue: res.ok ? ((await res.json()) as Catalogue) : undefined,
        status: res.status,
        after: Number(res.headers.get('Retry-After'))
      })
    );
    if (answer.catalogue) {
      return answer.catalogue;
    }
    if (answer.status !== 503 || attempt >= CATALOGUE_ATTEMPTS) {
      throw new Error(`portrayal catalogue: HTTP ${answer.status}`);
    }
    const after = answer.after;
    await new Promise((r) =>
      // Never longer than our own wait: a layer gives up on its start
      // sooner, and its next start waits on this same request.
      setTimeout(
        r,
        after > 0
          ? Math.min(after * 1000, CATALOGUE_RETRY_MS)
          : CATALOGUE_RETRY_MS
      )
    );
  }
}
