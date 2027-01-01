import { Injectable, inject } from '@angular/core';
import Feature from 'ol/Feature';
import Circle from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import MultiLineString from 'ol/geom/MultiLineString';
import MultiPoint from 'ol/geom/MultiPoint';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import { fromLonLat, toLonLat } from 'ol/proj';
import { Fill, Icon, Stroke, Style, Text } from 'ol/style';
import type { OpenLayersParts, RuntimeManifest } from '@dirkwa/s-100/runtime';

import { AppFacade } from 'src/app/app.facade';
import { RUNTIME_LOAD_TIMEOUT_MS, within } from './deadline';

/**
 * The `@dirkwa/s-100` runtime an S-100 chart's cell or dataset list names:
 * the library release the chart provider packs its catalogues with, built
 * for loading at run time. Freeboard draws with it instead of bundling the
 * library, so a drawing fix arrives with the chart provider.
 */
export interface S100RuntimeRef {
  api: number;
  version: string;
  /** The folder of runtime.json and the modules, relative to the list's URL. */
  url: string;
}

/** The runtime APIs (library major versions) this Freeboard draws with. */
export const SUPPORTED_RUNTIME_APIS: readonly number[] = [1];

/** The library modules the page draws with, loaded from one runtime. */
export interface S100Lib {
  /** The runtime's folder: workers load their modules from here. */
  base: string;
  /** The portrayal worker (the library's `worker` module). */
  workerUrl: string;
  /** The Lua engine's WebAssembly. */
  luaWasm: string;
  render: typeof import('@dirkwa/s-100/render');
  instructions: typeof import('@dirkwa/s-100/instructions');
  coverage: typeof import('@dirkwa/s-100/coverage');
  coverageFill: typeof import('@dirkwa/s-100/coverage-fill');
  xslt: typeof import('@dirkwa/s-100/xslt');
  portrayClient: typeof import('@dirkwa/s-100/portray-client');
}

/** Why an S-100 chart cannot be drawn with the runtime its provider names. */
export class S100RuntimeError extends Error {}

/**
 * A browser keeps a module import that failed failed until the page is
 * loaded again, so asking again later does not help.
 */
const LOAD_FAILED =
  "S-100 charts could not load the chart provider's library: reload the page.";

/**
 * The runtime's folder for a list at `listUrl`: only on the page's own
 * origin, since Freeboard runs its code and starts its workers, and only
 * of an API this Freeboard knows; `builtIn` where the list names none.
 */
export function runtimeBase(
  listUrl: string,
  runtime: S100RuntimeRef | undefined,
  origin: string,
  builtIn: string
): string {
  if (!runtime) {
    // A provider that names no runtime is drawn with Freeboard's own copy.
    return builtIn;
  }
  if (!SUPPORTED_RUNTIME_APIS.includes(runtime.api)) {
    throw new S100RuntimeError(
      runtime.api > Math.max(...SUPPORTED_RUNTIME_APIS)
        ? 'S-100 charts need a newer Freeboard: the chart provider draws them with a newer library.'
        : 'S-100 charts need a newer chart provider: update your chart provider plugin (such as signalk-charts-provider-simple).'
    );
  }
  const list = new URL(listUrl, origin);
  if (list.origin !== origin) {
    // Only this server's lists choose code to run: a list elsewhere could
    // name any path here.
    throw new S100RuntimeError(
      `S-100 charts from ${list.origin} refused: only this server's charts are drawn.`
    );
  }
  const base = new URL(runtime.url, list);
  if (base.origin !== origin) {
    throw new S100RuntimeError(
      `S-100 runtime refused: ${base.origin} is not this server.`
    );
  }
  return base.href;
}

const OPEN_LAYERS: OpenLayersParts = {
  Feature,
  Circle,
  LineString,
  MultiLineString,
  MultiPoint,
  Point,
  Polygon,
  fromLonLat,
  toLonLat,
  Fill,
  Icon,
  Stroke,
  Style,
  Text
};

/** The copy of the runtime Freeboard ships, from `angular.json`'s assets. */
const builtInRuntime = () =>
  new URL('assets/s100-runtime/', document.baseURI).href;

/** Loads a runtime module by its URL, out of the bundler's reach. */
const importUrl = (url: string): Promise<unknown> =>
  import(/* @vite-ignore */ url);

