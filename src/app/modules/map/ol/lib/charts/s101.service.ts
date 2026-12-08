import { Injectable } from '@angular/core';
import { intersects, type Extent } from 'ol/extent';
import { PortrayalClient } from '@dirkwa/s-100/portray-client';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { ContextParameter } from '@dirkwa/s-100/portray';
import type { S101Dataset } from '@dirkwa/s-100/s101';

import type { Options as S57Options, S101PaletteSetting } from './s57.service';

/** An S-101 chart's cell list, as the chart provider serves it. */
export interface S101CellList {
  product: string;
  /** The portrayal catalogue's URL, relative to the list's. */
  catalogue?: string;
  cells: S101CellEntry[];
}

export interface S101CellEntry {
  name: string;
  bounds: [number, number, number, number];
  minimumDisplayScale?: number;
  maximumDisplayScale?: number;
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
  >
): ContextParameter[] {
  const values: Record<string, string> = {
    SafetyDepth: String(options.safetyDepth),
    SafetyContour: String(options.safetyDepth),
    ShallowContour: String(options.shallowDepth),
    DeepContour: String(options.deepDepth),
    FourShades: String(options.colors === 4),
    PlainBoundaries: String(options.boundaries === 'Plain'),
    SimplifiedSymbols: String(options.graphicsStyle === 'Simplified')
  };
  return defaults.map((p) =>
    p.name in values ? { ...p, value: values[p.name] } : { ...p }
  );
}

/**
 * The cells to draw at `scale` in `view` (lon/lat): those reaching into the
 * view that are not too small in scale for it. Where none is, the cells of
 * the smallest scale, so a chart zoomed far out still shows.
 */
export function cellsInView(
  cells: S101CellEntry[],
  view: Extent,
  scale: number
): S101CellEntry[] {
  const inView = cells.filter((c) => reaches(c.bounds, view));
  const fitting = inView.filter(
    (c) => c.minimumDisplayScale === undefined || scale <= c.minimumDisplayScale
  );
  if (fitting.length > 0 || inView.length === 0) {
    return fitting;
  }
  const smallest = Math.max(...inView.map((c) => c.minimumDisplayScale ?? 0));
  return inView.filter((c) => (c.minimumDisplayScale ?? 0) === smallest);
}

/** A map pane's view: its extent in lon/lat and the scale it shows. */
export interface PaneView {
  extent: Extent;
  scale: number;
}

/** The cells any of the panes draws (see `cellsInView`), each once. */
export function cellsInPanes(
  cells: S101CellEntry[],
  panes: PaneView[]
): S101CellEntry[] {
  const wanted = new Set(
    panes.flatMap((p) => cellsInView(cells, p.extent, p.scale))
  );
  return cells.filter((c) => wanted.has(c));
}

/**
 * Whether a cell reaches into the view in any world copy the view shows: a
 * view across the antimeridian has longitudes beyond ±180.
 */
function reaches(bounds: Extent, view: Extent): boolean {
  const [w, s, e, n] = bounds;
  return [0, 360, -360].some((shift) =>
    intersects([w + shift, s, e + shift, n], view)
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
 * worker shared by every S-101 chart.
 */
@Injectable({ providedIn: 'root' })
export class S101Service {
  private catalogues = new Map<string, Promise<Catalogue>>();
  private client?: Promise<PortrayalClient>;

  /** The catalogue at `url`, waiting while the server downloads it. */
  catalogue(url: string): Promise<Catalogue> {
    let cat = this.catalogues.get(url);
    if (!cat) {
      cat = fetchCatalogue(url);
      this.catalogues.set(url, cat);
      cat.catch(() => this.catalogues.delete(url));
    }
    return cat;
  }

  /** Parses a cell with its updates and portrays it. */
  async portray(
    cat: Catalogue,
    files: Uint8Array[],
    params: ContextParameter[]
  ): Promise<PortrayedCell> {
    const client = await this.portrayer(cat);
    const [base, ...updates] = files;
    const r = await client.load(base, cat.fcLua, params, updates);
    if (r.errors.length) {
      console.warn('S-101 portrayal errors', r.errors);
    }
    return { ds: r.ds, instructions: r.instructions };
  }

  private portrayer(cat: Catalogue): Promise<PortrayalClient> {
    if (this.client) {
      return this.client;
    }
    const worker = new Worker(new URL('./s101.worker', import.meta.url), {
      type: 'module'
    });
    const client = (async () => {
      const c = new PortrayalClient(worker);
      await c.init(
        cat.rules,
        cat.hostLua,
        new URL('assets/s101/glue.wasm', document.baseURI).href
      );
      return c;
    })();
    // A worker that failed answers nothing again: the next portrayal starts a new one.
    const retire = () => {
      if (this.client === client) {
        this.client = undefined;
      }
      worker.terminate();
    };
    worker.addEventListener('error', retire);
    client.catch(retire);
    this.client = client;
    return client;
  }
}

async function fetchCatalogue(url: string): Promise<Catalogue> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) {
      return (await res.json()) as Catalogue;
    }
    if (res.status !== 503 || attempt >= CATALOGUE_ATTEMPTS) {
      throw new Error(`S-101 portrayal catalogue: HTTP ${res.status}`);
    }
    const after = Number(res.headers.get('Retry-After'));
    await new Promise((r) =>
      setTimeout(r, after > 0 ? after * 1000 : CATALOGUE_RETRY_MS)
    );
  }
}
