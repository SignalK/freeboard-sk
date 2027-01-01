import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Style } from 'ol/style';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { S102Grid } from '@dirkwa/s-100/s102';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import { MapComponent } from '../map.component';
import { S101Service } from './s101.service';
import { S102Service } from './s102.service';
import { DefaultOptions, S57Service, type Options } from './s57.service';
import { S102ChartLayerComponent } from './layer-s102-chart.component';
import { coverageImage } from '@dirkwa/s-100/coverage-fill';
import { depthContour, gridExtent } from '@dirkwa/s-100/depth';
import { drawGrids, type SurfaceStyle } from './s102-drawing';
import { WaterLevelService } from './water-level.service';
import { testS100Lib } from './s100-lib.testing';
import type { S100Lib } from './s100-runtime.service';

interface Entry {
  name: string;
  requests: number;
  placed: number;
  drawing: boolean;
  handle: unknown;
  drawings: unknown[];
  grids: unknown[];
  verticalDatum: number;
  images: unknown[];
  contour: unknown[];
  drawn: string;
  shown: boolean;
  hiddenOrder: number;
  maximumDisplayScale: number;
}

/** The parts of the layer the palette runs through. */
interface LayerInternals {
  chart: () => unknown;
  zIndex: () => number;
  catalogue?: { url: string; cat: Catalogue; lib: S100Lib };
  lookups?: { key: string; lookups: unknown[] };
  loaded: Map<string, Entry>;
  contourStyle?: Style;
  contourSource: { getFeatures(): unknown[] };
  draw(entry: Entry): void;
  show(entry: Entry, shown: boolean): void;
  createLayers(map: unknown, chart: unknown): void;
  dropHiddenDatasets(): void;
}

const catalogue = {
  context: [],
  palettes: {
    Day: { DEPSC: '#000000' },
    Dusk: { DEPSC: '#111111' },
    Night: { DEPSC: '#222222' }
  }
} as unknown as Catalogue;

