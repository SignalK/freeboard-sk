import {
  ChangeDetectorRef,
  Directive,
  effect,
  inject,
  input,
  OnDestroy
} from '@angular/core';

import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import type { EventsKey } from 'ol/events';
import type Layer from 'ol/layer/Layer';
import VectorLayer from 'ol/layer/Vector';
import BaseVectorLayer from 'ol/layer/BaseVector';
import VectorSource from 'ol/source/Vector';
import type { Style } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import { unByKey } from 'ol/Observable';
import { fromLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import { nodePosition } from '@dirkwa/s-100/coverage';

import { FBChart } from 'src/app/types';
import { MapComponent } from '../map.component';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import {
  datasetsInViews,
  type S102DatasetEntry as DatasetEntry,
  type S102DatasetList as DatasetList
} from './s102.service';
import {
  chartInstant,
  drawnNodes,
  ForecastService,
  frameAt,
  type ForecastProduct,
  type ForecastSeries
} from './forecast.service';

/** How often a chart showing the present looks for the next time step. */
const LIVE_CHECK_MS = 60000;
interface SeriesState<V> {
  series: ForecastSeries;
  features: Feature[];
  /** The time index shown, -1 for none. */
  frame: number;
  /** The time index being read. */
  wanted: number;
  values?: V;
}

interface LoadedDataset<V> {
  handle: number;
  verticalDatum: number | undefined;
  series: SeriesState<V>[];
}

/**
 * A chart of S-100 forecasts (S-104, S-111): a feature per node of each
 * dataset in view, styled from its values at the chart's time.
 */
@Directive()
export abstract class ForecastChartLayer<
  V extends object
> implements OnDestroy {
  protected abstract readonly product: ForecastProduct;
  /** A dense grid would hide the chart: at most this many nodes per series. */
  protected abstract readonly maxNodes: number;
  /** The node's style for its values, or none where it has no data. */
  protected abstract nodeStyle(values: V, node: number): Style | undefined;

  /**
   * A series now shows these values, or none (out of its times, closed).
   * `key` stays the same for the series while its dataset is open.
   */
  protected seriesShown(
    _key: object,
    _series: ForecastSeries,
    _values: V | undefined,
    _verticalDatum: number | undefined
  ): void {
    // Most forecasts are only drawn.
  }

  protected chart = input.required<FBChart>();
  protected zIndex = input.required<number>();

  private mapComponent = inject(MapComponent);
  private forecasts = inject(ForecastService);
  private changeDetectorRef = inject(ChangeDetectorRef);

  private source = new VectorSource<Feature>();
  private layer?: VectorLayer<VectorSource<Feature>>;
  private datasets: DatasetEntry[] = [];
  private listUrl = '';
  private loaded = new globalThis.Map<
    string,
    LoadedDataset<V> | Promise<void>
  >();
  private instant = Date.now();
  private moveKey?: EventsKey;
  private liveTimer?: ReturnType<typeof setInterval>;
  private destroyed = false;
  /** Counts the loads of a dataset list, so results of an earlier list are dropped. */
  private generation = 0;
  /** The layer's copies in other map panes (the split view's second pane). */
  private twins = new Set<Layer>();

  constructor() {
    this.changeDetectorRef.detach();
    effect(() => {
      const chart = this.chart();
      const zIndex = this.zIndex();
      const map = this.mapComponent.getMap();
      if (!map) {
        return;
      }
      if (!this.layer) {
        this.createLayer(map, chart);
      } else if ((chart[1].url ?? '') !== this.listUrl) {
        this.restart(map, chart);
      }
      this.followTime(chart);
      this.layer?.setZIndex(zIndex);
      this.layer?.setOpacity(chart[1].defaultOpacity ?? 1);
      if (this.layer) {
        setChartExtent(this.layer, chart[1].bounds, map);
      }
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.moveKey) {
      unByKey(this.moveKey);
    }
    clearInterval(this.liveTimer);
    this.closeAll();
    const map = this.mapComponent.getMap();
    if (this.layer && map) {
      map.removeLayer(this.layer);
      map.render();
    }
  }

  private createLayer(map: Map, chart: FBChart) {
    this.layer = new VectorLayer({
      source: this.source,
      style: this.style,
      // Nodes that would overlap give way, so a zoomed-out chart stays readable.
      declutter: `${this.product}:${chart[0]}`,
      properties: { [ON_TWIN]: ((twin) => this.addTwin(twin)) as OnTwin }
    });
    this.layer.set('id', chart[0]);
    this.layer.set('chartId', chart[0]);
    this.layer.set('chartType', chart[1].type);
    this.layer.set('chartFormat', chart[1].format);
    map.addLayer(this.layer);
    this.moveKey = map.on('moveend', () => this.update());
    this.load(chart);
  }

  /**
   * The chart's instant: the one picked on its time control, else the
   * present, followed each minute.
   */
  private followTime(chart: FBChart) {
    const picked = typeof chart[1].timeValue === 'string';
    clearInterval(this.liveTimer);
    this.liveTimer = picked
      ? undefined
      : setInterval(() => this.showInstant(this.chart()), LIVE_CHECK_MS);
    this.showInstant(chart);
  }

  private showInstant(chart: FBChart) {
    this.instant = chartInstant(chart[1].time, chart[1].timeValue, Date.now());
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        this.showFrames(entry);
      }
    }
  }

  /** A copy of the layer in another pane: the datasets that pane shows are loaded too. */
  private addTwin(twin: Layer): () => void {
    if (twin instanceof BaseVectorLayer) {
      twin.setStyle(this.style);
    }
    this.twins.add(twin);
    let moveKey: EventsKey | undefined;
    const follow = () => {
      if (moveKey) {
        unByKey(moveKey);
      }
      moveKey = twin.getMapInternal()?.on('moveend', () => this.update());
      this.update();
    };
    const mapKey = twin.on('propertychange', (e) => {
      if (e.key === 'map') {
        follow();
      }
    });
    follow();
    return () => {
      unByKey(mapKey);
      if (moveKey) {
        unByKey(moveKey);
      }
      this.twins.delete(twin);
    };
  }

  /** The chart now lists its datasets elsewhere: drops what came from the old list. */
  private restart(map: Map, chart: FBChart) {
    this.closeAll();
    this.datasets = [];
    this.load(chart);
    map.render();
  }

  private closeAll() {
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        this.forecasts.close(entry.handle);
        for (const s of entry.series) {
          this.seriesShown(s, s.series, undefined, entry.verticalDatum);
        }
      }
    }
    this.loaded.clear();
    this.source.clear();
  }

  private load(chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.start(generation).catch((err: unknown) => {
      console.warn(`${this.product} chart ${chart[0]}:`, err);
    });
  }

  private current(generation: number): boolean {
    return !this.destroyed && generation === this.generation;
  }

  private async start(generation: number) {
    const res = await fetch(this.listUrl);
    if (!res.ok) {
      throw new Error(`dataset list: HTTP ${res.status}`);
    }
    const list = (await res.json()) as DatasetList;
    if (!this.current(generation)) {
      return;
    }
    this.datasets = list.datasets;
    this.update();
  }

  /** What each pane showing the chart sees, in lon/lat. */
  private paneExtents() {
    const maps = [
      this.mapComponent.getMap(),
      ...[...this.twins].map((t) => t.getMapInternal())
    ];
    return maps.flatMap((map) => {
      const size = map?.getSize();
      if (!map || !size) {
        return [];
      }
      return [
        transformExtent(
          map.getView().calculateExtent(size),
          'EPSG:3857',
          'EPSG:4326'
        )
      ];
    });
  }

  /** Opens the datasets any pane shows that are not open yet. */
  private update() {
    if (this.destroyed) {
      return;
    }
    for (const d of datasetsInViews(this.datasets, this.paneExtents())) {
      if (!this.loaded.has(d.name)) {
        this.loaded.set(d.name, this.openDataset(d));
      }
    }
  }

  private async openDataset(dataset: DatasetEntry) {
    const generation = this.generation;
    try {
      const res = await fetch(new URL(dataset.file, this.listUrl).href);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const opened = await this.forecasts.open(
        this.product,
        new Uint8Array(await res.arrayBuffer())
      );
      if (!this.current(generation)) {
        this.forecasts.close(opened.handle);
        return;
      }
      const entry: LoadedDataset<V> = {
        handle: opened.handle,
        verticalDatum: opened.verticalDatum,
        series: opened.series.map((series) => ({
          series,
          features: [],
          frame: -1,
          wanted: -1
        }))
      };
      entry.series.forEach((s) => {
        s.features = drawnNodes(s.series.geometry, this.maxNodes).map(
          (node) => {
            const f = new Feature(
              new Point(fromLonLat(nodePosition(s.series.geometry, node)))
            );
            f.set('state', s);
            f.set('node', node);
            return f;
          }
        );
      });
      this.loaded.set(dataset.name, entry);
      this.showFrames(entry);
    } catch (err) {
      if (this.current(generation)) {
        this.loaded.delete(dataset.name);
      }
      console.warn(`${this.product} dataset ${dataset.name}:`, err);
    }
  }

  /** Shows each series at the chart's instant, reading the time step where it changed. */
  private showFrames(entry: LoadedDataset<V>) {
    for (const [index, s] of entry.series.entries()) {
      const frame = frameAt(s.series.times, this.instant);
      if (frame === s.wanted) {
        continue;
      }
      s.wanted = frame;
      if (frame < 0) {
        this.showValues(entry, s, -1, undefined);
        continue;
      }
      this.forecasts
        .read<V>(entry.handle, index, frame)
        .then((values) => {
          if (s.wanted === frame && !this.destroyed) {
            this.showValues(entry, s, frame, values);
          }
        })
        .catch((err: unknown) => {
          s.wanted = -1;
          console.warn(`${this.product} values:`, err);
        });
    }
  }

  private showValues(
    entry: LoadedDataset<V>,
    s: SeriesState<V>,
    frame: number,
    values: V | undefined
  ) {
    const shown = s.values !== undefined;
    s.frame = frame;
    s.values = values;
    this.seriesShown(s, s.series, values, entry.verticalDatum);
    if (values && !shown) {
      this.source.addFeatures(s.features);
    } else if (!values && shown) {
      s.features.forEach((f) => this.source.removeFeature(f));
    } else {
      this.source.changed();
    }
  }

  private style = (feature: FeatureLike): Style | undefined => {
    const s = feature.get('state') as SeriesState<V> | undefined;
    return s?.values
      ? this.nodeStyle(s.values, feature.get('node') as number)
      : undefined;
  };
}
