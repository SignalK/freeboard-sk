import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  input,
  OnDestroy,
  untracked
} from '@angular/core';

import type Feature from 'ol/Feature';
import type { FeatureLike } from 'ol/Feature';
import type { EventsKey } from 'ol/events';
import type Layer from 'ol/layer/Layer';
import BaseVectorLayer from 'ol/layer/BaseVector';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import { transformExtent } from 'ol/proj';
import type Map from 'ol/Map';
import type { Subscription } from 'rxjs';

import type { DrawItem } from '@dirkwa/s-100/instructions';
import type { Catalogue, Stylist } from '@dirkwa/s-100/render';

import { FBChart } from 'src/app/types';
import { MapComponent } from '../map.component';
import { ON_TWIN, type OnTwin } from '../util';
import { chartNightMode } from './chart-night-mode';
import {
  datasetsInViews,
  type S102DatasetEntry as DatasetEntry,
  type S102DatasetList as DatasetList
} from './s102.service';
import { S101_DETAILS, type S101Names } from './s101-details';
import { S100RuntimeService, type S100Lib } from './s100-runtime.service';
import { S101Service, s101Palette } from './s101.service';
import { featuresToDraw, fishingOnly, gmlDetails } from './s122';
import { S57Service } from './s57.service';
import { StartRetry } from './start-retry';
import { FILE_READ_TIMEOUT_MS, fetchWithin, readList } from './deadline';

/** Marks a feature of an area that restricts fishing alone, hidden when the setting is off. */
const FISHING_ONLY = 's122FishingOnly';

interface S122Catalogue {
  key: string;
  cat: Catalogue;
  /** The library the chart provider draws the product with. */
  lib: S100Lib;
}

