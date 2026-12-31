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
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj';
import type Map from 'ol/Map';

import type { CoverageLookup } from '@dirkwa/s-100/instructions';
import type { Catalogue } from '@dirkwa/s-100/render';

import { FBChart } from 'src/app/types';
import { MapComponent } from '../map.component';
import { chartNightMode } from './chart-night-mode';
import { setChartExtent } from './chart-utils';
import { ON_TWIN, type OnTwin } from '../util';
import { S57Service } from './s57.service';
import { S100RuntimeService, type S100Lib } from './s100-runtime.service';
import {
  cellsInPanes,
  contextKey,
  hiddenCellsToDrop,
  type PaneView,
  S101Service,
  s101Context,
  s101Palette
} from './s101.service';
import { TaskQueue } from './portrayal-queue';
import {
  depthSettingsKey,
  S102Service,
  surfaceIndex,
  type S102DatasetEntry,
  type S102DatasetList,
  type SurfaceHandle,
  type SurfaceImage
} from './s102.service';
import { levelsReaching, type GridShape } from './s102-drawing';
import { WaterLevelService } from './water-level.service';
import { StartRetry } from './start-retry';
import {
  bytesOf,
  FILE_READ_TIMEOUT_MS,
  fetchWithin,
  readList
} from './deadline';

const SAFETY_CONTOUR_WIDTH = 2;

// Datasets out of every pane's view kept for panning back.
const KEEP_HIDDEN_DATASETS = 4;

// A dataset whose read or drawing failed is tried again at once; failing
// again before it drew, it waits this long, moves of the map or not, so one
// that fails (or fails the worker) every time cannot do so over and over.
const RETRY_BACKOFF_MS = 60_000;

// The layer property naming the largest display scale of a surface's dataset.
const MAXIMUM_DISPLAY_SCALE = 'maximumDisplayScale';

interface LoadedDataset {
  name: string;
  /** Names the dataset in the S-102 worker, which keeps its depths. */
  handle: SurfaceHandle;
  grids: GridShape[];
  verticalDatum: number;
  /** Orders the surfaces: those for smaller scales lie under those for larger. */
  maximumDisplayScale: number;
  images: ImageLayer<ImageStatic>[];
  /** What the images show, kept to give their memory back. */
  drawings: SurfaceImage[];
  contour: Feature[];
  /**
   * The depth settings and water levels of the last drawing asked for; the
   * images and the contour follow once the worker has drawn it.
   */
  drawn: string;
  /** Counts the drawings asked for. */
  requests: number;
  /** The drawing on the map; an older one arriving later is dropped. */
  placed: number;
  /**
   * The water level withdrawals counted when the drawing on the map was
   * asked for, if it shows depths at a water level.
   */
  placedWithdrawals?: number;
  /**
   * Whether the worker draws the dataset now. It draws one drawing of a
   * dataset at a time; one asked for meanwhile waits in `next`, replacing
   * any that waited before it.
   */
  drawing: boolean;
  next?: () => void;
  shown: boolean;
  /** Orders the hidden datasets: the larger, the more recently hidden. */
  hiddenOrder: number;
}

