import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalogue, Stylist } from '@dirkwa/s-100/render';
import type { DrawItem } from '@dirkwa/s-100/instructions';
import type { WaterLevel } from '@dirkwa/s-100/s104';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorSource from 'ol/source/Vector';
import { MapComponent } from '../map.component';
import { ForecastService, type ForecastSeries } from './forecast.service';
import { testS100Lib } from './s100-lib.testing';
import type { S100Lib } from './s100-runtime.service';
import { FILE_READ_TIMEOUT_MS } from './deadline';
import { S101Service } from './s101.service';
import { DefaultOptions, S57Service, type Options } from './s57.service';
import { S104ChartLayerComponent } from './layer-s104-chart.component';
import type { ForecastCatalogue } from './layer-forecast-chart';
import { LIST_LOAD_TIMEOUT_MS } from './layer-forecast-chart';
import { adjustedDepths, WaterLevelService } from './water-level.service';

const NOON = '2025-11-17T12:00:00Z';
const ONE = '2025-11-17T13:00:00Z';

const series: ForecastSeries = {
  bounds: [0, 0, 0.01, 0],
  geometry: {
    kind: 'grid',
    origin: [0, 0],
    spacing: [0.01, 0.01],
    columns: 2,
    rows: 1
  },
  verticalDatum: 23,
  times: [NOON, ONE]
};

const level = (h: number): WaterLevel => ({
  height: Float32Array.from([h, h]),
  trend: new Uint8Array(2)
});

/** A read the test answers by hand. */
interface Pending {
  frame: number;
  resolve: (v: WaterLevel) => void;
  reject: (e: Error) => void;
}

/** The parts of the layer the handoff runs through. */
interface LayerInternals {
  chart: () => unknown;
  zIndex: () => number;
  catalogue?: unknown;
  instant: number;
  loaded: Map<string, unknown>;
  texts: WeakMap<WaterLevel, Map<number, DrawItem>>;
  showFrames(entry: unknown): void;
  placeNodes(entry: unknown, s: unknown, views: number[][]): void;
}

