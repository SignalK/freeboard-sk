import { Injectable } from '@angular/core';
import type { Extent } from 'ol/extent';
import type { CoverageLookup } from '@dirkwa/s-100/instructions';
import type { ContextParameter } from '@dirkwa/s-100/portray';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { CoverageImage } from '@dirkwa/s-100/coverage-fill';
import { releaseCanvas } from 'ol/dom';

import { contextKey, reaches, type ScaledEntry } from './s101.service';
import type { S100Lib, S100RuntimeRef } from './s100-runtime.service';
import type { Options as S57Options } from './s57.service';
import type { SurfaceStyle } from './s102-drawing';
import type {
  DrawnGrid,
  S102Request,
  S102Rules,
  S102Surface
} from './s102.worker';

/** An S-102 chart's dataset list, as the chart provider serves it. */
export interface S102DatasetList {
  product: string;
  /** The S-102 portrayal catalogue's URL, relative to the list's. */
  catalogue?: string;
  /** The library to draw with; missing from older chart providers. */
  runtime?: S100RuntimeRef;
  datasets: S102DatasetEntry[];
}

export interface S102DatasetEntry extends ScaledEntry {
  /** The HDF5 file, relative to the list's URL. */
  file: string;
  edition?: number;
  update?: number;
  issueDate?: string;
  notForNavigation?: boolean;
}

/** How the S-57 settings draw depths: the depth shades and the safety contour. */
export type DepthSettings = Pick<
  S57Options,
  | 'shallowDepth'
  | 'safetyDepth'
  | 'deepDepth'
  | 'colors'
  | 'waterLevelAdjustment'
>;

/** The datasets reaching into any of the views (lon/lat). */
export function datasetsInViews(
  datasets: S102DatasetEntry[],
  views: Extent[]
): S102DatasetEntry[] {
  return datasets.filter((d) => views.some((v) => reaches(d.bounds, v)));
}

/**
 * Where a surface goes among its chart's layers, given each layer's largest
 * display scale (undefined for the contour): over the surfaces of smaller
 * scales, so an overview fills only where no detail surface lies, and under
 * those of larger scales and the contour.
 */
export function surfaceIndex(
  layerScales: (number | undefined)[],
  scale: number
): number {
  const above = layerScales.findIndex((s) => s === undefined || s < scale);
  return above < 0 ? layerScales.length : above;
}

/** What a drawing of the depths depends on; equal keys draw the same. */
export function depthSettingsKey(settings: DepthSettings): string {
  return JSON.stringify([
    settings.shallowDepth,
    settings.safetyDepth,
    settings.deepDepth,
    settings.colors,
    settings.waterLevelAdjustment
  ]);
}

interface Answer {
  id: number;
  /** The worker that answered (see `S102Service.workerGeneration`). */
  worker?: number;
  surface?: S102Surface;
  drawn?: DrawnGrid[];
  lookups?: CoverageLookup[];
  error?: string;
}

/**
 * A dataset kept in the worker: its number there, and which worker that is,
 * as a worker started after one failed numbers its datasets anew.
 */
export interface SurfaceHandle {
  worker: number;
  id: number;
}

/** A dataset read into the worker, as the page knows it. */
export type Surface = Omit<S102Surface, 'handle'> & { handle: SurfaceHandle };

/** One grid of a surface as the page shows it. */
export interface SurfaceImage {
  /** The image's URL: revoke it once the image is gone (see `forget`). */
  url: string;
  /** West, south, east, north in degrees. */
  extent: [number, number, number, number];
  /** The safety contour, as lon/lat polylines. */
  contour: [number, number][][];
}

/**
 * Reads, keeps and draws S-102 datasets and runs the S-102 portrayal
 * catalogue in a web worker shared by every S-102 chart.
 */
