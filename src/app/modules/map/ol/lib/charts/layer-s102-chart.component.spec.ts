import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
}

/** The parts of the layer the palette runs through. */
interface LayerInternals {
  chart: () => unknown;
  zIndex: () => number;
  catalogue?: { url: string; cat: Catalogue };
  lookups?: { key: string; lookups: unknown[] };
  loaded: Map<string, Entry>;
  contourStyle?: Style;
  draw(entry: Entry): void;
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
      drawn: ''
    };
    layer.loaded.set('quebec', entry);
    layer.draw(entry);
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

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
