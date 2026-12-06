import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  input,
  OnDestroy
} from '@angular/core';
import { Subscription } from 'rxjs';

import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import type { EventsKey } from 'ol/events';
import type Layer from 'ol/layer/Layer';
import LayerGroup from 'ol/layer/Group';
import ImageLayer from 'ol/layer/Image';
import VectorLayer from 'ol/layer/Vector';
import BaseVectorLayer from 'ol/layer/BaseVector';
import ImageStatic from 'ol/source/ImageStatic';
import VectorSource from 'ol/source/Vector';
import { Stroke, Style } from 'ol/style';
import { unByKey } from 'ol/Observable';
import { fromLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import { depthContour, depthImage, gridExtent } from '@dirkwa/s-100/depth';
import type { S102Grid } from '@dirkwa/s-100/s102';

import { FBChart } from 'src/app/types';
import { MapComponent } from '../map.component';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import { S57Service } from './s57.service';
import {
  datasetsInViews,
  depthContours,
  depthPalette,
  depthSettingsKey,
  S102Service,
  type S102DatasetEntry,
  type S102DatasetList
} from './s102.service';
import { adjustedDepths, WaterLevelService } from './water-level.service';

const SAFETY_CONTOUR_WIDTH = 2;

interface LoadedDataset {
  grids: S102Grid[];
  verticalDatum: number;
  images: ImageLayer<ImageStatic>[];
  contour: Feature[];
  /** The depth settings and water levels the images and the contour were drawn with. */
  drawn: string;
}

// ** Freeboard S-102 Chart: depth grids in the depth shades, with the safety contour **
@Component({
  selector: 'ol-map > fb-s102-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S102ChartLayerComponent implements OnDestroy {
  protected chart = input.required<FBChart>();
  protected zIndex = input.required<number>();

  private mapComponent = inject(MapComponent);
  private s57 = inject(S57Service);
  private s102 = inject(S102Service);
  private waterLevels = inject(WaterLevelService);
  private changeDetectorRef = inject(ChangeDetectorRef);

  private group?: LayerGroup;
  private contourSource = new VectorSource<Feature>();
  private contourLayer?: VectorLayer<VectorSource<Feature>>;
  private contourStyle?: Style;
  private datasets: S102DatasetEntry[] = [];
  private listUrl = '';
  private loaded = new globalThis.Map<string, LoadedDataset | Promise<void>>();
  private moveKey?: EventsKey;
  private refreshSub?: Subscription;
  private waterLevelSub?: Subscription;
  private destroyed = false;
  /** Counts the loads of a dataset list, so results of an earlier list are dropped. */
  private generation = 0;
  /** The contour layer's copies in other map panes (the split view's second pane). */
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
      if (!this.group) {
        this.createLayers(map, chart);
      } else if ((chart[1].url ?? '') !== this.listUrl) {
        this.restart(map, chart);
      }
      this.group?.setZIndex(zIndex);
      this.group?.setOpacity(chart[1].defaultOpacity ?? 1);
      if (this.group) {
        setChartExtent(this.group, chart[1].bounds, map);
      }
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.moveKey) {
      unByKey(this.moveKey);
    }
    this.refreshSub?.unsubscribe();
    this.waterLevelSub?.unsubscribe();
    const map = this.mapComponent.getMap();
    if (this.group && map) {
      map.removeLayer(this.group);
      map.render();
    }
  }

  private createLayers(map: Map, chart: FBChart) {
    this.contourLayer = new VectorLayer({
      source: this.contourSource,
      style: () => this.contourStyle,
      properties: { [ON_TWIN]: ((twin) => this.addTwin(twin)) as OnTwin }
    });
    this.group = new LayerGroup({ layers: [this.contourLayer] });
    this.group.set('id', chart[0]);
    this.group.set('chartId', chart[0]);
    this.group.set('chartType', chart[1].type);
    this.group.set('chartFormat', chart[1].format);
    map.addLayer(this.group);
    // The depth shades' colours come from the S-57 colour table.
    this.s57.fetchSymbols();
    this.refreshSub = this.s57.refresh.subscribe(() => this.drawAgain());
    this.waterLevelSub = this.waterLevels.changed.subscribe(() =>
      this.drawAgain()
    );
    this.moveKey = map.on('moveend', () => this.update());
    this.load(chart);
  }

  /** A copy of the contour in another pane: the datasets that pane shows are loaded too. */
  private addTwin(twin: Layer): () => void {
    if (twin instanceof BaseVectorLayer) {
      twin.setStyle(() => this.contourStyle);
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
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        this.remove(entry);
      }
    }
    this.loaded.clear();
    this.datasets = [];
    this.load(chart);
    map.render();
  }

  private load(chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.start(generation).catch((err: unknown) => {
      console.warn(`S-102 chart ${chart[0]}:`, err);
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
    const list = (await res.json()) as S102DatasetList;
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

  /** Loads the datasets any pane shows that are not loaded yet. */
  private update() {
    if (this.destroyed) {
      return;
    }
    for (const d of datasetsInViews(this.datasets, this.paneExtents())) {
      if (!this.loaded.has(d.name)) {
        this.loaded.set(d.name, this.loadDataset(d));
      }
    }
  }

  private async loadDataset(dataset: S102DatasetEntry) {
    const generation = this.generation;
    try {
      const res = await fetch(new URL(dataset.file, this.listUrl).href);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const { grids, verticalDatum } = await this.s102.read(
        new Uint8Array(await res.arrayBuffer())
      );
      if (!this.current(generation)) {
        return;
      }
      const entry: LoadedDataset = {
        grids,
        verticalDatum,
        images: [],
        contour: [],
        drawn: ''
      };
      this.loaded.set(dataset.name, entry);
      this.draw(entry);
    } catch (err) {
      if (this.current(generation)) {
        this.loaded.delete(dataset.name);
      }
      console.warn(`S-102 dataset ${dataset.name}:`, err);
    }
  }

  /** Draws the loaded datasets again where the depth settings changed. */
  private drawAgain() {
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise)) {
        this.draw(entry);
      }
    }
  }

  /**
   * Draws a dataset in the current depth settings. Until the S-57 colour
   * table is loaded nothing is drawn; its loading draws again.
   */
  private draw(entry: LoadedDataset) {
    const settings = this.s57.options;
    const palette = depthPalette((name) => this.s57.getColor(name));
    const contourColor = this.s57.getColor('DEPSC');
    if (!palette || !contourColor) {
      return;
    }
    // Depths as the water stands, where an S-104 chart on the map shows its level.
    const depths = entry.grids.map((grid) =>
      settings.waterLevelAdjustment
        ? adjustedDepths(grid, entry.verticalDatum, this.waterLevels.list())
        : undefined
    );
    const key = `${depthSettingsKey(settings)}|${
      depths.some((d) => d) ? this.waterLevels.version : ''
    }`;
    if (entry.drawn === key) {
      return;
    }
    this.contourStyle = new Style({
      stroke: new Stroke({ color: contourColor, width: SAFETY_CONTOUR_WIDTH })
    });
    this.remove(entry);
    const contours = depthContours(settings);
    const twoShades = settings.colors === 2;
    const grids = entry.grids.map((grid, i) => {
      const depth = depths[i];
      return depth ? { ...grid, depth } : grid;
    });
    entry.images = grids.map((grid) => {
      const layer = new ImageLayer({
        source: new ImageStatic({
          url: imageUrl(grid, contours, palette, twoShades),
          imageExtent: gridExtent(grid),
          projection: 'EPSG:4326',
          // Each pixel is a grid node: blending neighbours would blur the shades' edges.
          interpolate: false
        })
      });
      this.group?.getLayers().insertAt(0, layer);
      return layer;
    });
    entry.contour = grids.flatMap((grid) =>
      depthContour(grid, contours.safety).map(
        (line) => new Feature(new LineString(line.map((p) => fromLonLat(p))))
      )
    );
    this.contourSource.addFeatures(entry.contour);
    entry.drawn = key;
  }

  private remove(entry: LoadedDataset) {
    for (const layer of entry.images) {
      this.group?.getLayers().remove(layer);
      layer.dispose();
    }
    for (const f of entry.contour) {
      this.contourSource.removeFeature(f);
    }
    entry.images = [];
    entry.contour = [];
  }
}

function imageUrl(
  grid: S102Grid,
  contours: ReturnType<typeof depthContours>,
  palette: Record<string, string>,
  twoShades: boolean
): string {
  const image = depthImage(grid, contours, palette, twoShades);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas
    .getContext('2d')
    ?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvas.toDataURL();
}
