import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
