import { Injectable } from '@angular/core';
import type { Extent } from 'ol/extent';
import type { CoverageLookup } from '@dirkwa/s-100/instructions';
import type { ContextParameter } from '@dirkwa/s-100/portray';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { S102Dataset } from '@dirkwa/s-100/s102';

import { contextKey, reaches, type ScaledEntry } from './s101.service';
import type { Options as S57Options } from './s57.service';
import type { S102Request, S102Rules } from './s102.worker';

/** An S-102 chart's dataset list, as the chart provider serves it. */
export interface S102DatasetList {
  product: string;
  /** The S-102 portrayal catalogue's URL, relative to the list's. */
  catalogue?: string;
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
  dataset?: S102Dataset;
  lookups?: CoverageLookup[];
  error?: string;
}

/**
 * Reads S-102 datasets and runs the S-102 portrayal catalogue in a web
 * worker shared by every S-102 chart.
 */
@Injectable({ providedIn: 'root' })
export class S102Service {
  private worker?: Worker;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (a: Answer) => void; reject: (e: Error) => void }
  >();
  private portrayed = new Map<string, Promise<CoverageLookup[]>>();

  /** The dataset; the bytes go to the worker and are gone here. */
  async read(bytes: Uint8Array<ArrayBuffer>): Promise<S102Dataset> {
    const answer = await this.ask({ id: 0, read: bytes }, [bytes.buffer]);
    if (!answer.dataset) {
      throw new Error('S-102 dataset not read');
    }
    return answer.dataset;
  }

  /**
   * The depth shades' lookups the catalogue's rules give for these context
   * parameters (the mariner's contours, four shades or two).
   */
  lookups(
    key: string,
    cat: Catalogue,
    params: ContextParameter[]
  ): Promise<CoverageLookup[]> {
    const id = `${key}|${contextKey(params)}`;
    let lookups = this.portrayed.get(id);
    if (!lookups) {
      const rules: S102Rules = {
        key,
        rules: cat.rules,
        hostLua: cat.hostLua,
        fcLua: cat.fcLua,
        wasmUri: new URL('assets/s101/glue.wasm', document.baseURI).href
      };
      lookups = this.ask({ id: 0, portray: rules, params }).then(
        (a) => a.lookups ?? []
      );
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
    worker.addEventListener('message', (e: MessageEvent<Answer>) => {
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.error === undefined) {
        p?.resolve(e.data);
      } else {
        p?.reject(new Error(e.data.error));
      }
    });
    // A worker that failed answers nothing again: the next read starts a new one.
    worker.addEventListener('error', () => {
      worker.terminate();
      if (this.worker === worker) {
        this.worker = undefined;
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
