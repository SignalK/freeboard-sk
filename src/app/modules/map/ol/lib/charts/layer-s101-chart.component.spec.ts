import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OlMap from 'ol/Map';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import type VectorImageLayer from 'ol/layer/VectorImage';
import type { DrawItem } from '@dirkwa/s-100/instructions';
import {
  AUGMENTED_RENDER_BUFFER,
  type Catalogue,
  type Stylist
} from '@dirkwa/s-100/render';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import { MapComponent } from '../map.component';
import { S101Service } from './s101.service';
import { DefaultOptions, S57Service, type Options } from './s57.service';
import {
  S101_RENDER_BUFFER,
  S101ChartLayerComponent
} from './layer-s101-chart.component';
import { testS100Lib } from './s100-lib.testing';
import type { S100Lib } from './s100-runtime.service';

/** The parts of the layer the palette runs through. */
interface LayerInternals {
  chart: () => unknown;
  zIndex: () => number;
  catalogue?: Catalogue;
  lib?: S100Lib;
  stylist?: Stylist;
  layer?: { changed(): void };
  applyPalette(): void;
}

const catalogue = {
  palettes: {
    Day: { CHBLK: '#000000' },
    Dusk: { CHBLK: '#111111' },
    Night: { CHBLK: '#222222' }
  }
} as unknown as Catalogue;