describe('S-104 water levels handed to S-102', () => {
  let reads: Pending[];
  let portrayed: string[];
  /** What the label rules draw for the first height of a portrayal, if anything. */
  let label: DrawItem | undefined;
  /** The next portrayal fails. */
  let failPortray: boolean;
  let waterLevels: WaterLevelService;
  let layer: LayerInternals;
  let entry: { handle: unknown; closed: boolean; series: unknown[] };

  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const shownTimes = () => [...waterLevels.list()].map((s) => s.time);
  const showAt = (iso: string) => {
    // What the chart's time control does: a new instant, then each series' frame.
    layer.instant = Date.parse(iso);
    layer.showFrames(entry);
  };

  beforeEach(() => {
    reads = [];
    portrayed = [];
    label = undefined;
    failPortray = false;
    TestBed.configureTestingModule({
      providers: [
        WaterLevelService,
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S57Service, useValue: { options: { ...DefaultOptions } } },
        { provide: SKStreamFacade, useValue: { selfNightMode: signal(false) } },
        {
          provide: AppFacade,
          useValue: {
            uiCtrl: signal({ forceNightMode: false }),
            uiConfig: signal({}),
            serverConfig: { unitPreferences: signal(undefined) },
            formatValueForDisplay: (v: number) => `${v}m`
          }
        },
        {
          provide: ForecastService,
          useValue: {
            read: (_handle: unknown, _series: number, frame: number) =>
              new Promise<WaterLevel>((resolve, reject) =>
                reads.push({ frame, resolve, reject })
              ),
            portray: (
              _runtime: string,
              _key: string,
              _rules: unknown,
              xml: string
            ) => {
              portrayed.push(xml);
              if (failPortray) {
                failPortray = false;
                return Promise.reject(new Error('portrayal failed'));
              }
              return Promise.resolve(new Map(label ? [['0', [label]]] : []));
            },
            close: () => undefined
          }
        }
      ]
    });
    waterLevels = TestBed.inject(WaterLevelService);
    layer = TestBed.runInInjectionContext(
      () => new S104ChartLayerComponent()
    ) as unknown as LayerInternals;
    // The inputs a template would bind; without a map the layer draws nothing itself.
    layer.chart = signal(['s104', { url: '' }, true]);
    layer.zIndex = signal(0);
    layer.catalogue = {
      key: 'catalogue',
      cat: { rules: {}, palettes: {} },
      lib: testS100Lib
    };
    entry = {
      handle: { worker: 1, dataset: 0 },
      closed: false,
      series: [
        {
          series,
          features: [],
          nodes: [0, 1],
          made: new Map(),
          drawn: [],
          frame: -1,
          wanted: -1
        }
      ]
    };
    layer.loaded.set('dataset', entry);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('applies a frame only to depths shown with its chart, even after moving panes', async () => {
    showAt(NOON);
    reads[0].resolve(level(2));
    await settle();
    const main = new Set(['left', 'shared']);
    const secondary = new Set(['right', 'shared', 's104']);
    const drawn = new Set([...main, ...secondary]);
    const height = (id: string) =>
      adjustedDepths(
        {
          bounds: [0, 0, 0.01, 0],
          origin: [0, 0],
          spacing: [0.01, 0.01],
          columns: 2,
          rows: 1,
          depth: Float32Array.of(1, 3),
          uncertainty: new Float32Array(2)
        },
        23,
        waterLevels.list(id)
      );
    let redraws = 0;
    const subscription = waterLevels.changed.subscribe(() => redraws++);
    waterLevels.setPlacement({ drawn, main, secondary });
    expect(height('shared')).toBeUndefined();
    expect(height('left')).toBeUndefined();
    expect(height('right')).toEqual(Float32Array.of(3, 5));
    waterLevels.setPlacement({
      drawn,
      main: new Set([...main, 's104']),
      secondary
    });
    expect(height('shared')).toEqual(Float32Array.of(3, 5));
    expect(redraws).toBe(2);
    subscription.unsubscribe();
  });

  it('keeps the noon water level until the 13:00 values are read', async () => {
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(shownTimes()).toEqual([NOON]);

    showAt(ONE);
    await settle();
    expect(reads[1].frame).toBe(1);
    expect(shownTimes()).toEqual([NOON]);

    reads[1].resolve(level(2));
    await settle();
    expect(shownTimes()).toEqual([ONE]);
    expect([...waterLevels.list()][0].height[0]).toBe(2);
  });

  it('runs the label rules once per height text', async () => {
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(portrayed.length).toBe(1);
    expect(portrayed[0].match(/<WaterLevel /g)?.length).toBe(1);

    showAt(ONE);
    reads[1].resolve(level(1));
    await settle();
    expect(portrayed.length).toBe(1);
  });

  it('gives every node of a height its label, and reuses it at the next time', async () => {
    label = { kind: 'text', text: '1m' } as unknown as DrawItem;
    showAt(NOON);
    const noon = level(1);
    reads[0].resolve(noon);
    await settle();
    expect(layer.texts.get(noon)?.get(0)).toBe(label);
    expect(layer.texts.get(noon)?.get(1)).toBe(label);

    showAt(ONE);
    const one = level(1);
    reads[1].resolve(one);
    await settle();
    expect(portrayed.length).toBe(1);
    expect(layer.texts.get(one)?.get(0)).toBe(label);
    expect(layer.texts.get(one)?.get(1)).toBe(label);
  });

  it('prepares the nodes again after their preparation failed', async () => {
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    const s = entry.series[0] as { nodes: number[]; values?: WaterLevel };
    s.nodes = [0];
    s.values = level(2);
    failPortray = true;
    const views = [[-0.01, -0.01, 0.02, 0.01]];
    layer.placeNodes(entry, s, views);
    await settle();
    expect(portrayed.length).toBe(2);

    layer.placeNodes(entry, s, views);
    await settle();
    expect(portrayed.length).toBe(3);

    layer.placeNodes(entry, s, views);
    await settle();
    expect(portrayed.length).toBe(3);
  });

  it('runs the label rules again with another runtime', async () => {
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(portrayed.length).toBe(1);

    layer.catalogue = {
      key: 'catalogue',
      cat: { rules: {}, palettes: {} },
      lib: { ...testS100Lib, base: 'http://localhost/s100-runtime/other/' }
    };
    showAt(ONE);
    reads[1].resolve(level(1));
    await settle();
    expect(portrayed.length).toBe(2);
  });

  it('closes the datasets opened with the runtime a refreshed list replaces', async () => {
    const internals = layer as unknown as {
      listUrl: string;
      generation: number;
      s101: unknown;
      runtime: unknown;
      start(generation: number): Promise<void>;
    };
    const other = {
      ...testS100Lib,
      base: 'http://localhost/s100-runtime/other/'
    };
    internals.listUrl = 'http://localhost/datasets';
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    internals.runtime = { lib: () => Promise.resolve(other) };
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            catalogue: 'catalogue',
            datasets: [{ name: 'dataset' }]
          })
        )
      );
    try {
      await internals.start(internals.generation);
    } finally {
      globalThis.fetch = fetched;
    }
    expect(entry.closed).toBe(true);
    expect(layer.loaded.size).toBe(0);
    expect((layer.catalogue as ForecastCatalogue).lib).toBe(other);
  });

  it('closes a withdrawn dataset even when the list cannot be drawn with', async () => {
    const internals = layer as unknown as {
      listUrl: string;
      listVersion: string;
      generation: number;
      datasets: { name: string }[];
      s101: unknown;
      runtime: unknown;
      start(generation: number): Promise<void>;
    };
    internals.listUrl = 'http://localhost/datasets';
    internals.listVersion = 'v1';
    internals.datasets = [{ name: 'dataset' }];
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    internals.runtime = {
      lib: () => Promise.reject(new Error('runtime unavailable'))
    };
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ catalogue: 'catalogue', datasets: [] }))
      );
    try {
      await expect(internals.start(internals.generation)).rejects.toThrow(
        'runtime unavailable'
      );
    } finally {
      globalThis.fetch = fetched;
    }
    expect(entry.closed).toBe(true);
    expect(layer.loaded.size).toBe(0);
    expect(internals.listVersion).toBe('');
  });

  it('starts the list again after the runtime could not be loaded', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      s101: unknown;
      runtime: { lib: () => Promise<S100Lib> };
      load(chart: unknown): void;
    };
    const other = {
      ...testS100Lib,
      base: 'http://localhost/s100-runtime/other/'
    };
    const lib = vi
      .fn()
      .mockRejectedValueOnce(new Error('runtime unavailable'))
      .mockResolvedValueOnce(other);
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    internals.runtime = { lib };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ catalogue: 'catalogue', datasets: [] }))
      );
    try {
      internals.load(['water-levels', { url: 'http://localhost/datasets' }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(lib).toHaveBeenCalledTimes(1);
      expect((layer.catalogue as ForecastCatalogue).lib).not.toBe(other);

      await vi.advanceTimersByTimeAsync(30_000);
      expect(lib).toHaveBeenCalledTimes(2);
      expect((layer.catalogue as ForecastCatalogue).lib).toBe(other);
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('closes a withdrawn dataset when the list names no catalogue', async () => {
    const internals = layer as unknown as {
      listUrl: string;
      listVersion: string;
      generation: number;
      datasets: { name: string }[];
      start(generation: number): Promise<void>;
    };
    internals.listUrl = 'http://localhost/datasets';
    internals.listVersion = 'v1';
    internals.datasets = [{ name: 'dataset' }];
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(new Response(JSON.stringify({ datasets: [] })));
    try {
      await expect(internals.start(internals.generation)).rejects.toThrow(
        'names no portrayal catalogue'
      );
    } finally {
      globalThis.fetch = fetched;
    }
    expect(entry.closed).toBe(true);
    expect(internals.listVersion).toBe('');
  });

  it.each([
    ['the runtime never loads', 'runtime'],
    ['its preparation never ends', 'prepare']
  ])('closes a withdrawn dataset when %s', async (_, stalls) => {
    const internals = layer as unknown as {
      listUrl: string;
      listVersion: string;
      generation: number;
      datasets: { name: string }[];
      s101: unknown;
      runtime: unknown;
      prepare: unknown;
      start(generation: number): Promise<void>;
    };
    internals.listUrl = 'http://localhost/datasets';
    internals.listVersion = 'v1';
    internals.datasets = [{ name: 'dataset' }];
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    const never = () => new Promise(() => undefined);
    internals.runtime = {
      lib: stalls === 'runtime' ? never : () => Promise.resolve(testS100Lib)
    };
    if (stalls === 'prepare') {
      internals.prepare = never;
    }
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(shownTimes()).toEqual([NOON]);
    const drawn = new Feature(new Point([0, 0]));
    const source = (layer as unknown as { source: VectorSource<Feature> })
      .source;
    const shown = entry.series[0] as { features: Feature[]; drawn: Feature[] };
    shown.features = [drawn];
    shown.drawn = [drawn];
    source.addFeature(drawn);
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ catalogue: 'catalogue', datasets: [] }))
      );
    vi.useFakeTimers();
    try {
      const started = internals.start(internals.generation);
      const failed = expect(started).rejects.toThrow('no answer');
      await vi.advanceTimersByTimeAsync(LIST_LOAD_TIMEOUT_MS);
      await failed;
    } finally {
      vi.useRealTimers();
      globalThis.fetch = fetched;
    }
    expect(entry.closed).toBe(true);
    expect(layer.loaded.size).toBe(0);
    expect(internals.listVersion).toBe('');
    expect(source.getFeatures()).not.toContain(drawn);
    expect([...waterLevels.list()]).toEqual([]);
  });

  it('gives a dataset fetched before a runtime switch to no reader', async () => {
    const internals = layer as unknown as {
      forecasts: { open?: (...args: unknown[]) => unknown };
      openDataset(dataset: { name: string; file: string }): Promise<void>;
      closeAll(): void;
    };
    const opened: unknown[] = [];
    internals.forecasts.open = (...args: unknown[]) => {
      opened.push(args);
      return Promise.reject(new Error('not expected'));
    };
    let answer: (r: Response) => void = () => undefined;
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      new Promise<Response>((resolve) => (answer = resolve));
    try {
      const opening = internals.openDataset({
        name: 'other',
        file: 'http://localhost/other.h5'
      });
      // A refreshed list named another runtime while the file was on its way.
      internals.closeAll();
      answer(new Response(new Uint8Array(4)));
      await opening;
    } finally {
      globalThis.fetch = fetched;
      delete internals.forecasts.open;
    }
    expect(opened).toEqual([]);
  });

  /** The layer's list refresh, with a list naming `dataset` and its file. */
  const refreshInternals = () =>
    layer as unknown as {
      forecasts: { open?: (...args: unknown[]) => unknown };
      listUrl: string;
      listVersion: string;
      openedVersion?: string;
      generation: number;
      datasets: unknown[];
      s101: unknown;
      runtime: unknown;
      paneExtents(): number[][];
      start(generation: number): Promise<void>;
    };
  const serveList = () => {
    const fetched = globalThis.fetch;
    globalThis.fetch = (url: RequestInfo | URL) =>
      Promise.resolve(
        String(url).endsWith('/datasets')
          ? new Response(
              JSON.stringify({
                catalogue: 'catalogue',
                datasets: [
                  {
                    name: 'dataset',
                    file: 'dataset.h5',
                    bounds: [0, 0, 1, 1]
                  }
                ]
              })
            )
          : new Response(new Uint8Array(4))
      );
    return () => (globalThis.fetch = fetched);
  };

  it('opens the datasets again when the provider wrote them again under the same names', async () => {
    const internals = refreshInternals();
    internals.listUrl = 'http://localhost/datasets';
    internals.openedVersion = 'v1';
    internals.listVersion = 'v2';
    internals.paneExtents = () => [[-180, -90, 180, 90]];
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    internals.runtime = { lib: () => Promise.resolve(testS100Lib) };
    const open = vi.fn().mockResolvedValue({ handle: 'new', series: [] });
    internals.forecasts.open = open;
    const restore = serveList();
    try {
      await internals.start(internals.generation);
      await settle();
    } finally {
      restore();
      delete internals.forecasts.open;
    }
    expect(entry.closed).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(layer.loaded.get('dataset')).toMatchObject({ handle: 'new' });
    expect(internals.openedVersion).toBe('v2');
  });

  it('withdraws a water level a list of a new version names again when its runtime fails', async () => {
    const internals = refreshInternals();
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(shownTimes()).toEqual([NOON]);

    internals.datasets = [
      { name: 'dataset', file: 'dataset.h5', bounds: [0, 0, 1, 1] }
    ];
    internals.listUrl = 'http://localhost/datasets';
    internals.openedVersion = 'v1';
    internals.listVersion = 'v2';
    internals.s101 = {
      catalogue: () => Promise.resolve({ rules: {}, palettes: {} })
    };
    internals.runtime = {
      lib: () => Promise.reject(new Error('runtime unavailable'))
    };
    const restore = serveList();
    try {
      await expect(internals.start(internals.generation)).rejects.toThrow(
        'runtime unavailable'
      );
    } finally {
      restore();
    }
    expect(entry.closed).toBe(true);
    expect(layer.loaded.size).toBe(0);
    expect(internals.datasets).toEqual([]);
    expect([...waterLevels.list()]).toEqual([]);
  });

  it('keeps backing off a dataset that fails while another opens', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      forecasts: { open?: (...args: unknown[]) => unknown };
      listUrl: string;
      datasets: { name: string; file: string; bounds: number[] }[];
      paneExtents(): number[][];
      update(): void;
    };
    const opens: string[] = [];
    internals.forecasts.open = (...args: unknown[]) => {
      const bytes = args[2] as Uint8Array;
      const name = bytes[0] === 1 ? 'bad' : 'good';
      opens.push(name);
      return name === 'bad'
        ? Promise.reject(new Error('unreadable'))
        : Promise.resolve({ handle: name, series: [] });
    };
    internals.listUrl = 'http://localhost/datasets';
    internals.datasets = ['bad', 'good'].map((name) => ({
      name,
      file: `${name}.h5`,
      bounds: [0, 0, 1, 1]
    }));
    internals.paneExtents = () => [[-180, -90, 180, 90]];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = (url: RequestInfo | URL) =>
      Promise.resolve(
        new Response(Uint8Array.of(String(url).endsWith('bad.h5') ? 1 : 0))
      );
    const bad = () => opens.filter((n) => n === 'bad').length;
    try {
      internals.update();
      await vi.advanceTimersByTimeAsync(0);
      expect(bad()).toBe(1);
      expect(layer.loaded.has('good')).toBe(true);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(bad()).toBe(2);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(bad()).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(bad()).toBe(3);
    } finally {
      globalThis.fetch = fetched;
      delete internals.forecasts.open;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('waits the shortest time again once the failing dataset is withdrawn', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      forecasts: { open?: (...args: unknown[]) => unknown };
      listUrl: string;
      datasets: { name: string; file: string; bounds: number[] }[];
      paneExtents(): number[][];
      update(): void;
      closeUnlisted(): void;
    };
    let fails = 0;
    internals.forecasts.open = () => {
      fails++;
      return Promise.reject(new Error('unreadable'));
    };
    internals.listUrl = 'http://localhost/datasets';
    const dataset = (name: string) => ({
      name,
      file: `${name}.h5`,
      bounds: [0, 0, 1, 1]
    });
    internals.datasets = [dataset('old')];
    internals.paneExtents = () => [[-180, -90, 180, 90]];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () => Promise.resolve(new Response(Uint8Array.of(0)));
    try {
      internals.update();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fails).toBe(2);
      // The list drops it while its next retry is a minute away.
      internals.datasets = [dataset('new')];
      internals.closeUnlisted();
      internals.update();
      await vi.advanceTimersByTimeAsync(0);
      expect(fails).toBe(3);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fails).toBe(4);
    } finally {
      globalThis.fetch = fetched;
      delete internals.forecasts.open;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('withdraws the water level when a refreshed list never arrives', async () => {
    const internals = refreshInternals();
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();
    expect(shownTimes()).toEqual([NOON]);

    vi.useFakeTimers();
    internals.listUrl = 'http://localhost/datasets';
    internals.openedVersion = 'v1';
    internals.listVersion = 'v2';
    const fetched = globalThis.fetch;
    globalThis.fetch = () => new Promise<Response>(() => undefined);
    try {
      const started = internals.start(internals.generation);
      const failed = expect(started).rejects.toThrow('no answer');
      await vi.advanceTimersByTimeAsync(30_000);
      await failed;
    } finally {
      globalThis.fetch = fetched;
      vi.useRealTimers();
    }
    expect(entry.closed).toBe(true);
    expect([...waterLevels.list()]).toEqual([]);
    expect(internals.listVersion).toBe('');
  });

  it.each(['answer', 'body'])(
    'gives up on a dataset download whose %s never arrives, and opens it again',
    async (hangs) => {
      vi.useFakeTimers();
      const internals = layer as unknown as {
        forecasts: { open?: (...args: unknown[]) => unknown };
        listUrl: string;
        datasets: { name: string; file: string; bounds: number[] }[];
        paneExtents(): number[][];
        update(): void;
      };
      const open = vi.fn().mockResolvedValue({ handle: 'new', series: [] });
      internals.forecasts.open = open;
      internals.listUrl = 'http://localhost/datasets';
      internals.datasets = [
        { name: 'slow', file: 'slow.h5', bounds: [0, 0, 1, 1] }
      ];
      internals.paneExtents = () => [[-180, -90, 180, 90]];
      const aborted: boolean[] = [];
      let hang = true;
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      const fetched = globalThis.fetch;
      globalThis.fetch = (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!hang) {
          return Promise.resolve(new Response(new Uint8Array(4)));
        }
        init?.signal?.addEventListener('abort', () => aborted.push(true));
        return hangs === 'answer'
          ? new Promise<Response>(() => undefined)
          : Promise.resolve({
              ok: true,
              status: 200,
              arrayBuffer: () => new Promise<ArrayBuffer>(() => undefined)
            } as Response);
      };
      try {
        internals.update();
        await vi.advanceTimersByTimeAsync(FILE_READ_TIMEOUT_MS);
        expect(aborted).toEqual([true]);
        expect(layer.loaded.has('slow')).toBe(false);

        hang = false;
        await vi.advanceTimersByTimeAsync(30_000);
        expect(open).toHaveBeenCalledTimes(1);
        expect(layer.loaded.has('slow')).toBe(true);
      } finally {
        globalThis.fetch = fetched;
        delete internals.forecasts.open;
        warn.mockRestore();
        vi.useRealTimers();
      }
    }
  );

  it('opens datasets that failed together again after 30 s', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      forecasts: { open?: (...args: unknown[]) => unknown };
      listUrl: string;
      datasets: { name: string; file: string; bounds: number[] }[];
      paneExtents(): number[][];
      update(): void;
    };
    const names = ['a', 'b', 'c', 'd'];
    let failing = true;
    const open = vi.fn(() =>
      failing
        ? Promise.reject(new Error('reader unavailable'))
        : Promise.resolve({ handle: 'new', series: [] })
    );
    internals.forecasts.open = open;
    internals.listUrl = 'http://localhost/datasets';
    internals.datasets = names.map((name) => ({
      name,
      file: `${name}.h5`,
      bounds: [0, 0, 1, 1]
    }));
    internals.paneExtents = () => [[-180, -90, 180, 90]];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () => Promise.resolve(new Response(new Uint8Array(4)));
    try {
      internals.update();
      await vi.advanceTimersByTimeAsync(0);
      expect(open).toHaveBeenCalledTimes(4);
      expect(names.some((n) => layer.loaded.has(n))).toBe(false);

      failing = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(open).toHaveBeenCalledTimes(8);
      expect(names.every((n) => layer.loaded.has(n))).toBe(true);
    } finally {
      globalThis.fetch = fetched;
      delete internals.forecasts.open;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('keeps the noon water level when the 13:00 read fails', async () => {
    showAt(NOON);
    reads[0].resolve(level(1));
    await settle();

    showAt(ONE);
    reads[1].reject(new Error('read failed'));
    await settle();
    expect(shownTimes()).toEqual([NOON]);
    expect([...waterLevels.list()][0].height[0]).toBe(1);
  });
});

