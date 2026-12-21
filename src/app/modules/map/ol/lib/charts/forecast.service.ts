import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import type { CoverageGeometry, nearestTime } from '@dirkwa/s-100/coverage';
import type { DrawItem } from '@dirkwa/s-100/instructions';

import { ChartTimeDimension } from 'src/app/types';
import { resolveChartTime } from 'src/app/lib/chart-time';

export type ForecastProduct = 'S-104' | 'S-111';

/** A series of an open dataset: where its nodes are and the times it holds. */
export interface ForecastSeries {
  bounds: [number, number, number, number];
  geometry: CoverageGeometry;
  /** The S-100 vertical datum code of its values, where the product gives one. */
  verticalDatum: number | undefined;
  times: string[];
}

export interface OpenForecast {
  /** Names the dataset in the worker that opened it, and only there. */
  handle: ForecastHandle;
  series: ForecastSeries[];
}

export interface ForecastHandle {
  worker: number;
  dataset: number;
}

/** `runtime`: the folder of the chart provider's S-100 runtime to read and portray with. */
export type ForecastRequest =
  | {
      op: 'open';
      id: number;
      runtime: string;
      product: ForecastProduct;
      bytes: Uint8Array;
    }
  | { op: 'read'; id: number; handle: number; series: number; time: number }
  | { op: 'close'; handle: number }
  | {
      op: 'portray';
      id: number;
      runtime: string;
      /** Names the catalogue: its rules are loaded again only when it changes. */
      key: string;
      rules: Record<string, string>;
      xml: string;
    };

interface ForecastReply {
  id: number;
  handle?: number;
  series?: ForecastSeries[];
  values?: object;
  items?: [string, DrawItem[]][];
  error?: string;
}

/**
 * The instant (ms) a chart shows: the one picked on its time control, else
 * now, which for a forecast is the frame nearest the present.
 */
export function chartInstant(
  dim: ChartTimeDimension | undefined,
  timeValue: string | null | undefined,
  now: number
): number {
  const time = resolveChartTime(dim, timeValue ?? null);
  const ms = time === null ? NaN : Date.parse(time);
  return Number.isNaN(ms) ? now : ms;
}

/** A view in lon/lat: west, south, east, north. */
export type LonLatExtent = [number, number, number, number];

/** The view moved by whole turns of the earth so its middle lies within ±180°. */
function primaryWorld([west, south, east, north]: LonLatExtent): LonLatExtent {
  const turns = Math.round((west + east) / 2 / 360);
  return [west - turns * 360, south, east - turns * 360, north];
}

/** How far below a whole number of grid intervals a view's size still counts as that number. */
const SIZE_TOLERANCE = 1e-6;

/** A view across the antimeridian shows data on both sides of it, whichever way its longitudes run. */
const WORLD_SHIFTS = [-360, 0, 360];

/**
 * The nodes a view shows: at most `max` of them, so the density on screen
 * stays the same at every zoom. The step between grid nodes follows the view's
 * size, not the part of the grid in it, and drawn nodes lie on multiples of it,
 * so they stay put while the view pans.
 */
function nodesInView(
  geometry: CoverageGeometry,
  max: number,
  view: LonLatExtent
): number[] {
  const [west, south, east, north] = primaryWorld(view);
  if (geometry.kind !== 'grid') {
    const inside: number[] = [];
    geometry.longitude.forEach((lon, i) => {
      const lat = geometry.latitude[i];
      const lonInView = WORLD_SHIFTS.some(
        (shift) => lon >= west + shift && lon <= east + shift
      );
      if (lonInView && lat >= south && lat <= north) {
        inside.push(i);
      }
    });
    const step = Math.ceil(inside.length / max);
    return step > 1 ? inside.filter((_, i) => i % step === 0) : inside;
  }
  const { origin, spacing, columns, rows } = geometry;
  // The view's node indices on the grid's axis, past the grid's edges too.
  const span = (lo: number, hi: number, o: number, s: number) => [
    Math.floor((lo - o) / s),
    Math.ceil((hi - o) / s)
  ];
  const [viewRow0, viewRow1] = span(south, north, origin[1], spacing[1]);
  const first = (lo: number, stride: number) => Math.ceil(lo / stride) * stride;
  // The most nodes a view of this size can hold, both ends drawn: it depends on the
  // view's size alone, so the stride does not change while it pans. Columns allow
  // for a view split at the antimeridian, whose two parts each round outwards.
  // In whole grid intervals, so the same size panned (whose width can differ in
  // the last bit) always gives the same stride.
  const intervals = (size: number, s: number) =>
    Math.ceil(size / s - SIZE_TOLERANCE);
  const viewColumns = intervals(east - west, spacing[0]);
  const viewRows = intervals(north - south, spacing[1]);
  const mostColumns = (stride: number) =>
    Math.floor((viewColumns + 4) / stride) + 2;
  const mostRows = (stride: number) => Math.floor((viewRows + 2) / stride) + 1;
  let stride = Math.max(
    1,
    Math.ceil(Math.sqrt((viewColumns * viewRows) / max))
  );
  while (
    mostColumns(stride) * mostRows(stride) > max &&
    stride < Math.max(columns, rows)
  ) {
    stride++;
  }
  const nodes: number[] = [];
  const row0 = first(Math.max(0, viewRow0), stride);
  const row1 = Math.min(rows - 1, viewRow1);
  for (const shift of WORLD_SHIFTS) {
    const [lo, hi] = span(west + shift, east + shift, origin[0], spacing[0]);
    const col0 = first(Math.max(0, lo), stride);
    const col1 = Math.min(columns - 1, hi);
    for (let row = row0; row <= row1; row += stride) {
      for (let col = col0; col <= col1; col += stride) {
        nodes.push(row * columns + col);
      }
    }
  }
  return nodes;
}