// ** Freeboard S-122 Chart: marine protected areas, as the S-122 catalogue's Lua rules draw them **
@Component({
  selector: 'ol-map > fb-s122-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S122ChartLayerComponent implements OnDestroy {
  protected chart = input.required<FBChart>();
  protected zIndex = input.required<number>();

  private mapComponent = inject(MapComponent);
  private s101 = inject(S101Service);
  private runtime = inject(S100RuntimeService);
  private s57 = inject(S57Service);
  private changeDetectorRef = inject(ChangeDetectorRef);
  private readonly nightMode = chartNightMode();

  private source = new VectorSource<Feature>();
  private layer?: VectorLayer<VectorSource<Feature>>;
  private catalogue?: S122Catalogue;
  private stylistFor?: {
    key: string;
    base: string;
    palette: string;
    stylist: Stylist;
  };
  private datasets: DatasetEntry[] = [];
  private listUrl = '';
  /** The datasets asked for, loaded or on their way. */
  private requested = new Set<string>();
  /** The ids of the features drawn, from whichever dataset came first. */
  private drawn = new Set<string>();
  private moveKey?: EventsKey;
  private refreshSub?: Subscription;
  private startRetry = new StartRetry();
  // A file that failed is asked for again on a still map too.
  private fileRetry = new StartRetry();
  // Once none of them is failing, the wait starts over and none is due.
  private failedFiles = new Set<string>();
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
        this.clear();
        this.startRetry.reset();
        this.load(chart);
      }
      this.layer?.setZIndex(zIndex);
      // No extent: an area is drawn whole, past the bounds of its datasets.
      this.layer?.setOpacity(chart[1].defaultOpacity ?? 1);
    });
    // The styles pick the palette up when they are drawn again.
    effect(() => {
      this.nightMode();
      untracked(() => this.source.changed());
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.startRetry.cancel();
    this.fileRetry.cancel();
    if (this.moveKey) {
      unByKey(this.moveKey);
    }
    this.refreshSub?.unsubscribe();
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
      // Symbols and names give way where they would overlap.
      declutter: `S-122:${chart[0]}`,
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
    this.load(chart);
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

  private clear() {
    this.generation++;
    this.requested.clear();
    this.drawn.clear();
    this.source.clear();
    this.catalogue = undefined;
    this.stylistFor = undefined;
    this.datasets = [];
  }

  private load(chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.startRetry.cancel();
    this.fileRetry.reset();
    this.failedFiles.clear();
    this.start(generation).catch((err: unknown) => {
      console.warn(`S-122 chart ${chart[0]}:`, err);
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
    const { list, url: readFrom } = await readList<DatasetList>(
      listUrl,
      'dataset list'
    );
    if (!this.current(generation)) {
      return;
    }
    if (!list.catalogue) {
      throw new Error('the chart provider names no portrayal catalogue');
    }
    const key = new URL(list.catalogue, listUrl).href;
    const [cat, lib] = await Promise.all([
      this.s101.catalogue(key, list.runtime?.version),
      this.runtime.lib(readFrom, list.runtime)
    ]);
    const catalogue = { key, cat, lib };
    if (!this.current(generation)) {
      return;
    }
    this.startRetry.started();
    this.catalogue = catalogue;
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

  /** Loads the datasets any pane shows that are not loaded yet; they stay drawn. */
  private update() {
    const catalogue = this.catalogue;
    if (this.destroyed || !catalogue) {
      return;
    }
    for (const d of datasetsInViews(this.datasets, this.paneExtents())) {
      if (!this.requested.has(d.name)) {
        this.requested.add(d.name);
        const generation = this.generation;
        this.draw(d, catalogue, generation).then(
          () => {
            if (
              this.current(generation) &&
              this.failedFiles.delete(d.name) &&
              this.failedFiles.size === 0
            ) {
              this.fileRetry.reset();
            }
          },
          (err: unknown) => {
            // Asked for again when the map next moves, or after a wait.
            if (this.current(generation)) {
              this.requested.delete(d.name);
              this.failedFiles.add(d.name);
              this.fileRetry.failedInRound(() => this.update());
            }
            console.warn(`S-122 dataset ${d.name}:`, err);
          }
        );
      }
    }
  }

  private async draw(
    dataset: DatasetEntry,
    catalogue: S122Catalogue,
    generation: number
  ) {
    const text = await fetchWithin(
      new URL(dataset.file, this.listUrl).href,
      FILE_READ_TIMEOUT_MS,
      dataset.file,
      async (res) => {
        if (!res.ok) {
          throw new Error(`${dataset.file}: HTTP ${res.status}`);
        }
        return res.text();
      }
    );
    const { ds: gml, instructions } = await this.s101.portrayGml(
      catalogue.lib,
      catalogue.key,
      catalogue.cat,
      text
    );
    if (!this.current(generation)) {
      return;
    }
    const names = (catalogue.cat as Catalogue & { names?: S101Names }).names;
    const features: Feature[] = [];
    // Another dataset may have drawn some of them while this one was portrayed.
    for (const f of featuresToDraw(gml, this.drawn)) {
      this.drawn.add(f.id);
      const details = gmlDetails(f, gml, names);
      const fishing = fishingOnly(f);
      const own = instructions.get(f.id);
      const mine = new globalThis.Map<string, string>(
        own === undefined ? [] : [[f.id, own]]
      );
      for (const built of catalogue.lib.render.buildGmlFeatures([f], mine)
        .features) {
        built.set(S101_DETAILS, details, true);
        built.set(FISHING_ONLY, fishing, true);
        features.push(built);
      }
    }
    this.source.addFeatures(features);
  }

  /** The catalogue's symbols and colours in the palette of the S-101 charts. */
  private stylist(catalogue: S122Catalogue): Stylist {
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
      const stylist = new catalogue.lib.render.Stylist(catalogue.cat, palette);
      stylist.onPatternReady = () => this.source.changed();
      this.stylistFor = {
        key: catalogue.key,
        base: catalogue.lib.base,
        palette,
        stylist
      };
    }
    return this.stylistFor.stylist;
  }

  private style = (feature: FeatureLike) => {
    const item = feature.get('item') as DrawItem | undefined;
    if (
      feature.get(FISHING_ONLY) === true &&
      !this.s57.options.fishingProtectedAreas
    ) {
      return undefined;
    }
    return item && this.catalogue
      ? this.stylist(this.catalogue).style(item)
      : undefined;
  };
}
