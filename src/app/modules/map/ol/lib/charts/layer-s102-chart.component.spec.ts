import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Style } from 'ol/style';
import type { Catalogue } from '@dirkwa/s-100/render';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import { MapComponent } from '../map.component';
import { S101Service } from './s101.service';
import { S102Service } from './s102.service';
import { DefaultOptions, S57Service, type Options } from './s57.service';
import { S102ChartLayerComponent } from './layer-s102-chart.component';
import { WaterLevelService } from './water-level.service';

interface Entry {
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
  catalogue?: { url: string; cat: Catalogue };
  lookups?: { key: string; lookups: unknown[] };
  loaded: Map<string, Entry>;
  contourStyle?: Style;
  contourSource: { getFeatures(): unknown[] };
  draw(entry: Entry): void;
  show(entry: Entry, shown: boolean): void;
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

  const contourColor = () => layer.contourStyle?.getStroke()?.getColor();
  const changeSettings = (options: Partial<Options>) => {
    s57.options = { ...s57.options, ...options };
    layer.draw(entry);
  };

  beforeEach(() => {
    night = signal(false);
    s57 = { options: { ...DefaultOptions }, refresh: new Subject<void>() };
    TestBed.configureTestingModule({
      providers: [
        WaterLevelService,
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S102Service, useValue: {} },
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
    layer.catalogue = { url: 'catalogue', cat: catalogue };
    // The depth shades for the default settings, as the catalogue's rules gave them.
    layer.lookups = { key: '[]', lookups: [] };
    entry = {
      grids: [],
      verticalDatum: 12,
      images: [],
      contour: [],
      drawn: '',
      shown: true,
      hiddenOrder: 0,
      maximumDisplayScale: 4000
    };
    layer.loaded.set('quebec', entry);
    layer.draw(entry);
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('keeps the charted contour when only one of two panes shows high water', () => {
    const levels = TestBed.inject(WaterLevelService);
    const depth = 'quebec-s102';
    const both = new Set([depth, 'level']);
    const alone = new Set([depth]);
    const position = (main: Set<string>, secondary: Set<string> | null) => {
      levels.setPlacement({ drawn: both, main, secondary });
      layer.draw(entry);
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:,'
    );
    try {
      entry.grids = [
        {
          bounds: [0, 0, 0.01, 0.01],
          origin: [0, 0],
          spacing: [0.01, 0.01],
          columns: 2,
          rows: 2,
          depth: Float32Array.of(1, 3, 1, 3),
          uncertainty: new Float32Array(4)
        }
      ];
      entry.drawn = '';
      position(alone, both);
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
      expect(entry.contour).toHaveLength(1);
      position(both, both);
      expect(entry.contour).toHaveLength(0);
      position(both, alone);
      expect(entry.contour).toHaveLength(1);
      position(both, null);
      expect(entry.contour).toHaveLength(0);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('hides a surface and its contour, and shows them again as drawn', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:,'
    );
    try {
      entry.grids = [
        {
          bounds: [0, 0, 0.01, 0.01],
          origin: [0, 0],
          spacing: [0.01, 0.01],
          columns: 2,
          rows: 2,
          depth: Float32Array.of(1, 3, 1, 3),
          uncertainty: new Float32Array(0)
        }
      ];
      changeSettings({ safetyDepth: 2 });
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
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('keeps only the four most recently hidden datasets', () => {
    const hidden = (hiddenOrder: number): Entry => ({
      ...entry,
      images: [],
      contour: [],
      shown: false,
      hiddenOrder
    });
    layer.loaded.clear();
    for (let i = 1; i <= 6; i++) {
      layer.loaded.set(`hidden ${i}`, hidden(i));
    }
    layer.loaded.set('shown', entry);
    layer.dropHiddenDatasets();
    expect([...layer.loaded.keys()].sort()).toEqual([
      'hidden 3',
      'hidden 4',
      'hidden 5',
      'hidden 6',
      'shown'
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