/** The nodes any of the views shows, in the order the values run. */
export function drawnNodes(
  geometry: CoverageGeometry,
  max: number,
  views: LonLatExtent[]
): number[] {
  const nodes = new Set(views.flatMap((v) => nodesInView(geometry, max, v)));
  return [...nodes].sort((a, b) => a - b);
}

/** Opens S-104 and S-111 datasets in a web worker shared by every such chart. */
@Injectable({ providedIn: 'root' })
export class ForecastService {
  private worker?: Worker;
  /** Counts the workers started, so a handle of one that failed is known. */
  private workerCount = 0;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (r: ForecastReply) => void; reject: (e: Error) => void }
  >();
  /** A worker failed: every dataset it held is gone and must be opened again. */
  public readonly lost = new Subject<void>();

  /** Opens a dataset; the bytes go to the worker and are gone here. */
  async open(
    runtime: string,
    product: ForecastProduct,
    bytes: Uint8Array
  ): Promise<OpenForecast> {
    const worker = this.reader();
    const reply = await this.ask(
      (id) => ({ op: 'open', id, runtime, product, bytes }),
      [bytes.buffer as ArrayBuffer]
    );
    return {
      handle: { worker, dataset: reply.handle ?? -1 },
      series: reply.series ?? []
    };
  }

  /** The values of every node of a series at one of its times. */
  async read<V extends object>(
    handle: ForecastHandle,
    series: number,
    time: number
  ): Promise<V> {
    if (handle.worker !== this.reader()) {
      throw new Error('dataset lost with its reader');
    }
    const reply = await this.ask((id) => ({
      op: 'read',
      id,
      handle: handle.dataset,
      series,
      time
    }));
    return reply.values as V;
  }

  /**
   * Runs an XSLT portrayal catalogue's rules (S-104, S-111) over a dataset
   * document (`xsltDataset`): the drawing items by feature id.
   */
  async portray(
    runtime: string,
    key: string,
    rules: Record<string, string>,
    xml: string
  ): Promise<globalThis.Map<string, DrawItem[]>> {
    const reply = await this.ask((id) => ({
      op: 'portray',
      id,
      runtime,
      key,
      rules,
      xml
    }));
    return new globalThis.Map(reply.items ?? []);
  }

  close(handle: ForecastHandle) {
    if (this.worker && handle.worker === this.workerCount) {
      this.worker.postMessage({
        op: 'close',
        handle: handle.dataset
      } satisfies ForecastRequest);
    }
  }

  private ask(
    request: (id: number) => ForecastRequest,
    transfer: Transferable[] = []
  ): Promise<ForecastReply> {
    const worker = this.started();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage(request(id), transfer);
    });
  }

  /** The running worker's number, starting one where none runs. */
  private reader(): number {
    this.started();
    return this.workerCount;
  }

  private started(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./forecast.worker', import.meta.url), {
      type: 'module'
    });
    worker.addEventListener('message', (e: MessageEvent<ForecastReply>) => {
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.error === undefined) {
        p?.resolve(e.data);
      } else {
        p?.reject(new Error(e.data.error));
      }
    });
    // A worker that failed answers nothing again and has lost its datasets.
    worker.addEventListener('error', () => {
      worker.terminate();
      if (this.worker === worker) {
        this.worker = undefined;
      }
      const failed = [...this.pending.values()];
      this.pending.clear();
      failed.forEach((p) => p.reject(new Error('forecast reader failed')));
      this.lost.next();
    });
    this.worker = worker;
    this.workerCount++;
    return worker;
  }
}

/** How far from a dataset's only time it is still shown. */
const SINGLE_TIME_REACH_MS = 3600000;

/**
 * The index of the time to show at `instant`, or -1 when the instant lies
 * outside the times by more than half a step: a forecast does not stand for
 * the hours before or after it.
 */
export function frameAt(
  times: string[],
  instant: number,
  nearest: typeof nearestTime
): number {
  if (times.length === 0) {
    return -1;
  }
  const first = Date.parse(times[0]);
  const last = Date.parse(times[times.length - 1]);
  const reach =
    times.length > 1
      ? (Date.parse(times[1]) - first) / 2
      : SINGLE_TIME_REACH_MS;
  if (instant < first - reach || instant > last + reach) {
    return -1;
  }
  return nearest(times, instant);
}