describe('S-101 chart palette', () => {
  let night: ReturnType<typeof signal<boolean>>;
  let s57: { options: Options; refresh: Subject<void> };
  let layer: LayerInternals;
  let redraws: number;

  const black = () => layer.stylist?.color('CHBLK');

  beforeEach(() => {
    night = signal(false);
    s57 = { options: { ...DefaultOptions }, refresh: new Subject<void>() };
    TestBed.configureTestingModule({
      providers: [
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S57Service, useValue: s57 },
        {
          provide: AppFacade,
          useValue: { uiCtrl: signal({ forceNightMode: false }) }
        },
        { provide: SKStreamFacade, useValue: { selfNightMode: night } }
      ]
    });
    layer = TestBed.runInInjectionContext(
      () => new S101ChartLayerComponent()
    ) as unknown as LayerInternals;
    layer.chart = signal(['quebec', {}]);
    layer.zIndex = signal(0);
    redraws = 0;
    layer.layer = { changed: () => redraws++ };
    layer.catalogue = catalogue;
    layer.lib = testS100Lib;
    layer.applyPalette();
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('draws in Day, and in Dusk once night mode is on', () => {
    expect(black()).toBe('#000000');
    night.set(true);
    TestBed.tick();
    expect(black()).toBe('#111111');
    expect(redraws).toBeGreaterThan(0);
  });

  it('keeps the chosen palette when night mode changes', () => {
    s57.options = { ...s57.options, s101Palette: 'Night' };
    layer.applyPalette();
    expect(black()).toBe('#222222');
    night.set(true);
    TestBed.tick();
    expect(black()).toBe('#222222');
  });

  it('starts the cell list again after the runtime could not be loaded', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      runtime: { lib: () => Promise<S100Lib> };
      s101: { catalogue: () => Promise<Catalogue> };
      lib?: S100Lib;
      load(map: unknown, chart: unknown): void;
    };
    const lib = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(testS100Lib);
    internals.runtime = { lib };
    internals.s101 = { catalogue: () => Promise.resolve(catalogue) };
    internals.lib = undefined;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(new Response(JSON.stringify({ cells: [] })));
    try {
      const map = { on: () => ({}) };
      internals.load(map, ['quebec', { url: 'http://localhost/list' }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(lib).toHaveBeenCalledTimes(1);
      expect(internals.lib).toBeUndefined();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(lib).toHaveBeenCalledTimes(2);
      expect(internals.lib).toBe(testS100Lib);
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('asks for a cell whose download failed again on a still map, until the layer goes', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      listUrl: string;
      loaded: Map<string, unknown>;
      update(): void;
      loadCell(cell: unknown): Promise<void>;
      ngOnDestroy(): void;
    };
    internals.listUrl = 'http://localhost/cells';
    const updates = vi.fn();
    internals.update = updates;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error('timed out'));
    try {
      const cell = { name: 'a', files: ['a.000'] };
      await internals.loadCell(cell);
      await internals.loadCell(cell);
      expect(internals.loaded.has('a')).toBe(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(updates).toHaveBeenCalledTimes(1);

      await internals.loadCell(cell);
      internals.ngOnDestroy();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(updates).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('waits the shortest time again once no cell download is failing', async () => {
    vi.useFakeTimers();
    const internals = layer as unknown as {
      listUrl: string;
      update(): void;
      show(): void;
      loadCell(cell: unknown): Promise<void>;
      portrayCell(): Promise<unknown>;
      wanted: Set<string>;
    };
    internals.listUrl = 'http://localhost/cells';
    internals.wanted = new Set(['a', 'b']);
    const updates = vi.fn();
    internals.update = updates;
    internals.show = () => undefined;
    internals.portrayCell = () =>
      Promise.resolve({ features: [], context: '', coverage: [] });
    let failing = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = () =>
      failing
        ? Promise.reject(new Error('timed out'))
        : Promise.resolve(new Response(new Uint8Array(1)));
    try {
      const cell = { name: 'a', files: ['a.000'] };
      await internals.loadCell(cell);
      await vi.advanceTimersByTimeAsync(30_000);
      await internals.loadCell(cell);
      failing = false;
      await internals.loadCell(cell);
      failing = true;
      await internals.loadCell({ name: 'b', files: ['b.000'] });
      updates.mockClear();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(updates).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("sends none of a replaced list's cells on after a portrayal failed", async () => {
    const internals = layer as unknown as {
      generation: number;
      loaded: Map<string, unknown>;
      contextParams(): unknown;
      portrayCell(files: unknown, name: string): Promise<unknown>;
      portrayAgain(): Promise<void>;
    };
    internals.contextParams = () => ({});
    const cell = { context: 'old', files: [], features: [], shown: false };
    internals.loaded.set('a', { ...cell });
    internals.loaded.set('b', { ...cell });
    const portrayed: string[] = [];
    internals.portrayCell = (_files, name) => {
      portrayed.push(name);
      // The list is replaced while the first cell is portrayed, which then fails.
      internals.generation++;
      return Promise.reject(new Error('worker lost'));
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await internals.portrayAgain();
    warn.mockRestore();
    expect(portrayed).toEqual(['a']);
  });

  it('does not redraw when the palette stays the same', () => {
    const before = redraws;
    layer.applyPalette();
    expect(redraws).toBe(before);
  });
});

describe('S-101 chart depth fills', () => {
  let map: OlMap;
  let layer: {
    chart: () => unknown;
    zIndex: () => number;
    depthZIndex: () => number | undefined;
  };
  let depthZIndex: ReturnType<typeof signal<number | undefined>>;

  const zIndices = () =>
    map
      .getLayers()
      .getArray()
      .map((l) => l.getZIndex());

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<never>(() => undefined))
    );
    map = new OlMap({});
    TestBed.configureTestingModule({
      providers: [
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => map } },
        { provide: S101Service, useValue: {} },
        {
          provide: S57Service,
          useValue: { options: { ...DefaultOptions }, refresh: new Subject() }
        },
        {
          provide: AppFacade,
          useValue: { uiCtrl: signal({ forceNightMode: false }) }
        },
        { provide: SKStreamFacade, useValue: { selfNightMode: signal(false) } }
      ]
    });
    layer = TestBed.runInInjectionContext(
      () => new S101ChartLayerComponent()
    ) as unknown as typeof layer;
    depthZIndex = signal<number | undefined>(undefined);
    layer.chart = signal(['noumea', { url: 'http://x/cells' }]);
    layer.zIndex = signal(12);
    layer.depthZIndex = depthZIndex;
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it('draws in one layer while nothing lies between its parts', () => {
    expect(zIndices()).toEqual([12]);
  });

  it('gives the depth fills a layer of their own at their place', () => {
    depthZIndex.set(9.5);
    TestBed.tick();
    expect(zIndices()).toEqual([12, 9.5]);
    depthZIndex.set(undefined);
    TestBed.tick();
    expect(zIndices()).toEqual([12]);
  });

  it('draws a depth fill in the fill layer and its edge in the main layer', () => {
    const internals = layer as unknown as {
      stylist: { style(item: DrawItem): string };
      selectionIn(): { drawn: Set<string>; outlined: Set<string> };
    };
    internals.stylist = { style: (item) => item.kind };
    internals.selectionIn = () => ({
      drawn: new Set(['cell']),
      outlined: new Set()
    });
    const depthArea = (kind: DrawItem['kind']) => {
      const f = new Feature(new Point([0, 0]));
      f.setProperties({
        item: { kind, viewingGroups: [13030] },
        code: 'DepthArea',
        cell: 'cell'
      });
      return f;
    };
    const fill = depthArea('fill');
    const edge = depthArea('line');
    const drawn = () =>
      map
        .getLayers()
        .getArray()
        .map((l) => {
          const style = (l as VectorImageLayer).getStyleFunction();
          return [fill, edge].map((f) => style?.(f, 10) ?? null);
        });

    depthZIndex.set(9.5);
    TestBed.tick();
    expect(drawn()).toEqual([
      [null, 'line'],
      ['fill', null]
    ]);
    depthZIndex.set(undefined);
    TestBed.tick();
    expect(drawn()).toEqual([['fill', 'line']]);
  });
});

describe('S-101 render buffer', () => {
  it('leaves the room the library says its augmented lines need', () => {
    expect(S101_RENDER_BUFFER).toBeGreaterThanOrEqual(AUGMENTED_RENDER_BUFFER);
  });
});
