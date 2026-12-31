import {
  ChangeDetectorRef,
  Directive,
  effect,
  inject,
  input,
  OnDestroy,
  untracked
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
import type { Subscription } from 'rxjs';
import { fromLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import type { Catalogue, Stylist } from '@dirkwa/s-100/render';

import { FBChart } from 'src/app/types';
import { MapComponent } from '../map.component';
import { chartNightMode } from './chart-night-mode';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import {
  datasetsInViews,
  type S102DatasetEntry as DatasetEntry,
  type S102DatasetList as DatasetList
} from './s102.service';
import { S100RuntimeService, type S100Lib } from './s100-runtime.service';
import {
  bytesOf,
  FILE_READ_TIMEOUT_MS,
  fetchWithin,
  readList,
  within
} from './deadline';
import { StartRetry } from './start-retry';
import { S101Service, s101Palette } from './s101.service';
import { S57Service } from './s57.service';
import {
  chartInstant,
  drawnNodes,
  ForecastService,
  type LonLatExtent,
  frameAt,
  type ForecastHandle,
  type ForecastProduct,
  type ForecastSeries
} from './forecast.service';

/** How often a chart showing the present looks for the next time step. */
const LIVE_CHECK_MS = 60000;
/** `wanted` of a series whose last read failed: any frame is read again. */
const READ_AGAIN = -2;
/**
 * How long a refreshed list waits for its catalogue and runtime to load and
 * be prepared: one that never answers must not keep withdrawn datasets drawn.
 */
export const LIST_LOAD_TIMEOUT_MS = 60000;
interface SeriesState<V> {
  series: ForecastSeries;
  /** The features of the nodes the panes show, in the order of `nodes`. */
  features: Feature[];
  /** The nodes the panes show. */
  nodes: number[];
  /** `nodes` when preparing their values failed: placed again on the next update. */
  failed?: number[];
  /** Every node's feature made so far, kept for when it shows again. */
  made: globalThis.Map<number, Feature>;
  /** The features in the source. */
  drawn: Feature[];
  /** The time index shown, -1 for none. */
  frame: number;
  /** The time index being read, or `READ_AGAIN`. */
  wanted: number;
  values?: V;
}

interface LoadedDataset<V> {
  handle: ForecastHandle;
  series: SeriesState<V>[];
  /** Closed with its list or its reader: a read still under way is dropped. */
  closed: boolean;
}

/**
 * A provider that writes a chart's datasets again (a forecast for the next
 * hours) announces the chart anew with the times and area of the new files.
 */
function listVersion(chart: FBChart): string {
  const { time, bounds } = chart[1];
  return JSON.stringify([time?.from, time?.to, time?.values, bounds]);
}

/** A product's portrayal catalogue, as the chart provider serves it. */
export interface ForecastCatalogue {
  /** The catalogue's URL, which names it. */
  key: string;
  cat: Catalogue;
  /** The library the chart provider draws the product with. */
  lib: S100Lib;
}

/**
 * A chart of S-100 forecasts (S-104, S-111): a feature per node of each
 * dataset in view, styled from its values at the chart's time as the
 * product's portrayal catalogue says.
 */
@Directive()
export abstract class ForecastChartLayer<
  V extends object
> implements OnDestroy {
  protected abstract readonly product: ForecastProduct;
  /** A dense grid would hide the chart: at most this many nodes per series in a pane. */
  protected abstract readonly maxNodes: number;
  /** The node's style for its values, or none where it has no data. */
  protected abstract nodeStyle(values: V, node: number): Style | undefined;
  /**
   * Runs the catalogue's rules for what does not change with the values;
   * before any node is drawn. What it gives is committed only while the
   * catalogue is still the chart's.
   */
  protected abstract prepare(catalogue: ForecastCatalogue): Promise<() => void>;

  /** Runs the catalogue's rules for a time step's values, before its nodes are drawn. */
  protected prepareValues(
    _catalogue: ForecastCatalogue,
    _values: V,
    _nodes: number[]
  ): Promise<void> {
    return Promise.resolve();
  }

  /** The catalogue's symbols and colours in the palette of the S-101 charts. */
  protected stylist(catalogue: ForecastCatalogue): Stylist {
    const palette = s101Palette(
      this.s57.options.s101Palette,
      this.nightMode(),
      catalogue.cat.palettes
    );
    if (
      this.stylistFor?.key !== catalogue.key ||
      this.stylistFor.base !== catalogue.lib.base ||
      this.stylistFor.palette !== palette
    ) {
      this.stylistFor = {
        key: catalogue.key,
        base: catalogue.lib.base,
        palette,
        stylist: new catalogue.lib.render.Stylist(catalogue.cat, palette)
      };
      this.paletteChanged();
    }
    return this.stylistFor.stylist;
  }

  /** The palette changed: styles made for the old one must go. */
  protected paletteChanged(): void {
    // Nothing kept by default.
  }

  protected forecasts = inject(ForecastService);

  /**
   * A series now shows these values, those of its time step `frame`, or none
   * (out of its times, closed). `key` stays the same for the series while its
   * dataset is open.
   */
  protected seriesShown(
    _key: object,
    _series: ForecastSeries,
    _values: V | undefined,
    _frame: number
  ): void {
    // Most forecasts are only drawn.
  }

  protected chart = input.required<FBChart>();
  protected zIndex = input.required<number>();

  private mapComponent = inject(MapComponent);
  private s101 = inject(S101Service);
  private runtime = inject(S100RuntimeService);
  private s57 = inject(S57Service);
  private changeDetectorRef = inject(ChangeDetectorRef);
  private readonly nightMode = chartNightMode();
  /** The product's catalogue, once loaded and prepared: nodes are drawn only after it. */
  protected catalogue?: ForecastCatalogue;
  private stylistFor?: {
    key: string;
    base: string;
    palette: string;
    stylist: Stylist;
  };

  private source = new VectorSource<Feature>();
  private layer?: VectorLayer<VectorSource<Feature>>;
  private datasets: DatasetEntry[] = [];
  private listUrl = '';
  /** What of the chart changes when its provider writes its datasets again. */
  private listVersion = '';
  /** The version of the list whose datasets are open. */
  private openedVersion?: string;
  private loaded = new globalThis.Map<
    string,
    LoadedDataset<V> | Promise<void>
  >();
  /** The instant (ms) the chart shows. */
  protected instant = Date.now();
  private moveKey?: EventsKey;
  private refreshSub?: Subscription;
  private lostSub?: Subscription;
  private liveTimer?: ReturnType<typeof setInterval>;
  private startRetry = new StartRetry();
  /** Opens the datasets in view again after one could not be opened. */
  private openRetry = new StartRetry();
  /** The datasets whose last open failed: the backoff starts over only once none is left. */
  private failedOpens = new Set<string>();
  private destroyed = false;
  /** Counts the loads of a dataset list, so results of an earlier list are dropped. */
  private generation = 0;
  /** Counts `closeAll`s, so a dataset opened before one is closed again, not kept. */
  private openings = 0;
  /** The opening each dataset waits for: an older one still running commits nothing. */
  private openingOf = new globalThis.Map<string, object>();
  /** Files that were missing once already: a list that still names them is not read again for them. */
  private missing = new Set<string>();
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
      } else if (listVersion(chart) !== this.listVersion) {
        // The provider rewrote the set: its datasets may have new files.
        this.load(chart);
      }
      this.followTime(chart);
      this.layer?.setZIndex(zIndex);
      this.layer?.setOpacity(chart[1].defaultOpacity ?? 1);
      if (this.layer) {
        setChartExtent(this.layer, chart[1].bounds, map);
      }
    });
    // The styles pick the palette up when they are drawn again.
    effect(() => {
      this.nightMode();
      untracked(() => this.source.changed());
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.moveKey) {
      unByKey(this.moveKey);
    }
    clearInterval(this.liveTimer);
    this.startRetry.cancel();
    this.openRetry.cancel();
    this.refreshSub?.unsubscribe();
    this.lostSub?.unsubscribe();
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
    // The S-101 Colors setting picks the catalogue palette.
    this.refreshSub = this.s57.refresh.subscribe(() => this.source.changed());
    // The datasets in view are opened again in the reader that replaces it.
    this.lostSub = this.forecasts.lost.subscribe(() => {
      this.closeAll();
      this.update();
    });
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
    this.startRetry.reset();
    this.openRetry.reset();
    this.failedOpens.clear();
    this.load(chart);
    map.render();
  }

  private closeAll() {
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        this.close(entry);
      }
    }
    this.openings++;
    this.openingOf.clear();
    this.loaded.clear();
    this.source.clear();
  }

  private load(chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.listVersion = listVersion(chart);
    this.startRetry.cancel();
    this.start(generation).catch((err: unknown) => {
      console.warn(`${this.product} chart ${chart[0]}:`, err);
      if (this.current(generation)) {
        this.startRetry.failed(() => this.load(chart));
      }
    });
  }

  private current(generation: number): boolean {
    return !this.destroyed && generation === this.generation;
  }

  private async start(generation: number) {
    // The runtime is admitted for the list that named it, not for a later one.
    const listUrl = this.listUrl;
    const version = this.listVersion;
    let list: DatasetList | undefined;
    let catalogue: ForecastCatalogue;
    let commit: () => void;
    try {
      const read = await readList<DatasetList>(listUrl, 'dataset list');
      list = read.list;
      if (!this.current(generation)) {
        return;
      }
      if (!list.catalogue) {
        throw new Error('the chart provider names no portrayal catalogue');
      }
      const key = new URL(list.catalogue, listUrl).href;
      const runtime = list.runtime;
      [catalogue, commit] = await within(
        (async () => {
          const [cat, lib] = await Promise.all([
            this.s101.catalogue(key, runtime?.version),
            this.runtime.lib(read.url, runtime)
          ]);
          const loaded: ForecastCatalogue = { key, cat, lib };
          return [loaded, await this.prepare(loaded)] as const;
        })(),
        LIST_LOAD_TIMEOUT_MS,
        () =>
          new Error(
            `catalogue and runtime: no answer in ${LIST_LOAD_TIMEOUT_MS / 1000} s`
          )
      );
    } catch (err) {
      if (this.current(generation)) {
        this.withdraw(list, version);
      }
      throw err;
    }
    const lib = catalogue.lib;
    if (!this.current(generation)) {
      return;
    }
    if (
      this.catalogue &&
      (this.catalogue.lib.base !== lib.base || this.openedVersion !== version)
    ) {
      // Datasets were opened by the other runtime's readers, or were written
      // again under the same names.
      this.closeAll();
      this.openRetry.reset();
      this.failedOpens.clear();
    }
    this.openedVersion = version;
    this.startRetry.started();
    commit();
    this.catalogue = catalogue;
    this.datasets = list.datasets;
    this.closeUnlisted();
    this.update();
  }

  /**
   * The list could not be drawn with. What it no longer names goes, since a
   * withdrawn water level must not stay in the depths; a list of a new
   * version takes every open dataset with it, as the provider may have
   * written them again under the same names, and no water level is safer
   * than an old one shown as current. The list is tried again.
   */
  private withdraw(list: DatasetList | undefined, version: string) {
    if (this.openedVersion !== undefined && version !== this.openedVersion) {
      this.closeAll();
      this.datasets = [];
    } else if (list) {
      const listed = new Set(list.datasets.map((d) => d.name));
      this.datasets = this.datasets.filter((d) => listed.has(d.name));
      this.closeUnlisted();
    }
    this.listVersion = '';
  }

  /** Closes the datasets the list no longer names: their files are gone. */
  private closeUnlisted() {
    const listed = new Set(this.datasets.map((d) => d.name));
    for (const name of this.failedOpens) {
      if (!listed.has(name)) {
        this.failedOpens.delete(name);
      }
    }
    if (this.failedOpens.size === 0) {
      // Nothing is left for a retry still due, and a later failure waits
      // the shortest time.
      this.openRetry.reset();
    }
    for (const [name, entry] of this.loaded) {
      if (listed.has(name)) {
        continue;
      }
      this.loaded.delete(name);
      this.openingOf.delete(name);
      if (!(entry instanceof Promise)) {
        this.close(entry);
      }
    }
  }

  private close(entry: LoadedDataset<V>) {
    entry.closed = true;
    this.forecasts.close(entry.handle);
    for (const s of entry.series) {
      this.seriesShown(s, s.series, undefined, -1);
      this.draw(s, []);
    }
  }

  /** What each pane showing the chart sees, in lon/lat. */
  private paneExtents(): LonLatExtent[] {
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
        ) as LonLatExtent
      ];
    });
  }

  /** Opens the datasets any pane shows that are not open yet. */
  private update() {
    if (this.destroyed) {
      return;
    }
    const views = this.paneExtents();
    for (const d of datasetsInViews(this.datasets, views)) {
      if (!this.loaded.has(d.name)) {
        this.loaded.set(d.name, this.openDataset(d));
      }
    }
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        entry.series.forEach((s) => this.placeNodes(entry, s, views));
      }
    }
  }

  /** Gives the series the nodes the panes show now, drawn once their values are prepared. */
  private placeNodes(
    entry: LoadedDataset<V>,
    s: SeriesState<V>,
    views: LonLatExtent[]
  ) {
    const lib = this.catalogue?.lib;
    if (!lib) {
      return;
    }
    const nodes = drawnNodes(s.series.geometry, this.maxNodes, views);
    if (
      s.failed !== s.nodes &&
      nodes.length === s.nodes.length &&
      nodes.every((n, i) => n === s.nodes[i])
    ) {
      return;
    }
    s.nodes = nodes;
    s.failed = undefined;
    s.features = nodes.map((node) => {
      let f = s.made.get(node);
      if (!f) {
        f = new Feature(
          new Point(
            fromLonLat(lib.coverage.nodePosition(s.series.geometry, node))
          )
        );
        f.set('state', s);
        f.set('node', node);
        s.made.set(node, f);
      }
      return f;
    });
    const values = s.values;
    const catalogue = this.catalogue;
    if (!values || !catalogue) {
      return;
    }
    const placed = () =>
      !entry.closed && s.nodes === nodes && s.values === values;
    this.prepareValues(catalogue, values, nodes)
      .then(() => {
        if (placed()) {
          this.draw(s, s.features);
        }
      })
      .catch((err: unknown) => {
        if (placed()) {
          s.failed = nodes;
        }
        console.warn(`${this.product} values:`, err);
      });
  }

  private async openDataset(dataset: DatasetEntry) {
    const opening = this.openings;
    const ticket = {};
    this.openingOf.set(dataset.name, ticket);
    const owned = () =>
      !this.destroyed &&
      opening === this.openings &&
      this.openingOf.get(dataset.name) === ticket;
    try {
      const lib = this.catalogue?.lib;
      if (!lib) {
        throw new Error('no S-100 runtime');
      }
      const bytes = await fetchWithin(
        new URL(dataset.file, this.listUrl).href,
        FILE_READ_TIMEOUT_MS,
        dataset.file,
        (res) => {
          if (
            res.status === 404 &&
            owned() &&
            !this.missing.has(dataset.file)
          ) {
            // Written again since the list was read: read the list again, once per file.
            this.missing.add(dataset.file);
            this.load(this.chart());
          }
          return bytesOf(res, dataset.file);
        }
      );
      if (!owned()) {
        // The runtime it was fetched for may be gone: its bytes go to no other.
        return;
      }
      const opened = await this.forecasts.open(lib.base, this.product, bytes);
      if (!owned() || !this.datasets.some((d) => d.name === dataset.name)) {
        this.forecasts.close(opened.handle);
        if (owned()) {
          this.loaded.delete(dataset.name);
          this.openingOf.delete(dataset.name);
        }
        return;
      }
      const entry: LoadedDataset<V> = {
        handle: opened.handle,
        closed: false,
        series: opened.series.map((series) => ({
          series,
          features: [],
          nodes: [],
          made: new globalThis.Map<number, Feature>(),
          drawn: [],
          frame: -1,
          wanted: -1
        }))
      };
      const views = this.paneExtents();
      entry.series.forEach((s) => this.placeNodes(entry, s, views));
      this.loaded.set(dataset.name, entry);
      this.openingOf.delete(dataset.name);
      this.failedOpens.delete(dataset.name);
      if (this.failedOpens.size === 0) {
        this.openRetry.reset();
      }
      this.showFrames(entry);
    } catch (err) {
      if (owned()) {
        this.loaded.delete(dataset.name);
        this.openingOf.delete(dataset.name);
        // Datasets that fail together are tried again together.
        this.failedOpens.add(dataset.name);
        this.openRetry.failedInRound(() => this.update());
      }
      console.warn(`${this.product} dataset ${dataset.name}:`, err);
    }
  }

  /** Shows each series at the chart's instant, reading the time step where it changed. */
  private showFrames(entry: LoadedDataset<V>) {
    const catalogue = this.catalogue;
    if (!catalogue) {
      return;
    }
    for (const [index, s] of entry.series.entries()) {
      const frame = frameAt(
        s.series.times,
        this.instant,
        catalogue.lib.coverage.nearestTime
      );
      if (frame === s.wanted) {
        continue;
      }
      s.wanted = frame;
      if (frame < 0) {
        this.showValues(s, -1, undefined);
        continue;
      }
      const wanted = () => s.wanted === frame && !entry.closed;
      this.forecasts
        .read<V>(entry.handle, index, frame)
        .then(async (values) => {
          if (!wanted()) {
            return;
          }
          // The panes may move while the values are prepared: prepare what they show now.
          let nodes: number[] | undefined;
          while (wanted() && nodes !== s.nodes) {
            nodes = s.nodes;
            await this.prepareValues(catalogue, values, nodes);
          }
          if (wanted()) {
            this.showValues(s, frame, values);
          }
        })
        .catch((err: unknown) => {
          if (wanted()) {
            s.wanted = READ_AGAIN;
          }
          console.warn(`${this.product} values:`, err);
        });
    }
  }

  /** The shown time steps' values must be prepared again (the user's units changed). */
  protected prepareAgain() {
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        entry.series.forEach((s) => (s.wanted = READ_AGAIN));
        this.showFrames(entry);
      }
    }
  }

  private showValues(s: SeriesState<V>, frame: number, values: V | undefined) {
    s.frame = frame;
    s.values = values;
    this.seriesShown(s, s.series, values, frame);
    this.draw(s, values ? s.features : []);
  }

  /** Puts these features of the series in the source, and only these. */
  private draw(s: SeriesState<V>, features: Feature[]) {
    const now = new Set(features);
    const before = new Set(s.drawn);
    const gone = s.drawn.filter((f) => !now.has(f));
    const added = features.filter((f) => !before.has(f));
    s.drawn = features;
    gone.forEach((f) => this.source.removeFeature(f));
    if (added.length) {
      this.source.addFeatures(added);
    }
    if (!gone.length && !added.length) {
      this.source.changed();
    }
  }

  private style = (feature: FeatureLike): Style | undefined => {
    const s = feature.get('state') as SeriesState<V> | undefined;
    if (this.catalogue) {
      // Picks up a changed colour table before the node styles are made.
      this.stylist(this.catalogue);
    }
    return s?.values
      ? this.nodeStyle(s.values, feature.get('node') as number)
      : undefined;
  };
}