// ** Freeboard S-102 Chart: depth grids as the S-102 portrayal catalogue shades them, with the safety contour **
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
  private s101 = inject(S101Service);
  private runtime = inject(S100RuntimeService);
  private waterLevels = inject(WaterLevelService);
  private changeDetectorRef = inject(ChangeDetectorRef);
  private readonly nightMode = chartNightMode();

  private group?: LayerGroup;
  private contourSource = new VectorSource<Feature>();
  private contourLayer?: VectorLayer<VectorSource<Feature>>;
  private contourStyle?: Style;
  private datasets: S102DatasetEntry[] = [];
  private listUrl = '';
  private catalogue?: { url: string; cat: Catalogue; lib: S100Lib };
  /** The depth shades the catalogue gave for the context parameters keyed. */
  private lookups?: { key: string; lookups: CoverageLookup[] };
  private loaded = new globalThis.Map<string, LoadedDataset | Promise<void>>();
  /** The datasets the panes showed at the last update. */
  private wanted = new Set<string>();
  private hidings = 0;
  private failures = new globalThis.Map<
    string,
    { count: number; at: number }
  >();
  private retryTimer?: { at: number; handle: ReturnType<typeof setTimeout> };
  private startRetry = new StartRetry();
  // Depth shades whose rules failed are asked for again on a still map too.
  private lookupRetry = new StartRetry();
  // One dataset at a time is read, so those the view has left by their turn are not.
  private reads = new TaskQueue();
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
    effect(() => {
      this.nightMode();
      untracked(() => this.drawAgain());
    });
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.moveKey) {
      unByKey(this.moveKey);
    }
    this.refreshSub?.unsubscribe();
    this.waterLevelSub?.unsubscribe();
    clearTimeout(this.retryTimer?.handle);
    this.startRetry.cancel();
    this.lookupRetry.cancel();
    this.releaseAll();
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
    // The S-57 settings carry the mariner's contours and the S-101 palette.
    this.refreshSub = this.s57.refresh.subscribe(() => this.drawAgain());
    this.waterLevelSub = this.waterLevels.changed.subscribe(() => {
      this.dropWithdrawnLevels();
      this.drawAgain();
    });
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
      this.update();
    };
  }

  /** The chart now lists its datasets elsewhere: drops what came from the old list. */
  private restart(map: Map, chart: FBChart) {
    // Reads still waiting on the replaced runtime must not hold up the new one's.
    this.reads = new TaskQueue();
    this.releaseAll();
    this.failures.clear();
    clearTimeout(this.retryTimer?.handle);
    this.retryTimer = undefined;
    this.datasets = [];
    this.catalogue = undefined;
    this.lookups = undefined;
    this.startRetry.reset();
    this.load(chart);
    map.render();
  }

  private load(chart: FBChart) {
    const generation = ++this.generation;
    this.listUrl = chart[1].url ?? '';
    this.startRetry.cancel();
    this.lookupRetry.reset();
    this.start(generation).catch((err: unknown) => {
      console.warn(`S-102 chart ${chart[0]}:`, err);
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
    const { list, url: readFrom } = await readList<S102DatasetList>(
      listUrl,
      'dataset list'
    );
    if (!this.current(generation)) {
      return;
    }
    if (!list.catalogue) {
      throw new Error('the chart provider names no portrayal catalogue');
    }
    const url = new URL(list.catalogue, listUrl).href;
    const [cat, lib] = await Promise.all([
      this.s101.catalogue(url, list.runtime?.version),
      this.runtime.lib(readFrom, list.runtime)
    ]);
    if (!this.current(generation)) {
      return;
    }
    this.startRetry.started();
    this.catalogue = { url, cat, lib };
    this.datasets = list.datasets;
    this.update();
  }

  /**
   * The depth shades for the current settings, or undefined while the
   * catalogue's rules run for them; when they are back, everything is
   * drawn again.
   */
  private currentLookups(): CoverageLookup[] | undefined {
    const catalogue = this.catalogue;
    if (!catalogue) {
      return undefined;
    }
    const params = s101Context(catalogue.cat.context, this.s57.options);
    const key = contextKey(params);
    if (this.lookups?.key === key) {
      return this.lookups.lookups;
    }
    const generation = this.generation;
    this.s102.lookups(catalogue.lib, catalogue.url, catalogue.cat, params).then(
      (lookups) => {
        if (!this.current(generation) || this.lookups?.key === key) {
          return;
        }
        this.lookups = { key, lookups };
        this.lookupRetry.reset();
        this.drawAgain();
      },
      (err: unknown) => {
        console.warn('S-102 portrayal:', err);
        if (this.current(generation)) {
          this.lookupRetry.failedInRound(() => this.drawAgain());
        }
      }
    );
    return undefined;
  }

  /** What each pane showing the chart sees: its extent in lon/lat and its scale. */
  private paneViews(): PaneView[] {
    const lib = this.catalogue?.lib;
    if (!lib) {
      return [];
    }
    const maps = [
      this.mapComponent.getMap(),
      ...[...this.twins].map((t) => t.getMapInternal())
    ];
    return maps.flatMap((map) => {
      const size = map?.getSize();
      const view = map?.getView();
      const res = view?.getResolution();
      if (!view || !size || !res) {
        return [];
      }
      return [
        {
          extent: transformExtent(
            view.calculateExtent(size),
            'EPSG:3857',
            'EPSG:4326'
          ),
          scale: lib.render.scaleAt(
            res,
            toLonLat(view.getCenter() ?? [0, 0])[1]
          )
        }
      ];
    });
  }

  /**
   * Shows the datasets any pane shows at its scale, as S-101 cells are
   * chosen, loading those not loaded yet, and hides the rest.
   */
  private update() {
    if (this.destroyed) {
      return;
    }
    this.wanted = new Set(
      cellsInPanes(this.datasets, this.paneViews()).map((d) => d.name)
    );
    for (const d of this.datasets) {
      const entry = this.loaded.get(d.name);
      if (this.wanted.has(d.name) && !entry) {
        if (this.due(d.name)) {
          this.loaded.set(d.name, this.loadDataset(d));
        }
      } else if (entry && !(entry instanceof Promise)) {
        this.show(entry, this.wanted.has(d.name));
      }
    }
    this.dropHiddenDatasets();
  }

  private dropHiddenDatasets() {
    const hidden = [...this.loaded].flatMap(([name, entry]) =>
      entry instanceof Promise
        ? []
        : [{ name, shown: entry.shown, hiddenOrder: entry.hiddenOrder }]
    );
    for (const name of hiddenCellsToDrop(hidden, KEEP_HIDDEN_DATASETS)) {
      const entry = this.loaded.get(name);
      if (entry && !(entry instanceof Promise)) {
        this.release(entry);
      }
    }
  }

  /** Takes a dataset off the map and out of the worker. */
  private release(entry: LoadedDataset) {
    this.remove(entry);
    this.loaded.delete(entry.name);
    this.s102.drop(entry.handle);
  }

  private rereadLost(failed: number) {
    for (const entry of [...this.loaded.values()]) {
      if (!(entry instanceof Promise) && entry.handle.worker === failed) {
        this.release(entry);
        this.failed(entry.name);
      }
    }
    this.update();
  }

  private failed(name: string) {
    const count = (this.failures.get(name)?.count ?? 0) + 1;
    const at = performance.now() + (count > 1 ? RETRY_BACKOFF_MS : 0);
    this.failures.set(name, { count, at });
    this.retryAt(at);
  }

  private due(name: string): boolean {
    const failure = this.failures.get(name);
    if (!failure || failure.at <= performance.now()) {
      return true;
    }
    this.retryAt(failure.at);
    return false;
  }

  private retryAt(at: number) {
    if (this.retryTimer && this.retryTimer.at <= at) {
      return;
    }
    clearTimeout(this.retryTimer?.handle);
    this.retryTimer = {
      at,
      handle: setTimeout(
        () => {
          this.retryTimer = undefined;
          this.update();
        },
        Math.max(0, at - performance.now())
      )
    };
  }

  private releaseAll() {
    for (const entry of [...this.loaded.values()]) {
      if (!(entry instanceof Promise)) {
        this.release(entry);
      }
    }
    this.loaded.clear();
  }

  private async loadDataset(dataset: S102DatasetEntry) {
    const generation = this.generation;
    try {
      const bytes = await fetchWithin(
        new URL(dataset.file, this.listUrl).href,
        FILE_READ_TIMEOUT_MS,
        dataset.file,
        (res) => bytesOf(res, dataset.file)
      );
      // Panning back loads a dataset left out here again.
      const read = await this.reads.runIfWanted(
        () => this.current(generation) && this.wanted.has(dataset.name),
        () => {
          const lib = this.catalogue?.lib;
          return lib
            ? this.s102.read(lib, bytes)
            : Promise.reject(new Error('no S-100 runtime'));
        }
      );
      if (!this.current(generation)) {
        if (read) {
          this.s102.drop(read.handle);
        }
        return;
      }
      if (!read) {
        this.loaded.delete(dataset.name);
        return;
      }
      const entry: LoadedDataset = {
        name: dataset.name,
        handle: read.handle,
        grids: read.grids,
        verticalDatum: read.verticalDatum,
        // One naming no largest scale lies under every other, as it never
        // counts as finer when surfaces are chosen.
        maximumDisplayScale:
          dataset.maximumDisplayScale ?? Number.POSITIVE_INFINITY,
        images: [],
        drawings: [],
        contour: [],
        drawn: '',
        requests: 0,
        placed: 0,
        drawing: false,
        shown: false,
        hiddenOrder: 0
      };
      this.loaded.set(dataset.name, entry);
      this.show(entry, this.wanted.has(dataset.name));
      this.dropHiddenDatasets();
    } catch (err) {
      console.warn(`S-102 dataset ${dataset.name}:`, err);
      if (this.current(generation)) {
        this.loaded.delete(dataset.name);
        // Read again as the failure allows, the map still or not.
        this.failed(dataset.name);
      }
    }
  }

  /**
   * Draws the shown datasets again where the depth settings changed; a
   * hidden one is drawn again when it shows.
   */
  /**
   * Takes depths drawn at a water level that has since been withdrawn off
   * the map at once, rather than until their new drawing arrives.
   */
  private dropWithdrawnLevels() {
    const withdrawals = this.waterLevels.withdrawals;
    for (const entry of this.loaded.values()) {
      if (
        !(entry instanceof Promise) &&
        entry.placedWithdrawals !== undefined &&
        entry.placedWithdrawals !== withdrawals
      ) {
        this.remove(entry);
        entry.placedWithdrawals = undefined;
      }
    }
  }

  private drawAgain() {
    for (const entry of this.loaded.values()) {
      if (!(entry instanceof Promise) && entry.shown) {
        this.draw(entry);
      }
    }
  }

  private show(entry: LoadedDataset, shown: boolean) {
    if (entry.shown === shown) {
      // A shown dataset whose last drawing failed is drawn again as the
      // failure allows; one already drawn so is left as it is.
      if (shown) {
        this.draw(entry);
      }
      return;
    }
    entry.shown = shown;
    if (!shown) {
      entry.hiddenOrder = ++this.hidings;
      this.contourSource.removeFeatures(entry.contour);
    } else {
      // The contour shows with the images it was drawn with until a new
      // drawing, if one is asked for here, replaces both.
      this.draw(entry);
      this.contourSource.addFeatures(entry.contour);
    }
    for (const layer of entry.images) {
      layer.setVisible(shown);
    }
  }

  /**
   * Has the worker draw a dataset in the current depth settings, unless that
   * drawing was asked for already; whether it asked. Until the catalogue's
   * rules have given the depth shades nothing is drawn; they draw again.
   */
  private draw(entry: LoadedDataset): boolean {
    // A dataset whose drawing failed waits as its failures say, whatever asks.
    if (!this.due(entry.name)) {
      return false;
    }
    const settings = this.s57.options;
    const lookups = this.currentLookups();
    const catalogue = this.catalogue;
    const palettes = catalogue?.cat.palettes;
    if (!lookups || !catalogue || !palettes) {
      return false;
    }
    // Drawn in the palette of the S-101 charts beside them.
    const paletteName = s101Palette(
      settings.s101Palette,
      this.nightMode(),
      palettes
    );
    const palette = palettes[paletteName];
    if (!palette) {
      return false;
    }
    // The safety contour in the catalogue's colour for it (S-52 DEPSC).
    const contourColor = palette.DEPSC ?? '#808080';
    // Depths as the water stands, where an S-104 chart on the map shows its level.
    const levels = settings.waterLevelAdjustment
      ? levelsReaching(
          entry.grids,
          entry.verticalDatum,
          this.waterLevels.list(this.chart()[0])
        )
      : [];
    const key = `${depthSettingsKey(settings)}|${paletteName}|${
      this.lookups?.key ?? ''
    }|${levels.length ? this.waterLevels.version : ''}`;
    if (entry.drawn === key) {
      return false;
    }
    entry.drawn = key;
    const request = ++entry.requests;
    const withdrawals = levels.length
      ? this.waterLevels.withdrawals
      : undefined;
    const contourStyle = new Style({
      stroke: new Stroke({ color: contourColor, width: SAFETY_CONTOUR_WIDTH })
    });
    this.contourStyle = contourStyle;
    const generation = this.generation;
    const style = {
      lookups,
      palette,
      safetyDepth: settings.safetyDepth,
      levels
    };
    const send = () => {
      if (!this.current(generation) || this.loaded.get(entry.name) !== entry) {
        return;
      }
      entry.drawing = true;
      this.s102
        .draw(catalogue.lib, entry.handle, style)
        .then(
          (images) =>
            this.place(
              entry,
              request,
              generation,
              images,
              contourStyle,
              withdrawals
            ),
          (err: unknown) => {
            if (
              !this.current(generation) ||
              this.loaded.get(entry.name) !== entry
            ) {
              return;
            }
            if (!this.s102.holds(entry.handle)) {
              this.rereadLost(entry.handle.worker);
            } else if (entry.requests === request) {
              console.warn(`S-102 dataset ${entry.name}:`, err);
              entry.drawn = '';
              this.failed(entry.name);
            }
          }
        )
        .finally(() => {
          entry.drawing = false;
          const next = entry.next;
          entry.next = undefined;
          next?.();
        });
    };
    // While the map changes faster than the worker draws, it draws only the
    // latest drawing asked for, not every one in between.
    if (entry.drawing) {
      entry.next = send;
    } else {
      send();
    }
    return true;
  }

  /** Puts a drawing on the map, unless a newer one is there or the dataset is gone. */
  private place(
    entry: LoadedDataset,
    request: number,
    generation: number,
    images: SurfaceImage[],
    contourStyle: Style,
    withdrawals: number | undefined
  ) {
    if (
      !this.current(generation) ||
      request <= entry.placed ||
      this.loaded.get(entry.name) !== entry ||
      (withdrawals !== undefined &&
        withdrawals !== this.waterLevels.withdrawals)
    ) {
      images.forEach((image) => this.s102.forget(image));
      return;
    }
    // A drawing newer than the one on the map goes on it even where a later
    // one is asked for already: while the map changes, it keeps up.
    entry.placed = request;
    entry.placedWithdrawals = withdrawals;
    this.remove(entry);
    entry.drawings = images;
    this.failures.delete(entry.name);
    entry.images = images.map((image) => {
      const layer = new ImageLayer({
        source: new ImageStatic({
          url: image.url,
          imageExtent: image.extent,
          projection: 'EPSG:4326',
          // Each pixel is a grid node: blending neighbours would blur the shades' edges.
          interpolate: false
        }),
        visible: entry.shown
      });
      layer.set(MAXIMUM_DISPLAY_SCALE, entry.maximumDisplayScale);
      this.insertImage(layer, entry.maximumDisplayScale);
      return layer;
    });
    // Each contour keeps the colour of its drawing's palette: the images of
    // a surface still being drawn again keep theirs too.
    entry.contour = images.flatMap((image) =>
      image.contour.map((line) => {
        const feature = new Feature(
          new LineString(line.map((p) => fromLonLat(p)))
        );
        feature.setStyle(contourStyle);
        return feature;
      })
    );
    if (entry.shown) {
      this.contourSource.addFeatures(entry.contour);
    }
  }

  private insertImage(layer: ImageLayer<ImageStatic>, scale: number) {
    const layers = this.group?.getLayers();
    layers?.insertAt(
      surfaceIndex(
        layers
          .getArray()
          .map((l) => l.get(MAXIMUM_DISPLAY_SCALE) as number | undefined),
        scale
      ),
      layer
    );
  }

  private remove(entry: LoadedDataset) {
    for (const layer of entry.images) {
      this.group?.getLayers().remove(layer);
      layer.dispose();
    }
    entry.drawings.forEach((image) => this.s102.forget(image));
    this.contourSource.removeFeatures(entry.contour);
    entry.images = [];
    entry.drawings = [];
    entry.contour = [];
  }
}
