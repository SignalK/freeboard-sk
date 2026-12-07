import { Injectable } from '@angular/core';
import { nearestTime, type CoverageGeometry } from '@dirkwa/s-100/coverage';
import type { DrawItem } from '@dirkwa/s-100/instructions';

import { ChartTimeDimension } from 'src/app/types';
import { resolveChartTime } from 'src/app/lib/chart-time';

export type ForecastProduct = 'S-104' | 'S-111';

/** A series of an open dataset: where its nodes are and the times it holds. */
export interface ForecastSeries {
  bounds: [number, number, number, number];
  geometry: CoverageGeometry;
  times: string[];
}

export interface OpenForecast {
  handle: number;
  series: ForecastSeries[];
  /** The S-100 vertical datum code, where the product gives one. */
  verticalDatum: number | undefined;
}

export type ForecastRequest =
  | { op: 'open'; id: number; product: ForecastProduct; bytes: Uint8Array }
  | { op: 'read'; id: number; handle: number; series: number; time: number }
  | { op: 'close'; handle: number }
  | {
      op: 'portray';
      id: number;
      /** Names the catalogue: its rules are loaded again only when it changes. */
      key: string;
      rules: Record<string, string>;
      xml: string;
    };

interface ForecastReply {
  id: number;
  handle?: number;
  series?: ForecastSeries[];
  verticalDatum?: number;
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

/**
 * The step between the grid nodes given an arrow, so a grid shows at most
 * `max` of them; scattered points are all shown.
 */
export function nodeStride(geometry: CoverageGeometry, max: number): number {
  if (geometry.kind !== 'grid') {
    return 1;
  }
  return Math.max(
    1,
    Math.ceil(Math.sqrt((geometry.columns * geometry.rows) / max))
  );
}

/** The grid nodes (or points) to draw, in the order the values run. */
export function drawnNodes(geometry: CoverageGeometry, max: number): number[] {
  if (geometry.kind !== 'grid') {
    return Array.from(geometry.longitude, (_, i) => i);
  }
  const stride = nodeStride(geometry, max);
  const nodes: number[] = [];
  for (let row = 0; row < geometry.rows; row += stride) {
    for (let col = 0; col < geometry.columns; col += stride) {
      nodes.push(row * geometry.columns + col);
    }
  }
  return nodes;
}

/** Opens S-104 and S-111 datasets in a web worker shared by every such chart. */
@Injectable({ providedIn: 'root' })
export class ForecastService {
  private worker?: Worker;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (r: ForecastReply) => void; reject: (e: Error) => void }
  >();

  /** Opens a dataset; the bytes go to the worker and are gone here. */
  async open(
    product: ForecastProduct,
    bytes: Uint8Array
  ): Promise<OpenForecast> {
    const reply = await this.ask(
      (id) => ({ op: 'open', id, product, bytes }),
      [bytes.buffer as ArrayBuffer]
    );
    return {
      handle: reply.handle ?? -1,
      series: reply.series ?? [],
      verticalDatum: reply.verticalDatum
    };
  }

  /** The values of every node of a series at one of its times. */
  async read<V extends object>(
    handle: number,
    series: number,
    time: number
  ): Promise<V> {
    const reply = await this.ask((id) => ({
      op: 'read',
      id,
      handle,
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
    key: string,
    rules: Record<string, string>,
    xml: string
  ): Promise<globalThis.Map<string, DrawItem[]>> {
    const reply = await this.ask((id) => ({
      op: 'portray',
      id,
      key,
      rules,
      xml
    }));
    return new globalThis.Map(reply.items ?? []);
  }

  close(handle: number) {
    this.worker?.postMessage({ op: 'close', handle } satisfies ForecastRequest);
  }

  private ask(
    request: (id: number) => ForecastRequest,
    transfer: Transferable[] = []
  ): Promise<ForecastReply> {
    const worker = this.reader();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage(request(id), transfer);
    });
  }

  private reader(): Worker {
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
    });
    this.worker = worker;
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
export function frameAt(times: string[], instant: number): number {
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
  return nearestTime(times, instant);
}