/** The parts of the layer the palette runs through. */
interface PaletteInternals {
  chart: () => unknown;
  zIndex: () => number;
  source: { getRevision(): number };
  stylist(catalogue: ForecastCatalogue): Stylist;
}

describe('S-104 palette', () => {
  const catalogue = {
    key: 'catalogue',
    cat: {
      palettes: {
        Day: { CHBLK: '#000000' },
        Dusk: { CHBLK: '#111111' },
        Night: { CHBLK: '#222222' }
      }
    } as unknown as Catalogue,
    lib: testS100Lib
  };
  let night: ReturnType<typeof signal<boolean>>;
  let s57: { options: Options };
  let layer: PaletteInternals;

  const black = () => layer.stylist(catalogue).color('CHBLK');

  beforeEach(() => {
    night = signal(false);
    s57 = { options: { ...DefaultOptions } };
    TestBed.configureTestingModule({
      providers: [
        WaterLevelService,
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S57Service, useValue: s57 },
        { provide: SKStreamFacade, useValue: { selfNightMode: night } },
        {
          provide: AppFacade,
          useValue: {
            uiCtrl: signal({ forceNightMode: false }),
            uiConfig: signal({}),
            serverConfig: { unitPreferences: signal(undefined) },
            formatValueForDisplay: (v: number) => `${v}m`
          }
        },
        { provide: ForecastService, useValue: {} }
      ]
    });
    layer = TestBed.runInInjectionContext(
      () => new S104ChartLayerComponent()
    ) as unknown as PaletteInternals;
    layer.chart = signal(['s104', { url: '' }, true]);
    layer.zIndex = signal(0);
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('draws in the S-101 palette: Day, and Dusk once night mode is on', () => {
    expect(black()).toBe('#000000');
    const revision = layer.source.getRevision();
    night.set(true);
    TestBed.tick();
    expect(layer.source.getRevision()).toBeGreaterThan(revision);
    expect(black()).toBe('#111111');
  });

  it('keeps the palette chosen in S-101 Colors when night mode changes', () => {
    s57.options = { ...s57.options, s101Palette: 'Night' };
    expect(black()).toBe('#222222');
    night.set(true);
    TestBed.tick();
    expect(black()).toBe('#222222');
  });
});
