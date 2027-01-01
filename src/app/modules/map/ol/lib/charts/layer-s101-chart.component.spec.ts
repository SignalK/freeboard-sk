import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OlMap from 'ol/Map';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import type VectorImageLayer from 'ol/layer/VectorImage';
import type { DrawItem } from '@dirkwa/s-100/instructions';
import type { Catalogue, Stylist } from '@dirkwa/s-100/render';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import { MapComponent } from '../map.component';
import { S101Service } from './s101.service';
import { DefaultOptions, S57Service, type Options } from './s57.service';
import { S101ChartLayerComponent } from './layer-s101-chart.component';

/** The parts of the layer the palette runs through. */
interface LayerInternals {
  chart: () => unknown;
  zIndex: () => number;
  catalogue?: Catalogue;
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

  it('paints a larger-scale cell over a smaller-scale one, whichever loaded first', () => {
    (
      layer as unknown as { cellScales: Map<string, number | undefined> }
    ).cellScales = new Map([
      ['port', 22000],
      ['approach', 90000],
      ['unscaled', undefined]
    ]);
    const features = ['port', 'approach', 'unscaled', 'port'].map((cell) => {
      const f = new Feature(new Point([0, 0]));
      f.set('cell', cell);
      return f;
    });
    const [port, approach, unscaled, portToo] = features;

    depthZIndex.set(9.5);
    TestBed.tick();
    for (const l of map.getLayers().getArray()) {
      const order = (l as VectorImageLayer).getRenderOrder();
      expect([...features].sort(order ?? undefined)).toEqual([
        unscaled,
        approach,
        port,
        portToo
      ]);
    }
  });
});
