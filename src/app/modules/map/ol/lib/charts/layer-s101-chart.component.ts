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
import { Subscription } from 'rxjs';

import Feature from 'ol/Feature';
import type { FeatureLike } from 'ol/Feature';
import type { EventsKey } from 'ol/events';
import type { Coordinate } from 'ol/coordinate';
import type Layer from 'ol/layer/Layer';
import BaseVectorLayer from 'ol/layer/BaseVector';
import { unByKey } from 'ol/Observable';
import VectorImageLayer from 'ol/layer/VectorImage';
import VectorSource from 'ol/source/Vector';
import type Geometry from 'ol/geom/Geometry';
import type Polygon from 'ol/geom/Polygon';
import { fromExtent } from 'ol/geom/Polygon';
import { Stroke, Style } from 'ol/style';
import { toLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import type { Catalogue, Stylist } from '@dirkwa/s-100/render';
import type { DrawItem } from '@dirkwa/s-100/instructions';

import { MapComponent } from '../map.component';
import { FBChart } from 'src/app/types';
import { chartNightMode } from './chart-night-mode';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import { S57Service } from './s57.service';
import { S100RuntimeService, type S100Lib } from './s100-runtime.service';
import {
  cellsInPanes,
  contextKey,
  dataCoverage,
  largerScaleCoverage,
  outsideCoverage,
  PaneCells,
  type PaneSelection,
  buildInSlices,
  hiddenCellsToDrop,
  isDepthFill,
  portrayCurrent,
  S101Service,
  s101Context,
  s101Palette,
  viewingGroupShown,
  shownGroups,
  type ShownGroups,
  type PaneView,
  type S101CellEntry,
  type S101CellList
} from './s101.service';
import { S101_DETAILS, s101Details, type S101Names } from './s101-details';
import { TaskQueue } from './portrayal-queue';
import { StartRetry } from './start-retry';
import {
  bytesOf,
  FILE_READ_TIMEOUT_MS,
  fetchWithin,
  readList
} from './deadline';

/** A scale minimum this large means the object shows at every scale. */
const NO_SCALE_MINIMUM = 2147483647;

/**
 * Room beyond a feature for its symbols and the catalogue's augmented lines
 * (light sectors reach 26 mm), as the library's `AUGMENTED_RENDER_BUFFER`:
 * the layer is made before the chart provider's library is loaded.
 */
export const S101_RENDER_BUFFER = Math.ceil(30 * (96 / 25.4));

// The property naming the cell a feature was portrayed from, or outlines.
const CELL = 'cell';
const OUTLINE = 'outline';
const OUTLINE_STYLE = new Style({
  stroke: new Stroke({ color: '#7f7f7f', width: 1, lineDash: [6, 4] })
});

/** A cell's extent, drawn where the view is too far out to draw the cell. */
function outlineFeature(cell: S101CellEntry): Feature {
  const outline = new Feature(
    fromExtent(transformExtent(cell.bounds, 'EPSG:4326', 'EPSG:3857'))
  );
  outline.setProperties({ [CELL]: cell.name, [OUTLINE]: true }, true);
  return outline;
}

// Cells out of every pane's view kept for panning back.
const KEEP_HIDDEN_CELLS = 4;

/** Which of the chart's draw items a layer draws. */
type Part = 'all' | 'depthFills' | 'rest';

interface LoadedCell {
  /** Kept to portray the cell again when the settings change. */
  files: Uint8Array[];
  features: Feature[];
  shown: boolean;
  /** Orders the hidden cells: the larger, the more recently hidden. */
  hiddenOrder: number;
  /** The context parameters the features were portrayed with. */
  context: string;
  /** Where the cell has data: a smaller-scale cell gives way to it there. */
  coverage: Polygon[];
}

/** A pane's larger-scale coverage per cell, for one selection and cell state. */
interface PaneCoverage {
  drawn: Set<string>;
  version: number;
  byCell: globalThis.Map<string, Polygon[]>;
}

/** The styles of an item drawn on part of its feature's geometry. */
function onGeometry(styles: Style[], geometry: Geometry): Style[] {
  return styles.map((style) => {
    if (style.getGeometry()) {
      return style;
    }
    const copy = style.clone();
    copy.setGeometry(geometry);
    return copy;
  });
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
  /**
   * Where the depth area fills go, below the S-102 surfaces and the S-104/S-111
   * forecasts (see `chartZIndices`); unset, the chart's one layer draws them.
   */
  protected depthZIndex = input<number | undefined>(undefined);

  private mapComponent = inject(MapComponent);
  private s57 = inject(S57Service);
  private s101 = inject(S101Service);
  private runtime = inject(S100RuntimeService);
  private changeDetectorRef = inject(ChangeDetectorRef);
  private readonly nightMode = chartNightMode();

  private layer?: VectorImageLayer<VectorSource<Feature>>;
  private depthLayer?: VectorImageLayer<VectorSource<Feature>>;
  private source = new VectorSource<Feature>();
  private catalogue?: Catalogue;
  private lib?: S100Lib;
  private stylist?: Stylist;
  private shown: ShownGroups = { other: new Set(), text: new Set() };
  private palette?: string;
  private cells: S101CellEntry[] = [];
  private listUrl = '';
  private loaded = new globalThis.Map<string, LoadedCell | Promise<void>>();
  /** The cells the panes drew at the last update. */
  private wanted = new Set<string>();
  // One cell at a time goes to the portrayal worker, so a cell the view has
  // left while it waited its turn is not portrayed.
  private portrayals = new TaskQueue();
  private hidings = 0;
  private moveKey?: EventsKey;
  private refreshSub?: Subscription;
  private startRetry = new StartRetry();
  // A file that failed is asked for again on a still map too.
  private fileRetry = new StartRetry();
  // Once none of them is failing, the wait starts over and none is due.
  private failedFiles = new Set<string>();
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
  // Each pane's cells; all panes share one source holding the cells any of them draws.
  private paneCells = new WeakMap<Map, PaneCells>();
  /** Counts the changes of which cells are shown, and so of their coverage. */
  private coverageVersion = 0;
  private paneCoverage = new WeakMap<Map, PaneCoverage>();
  // What of each feature is drawn beside a pane's coverage of its cell.
  private kept = new WeakMap<
    Polygon[],
    WeakMap<Feature, Geometry | undefined>
  >();

  constructor() {
    this.changeDetectorRef.detach();
    effect(() => {
      const chart = this.chart();
      const zIndex = this.zIndex();
      const depthZIndex = this.depthZIndex();
      const map = this.mapComponent.getMap();
      if (!map) {
        return;
      }
      if (!this.layer) {
        this.createLayer(map, chart);
      } else if ((chart[1].url ?? '') !== this.listUrl) {
        this.restart(map, chart);
      }
      this.placeDepthFills(map, chart, depthZIndex);
      for (const [layer, z] of [
        [this.layer, zIndex],
        [this.depthLayer, depthZIndex]
      ] as const) {
        if (!layer || z === undefined) {
          continue;
        }
        layer.setZIndex(z);
        layer.setOpacity(chart[1].defaultOpacity ?? 1);
        setChartExtent(layer, chart[1].bounds, map);
      }
    });
    effect(() => {
      this.nightMode();
      untracked(() => this.applyPalette());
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
    if (map) {
      for (const layer of [this.layer, this.depthLayer]) {
        if (layer) {
          map.removeLayer(layer);
        }
      }
      map.render();
    }
  }

  private createLayer(map: Map, chart: FBChart) {
    this.layer = this.newLayer(map, chart, () =>
      this.depthLayer ? 'rest' : 'all'
    );
    map.addLayer(this.layer);
    this.load(map, chart);
  }

  /**
   * Draws the depth area fills in a layer of their own, so S-102 surfaces
   * and S-104/S-111 forecasts lie between them and the rest of the chart,
   * while the chart has a place for them.
   */
  private placeDepthFills(
    map: Map,
    chart: FBChart,
    depthZIndex: number | undefined
  ) {
    if (depthZIndex !== undefined && !this.depthLayer) {
      this.depthLayer = this.newLayer(map, chart, () => 'depthFills');
      map.addLayer(this.depthLayer);
      this.redraw();
    } else if (depthZIndex === undefined && this.depthLayer) {
      map.removeLayer(this.depthLayer);
      this.depthLayer.dispose();
      this.depthLayer = undefined;
      this.redraw();
    }
  }

  private newLayer(
    map: Map,
    chart: FBChart,
    part: () => Part
  ): VectorImageLayer<VectorSource<Feature>> {
    const layer = new VectorImageLayer({
      source: this.source,
      style: (f, res) => this.style(f, res, map, part()),
      imageRatio: 2,
      // Text gives way where it would overlap; symbols never do (s-100 marks
      // them so), as on S-57 charts.
      declutter: true,
      renderBuffer: S101_RENDER_BUFFER,
      properties: {
        [ON_TWIN]: ((twin) => this.addTwin(twin, part)) as OnTwin
      }
    });
    if (chart[1].bounds?.length) {
      layer.setExtent(
        transformExtent(chart[1].bounds, 'EPSG:4326', 'EPSG:3857')
      );
    }
    layer.set('id', chart[0]);
    layer.set('chartId', chart[0]);
    layer.set('chartType', chart[1].type);
    layer.set('chartFormat', chart[1].format);
    return layer;
  }

  /**
   * A copy of the layer in another pane: it draws at that pane's scale, and
   * the cells that pane shows are loaded and kept too.
   */
  private addTwin(twin: Layer, part: () => Part): () => void {
    if (twin instanceof BaseVectorLayer) {
      twin.setStyle((f: FeatureLike, res: number) => {
        const map = twin.getMapInternal();
        return map ? this.style(f, res, map, part()) : undefined;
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
    this.startRetry.reset();
    this.load(map, chart);
  }

  private load(map: Map, chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.startRetry.cancel();
    this.fileRetry.reset();
    this.failedFiles.clear();
    this.start(map, generation).catch((err: unknown) => {
      console.warn(`S-101 chart ${chart[0]}:`, err);
      if (this.current(generation)) {
        this.startRetry.failed(() => this.load(map, chart));
      }
    });
  }

  private current(generation: number): boolean {
    return !this.destroyed && generation === this.generation;
  }

  private async start(map: Map, generation: number) {
    const listUrl = this.listUrl;
    const { list, url: readFrom } = await readList<S101CellList>(
      listUrl,
      'cell list'
    );
    if (!this.current(generation)) {
      return;
    }
    const [catalogue, lib] = await Promise.all([
      this.s101.catalogue(
        new URL(list.catalogue ?? 'catalogue', listUrl).href,
        list.runtime?.version
      ),
      this.runtime.lib(readFrom, list.runtime)
    ]);
    if (!this.current(generation)) {
      return;
    }
    this.startRetry.started();
    this.lib = lib;
    this.cells = list.cells;
    this.source.addFeatures(list.cells.map(outlineFeature));
    this.catalogue = catalogue;
    this.palette = undefined;
    this.applyPalette();
    this.moveKey = map.on('moveend', () => this.update());
    this.shown = shownGroups(this.s57.options);
    // The S-57 settings (depths, shades, boundaries, layers) apply to S-101 too.
    this.refreshSub = this.s57.refresh.subscribe(() => {
      this.shown = shownGroups(this.s57.options);
      this.applyPalette();
      this.redraw();
      void this.portrayAgain();
    });
    this.update();
  }

  /** A palette changes only the styles: the cells are not portrayed again. */
  private applyPalette() {
    if (!this.catalogue || !this.lib) {
      return;
    }
    const palette = s101Palette(
      this.s57.options.s101Palette,
      this.nightMode(),
      this.catalogue.palettes
    );
    if (this.palette === palette) {
      return;
    }
    this.palette = palette;
    this.stylist = new this.lib.render.Stylist(this.catalogue, palette);
    this.stylist.onPatternReady = () => this.redraw();
    this.redraw();
  }

  private redraw() {
    this.layer?.changed();
    this.depthLayer?.changed();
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
    const scale = this.lib
      ? this.lib.render.scaleAt(resolution, toLonLat(center ?? [0, 0])[1])
      : Infinity;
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

  /** The cells `map` draws, and those it outlines (see `cellsInView`). */
  private selectionIn(map: Map, resolution: number): PaneSelection {
    const view = map.getView();
    return this.cellsOf(map).get(
      this.cells,
      {
        resolution,
        center: view.getCenter(),
        size: map.getSize(),
        rotation: view.getRotation()
      },
      () => this.paneView(map)
    );
  }

  private cellsOf(map: Map): PaneCells {
    let cells = this.paneCells.get(map);
    if (!cells) {
      cells = new PaneCells();
      this.paneCells.set(map, cells);
    }
    return cells;
  }

  /** Draws again where a pane's cells changed since the last update. */
  private redrawChangedPanes() {
    let changed = false;
    for (const map of this.paneMaps()) {
      const resolution = map.getView().getResolution();
      if (
        resolution &&
        this.cellsOf(map).changedSinceLastCheck(
          this.selectionIn(map, resolution)
        )
      ) {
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
    this.wanted = wanted;
    for (const cell of this.cells) {
      const entry = this.loaded.get(cell.name);
      if (wanted.has(cell.name) && !entry) {
        this.loaded.set(cell.name, this.loadCell(cell));
      } else if (entry && !(entry instanceof Promise)) {
        this.show(entry, wanted.has(cell.name));
      }
    }
    this.redrawChangedPanes();
    this.dropHiddenCells();
  }

  private dropHiddenCells() {
    const cells = [...this.loaded].flatMap(([name, entry]) =>
      entry instanceof Promise ? [] : [{ name, ...entry }]
    );
    for (const name of hiddenCellsToDrop(cells, KEEP_HIDDEN_CELLS)) {
      this.loaded.delete(name);
    }
  }

  private async loadCell(cell: S101CellEntry) {
    const generation = this.generation;
    const listUrl = this.listUrl;
    // Panning back loads a cell left out here again.
    const stillWanted = () =>
      this.current(generation) && this.wanted.has(cell.name);
    try {
      const files = await Promise.all(
        cell.files.map(async (file) => {
          return fetchWithin(
            new URL(file, listUrl).href,
            FILE_READ_TIMEOUT_MS,
            file,
            (res) => bytesOf(res, file)
          );
        })
      );
      const portrayed = stillWanted()
        ? await this.portrayCell(files, cell.name, stillWanted)
        : undefined;
      if (!this.current(generation)) {
        return;
      }
      if (!portrayed) {
        this.loaded.delete(cell.name);
        return;
      }
      const { features, context, coverage } = portrayed;
      const entry: LoadedCell = {
        files,
        features,
        shown: false,
        hiddenOrder: 0,
        context,
        coverage
      };
      this.loaded.set(cell.name, entry);
      this.fileLoaded(cell.name);
      this.show(entry, this.wanted.has(cell.name));
      this.update();
    } catch (err) {
      if (this.current(generation)) {
        this.loaded.delete(cell.name);
        this.failedFiles.add(cell.name);
        this.fileRetry.failedInRound(() => this.update());
      }
      console.warn(`S-101 cell ${cell.name}:`, err);
    }
  }

  private fileLoaded(name: string) {
    if (this.failedFiles.delete(name) && this.failedFiles.size === 0) {
      this.fileRetry.reset();
    }
  }

  private contextParams() {
    return this.catalogue
      ? s101Context(this.catalogue.context, this.s57.options)
      : [];
  }

  /**
   * The cell's features, portrayed in the current settings; undefined
   * where `wanted` says, when the cell's turn comes, it is no longer needed.
   */
  private async portrayCell(
    files: Uint8Array[],
    cellName: string,
    wanted: () => boolean = () => true
  ): Promise<
    { features: Feature[]; context: string; coverage: Polygon[] } | undefined
  > {
    const catalogue = this.catalogue;
    const lib = this.lib;
    if (!catalogue || !lib) {
      return { features: [], context: '', coverage: [] };
    }
    const names = (catalogue as Catalogue & { names?: S101Names }).names;
    // Building yields to the page too, so a settings change while it runs
    // starts the portrayal again, as one while the worker runs does.
    const { result, key } = await portrayCurrent(
      () => this.contextParams(),
      async (params) => {
        // The worker takes the bytes it is sent, so it gets copies.
        const portrayed = await this.portrayals.runIfWanted(wanted, () =>
          this.s101.portray(
            lib,
            catalogue,
            files.map((f) => f.slice()),
            params
          )
        );
        if (!portrayed) {
          return undefined;
        }
        const features = await buildInSlices(portrayed.instructions, (one) => {
          const [id] = one.keys();
          const details = s101Details(portrayed.ds, Number(id), names);
          const { features } = lib.render.buildFeatures(portrayed.ds, one);
          for (const f of features) {
            f.set(S101_DETAILS, details, true);
            f.set(CELL, cellName, true);
          }
          return features;
        });
        const coverage = dataCoverage(
          portrayed.ds,
          (instructions) =>
            lib.render.buildFeatures(portrayed.ds, instructions).features
        );
        return { features, coverage };
      }
    );
    return result ? { ...result, context: key } : undefined;
  }

  private show(entry: LoadedCell, shown: boolean) {
    if (entry.shown === shown) {
      return;
    }
    entry.shown = shown;
    this.coverageVersion++;
    if (shown) {
      this.source.addFeatures(entry.features);
    } else {
      entry.hiddenOrder = ++this.hidings;
      this.source.removeFeatures(entry.features);
    }
  }

  /**
   * Portrays the loaded cells again where the settings changed. A cell that
   * fails keeps what it shows and is tried again on the next change; cells
   * still loading check the settings themselves when they finish.
   */
  private async portrayAgain() {
    const generation = this.generation;
    for (const [name, entry] of [...this.loaded]) {
      // A replaced list's cells never go to its successor's runtime.
      if (!this.current(generation)) {
        return;
      }
      if (
        entry instanceof Promise ||
        entry.context === contextKey(this.contextParams())
      ) {
        continue;
      }
      try {
        const portrayed = await this.portrayCell(entry.files, name);
        if (!this.current(generation)) {
          return;
        }
        if (!portrayed || this.loaded.get(name) !== entry) {
          continue;
        }
        const { features, context, coverage } = portrayed;
        if (entry.shown) {
          this.source.removeFeatures(entry.features);
          this.source.addFeatures(features);
        }
        entry.features = features;
        entry.context = context;
        entry.coverage = coverage;
        this.coverageVersion++;
      } catch (err) {
        console.warn('S-101 cell portrayal:', err);
      }
    }
  }

  private style(f: FeatureLike, resolution: number, map: Map, part: Part) {
    const selection = this.selectionIn(map, resolution);
    const cell = f.get(CELL) as string;
    if (f.get(OUTLINE)) {
      return part !== 'depthFills' && selection.outlined.has(cell)
        ? OUTLINE_STYLE
        : undefined;
    }
    if (!selection.drawn.has(cell)) {
      return undefined;
    }
    const geometry = this.drawnGeometry(f as Feature, cell, map, selection);
    if (!geometry) {
      return undefined;
    }
    const item = f.get('item') as DrawItem;
    if (
      part !== 'all' &&
      isDepthFill(f.get('code') as string, item.kind) !==
        (part === 'depthFills')
    ) {
      return undefined;
    }
    if (!this.stylist || !viewingGroupShown(item.viewingGroups, this.shown)) {
      return undefined;
    }
    if (
      item.scaleMinimum !== undefined &&
      item.scaleMinimum < NO_SCALE_MINIMUM &&
      this.viewScale(map, resolution) > item.scaleMinimum
    ) {
      return undefined;
    }
    const styles = this.stylist.style(item);
    return geometry === f.getGeometry() ? styles : onGeometry(styles, geometry);
  }

  /**
   * What of a feature `map` draws: where a larger-scale cell it draws has
   * data, a smaller-scale cell's feature gives way to it, as on an ECDIS.
   */
  private drawnGeometry(
    f: Feature,
    cell: string,
    map: Map,
    selection: PaneSelection
  ): Geometry | undefined {
    const geometry = f.getGeometry();
    const areas = this.coverageIn(map, selection).get(cell);
    if (!geometry || !areas) {
      return geometry;
    }
    let kept = this.kept.get(areas);
    if (!kept) {
      kept = new WeakMap();
      this.kept.set(areas, kept);
    }
    if (kept.has(f)) {
      return kept.get(f);
    }
    const drawn = outsideCoverage(geometry, areas);
    kept.set(f, drawn);
    return drawn;
  }

  private coverageIn(
    map: Map,
    selection: PaneSelection
  ): globalThis.Map<string, Polygon[]> {
    const cached = this.paneCoverage.get(map);
    // A pane's selection is worked out anew whenever its view moves; the
    // coverage, and so what each feature keeps, only when its cells change.
    if (
      cached?.version === this.coverageVersion &&
      cached.drawn.size === selection.drawn.size &&
      [...cached.drawn].every((name) => selection.drawn.has(name))
    ) {
      return cached.byCell;
    }
    const byCell = largerScaleCoverage(this.cells, selection.drawn, (name) => {
      const entry = this.loaded.get(name);
      return entry && !(entry instanceof Promise) && entry.shown
        ? entry.coverage
        : undefined;
    });
    this.paneCoverage.set(map, {
      drawn: selection.drawn,
      version: this.coverageVersion,
      byCell
    });
    return byCell;
  }
}