@Injectable({ providedIn: 'root' })
export class S102Service {
  private worker?: Worker;
  /** Counts the workers started; 0 while none runs. */
  private workerGeneration = 0;
  private workersStarted = 0;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (a: Answer) => void; reject: (e: Error) => void }
  >();
  private portrayed = new Map<string, Promise<CoverageLookup[]>>();

  /**
   * Reads a dataset into the worker, which keeps it; the bytes go to the
   * worker and are gone here. `drop` lets it go.
   */
  async read(lib: S100Lib, bytes: Uint8Array<ArrayBuffer>): Promise<Surface> {
    const answer = await this.ask({ id: 0, runtime: lib.base, read: bytes }, [
      bytes.buffer
    ]);
    if (!answer.surface || answer.worker === undefined) {
      throw new Error('S-102 dataset not read');
    }
    return {
      ...answer.surface,
      handle: { worker: answer.worker, id: answer.surface.handle }
    };
  }

  /**
   * Draws a surface the worker keeps, in the worker; fails where the worker
   * that read it is gone, so the surface is read again.
   */
  async draw(
    lib: S100Lib,
    handle: SurfaceHandle,
    style: SurfaceStyle
  ): Promise<SurfaceImage[]> {
    if (handle.worker !== this.workerGeneration) {
      throw new Error('S-102 dataset lost with its worker');
    }
    const answer = await this.ask({
      id: 0,
      runtime: lib.base,
      draw: { handle: handle.id, style }
    });
    const images: SurfaceImage[] = [];
    try {
      for (const d of answer.drawn ?? []) {
        images.push({
          url: d.png ? URL.createObjectURL(d.png) : pixelsUrl(d.pixels),
          extent: d.extent,
          contour: d.contour
        });
      }
    } catch (err) {
      images.forEach((image) => this.forget(image));
      throw err;
    }
    return images;
  }

  /** Whether the worker that read the surface still keeps it. */
  holds(handle: SurfaceHandle): boolean {
    return handle.worker === this.workerGeneration;
  }

  /** Lets the worker forget a surface. */
  drop(handle: SurfaceHandle) {
    if (handle.worker === this.workerGeneration) {
      this.ask({ id: 0, drop: handle.id }).catch(() => undefined);
    }
  }

  /** Gives back what a surface's image holds. */
  forget(image: SurfaceImage) {
    if (image.url.startsWith('blob:')) {
      URL.revokeObjectURL(image.url);
    }
  }

  /**
   * The depth shades' lookups the catalogue's rules give for these context
   * parameters (the mariner's contours, four shades or two).
   */
  lookups(
    lib: S100Lib,
    key: string,
    cat: Catalogue,
    params: ContextParameter[]
  ): Promise<CoverageLookup[]> {
    const id = `${lib.base}|${key}|${contextKey(params)}`;
    let lookups = this.portrayed.get(id);
    if (!lookups) {
      const rules: S102Rules = {
        key,
        rules: cat.rules,
        hostLua: cat.hostLua,
        fcLua: cat.fcLua,
        wasmUri: lib.luaWasm
      };
      lookups = this.ask({
        id: 0,
        runtime: lib.base,
        portray: rules,
        params
      }).then((a) => a.lookups ?? []);
      this.portrayed.set(id, lookups);
      lookups.catch(() => this.portrayed.delete(id));
    }
    return lookups;
  }

  private ask(
    msg: S102Request,
    transfer: Transferable[] = []
  ): Promise<Answer> {
    const worker = this.reader();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...msg, id }, transfer);
    });
  }

  private reader(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./s102.worker', import.meta.url), {
      type: 'module'
    });
    const generation = ++this.workersStarted;
    this.workerGeneration = generation;
    worker.addEventListener('message', (e: MessageEvent<Answer>) => {
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.error === undefined) {
        p?.resolve({ ...e.data, worker: generation });
      } else {
        p?.reject(new Error(e.data.error));
      }
    });
    // A worker that failed answers nothing again: the next read starts a new one.
    worker.addEventListener('error', () => {
      worker.terminate();
      if (this.worker === worker) {
        this.worker = undefined;
        this.workerGeneration = 0;
      }
      const failed = [...this.pending.values()];
      this.pending.clear();
      this.portrayed.clear();
      failed.forEach((p) => p.reject(new Error('S-102 worker failed')));
    });
    this.worker = worker;
    return worker;
  }
}

/**
 * The image as a data URL, drawn here where the worker had no canvas of its
 * own to encode it.
 */
function pixelsUrl(image: CoverageImage | undefined): string {
  const canvas = document.createElement('canvas');
  const context = image ? canvas.getContext('2d') : null;
  if (!image || !context) {
    console.warn('S-102 image not drawn: no canvas to encode it on');
    return 'data:,';
  }
  canvas.width = image.width;
  canvas.height = image.height;
  context.putImageData(
    new ImageData(image.data, image.width, image.height),
    0,
    0
  );
  const url = canvas.toDataURL();
  // A canvas holds its pixels until it is collected, and Safari counts them
  // against a page's canvas memory: give them back now.
  releaseCanvas(context);
  // An empty URL is what a canvas too large to encode gives. The surface
  // then shows its contour without shades, as it did before; drawing it
  // again would fail the same way.
  if (url === 'data:,') {
    console.warn('S-102 image not drawn: too large to encode');
  }
  return url;
}
