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

import type Feature from 'ol/Feature';
import type { FeatureLike } from 'ol/Feature';
import type { EventsKey } from 'ol/events';
import type { Coordinate } from 'ol/coordinate';
import type Layer from 'ol/layer/Layer';
import BaseVectorLayer from 'ol/layer/BaseVector';
import { unByKey } from 'ol/Observable';
import VectorImageLayer from 'ol/layer/VectorImage';
import VectorSource from 'ol/source/Vector';
import { toLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import {
  AUGMENTED_RENDER_BUFFER,
  buildFeatures,
  scaleAt,
  Stylist
} from '@dirkwa/s-100/render';
import type { Catalogue } from '@dirkwa/s-100/render';
import type { DrawItem } from '@dirkwa/s-100/instructions';

import { MapComponent } from '../map.component';
import { FBChart } from 'src/app/types';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import { S57Service } from './s57.service';
import {
  cellsInPanes,
  cellsInView,
  contextKey,
  portrayCurrent,
  otherGroupsShown,
  S101Service,
  s101Context,
  viewingGroupShown,
  type PaneView,
  type S101CellEntry,
  type S101CellList
} from './s101.service';

/** Viewing groups from this one up hold information, not chart objects. */
const INFORMATION_GROUPS = 90000;
/** A scale minimum this large means the object shows at every scale. */
const NO_SCALE_MINIMUM = 2147483647;

// The property naming the cell a feature was portrayed from.
const CELL = 'cell';

interface LoadedCell {
  /** Kept to portray the cell again when the settings change. */
  files: Uint8Array[];
  features: Feature[];
  shown: boolean;
  /** The context parameters the features were portrayed with. */
  context: string;
}

// ** Freeboard S-101 Chart: cells portrayed with the IHO catalogue **
@Component({
  selector: 'ol-map > fb-s101-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S101ChartLayerComponent implements OnDestroy {
  protected chart = input.required<FBChart>();
  protected zIndex = input.required<number>();

  private mapComponent = inject(MapComponent);
  private s57 = inject(S57Service);
  private s101 = inject(S101Service);
  private changeDetectorRef = inject(ChangeDetectorRef);

  private layer?: VectorImageLayer<VectorSource<Feature>>;
  private source = new VectorSource<Feature>();
  private catalogue?: Catalogue;
  private stylist?: Stylist;
  /** The viewing groups of the Other display category drawn. */
  private otherShown = new Set<number>();
  private cells: S101CellEntry[] = [];
  private listUrl = '';
  private loaded = new globalThis.Map<string, LoadedCell | Promise<void>>();
  private moveKey?: EventsKey;
  private refreshSub?: Subscription;
  private destroyed = false;
  /** Counts the loads of a cell list, so results of an earlier list are dropped. */
  private generation = 0;
  /** The layer's copies in other map panes (the split view's second pane). */
  private twins = new Set<Layer>();
  // Each map's scale is worked out once per resolution and view centre, not per feature.
  private scales = new WeakMap<
    Map,
    { resolution: number; center: Coordinate | undefined; scale: number }
  >();
  // The cells each pane draws, worked out once per view the same way. All
  // panes share one source holding the cells any of them draws.
  private paneCells = new WeakMap<
    Map,
    {
      cells: S101CellEntry[];
      resolution: number;
      center: Coordinate | undefined;
      size: number[] | undefined;
      rotation: number;
      names: Set<string>;
    }
  >();
  // The cells each pane drew at the last update; a pane whose cells change
  // must draw again even when the shared source stays the same.
  private drawnAtUpdate = new WeakMap<Map, Set<string>>();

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
    this.refreshSub?.unsubscribe();
    const map = this.mapComponent.getMap();
    if (this.layer && map) {
      map.removeLayer(this.layer);
      map.render();
    }
  }

  private createLayer(map: Map, chart: FBChart) {
    this.layer = new VectorImageLayer({
      source: this.source,
      style: (f, res) => this.style(f, res, map),
      imageRatio: 2,
      // Text gives way where it would overlap; symbols never do (s-100 marks
      // them so), as on S-57 charts.
      declutter: true,
      renderBuffer: AUGMENTED_RENDER_BUFFER,
      properties: { [ON_TWIN]: ((twin) => this.addTwin(twin)) as OnTwin }
    });
    if (chart[1].bounds?.length) {
      this.layer.setExtent(
        transformExtent(chart[1].bounds, 'EPSG:4326', 'EPSG:3857')
      );
    }
    this.layer.set('id', chart[0]);
    this.layer.set('chartId', chart[0]);
    this.layer.set('chartType', chart[1].type);
    this.layer.set('chartFormat', chart[1].format);
    map.addLayer(this.layer);
    this.load(map, chart);
  }

  /**
   * A copy of the layer in another pane: it draws at that pane's scale, and
   * the cells that pane shows are loaded and kept too.
   */
  private addTwin(twin: Layer): () => void {
    if (twin instanceof BaseVectorLayer) {
      twin.setStyle((f: FeatureLike, res: number) => {
        const map = twin.getMapInternal();
        return map ? this.style(f, res, map) : undefined;
      });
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
      this.update();
    };
  }

  /** The chart now lists its cells elsewhere: drops what came from the old list. */
  private restart(map: Map, chart: FBChart) {
    if (this.moveKey) {
      unByKey(this.moveKey);
      this.moveKey = undefined;
    }
    this.refreshSub?.unsubscribe();
    this.refreshSub = undefined;
    this.source.clear();
    this.loaded.clear();
    this.cells = [];
    this.load(map, chart);
  }

  private load(map: Map, chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.start(map, generation).catch((err: unknown) => {
      console.warn(`S-101 chart ${chart[0]}:`, err);
    });
  }

  private current(generation: number): boolean {
    return !this.destroyed && generation === this.generation;
  }

  private async start(map: Map, generation: number) {
    const listUrl = this.listUrl;
    const res = await fetch(listUrl);
    if (!res.ok) {
      throw new Error(`cell list: HTTP ${res.status}`);
    }
    const list = (await res.json()) as S101CellList;
    const catalogue = await this.s101.catalogue(
      new URL(list.catalogue ?? 'catalogue', listUrl).href
    );
    if (!this.current(generation)) {
      return;
    }
    this.cells = list.cells;
    this.catalogue = catalogue;
    this.stylist = new Stylist(this.catalogue, 'Day');
    this.stylist.onPatternReady = () => this.layer?.changed();
    this.moveKey = map.on('moveend', () => this.update());
    this.otherShown = otherGroupsShown(this.s57.options.otherLayers);
    // The S-57 settings (depths, shades, boundaries, layers) apply to S-101 too.
    this.refreshSub = this.s57.refresh.subscribe(() => {
      this.otherShown = otherGroupsShown(this.s57.options.otherLayers);
      this.redraw();
      void this.portrayAgain();
    });
    this.update();
  }

  private redraw() {
    this.layer?.changed();
    for (const twin of this.twins) {
      twin.changed();
    }
  }

  private viewScale(map: Map, resolution: number): number {
    const center = map.getView().getCenter();
    const cached = this.scales.get(map);
    if (cached?.resolution === resolution && cached.center === center) {
      return cached.scale;
    }
    const scale = scaleAt(resolution, toLonLat(center ?? [0, 0])[1]);
    this.scales.set(map, { resolution, center, scale });
    return scale;
  }

  /** What each pane showing the layer sees: the main map and its twins' maps. */
  private paneViews(): PaneView[] {
    return this.paneMaps().flatMap((map) => {
      const pane = this.paneView(map);
      return pane ? [pane] : [];
    });
  }

  private paneMaps(): Map[] {
    return [
      this.mapComponent.getMap(),
      ...[...this.twins].map((t) => t.getMapInternal())
    ].filter((map): map is Map => !!map);
  }

  private paneView(map: Map): PaneView | undefined {
    const view = map.getView();
    const res = view.getResolution();
    const size = map.getSize();
    if (!res || !size) {
      return undefined;
    }
    const extent = transformExtent(
      view.calculateExtent(size),
      'EPSG:3857',
      'EPSG:4326'
    );
    return { extent, scale: this.viewScale(map, res) };
  }

  /** The cells `map` draws (see `cellsInView`). */
  private cellsDrawnIn(map: Map, resolution: number): Set<string> {
    const center = map.getView().getCenter();
    const size = map.getSize();
    const rotation = map.getView().getRotation();
    const cached = this.paneCells.get(map);
    if (
      cached?.cells === this.cells &&
      cached.resolution === resolution &&
      cached.center === center &&
      cached.size === size &&
      cached.rotation === rotation
    ) {
      return cached.names;
    }
    const pane = this.paneView(map);
    const names = new Set(
      pane
        ? cellsInView(this.cells, pane.extent, pane.scale).map((c) => c.name)
        : []
    );
    this.paneCells.set(map, {
      cells: this.cells,
      resolution,
      center,
      size,
      rotation,
      names
    });
    return names;
  }

  /** Draws again where a pane's cells changed since the last update. */
  private redrawChangedPanes() {
    let changed = false;
    for (const map of this.paneMaps()) {
      const resolution = map.getView().getResolution();
      if (!resolution) {
        continue;
      }
      const names = this.cellsDrawnIn(map, resolution);
      const before = this.drawnAtUpdate.get(map);
      if (
        !before ||
        before.size !== names.size ||
        [...names].some((n) => !before.has(n))
      ) {
        this.drawnAtUpdate.set(map, names);
        changed = true;
      }
    }
    if (changed) {
      this.redraw();
    }
  }

  /** Shows the cells any pane needs, loading those not loaded yet. */
  private update() {
    if (!this.catalogue || this.destroyed) {
      return;
    }
    const wanted = new Set(
      cellsInPanes(this.cells, this.paneViews()).map((c) => c.name)
    );
    for (const cell of this.cells) {
      const entry = this.loaded.get(cell.name);
      if (wanted.has(cell.name) && !entry) {
        this.loaded.set(cell.name, this.loadCell(cell, wanted));
      } else if (entry && !(entry instanceof Promise)) {
        this.show(entry, wanted.has(cell.name));
      }
    }
    this.redrawChangedPanes();
  }

  private async loadCell(cell: S101CellEntry, wanted: Set<string>) {
    const generation = this.generation;
    const listUrl = this.listUrl;
    try {
      const files = await Promise.all(
        cell.files.map(async (file) => {
          const res = await fetch(new URL(file, listUrl).href);
          if (!res.ok) {
            throw new Error(`${file}: HTTP ${res.status}`);
          }
          return new Uint8Array(await res.arrayBuffer());
        })
      );
      const { features, context } = await this.portrayCell(files, cell.name);
      if (!this.current(generation)) {
        return;
      }
      const entry: LoadedCell = { files, features, shown: false, context };
      this.loaded.set(cell.name, entry);
      this.show(entry, wanted.has(cell.name));
      this.update();
    } catch (err) {
      if (this.current(generation)) {
        this.loaded.delete(cell.name);
      }
      console.warn(`S-101 cell ${cell.name}:`, err);
    }
  }

  private contextParams() {
    return this.catalogue
      ? s101Context(this.catalogue.context, this.s57.options)
      : [];
  }

  private async portrayCell(
    files: Uint8Array[],
    cellName: string
  ): Promise<{ features: Feature[]; context: string }> {
    const catalogue = this.catalogue;
    if (!catalogue) {
      return { features: [], context: '' };
    }
    const { result, key } = await portrayCurrent(
      () => this.contextParams(),
      // The worker takes the bytes it is sent, so it gets copies.
      (params) =>
        this.s101.portray(
          catalogue,
          files.map((f) => f.slice()),
          params
        )
    );
    const { features } = buildFeatures(result.ds, result.instructions);
    for (const f of features) {
      f.set(CELL, cellName, true);
    }
    return { features, context: key };
  }

  private show(entry: LoadedCell, shown: boolean) {
    if (entry.shown === shown) {
      return;
    }
    entry.shown = shown;
    if (shown) {
      this.source.addFeatures(entry.features);
    } else {
      for (const f of entry.features) {
        this.source.removeFeature(f);
      }
    }
  }

  /**
   * Portrays the loaded cells again where the settings changed. A cell that
   * fails keeps what it shows and is tried again on the next change; cells
   * still loading check the settings themselves when they finish.
   */
  private async portrayAgain() {
    const generation = this.generation;
    for (const [name, entry] of [...this.loaded.entries()]) {
      if (
        entry instanceof Promise ||
        entry.context === contextKey(this.contextParams())
      ) {
        continue;
      }
      try {
        const { features, context } = await this.portrayCell(entry.files, name);
        if (!this.current(generation)) {
          return;
        }
        const shown = entry.shown;
        this.show(entry, false);
        entry.features = features;
        entry.context = context;
        this.show(entry, shown);
      } catch (err) {
        console.warn('S-101 cell portrayal:', err);
      }
    }
  }

  private style(f: FeatureLike, resolution: number, map: Map) {
    const item = f.get('item') as DrawItem;
    if (
      !this.stylist ||
      item.viewingGroups.some((g) => g >= INFORMATION_GROUPS) ||
      !viewingGroupShown(item.viewingGroups, this.otherShown)
    ) {
      return undefined;
    }
    if (!this.cellsDrawnIn(map, resolution).has(f.get(CELL) as string)) {
      return undefined;
    }
    if (
      item.scaleMinimum !== undefined &&
      item.scaleMinimum < NO_SCALE_MINIMUM &&
      this.viewScale(map, resolution) > item.scaleMinimum
    ) {
      return undefined;
    }
    return this.stylist.style(item);
  }
}
