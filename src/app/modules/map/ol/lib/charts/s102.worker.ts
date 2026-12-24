/// <reference lib="webworker" />
// Reads S-102 datasets, draws them and runs the S-102 portrayal catalogue
// off the main thread: HDF5 parsing, shading every node, tracing the safety
// contour and the Lua rules all take a while. The datasets stay here; the
// page gets their shapes, and their drawings.
import type { S102Dataset } from '@dirkwa/s-100/s102';
import type { CoverageImage } from '@dirkwa/s-100/coverage-fill';
import type { ContextParameter, Portrayer } from '@dirkwa/s-100/portray';

import { LatestByKey, TaskQueue } from './portrayal-queue';
import {
  drawGrids,
  gridShape,
  type GridShape,
  type SurfaceStyle
} from './s102-drawing';
import { workerLib, type S102WorkerLib } from './s100-worker-lib';
import { RUNTIME_LOAD_TIMEOUT_MS, within } from './deadline';

/** What the catalogue's rules need to run. */
export interface S102Rules {
  /** Names the catalogue: the rules are loaded again only when it changes. */
  key: string;
  rules: Record<string, string>;
  hostLua: string;
  fcLua: string;
  wasmUri: string;
}

/** A dataset read and kept in the worker, as the page knows it. */
export interface S102Surface {
  /** Names the dataset in the worker, to draw or drop it. */
  handle: number;
  verticalDatum: number;
  grids: GridShape[];
}

/** One grid of a surface, drawn. */
export interface DrawnGrid {
  /** The image as PNG, where the worker can encode one; else its pixels. */
  png?: Blob;
  pixels?: CoverageImage;
  /** West, south, east, north in degrees: where the image lies. */
  extent: [number, number, number, number];
  /** The safety contour, as lon/lat polylines. */
  contour: [number, number][][];
}

/** `runtime`: the folder of the chart provider's S-100 runtime to work with. */
export type S102Request =
  | { id: number; runtime: string; read: Uint8Array }
  | {
      id: number;
      runtime: string;
      draw: { handle: number; style: SurfaceStyle };
    }
  | { id: number; drop: number }
  | {
      id: number;
      runtime: string;
      portray: S102Rules;
      params: ContextParameter[];
    };

const libs = new Map<string, Promise<S102WorkerLib>>();

function lib(runtime: string): Promise<S102WorkerLib> {
  let l = libs.get(runtime);
  if (!l) {
    l = workerLib(runtime);
    libs.set(runtime, l);
    l.catch(() => libs.delete(runtime));
  }
  return l;
}

const datasets = new Map<number, S102Dataset>();
let nextHandle = 1;

function read(runtime: string, bytes: Uint8Array): Promise<S102Surface> {
  return lib(runtime).then(async (l) => {
    const ds = await l.readS102(bytes);
    // Only the depths are drawn: the uncertainty grids, as large, go now.
    for (const grid of ds.grids) {
      grid.uncertainty = new Float32Array(0);
    }
    const handle = nextHandle++;
    datasets.set(handle, ds);
    return {
      handle,
      verticalDatum: ds.verticalDatum,
      grids: ds.grids.map(gridShape)
    };
  });
}

async function draw(
  runtime: string,
  handle: number,
  style: SurfaceStyle
): Promise<DrawnGrid[]> {
  const ds = datasets.get(handle);
  if (!ds) {
    throw new Error(`S-102 surface ${handle} is not here`);
  }
  const l = await lib(runtime);
  return Promise.all(
    drawGrids(l, ds.grids, ds.verticalDatum, style).map(async (d) => ({
      ...(await encoded(d.image)),
      extent: d.extent,
      contour: d.contour
    }))
  );
}

/** The image as PNG where the worker has a canvas of its own, else as pixels. */
async function encoded(
  image: CoverageImage
): Promise<Pick<DrawnGrid, 'png' | 'pixels'>> {
  if (typeof OffscreenCanvas === 'undefined') {
    return { pixels: image };
  }
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (!context) {
    return { pixels: image };
  }
  context.putImageData(
    new ImageData(image.data, image.width, image.height),
    0,
    0
  );
  try {
    return { png: await canvas.convertToBlob({ type: 'image/png' }) };
  } catch (err) {
    console.warn('S-102 image left to the page to encode:', err);
    return { pixels: image };
  } finally {
    // Safari counts a canvas against its memory for canvases until it is
    // collected: give the pixels back now.
    canvas.width = 1;
    canvas.height = 1;
  }
}

const COVERAGES = [{ id: '1', code: 'BathymetryCoverage' }];

const portrayers = new LatestByKey<Portrayer>();
const portrayals = new TaskQueue();

function portray(
  runtime: string,
  rules: S102Rules,
  params: ContextParameter[]
) {
  // The runtime loads before the queue is taken: one that does not answer
  // must not hold up the other runtimes' portrayals.
  return lib(runtime).then((l) =>
    portrayals.run(() => portrayLookups(l, runtime, rules, params))
  );
}

async function portrayLookups(
  l: S102WorkerLib,
  runtime: string,
  rules: S102Rules,
  params: ContextParameter[]
) {
  const p = await portrayers.get(`${runtime}|${rules.key}`, async () => {
    const made = new l.Portrayer(
      { rules: rules.rules, host: rules.hostLua },
      rules.wasmUri
    );
    // Inside the queue: an engine that never starts must not hold up the others.
    await within(
      made.init(),
      RUNTIME_LOAD_TIMEOUT_MS,
      () =>
        new Error(
          `S-102 Lua engine: no answer in ${RUNTIME_LOAD_TIMEOUT_MS / 1000} s`
        )
    );
    return made;
  });
  const r = await p.portray(
    l.coverageDatasetToLua(COVERAGES),
    rules.fcLua,
    params
  );
  if (r.errors.length) {
    console.warn('S-102 portrayal errors', r.errors);
  }
  const coverage = l
    .parseInstructions(r.instructions.get('1') ?? '')
    .find((item) => item.kind === 'coverage');
  return coverage?.lookups ?? [];
}

const failed = (id: number) => (err: unknown) =>
  postMessage({ id, error: String(err) });

addEventListener('message', (e: MessageEvent<S102Request>) => {
  const msg = e.data;
  if ('read' in msg) {
    read(msg.runtime, msg.read).then(
      (surface) => postMessage({ id: msg.id, surface }),
      failed(msg.id)
    );
  } else if ('draw' in msg) {
    draw(msg.runtime, msg.draw.handle, msg.draw.style).then(
      (drawn) =>
        postMessage(
          { id: msg.id, drawn },
          drawn.flatMap((d) => (d.pixels ? [d.pixels.data.buffer] : []))
        ),
      failed(msg.id)
    );
  } else if ('drop' in msg) {
    datasets.delete(msg.drop);
    postMessage({ id: msg.id });
  } else {
    portray(msg.runtime, msg.portray, msg.params).then(
      (lookups) => postMessage({ id: msg.id, lookups }),
      failed(msg.id)
    );
  }
});