describe('S-102 chart palette', () => {
  let night: ReturnType<typeof signal<boolean>>;
  let s57: { options: Options; refresh: Subject<void> };
  let layer: LayerInternals;
  let entry: Entry;
  // What the worker holds for the dataset, which it draws.
  let grids: S102Grid[] = [];
  const drawn = (style: SurfaceStyle) =>
    drawGrids(
      { coverageImage, depthContour, gridExtent },
      grids,
      12,
      style
    ).map((d) => ({
      url: 'data:,',
      extent: d.extent,
      contour: d.contour
    }));
  let worker: {
    draw: (
      lib: S100Lib,
      handle: unknown,
      style: SurfaceStyle
    ) => Promise<unknown>;
    drop: () => void;
    forget: () => void;
    holds: () => boolean;
  };
  // The worker draws apart from the page: its drawing lands a task later.
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const grid: S102Grid = {
    bounds: [0, 0, 0.01, 0.01],
    origin: [0, 0],
    spacing: [0.01, 0.01],
    columns: 2,
    rows: 2,
    depth: Float32Array.of(1, 3, 1, 3),
    uncertainty: new Float32Array(0)
  };

  const contourColor = () => layer.contourStyle?.getStroke()?.getColor();
  const changeSettings = (options: Partial<Options>) => {
    s57.options = { ...s57.options, ...options };
    layer.draw(entry);
  };

  beforeEach(() => {
    night = signal(false);
    s57 = { options: { ...DefaultOptions }, refresh: new Subject<void>() };
    grids = [];
    worker = {
      draw: (_lib, _handle, style) => Promise.resolve(drawn(style)),
      drop: () => undefined,
      forget: () => undefined,
      holds: () => true
    };
    TestBed.configureTestingModule({
      providers: [
        WaterLevelService,
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S102Service, useValue: worker },
        { provide: S57Service, useValue: s57 },
        {
          provide: AppFacade,
          useValue: { uiCtrl: signal({ forceNightMode: false }) }
        },
        { provide: SKStreamFacade, useValue: { selfNightMode: night } }
      ]
    });
    layer = TestBed.runInInjectionContext(
      () => new S102ChartLayerComponent()
    ) as unknown as LayerInternals;
    layer.chart = signal(['quebec-s102', {}]);
    layer.zIndex = signal(0);
    layer.catalogue = { url: 'catalogue', cat: catalogue, lib: testS100Lib };
    // The depth shades for the default settings, as the catalogue's rules gave them.
    layer.lookups = { key: '[]', lookups: [] };
    entry = {
      name: 'quebec',
      handle: { worker: 1, id: 1 },
      drawings: [],
      grids: [],
      verticalDatum: 12,
      images: [],
      contour: [],
      drawn: '',
      requests: 0,
      placed: 0,
      drawing: false,
      shown: true,
      hiddenOrder: 0,
      maximumDisplayScale: 4000
    };
    layer.loaded.set('quebec', entry);
    layer.draw(entry);
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('starts the list again after the runtime could not be loaded, with the URL it was read from', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      runtime: { lib: (url: string, runtime: unknown) => Promise<S100Lib> };
      s101: { catalogue: (url: string) => Promise<Catalogue> };
      catalogue?: unknown;
      load(chart: unknown): void;
    };
    const lib = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(testS100Lib);
    internals.runtime = { lib };
    internals.s101 = { catalogue: () => Promise.resolve(catalogue) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () => {
      const res = new Response(
        JSON.stringify({ catalogue: 'catalogue', datasets: [] })
      );
      Object.defineProperty(res, 'url', {
        value: 'http://localhost/moved/list'
      });
      return Promise.resolve(res);
    };
    try {
      internals.catalogue = undefined;
      internals.load(['quebec-s102', { url: 'http://localhost/list' }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(lib).toHaveBeenCalledTimes(1);
      expect(lib).toHaveBeenCalledWith(
        'http://localhost/moved/list',
        undefined
      );
      expect(internals.catalogue).toBeUndefined();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(lib).toHaveBeenCalledTimes(2);
      expect(internals.catalogue).toBeDefined();
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('reads with a new list while a read of the old one still waits', async () => {
    const internals = layer as unknown as {
      listUrl: string;
      wanted: Set<string>;
      loaded: Map<string, { handle: unknown }>;
      loadDataset(dataset: { name: string; file: string }): Promise<void>;
      restart(map: unknown, chart: unknown): void;
    };
    let finishOld: (read: unknown) => void = () => undefined;
    const read = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOld = resolve;
        })
      )
      .mockResolvedValueOnce({ handle: 'new', grids: [], verticalDatum: 12 });
    const drop = vi.fn();
    Object.assign(worker, { read, drop });
    const fetched = globalThis.fetch;
    globalThis.fetch = (url: RequestInfo | URL) =>
      String(url).endsWith('/list')
        ? new Promise<Response>(() => undefined)
        : Promise.resolve(new Response(new ArrayBuffer(1)));
    try {
      internals.listUrl = 'http://localhost/old/list';
      internals.wanted = new Set(['old']);
      const old = internals.loadDataset({ name: 'old', file: 'old.h5' });
      await settled();
      expect(read).toHaveBeenCalledTimes(1);

      internals.restart({ render: () => undefined }, [
        'quebec-s102',
        { url: 'http://localhost/new/list' }
      ]);
      layer.catalogue = { url: 'catalogue', cat: catalogue, lib: testS100Lib };
      layer.lookups = { key: '[]', lookups: [] };
      internals.wanted = new Set(['new']);
      await internals.loadDataset({ name: 'new', file: 'new.h5' });
      expect(read).toHaveBeenCalledTimes(2);

      finishOld({ handle: 'old', grids: [], verticalDatum: 12 });
      await old;
      expect(drop).toHaveBeenCalledWith('old');
      expect(internals.loaded.get('new')?.handle).toBe('new');
      expect(internals.loaded.has('old')).toBe(false);
    } finally {
      globalThis.fetch = fetched;
    }
  });

  it('keeps the charted contour when only one of two panes shows high water', async () => {
    const levels = TestBed.inject(WaterLevelService);
    const depth = 'quebec-s102';
    const both = new Set([depth, 'level']);
    const alone = new Set([depth]);
    const position = async (
      main: Set<string>,
      secondary: Set<string> | null
    ) => {
      levels.setPlacement({ drawn: both, main, secondary });
      layer.draw(entry);
      await settled();
    };
    grids = [grid];
    entry.grids = [grid];
    entry.drawn = '';
    await position(alone, both);
    const tide = {
      chartId: 'level',
      bounds: [0, 0, 0.01, 0.01] as [number, number, number, number],
      geometry: {
        kind: 'grid' as const,
        origin: [0, 0] as [number, number],
        spacing: [0.01, 0.01] as [number, number],
        columns: 2,
        rows: 2
      },
      verticalDatum: 12,
      time: '2026-01-01T12:00:00Z',
      height: new Float32Array(4).fill(2)
    };
    levels.set({}, tide);
    changeSettings({ safetyDepth: 2, waterLevelAdjustment: true });
    await settled();
    expect(entry.contour).toHaveLength(1);
    await position(both, both);
    expect(entry.contour).toHaveLength(0);
    await position(both, alone);
    expect(entry.contour).toHaveLength(1);
    await position(both, null);
    expect(entry.contour).toHaveLength(0);
  });

  it('hides a surface and its contour, and shows them again as drawn', async () => {
    grids = [grid];
    entry.grids = [grid];
    changeSettings({ safetyDepth: 2 });
    await settled();
    const [image] = entry.images as { getVisible(): boolean }[];
    const contour = [...entry.contour];
    expect(contour).toHaveLength(1);
    expect(layer.contourSource.getFeatures()).toEqual(contour);
    layer.show(entry, false);
    expect(image.getVisible()).toBe(false);
    expect(layer.contourSource.getFeatures()).toHaveLength(0);
    layer.show(entry, true);
    expect(entry.images[0]).toBe(image);
    expect(image.getVisible()).toBe(true);
    expect(layer.contourSource.getFeatures()).toEqual(contour);
  });

  it('draws only the latest of the drawings asked for while one is drawn', async () => {
    grids = [grid];
    entry.grids = [grid];
    const asked: number[] = [];
    const answers: (() => void)[] = [];
    worker.draw = (_lib, _handle, style) => {
      asked.push(style.safetyDepth);
      return new Promise((resolve) =>
        answers.push(() => resolve(drawn(style)))
      );
    };
    changeSettings({ safetyDepth: 5 });
    changeSettings({ safetyDepth: 4 });
    changeSettings({ safetyDepth: 2 });
    // The worker draws 5; 4 and then 2 wait, 2 replacing 4.
    expect(asked).toEqual([5]);
    answers[0]();
    await settled();
    // The drawing for 5 is on the map until the one for 2 comes.
    expect(entry.images).toHaveLength(1);
    expect(entry.contour).toHaveLength(0);
    expect(asked).toEqual([5, 2]);
    answers[1]();
    await settled();
    // Depths 1 and 3 cross 2 but not 5.
    expect(entry.contour).toHaveLength(1);
    expect(entry.images).toHaveLength(1);
  });

  it('draws a surface again for each new water level that reaches it', async () => {
    const levels = TestBed.inject(WaterLevelService);
    grids = [grid];
    entry.grids = [grid];
    const series = {};
    const tide = (height: number, time: string) => ({
      chartId: 'level',
      bounds: [0, 0, 0.01, 0.01] as [number, number, number, number],
      geometry: {
        kind: 'grid' as const,
        origin: [0, 0] as [number, number],
        spacing: [0.01, 0.01] as [number, number],
        columns: 2,
        rows: 2
      },
      verticalDatum: 12,
      time,
      height: new Float32Array(4).fill(height)
    });
    changeSettings({ safetyDepth: 2, waterLevelAdjustment: true });
    await settled();
    expect(entry.contour).toHaveLength(1);
    // High water: 3 m and 5 m, nothing shallower than 2 m.
    levels.set(series, tide(2, '2026-01-01T12:00:00Z'));
    layer.draw(entry);
    await settled();
    expect(entry.contour).toHaveLength(0);
    // Half a metre below the datum: 0.5 m and 2.5 m, 2 m crossed again.
    levels.set(series, tide(-0.5, '2026-01-01T18:00:00Z'));
    layer.draw(entry);
    await settled();
    expect(entry.contour).toHaveLength(1);
  });

  it('draws a shown surface again on the next update after a drawing failed', async () => {
    const internals = layer as unknown as {
      datasets: unknown[];
      paneViews: () => unknown[];
      update: () => void;
    };
    internals.datasets = [
      { name: 'quebec', bounds: [0, 0, 0.01, 0.01], file: 'quebec.h5' }
    ];
    internals.paneViews = () => [{ extent: [-1, -1, 1, 1], scale: 10000 }];
    grids = [grid];
    entry.grids = [grid];
    worker.draw = () => Promise.reject(new Error('out of memory'));
    changeSettings({ safetyDepth: 2 });
    await settled();
    expect(entry.contour).toHaveLength(0);
    worker.draw = (_lib, _handle, style) => Promise.resolve(drawn(style));
    // What a move of the map does.
    internals.update();
    await settled();
    expect(entry.contour).toHaveLength(1);
  });

  it('draws the depths again when the water level changes', async () => {
    const levels = TestBed.inject(WaterLevelService);
    const map = { addLayer: () => undefined, on: () => ({}) };
    layer.createLayers(map, ['quebec-s102', {}]);
    grids = [grid];
    entry.grids = [grid];
    changeSettings({ safetyDepth: 2, waterLevelAdjustment: true });
    await settled();
    expect(entry.contour).toHaveLength(1);
    const series = {};
    const tide = (height: number, time: string) => ({
      chartId: 'level',
      bounds: [0, 0, 0.01, 0.01] as [number, number, number, number],
      geometry: {
        kind: 'grid' as const,
        origin: [0, 0] as [number, number],
        spacing: [0.01, 0.01] as [number, number],
        columns: 2,
        rows: 2
      },
      verticalDatum: 12,
      time,
      height: new Float32Array(4).fill(height)
    });
    levels.set(series, tide(2, '2026-01-01T12:00:00Z'));
    await settled();
    expect(entry.contour).toHaveLength(0);
    levels.set(series, tide(-0.5, '2026-01-01T18:00:00Z'));
    await settled();
    expect(entry.contour).toHaveLength(1);
  });

  it('takes depths at a withdrawn water level off the map at once, and drops one being drawn', async () => {
    const levels = TestBed.inject(WaterLevelService);
    const map = { addLayer: () => undefined, on: () => ({}) };
    layer.createLayers(map, ['quebec-s102', {}]);
    grids = [grid];
    entry.grids = [grid];
    changeSettings({ safetyDepth: 2, waterLevelAdjustment: true });
    await settled();
    const series = {};
    const tide = (height: number, time: string) => ({
      chartId: 'level',
      bounds: [0, 0, 0.01, 0.01] as [number, number, number, number],
      geometry: {
        kind: 'grid' as const,
        origin: [0, 0] as [number, number],
        spacing: [0.01, 0.01] as [number, number],
        columns: 2,
        rows: 2
      },
      verticalDatum: 12,
      time,
      height: new Float32Array(4).fill(height)
    });
    levels.set(series, tide(2, '2026-01-01T12:00:00Z'));
    await settled();
    expect(entry.images).toHaveLength(1);
    expect(entry.contour).toHaveLength(0);
    const answers: (() => void)[] = [];
    worker.draw = (_lib, _handle, style) =>
      new Promise((resolve) => answers.push(() => resolve(drawn(style))));
    // Drawn at the next level while the forecast is withdrawn.
    levels.set(series, tide(2.5, '2026-01-01T13:00:00Z'));
    levels.set(series, undefined);
    expect(entry.images).toHaveLength(0);
    expect(layer.contourSource.getFeatures()).toHaveLength(0);
    answers[0]();
    await settled();
    expect(entry.images).toHaveLength(0);
    // The charted depths, 1 m and 3 m, cross 2 m.
    answers[1]();
    await settled();
    expect(entry.images).toHaveLength(1);
    expect(entry.contour).toHaveLength(1);
  });

  it('asks for depth shades whose rules failed again on a still map', async () => {
    vi.useFakeTimers();
    const lookups = vi
      .fn()
      .mockRejectedValueOnce(new Error('no answer in 30 s'))
      .mockResolvedValue([]);
    (worker as unknown as { lookups: typeof lookups }).lookups = lookups;
    layer.lookups = undefined;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      layer.draw(entry);
      await vi.advanceTimersByTimeAsync(0);
      expect(lookups).toHaveBeenCalledTimes(1);
      expect(layer.lookups).toBeUndefined();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(lookups).toHaveBeenCalledTimes(2);
      expect(layer.lookups).toBeDefined();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('lets go of every dataset a failed worker kept, to read them again', async () => {
    worker.holds = () => false;
    worker.draw = () =>
      Promise.reject(new Error('S-102 dataset lost with its worker'));
    layer.loaded.set('other', {
      ...entry,
      name: 'other',
      images: [],
      drawings: [],
      contour: []
    });
    changeSettings({ safetyDepth: 2 });
    await settled();
    expect([...layer.loaded.keys()]).toEqual([]);
  });

  it('reads a lost dataset again at once, and after a minute when lost again before it drew', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance']
    });
    try {
      const reads: string[] = [];
      const internals = layer as unknown as {
        datasets: unknown[];
        paneViews: () => unknown[];
        loadDataset: (d: { name: string }) => Promise<void>;
        rereadLost: (worker: number) => void;
      };
      internals.datasets = [
        { name: 'quebec', bounds: [0, 0, 0.01, 0.01], file: 'quebec.h5' }
      ];
      internals.paneViews = () => [{ extent: [-1, -1, 1, 1], scale: 10000 }];
      internals.loadDataset = (d) => {
        reads.push(d.name);
        return new Promise(() => undefined);
      };
      internals.rereadLost(1);
      expect(reads).toEqual(['quebec']);
      // Read again, and lost with the next failed worker before it drew.
      layer.loaded.set('quebec', entry);
      internals.rereadLost(1);
      expect(reads).toEqual(['quebec']);
      vi.advanceTimersByTime(60_000);
      expect(reads).toEqual(['quebec', 'quebec']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps only the four most recently hidden datasets', () => {
    const hidden = (hiddenOrder: number): Entry => ({
      ...entry,
      name: `hidden ${hiddenOrder}`,
      images: [],
      drawings: [],
      contour: [],
      shown: false,
      hiddenOrder
    });
    layer.loaded.clear();
    for (let i = 1; i <= 6; i++) {
      layer.loaded.set(`hidden ${i}`, hidden(i));
    }
    layer.loaded.set('quebec', entry);
    layer.dropHiddenDatasets();
    expect([...layer.loaded.keys()].sort()).toEqual([
      'hidden 3',
      'hidden 4',
      'hidden 5',
      'hidden 6',
      'quebec'
    ]);
  });

  it('draws the safety contour in Day, and in Dusk once night mode is on', () => {
    expect(contourColor()).toBe('#000000');
    night.set(true);
    TestBed.tick();
    expect(contourColor()).toBe('#111111');
  });

  it('draws in the palette chosen in S-101 Colors', () => {
    changeSettings({ s101Palette: 'Night' });
    expect(contourColor()).toBe('#222222');
    night.set(true);
    TestBed.tick();
    expect(contourColor()).toBe('#222222');
  });

  it('draws again only when the palette changes', () => {
    const drawn = entry.drawn;
    layer.draw(entry);
    expect(entry.drawn).toBe(drawn);
    changeSettings({ s101Palette: 'Dusk' });
    expect(entry.drawn).not.toBe(drawn);
  });
});
