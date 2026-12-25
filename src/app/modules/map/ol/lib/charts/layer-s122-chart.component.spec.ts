import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';
import { MapComponent } from '../map.component';
import { S101Service } from './s101.service';
import { DefaultOptions, S57Service } from './s57.service';
import { S122ChartLayerComponent } from './layer-s122-chart.component';
import { testS100Lib } from './s100-lib.testing';

describe('S-122 chart', () => {
  let layer: {
    catalogue?: unknown;
    datasets: unknown[];
    listUrl: string;
    requested: Set<string>;
    paneExtents(): number[][];
    update(): void;
    ngOnDestroy(): void;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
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
      () => new S122ChartLayerComponent()
    ) as unknown as typeof layer;
    (layer as unknown as { chart: unknown; zIndex: unknown }).chart = signal([
      'mpa',
      {}
    ]);
    (layer as unknown as { zIndex: unknown }).zIndex = signal(0);
    TestBed.tick();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('asks for a dataset whose download failed again on a still map, until the layer goes', async () => {
    vi.useFakeTimers();
    layer.catalogue = { key: 'k', cat: {}, lib: testS100Lib };
    layer.listUrl = 'http://localhost/datasets';
    layer.datasets = [{ name: 'mpa', file: 'mpa.gml', bounds: [0, 0, 1, 1] }];
    layer.paneExtents = () => [[-180, -90, 180, 90]];
    const fetches = vi.fn(() => Promise.reject(new Error('timed out')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetched = globalThis.fetch;
    globalThis.fetch = fetches;
    try {
      layer.update();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetches).toHaveBeenCalledTimes(1);
      expect(layer.requested.has('mpa')).toBe(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fetches).toHaveBeenCalledTimes(2);

      layer.ngOnDestroy();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(fetches).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = fetched;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
