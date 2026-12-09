import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WaterLevel } from '@dirkwa/s-100/s104';

import { AppFacade } from 'src/app/app.facade';
import { MapComponent } from '../map.component';
import { ForecastService, type ForecastSeries } from './forecast.service';
import { S101Service } from './s101.service';
import { S57Service } from './s57.service';
import { S104ChartLayerComponent } from './layer-s104-chart.component';
import { WaterLevelService } from './water-level.service';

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
  showFrames(entry: unknown): void;
}

describe('S-104 water levels handed to S-102', () => {
  let reads: Pending[];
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
    TestBed.configureTestingModule({
      providers: [
        WaterLevelService,
        { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
        { provide: MapComponent, useValue: { getMap: () => undefined } },
        { provide: S101Service, useValue: {} },
        { provide: S57Service, useValue: { options: { colorTable: 0 } } },
        {
          provide: AppFacade,
          useValue: {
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
            portray: () => Promise.resolve(new Map()),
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
    layer.catalogue = { key: 'catalogue', cat: { rules: {}, palettes: {} } };
    entry = {
      handle: { worker: 1, dataset: 0 },
      closed: false,
      series: [{ series, features: [], nodes: [0, 1], frame: -1, wanted: -1 }]
    };
    layer.loaded.set('dataset', entry);
  });

  afterEach(() => TestBed.resetTestingModule());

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