/**
 * Loads the S-100 runtime each chart's provider names, once per runtime, and
 * tells the user once why a chart is not drawn.
 */
@Injectable({ providedIn: 'root' })
export class S100RuntimeService {
  private app = inject(AppFacade);
  private libs = new Map<string, Promise<S100Lib>>();
  private told = new Set<string>();
  /** Replaced in tests, which cannot import a URL. */
  importModule: (url: string) => Promise<unknown> = importUrl;
  /** Replaced in tests. */
  loadTimeoutMs = RUNTIME_LOAD_TIMEOUT_MS;

  /**
   * The library to draw a chart with, from its list's `runtime`; `listUrl`
   * is where the list was read in the end, after any redirect.
   */
  async lib(
    listUrl: string,
    runtime: S100RuntimeRef | undefined
  ): Promise<S100Lib> {
    let base: string;
    try {
      base = runtimeBase(listUrl, runtime, location.origin, builtInRuntime());
    } catch (err: unknown) {
      this.tell(err);
      throw err;
    }
    let lib = this.libs.get(base);
    if (!lib) {
      let abandoned = false;
      lib = within(
        this.load(base, () => abandoned),
        this.loadTimeoutMs,
        () => {
          abandoned = true;
          return new S100RuntimeError(
            "S-100 charts: the chart provider's library did not answer."
          );
        }
      );
      this.libs.set(base, lib);
      lib.catch((err: unknown) => {
        this.libs.delete(base);
        this.tell(
          err instanceof S100RuntimeError
            ? err
            : new S100RuntimeError(LOAD_FAILED)
        );
      });
    }
    return lib;
  }

  /** Starts no further module once `abandoned()`: its result would be thrown away. */
  private async load(base: string, abandoned: () => boolean): Promise<S100Lib> {
    const res = await fetch(new URL('runtime.json', base)).catch(() => {
      throw new S100RuntimeError(
        "S-100 charts: the chart provider's library could not be reached."
      );
    });
    if (!res.ok) {
      throw new S100RuntimeError(
        `S-100 charts: the chart provider's library answered HTTP ${res.status}.`
      );
    }
    if (res.url && new URL(res.url).origin !== new URL(base).origin) {
      throw new S100RuntimeError(
        `S-100 runtime refused: it was sent on to ${new URL(res.url).origin}, not this server.`
      );
    }
    const manifest = (await res.json().catch(() => {
      throw new S100RuntimeError(
        "S-100 charts: the chart provider's library has an invalid runtime.json."
      );
    })) as RuntimeManifest;
    const luaWasm = new URL(manifest.luaWasm, base);
    if (luaWasm.origin !== new URL(base).origin) {
      throw new S100RuntimeError(
        `S-100 runtime refused: its Lua engine is on ${luaWasm.origin}, not this server.`
      );
    }
    const module = <T>(name: string): Promise<T> =>
      abandoned()
        ? Promise.reject(new S100RuntimeError('S-100 runtime load abandoned.'))
        : (this.importModule(new URL(`${name}.js`, base).href) as Promise<T>);
    const ol = await module<{
      useOpenLayers: (parts: OpenLayersParts) => void;
    }>('ol');
    if (abandoned()) {
      throw new S100RuntimeError('S-100 runtime load abandoned.');
    }
    ol.useOpenLayers(OPEN_LAYERS);
    const [render, instructions, coverage, coverageFill, xslt, portrayClient] =
      await Promise.all([
        module<S100Lib['render']>('render'),
        module<S100Lib['instructions']>('instructions'),
        module<S100Lib['coverage']>('coverage'),
        module<S100Lib['coverageFill']>('coverage-fill'),
        module<S100Lib['xslt']>('xslt'),
        module<S100Lib['portrayClient']>('portray-client')
      ]);
    return {
      base,
      workerUrl: new URL('worker.js', base).href,
      luaWasm: luaWasm.href,
      render,
      instructions,
      coverage,
      coverageFill,
      xslt,
      portrayClient
    };
  }

  private tell(err: unknown) {
    if (!(err instanceof S100RuntimeError) || this.told.has(err.message)) {
      return;
    }
    this.told.add(err.message);
    this.app.showMessage(err.message, false, 10000);
  }
}
