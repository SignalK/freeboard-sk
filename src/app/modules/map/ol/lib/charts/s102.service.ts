import { Injectable } from '@angular/core';
import type { Extent } from 'ol/extent';
import { DEPTH_SHADES, type DepthContours } from '@dirkwa/s-100/depth';
import type { S102Dataset } from '@dirkwa/s-100/s102';

import { reaches } from './s101.service';
import type { Options as S57Options } from './s57.service';

/** An S-102 chart's dataset list, as the chart provider serves it. */
export interface S102DatasetList {
  product: string;
  datasets: S102DatasetEntry[];
}

export interface S102DatasetEntry {
  name: string;
  bounds: [number, number, number, number];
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
  | 'colorTable'
  | 'waterLevelAdjustment'
>;

/** The datasets reaching into any of the views (lon/lat). */
export function datasetsInViews(
  datasets: S102DatasetEntry[],
  views: Extent[]
): S102DatasetEntry[] {
  return datasets.filter((d) => views.some((v) => reaches(d.bounds, v)));
}

export function depthContours(settings: DepthSettings): DepthContours {
  return {
    shallow: settings.shallowDepth,
    safety: settings.safetyDepth,
    deep: settings.deepDepth
  };
}

/** What a drawing of the depths depends on; equal keys draw the same. */
export function depthSettingsKey(settings: DepthSettings): string {
  return JSON.stringify([
    settings.shallowDepth,
    settings.safetyDepth,
    settings.deepDepth,
    settings.colors,
    settings.colorTable,
    settings.waterLevelAdjustment
  ]);
}

/**
 * The depth shades' colours from the S-57 colour table, or undefined while
 * the table is not loaded.
 */
export function depthPalette(
  color: (name: string) => string | undefined
): Record<string, string> | undefined {
  const palette: Record<string, string> = {};
  for (const shade of DEPTH_SHADES) {
    const c = color(shade);
    if (!c) {
      return undefined;
    }
    palette[shade] = c;
  }
  return palette;
}

/** Reads S-102 datasets in a web worker shared by every S-102 chart. */
@Injectable({ providedIn: 'root' })
export class S102Service {
  private worker?: Worker;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (d: S102Dataset) => void; reject: (e: Error) => void }
  >();

  /** The dataset; the bytes go to the worker and are gone here. */
  read(bytes: Uint8Array): Promise<S102Dataset> {
    const worker = this.reader();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, bytes }, [bytes.buffer]);
    });
  }

  private reader(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./s102.worker', import.meta.url), {
      type: 'module'
    });
    worker.addEventListener(
      'message',
      (
        e: MessageEvent<{ id: number; dataset?: S102Dataset; error?: string }>
      ) => {
        const p = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        if (e.data.dataset) {
          p?.resolve(e.data.dataset);
        } else {
          p?.reject(new Error(e.data.error ?? 'S-102 dataset not read'));
        }
      }
    );
    // A worker that failed answers nothing again: the next read starts a new one.
    worker.addEventListener('error', () => {
      worker.terminate();
      if (this.worker === worker) {
        this.worker = undefined;
      }
      const failed = [...this.pending.values()];
      this.pending.clear();
      failed.forEach((p) => p.reject(new Error('S-102 reader failed')));
    });
    this.worker = worker;
    return worker;
  }
}
