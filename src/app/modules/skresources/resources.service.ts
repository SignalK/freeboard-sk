import {
  computed,
  effect,
  inject,
  Injectable,
  Injector,
  Signal,
  signal,
  untracked
} from '@angular/core';
import { moveItemInArray } from '@angular/cdk/drag-drop';
import { ComponentType } from '@angular/cdk/portal';
import { HttpErrorResponse } from '@angular/common/http';
import {
  MatDialog,
  MatDialogConfig,
  MatDialogRef
} from '@angular/material/dialog';
import ngeohash from 'ngeohash';
import { Collection, Feature } from 'ol';

import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { GeoUtils } from 'src/app/lib/geoutils';
import { FBMapInteractService } from '../map/fbmap-interact.service';
import { SplitViewService } from '../map/split-view/split-view.service';
import { withSecondaryCharts } from '../map/split-view/pane-charts';
import { PlotterExtensionService } from '../plotterext/plotterext.service';
import type { HandledCollection } from '../plotterext/resource-handlers';

import {
  NoteDialog,
  RegionDialog,
  RouteDialog,
  WaypointDialog,
  RelatedNotesDialog,
  TrackDialog,
  ChartPropertiesDialog
} from '.';
import {
  WaypointInfoDialog,
  WaypointInfoDialogData,
  WaypointInfoDialogResult
} from './components/waypoints/waypoint-info-dialog';
import { processUrlTokens } from 'src/app/app.config';
import {
  chartFromOverlay,
  isOverlayResource,
  overlayChartId,
  overlayIdFromChartId
} from 'src/app/lib/overlay-charts';

import {
  SKChart,
  SKRoute,
  SKWaypoint,
  SKRegion,
  SKNote,
  SKTrack,
  SKVessel
} from './resource-classes';
import { isNoteLinkedTo } from './linked-notes';
import {
  Routes,
  Waypoints,
  Notes,
  NoteResource,
  Tracks,
  Charts,
  LineString,
  RouteResource,
  WaypointResource,
  RegionResource,
  TrackResource,
  Position,
  SKPosition,
  Regions,
  ChartResource,
  InfoLayers,
  InfoLayerResource,
  ChartImageAdjustment,
  ChartTimeDimension,
  ChartTimeLoopOffsets,
  PalettePosition,
  FBChart,
  FBCharts,
  FBRegion,
  FBNote,
  FBRoute,
  FBRoutes,
  FBWaypoints,
  FBRegions,
  FBNotes,
  FBWaypoint,
  FBTracks,
  FBTrack,
  FBVessels,
  FBVessel,
  FBResource,
  ResourceActionResult,
  SKVesselResponse,
  MultiLineStringFeature
} from 'src/app/types';
import { ActionResult, PathValue } from 'src/app/types';
import { groupBy } from 'rxjs/operators';
import { SKWorkerService } from '../skstream/skstream.service';
import { ChartSeedJobDialog } from './components/charts/chart-seedjob-dialog';
import {
  chartTimeFromLayers,
  wmsCapabilitiesInWorker,
  wmtsCapabilitiesInWorker
} from './components/charts/maplib';
import {
  ChartMinZoomDialog,
  ChartMinZoomDialogResult,
  ChartTimeDialog,
  ImageAdjustmentDialog,
  ImageAdjustmentDialogResult
} from 'src/app/lib/components';
import {
  chartRefreshIntervalMs,
  chartTimeline,
  isChartTimeInstant
} from 'src/app/lib/chart-time';
import { promoteTemporaryRoute } from 'src/app/modules/course/temporary-route';
import {
  withPointNames,
  type PointMeta
} from './components/route-reorder.util';
import {
  StoredTrackFeature,
  StoreTrackBody,
  storeTrackBody,
  toTrackFeature,
  trackStoreItemPath,
  TRACK_BY_ID_PROBE,
  TRACK_IMPORTS_LIST,
  TRACK_STORE_PATH
} from './track-store';
import {
  anyReason,
  mergeIntoCache,
  nextShown,
  reasonsFor,
  ruleIdentity,
  selects,
  withRule,
  type DisplayBaseline,
  type DisplayChoices,
  type Reasons,
  type DisplaySelection
} from './waypoint-display';
import {
  alwaysLoadedWaypointIds,
  areaQuery,
  AREA_RETRY_MS,
  areaToLoad,
  BY_ID_BATCH,
  classifyProbe,
  LARGE_PROVIDER_COUNT,
  loadModeOf,
  probeQuery,
  isWaypointValue,
  type WaypointArea,
  type WaypointLoadMode,
  type WaypointLoadOverride,
  type WaypointProviderInfo,
  type WaypointRead,
  type WaypointRefresh,
  type WaypointView
} from './waypoint-area';

export type SKResourceType =
  'routes' | 'waypoints' | 'regions' | 'notes' | 'charts' | 'tracks';

/** The resource class `transform()` produces for a collection. */
export type SKResourceClass<C extends SKResourceType> = C extends 'routes'
  ? SKRoute
  : C extends 'waypoints'
    ? SKWaypoint
    : C extends 'regions'
      ? SKRegion
      : C extends 'notes'
        ? SKNote
        : C extends 'charts'
          ? SKChart
          : C extends 'tracks'
            ? SKTrack
            : never;

/** A cache entry for a collection: `[id, resource, selected]`. */
export type FBResourceEntry<C extends SKResourceType> = [
  string,
  SKResourceClass<C>,
  boolean?
];

/**
 * A route as older servers send it: early v2 `start` / `end` hrefs (the points
 * carry them now), and point names in the legacy `points` property.
 */
type LegacyRouteResource = RouteResource & {
  start?: string;
  end?: string;
  feature: {
    properties?: { points?: unknown[] | { names?: string[] } };
  };
};

/**
 * A waypoint as older servers send it: a v1 `position`, and its name,
 * description and type among the feature properties.
 */
type LegacyWaypointResource = WaypointResource & {
  position?: SKPosition;
  feature: {
    properties?: {
      name?: string;
      description?: string;
      cmt?: string;
      skType?: string;
    };
  };
};

/** A region as older servers send it: a v1 region was a geohash. */
type LegacyRegionResource = RegionResource & { geohash?: string };

/** A note as older servers send it, with the v1 fields it is upgraded from. */
type LegacyNoteResource = NoteResource & {
  region?: string;
  geohash?: string;
};

/** A chart as v1 servers send it, with the v1 names of url, layers and type. */
type LegacyChartResource = ChartResource & {
  tilemapUrl?: string;
  chartLayers?: string[];
  serverType?: string;
};

/**
 * What `showNoteEditor` opens on: an existing note by `id`, a new note at a
 * `position` or in a `group`, or a new note attached to the resource `href`
 * names, of the given `type`.
 */
export interface NoteEditorRequest {
  id?: string;
  position?: Position;
  group?: string;
  type?: string;
  href?: { id: string; exists: boolean };
}

/** Data for the Note editor dialog (see `showNoteEditor`). */
interface NoteEditorData {
  noteId: string | null;
  note: SKNote | null;
  editable: boolean;
  addNote: boolean;
  title: string | null;
  region: { id: string; exists: boolean } | null;
  createRegion: boolean | null;
}

/** A chart as written to the server: a resource without an opacity has none. */
type OutboundChart = Omit<SKChart, 'defaultOpacity'> & {
  defaultOpacity?: number;
};

export type SKSelection = SKResourceType | 'aisTargets' | 'infolayers';

/** Stored-resource collections displayed through a per-id selection list. */
export type StoredDisplayType = 'routes' | 'waypoints' | 'regions';

/** Where a per-chart palette opens, below the map's top controls. */
const PALETTE_TOP = 70;
/** Header depth kept on screen, so the palette's drag handle stays reachable. */
const PALETTE_HEADER = 40;

// ** Signal K resource operations
@Injectable({ providedIn: 'root' })
export class SKResourceService {
  private reOpen?: {
    key: string | null;
    value: string | null;
  };

  private app = inject(AppFacade);
  private dialog = inject(MatDialog);
  // The open modeless per-chart palette (image adjustment or minimum zoom).
  // They are backdrop-less and share a position, so a second one would cover the
  // first completely — and the covered one still reverts its chart when closed.
  private chartPaletteRef?: MatDialogRef<unknown, unknown>;
  // What the open palette edits, so a palette closing after its replacement
  // has opened can tell a hand-over from an unrelated palette taking the slot.
  private chartPaletteEdit?: string;
  private signalk = inject(SignalKClient);
  private worker = inject(SKWorkerService);
  private mapInteract = inject(FBMapInteractService);
  private splitView = inject(SplitViewService);
  private injector = inject(Injector);

  /**
   * Looked up on use: PlotterExtensionService injects this service, and only
   * the Edit and Delete paths need it back.
   */
  private get plotterExt(): PlotterExtensionService {
    return this.injector.get(PlotterExtensionService);
  }

  /**
   * The stored resource a handler is matched against: the cached copy, or the
   * server's when it is not cached (a list can show what the map has not
   * loaded). Rejects when it is not cached and cannot be fetched.
   */
  private async storedResource(
    collection: HandledCollection,
    id: string
  ): Promise<unknown> {
    return (
      this.fromCache(collection, id)?.[1] ?? this.fromServer(collection, id)
    );
  }

  /**
   * Hand the user's Delete on a stored resource to the extension that handles
   * it (capability `actions.handlers`). True when the host must not go on with
   * its own Delete: an extension handled it, or the resource could not be read
   * to tell whether one does. With no handler for the kind at all, nothing
   * is read and the host's own Delete goes ahead.
   */
  private async deleteHandedOff(
    collection: HandledCollection,
    id: string,
    at?: [number, number]
  ): Promise<boolean> {
    if (!this.plotterExt.mayHandleResource('delete', collection)) return false;
    let resource: unknown;
    try {
      resource = await this.storedResource(collection, id);
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
      return true;
    }
    return this.plotterExt.runResourceHandler(
      'delete',
      collection,
      id,
      resource,
      at
    );
  }

  /**
   * The attached notes the host may delete along with a resource: a note whose
   * Delete an extension handles stays, for that extension to delete.
   */
  private unhandledNotes(notes: FBNote[]): FBNote[] {
    return notes.filter(
      ([id, note]) =>
        !this.plotterExt.resourceHandler('delete', 'notes', id, note)
    );
  }

  constructor() {
    this.worker
      .resource$()
      .subscribe((msg: PathValue[]) => this.processResourceMessage(msg));
    // The displayed-chart set is the trigger; the refresh timers are the side
    // effect (see the lessons log on effects that write and read one signal).
    effect(() => {
      const charts = this.mapCharts();
      untracked(() => this.syncChartTimeRefreshers(charts));
    });
    effect(() => {
      this.splitView.secondaryCharts();
      untracked(() => this.refreshSecondaryCharts());
    });
  }

  // ******** Resource selections management ********************

  /** The saved selection lists, by collection; a collection may have none. */
  private get selectionLists(): Partial<Record<SKSelection, string[] | null>> {
    return this.app.config.selections;
  }

  /**
   * @description Returns boolean indicating if resource selection list is filtered.
   * @returns true: is filtered, false: not filtered.
   */
  public selectionIsFiltered(collection: SKSelection): boolean {
    return Array.isArray(this.selectionLists[collection]);
  }

  /**
   * @description Resource selection list contains the supplied identifier.
   * @param collection
   * @id Resource identifier.
   * @returns true if identifier is in the selection list.
   */
  public selectionHas(collection: SKSelection, id: string) {
    const list = this.selectionLists[collection];
    if (!list || !this.selectionIsFiltered(collection)) {
      return false;
    }
    return list.includes(id);
  }
  /**
   * @description Add resource ids to selection list
   * @param collection
   * @id Resource identifier or array of identifiers to add to selection list
   */
  public selectionAdd(collection: SKSelection, id: string | string[]) {
    const list = this.selectionLists[collection];
    if (typeof list === 'undefined') {
      return;
    }
    if (Array.isArray(list)) {
      let ids = typeof id === 'string' ? [id] : id;
      ids = ids.filter((s) => !list.includes(s));
      this.selectionLists[collection] = list.concat(ids);
      this.app.saveConfig();
    }
  }

  /**
   * @description Remove resource ids from selection list
   * @param collection
   * @id Resource identifier or array of identifiers to remove from selection list
   */
  public selectionRemove(collection: SKSelection, id: string | string[]) {
    const list = this.selectionLists[collection];
    if (typeof list === 'undefined') {
      return;
    }
    if (Array.isArray(list)) {
      const ids = typeof id === 'string' ? [id] : id;
      this.selectionLists[collection] = list.filter(
        (s: string) => !ids.includes(s)
      );
      this.app.saveConfig();
    }
  }

  /**
   * @description Sets selection list to null to indicate list is unfiltered.
   * @param collection
   */
  public selectionUnfilter(collection: SKSelection) {
    this.selectionLists[collection] = null;
    this.app.saveConfig();
  }

  /**
   * @description Empties the selection list.
   * @param collection
   */
  public selectionClear(collection: SKSelection) {
    this.selectionLists[collection] = [];
    this.app.saveConfig();
  }

  /**
   * @description Cleans the selection list of entries that do not appear in fullList.
   * @param collection
   * @param fullList Array of resource identifiers
   */
  public selectionClean(collection: SKSelection, fullList: string[]) {
    if (!Array.isArray(this.selectionLists[collection])) {
      return;
    }
    this.selectionLists[collection] = this.selectionLists[collection].filter(
      (i) => fullList.includes(i)
    );
    this.app.saveConfig();
  }

  // ******** Resource cache operations ********************

  /**
   * The notes whose `href` links them to the resource at the supplied path.
   * Every lookup of a resource's notes goes through here: a delete acts on
   * the result, so a note that isn't linked must never be in it.
   */
  private async listLinkedNotes(href: string): Promise<FBNotes> {
    const notes = await this.listFromServer<FBNote>('notes', `href=${href}`);
    return notes.filter((note) => isNoteLinkedTo(note[1].href, href));
  }

  /**
   * @description Fetch relatated notes for the supplied resource identifier
   * @param collection Signal K resource type
   * @param id Resource identifier
   * @returns Promise containing an array of related notes
   */
  private async fetchRelatedNotes(
    collection: SKResourceType,
    id: string
  ): Promise<FBNotes> {
    try {
      return await this.listLinkedNotes(`/resources/${collection}/${id}`);
    } catch {
      return [];
    }
  }

  /**
   * @description Return reference to cache for supplied resource type
   * @param collection
   * @returns Reference to resource cache
   */
  private getCacheRef(collection: SKResourceType) {
    switch (collection) {
      case 'routes':
        return this.routeCacheSignal;
      case 'waypoints':
        return this.waypointCacheSignal;
      case 'notes':
        return this.noteCacheSignal;
      case 'regions':
        return this.regionCacheSignal;
      case 'charts':
        return this.chartCacheSignal;
      case 'tracks':
        return this.trackCacheSignal;
    }
  }

  /**
   * @description Retrieve a cached resource entry
   * @params collection Resource cache to use (e.g. routes, etc.)
   * @params id Resource identifier
   * @returns resource entry
   */
  public fromCache<C extends SKResourceType>(
    collection: C,
    id: string
  ): FBResourceEntry<C> | undefined {
    const cache = this.getCacheRef(collection) as unknown as Signal<
      FBResourceEntry<C>[]
    >;
    if (!cache) {
      this.app.showAlert('Error', 'Collection not found!');
      return;
    }
    return cache().find((r) => r[0] === id);
  }

  // ******** SK Resource operations ********************

  /**
   * @description Fetch resources of supplied type from Signal K server.
   * @param collection The resource collection to which the resource belongs e.g. routes, waypoints, etc.
   * @param query  Filter criteria for resources to return
   * @returns Promise<T[]> (rejects with HTTPErrorResponse)
   */
  public listFromServer<T extends FBResource = FBResource>(
    collection: SKResourceType,
    query?: string
  ): Promise<T[]> {
    if (query) {
      query = query.startsWith('?') ? query : `?${query}`;
    } else {
      query = '';
    }

    return new Promise((resolve, reject) => {
      const skf = this.signalk.api.get(
        this.app.skApiVersion,
        `/resources/${collection}${query}`
      );
      skf?.subscribe(
        (res: Routes | Waypoints | Regions | Notes | Charts | Tracks) => {
          const list: FBResource[] = [];
          const waypointShown =
            collection === 'waypoints' ? this.waypointShownResolver() : null;
          Object.keys(res).forEach((id: string) => {
            const resource = this.transform(collection, res[id], id);
            list.push([
              id,
              resource,
              waypointShown
                ? waypointShown(id, resource)
                : !this.selectionIsFiltered(collection)
                  ? true
                  : this.selectionHas(collection, id)
            ] as FBResource);
          });
          resolve(list as T[]);
        },
        (err: HttpErrorResponse) => reject(err)
      );
    });
  }

  /**
   * @description Fetch resource with specified identifier from Signal K server.
   * @param collection The resource collection to which the resource belongs e.g. routes, waypoints, etc.
   * @param id  Resource identifier
   * @returns Promise<SKResourceClass<C>> (rejects with HTTPErrorResponse)
   */
  public fromServer<C extends SKResourceType>(
    collection: C,
    id: string
  ): Promise<SKResourceClass<C>> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .get(this.app.skApiVersion, `/resources/${collection}/${id}`)
        .subscribe(
          (
            res:
              | RouteResource
              | WaypointResource
              | RegionResource
              | NoteResource
              | ChartResource
          ) =>
            resolve(this.transform(collection, res, id) as SKResourceClass<C>),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Transform Resource response to instance of a Resource Class
   * @param collection
   * @param resource
   * @param id
   * @returns Transformed SK resource class
   */
  public transform(
    collection: SKResourceType,
    resource:
      | RouteResource
      | WaypointResource
      | RegionResource
      | NoteResource
      | ChartResource
      | TrackResource,
    id: string
  ): SKRoute | SKWaypoint | SKRegion | SKNote | SKChart | SKTrack {
    switch (collection) {
      case 'regions':
        return this.transformRegion(resource as LegacyRegionResource, id);
      case 'routes':
        return this.transformRoute(resource as LegacyRouteResource, id);
      case 'waypoints':
        return this.transformWaypoint(resource as LegacyWaypointResource, id);
      case 'notes':
        return this.transformNote(resource as NoteResource, id);
      case 'charts':
        return this.transformChart(resource as LegacyChartResource, id);
      case 'tracks':
        return this.transformTrack(resource as TrackResource);
    }
  }

  /**
   * @description Delete resource from server
   * @param collection
   * @param id
   * @returns Promise<void> (rejects with HTTPErrorResponse)
   */
  public deleteFromServer(
    collection: SKResourceType | 'tracks' | 'infolayers',
    id: string,
    provider?: string
  ): Promise<void> {
    const p = provider ? `?provider=${provider}` : '';
    return new Promise((resolve, reject) => {
      this.signalk.api
        .delete(this.app.skApiVersion, `/resources/${collection}/${id}${p}`)
        .subscribe(
          () => resolve(),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Put resource to server
   * @param collection
   * @param id Resource identifier
   * @param data Resource data
   * @param provider Resource provider
   * @returns Promise<ActionResult> (rejects with HTTPErrorResponse)
   */
  public putToServer(
    collection: SKResourceType | 'tracks',
    id: string,
    data:
      | SKRoute
      | SKWaypoint
      | SKRegion
      | SKNote
      | SKChart
      | OutboundChart
      | SKTrack,
    provider?: string
  ): Promise<ActionResult> {
    const p = provider ? `?provider=${provider}` : '';
    return new Promise((resolve, reject) => {
      this.signalk.api
        .put(
          this.app.skApiVersion,
          `/resources/${collection}/${id}${provider ? p : ''}`,
          data
        )
        .subscribe(
          (res: ActionResult) => resolve(res),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Post resource to server
   * @param collection
   * @param data Resource data
   * @returns Promise<ResourceActionResult> (rejects with HTTPErrorResponse)
   */
  public postToServer(
    collection: SKResourceType | 'tracks',
    data:
      | SKRoute
      | SKWaypoint
      | SKRegion
      | SKNote
      | SKChart
      | OutboundChart
      | SKTrack
  ): Promise<ResourceActionResult> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .post(this.app.skApiVersion, `/resources/${collection}`, data)
        .subscribe(
          (res: ResourceActionResult) => resolve(res),
          (err: HttpErrorResponse) => reject(err)
        );
    });
  }

  /**
   * @description Handle worker.resource$ message
   * @param msg Array of PathValue objects
   */
  private processResourceMessage(msg: Array<PathValue>) {
    if (!Array.isArray(msg)) {
      return;
    }
    const action: Partial<Record<SKResourceType, boolean>> = {
      routes: false,
      notes: false,
      regions: false,
      charts: false
    };
    // id -> latest value (null when deleted)
    const waypointChanges = new Map<string, unknown>();
    msg.forEach((item) => {
      const p = item.path.split('.');
      if (p.length === 3) {
        const collection = p[1] as SKResourceType;
        const id = p[2];
        if (collection === 'charts' && this.absorbChartDelta(id, item.value)) {
          return;
        }
        if (collection === 'waypoints') {
          waypointChanges.set(id, item.value);
        } else if (collection in action) {
          action[collection] = true;
        }
        const list = this.selectionLists[collection];
        if (Array.isArray(list) && !item.value) {
          // deleted - remove from selections
          if (list.includes(id)) {
            list.splice(list.indexOf(id), 1);
            this.app.saveConfig();
          }
        }
      }
    });

    if (action['routes']) {
      this.refreshRoutes();
    }
    if (waypointChanges.size) {
      this.applyWaypointDeltas(waypointChanges);
    }
    if (action['regions']) {
      this.refreshRegions();
    }
    if (action['notes']) {
      this.notesChangedSignal.update((n) => n + 1);
      this.refreshNotes();
    }
    if (action['charts']) {
      this.refreshCharts();
    }
  }

  /**
   * @description Take a chart delta that only carries a new time dimension
   * straight into the displayed chart, without re-listing every chart from
   * the server. A refresh tick writes the dimension it re-read back to the
   * resource (#804), and the resulting delta reaches every client -- the
   * writer, for which it changes nothing, and the others, which get the
   * fresh frame list without a tick of their own. A delta that changes
   * anything else, or is about a chart not on the map, is left to the full
   * refresh.
   * @param id Chart identifier
   * @param value The chart resource as the delta carries it
   * @returns true when the delta was absorbed
   */
  private absorbChartDelta(id: string, value: unknown): boolean {
    const entry = this.shownChart(id);
    if (!entry || !value || typeof value !== 'object') {
      return false;
    }
    let fresh: SKChart;
    try {
      fresh = this.transformChart({ ...(value as ChartResource) }, id);
    } catch {
      return false;
    }
    const stripped = (chart: SKChart) => {
      const outbound = this.withoutLocalState(chart);
      delete outbound.time;
      return JSON.stringify(outbound);
    };
    if (stripped(fresh) !== stripped(entry[1])) {
      return false;
    }
    this.chartSetTimeDimension(id, fresh.time);
    return true;
  }

  // ******** UI methods ****************************

  // ** handle display resource properties **
  resourceProperties(r: { id: string; type: string }) {
    switch (r.type) {
      case 'waypoint':
        this.showWaypointInfo(r.id);
        break;
      case 'route':
        this.editRouteInfo(r.id);
        break;
      case 'note':
        this.showNoteDetails(r.id);
        break;
      case 'region':
        this.editRegionInfo(r.id);
        break;
      case 'chart':
        this.editChartInfo(r.id);
        break;
      case 'track':
        this.editTrackInfo(r.id);
        break;
    }
  }

  // **** CHARTS ****

  private chartCacheSignal = signal<FBCharts>([]);
  readonly charts = this.chartCacheSignal.asReadonly();

  // The charts the split view's second chart shows while it has its own.
  private secondaryChartList = signal<FBCharts>([]);
  private secondaryChartsFetch = 0;

  /**
   * The ids of the charts the second chart shows, or null while it shows the
   * main chart's.
   */
  readonly secondaryChartIds = computed<Set<string> | null>(() =>
    this.splitView.secondaryCharts() === undefined
      ? null
      : new Set(this.secondaryChartList().map((c: FBChart) => c[0]))
  );

  /**
   * Every chart drawn on the map: the main chart's, then any only the second
   * chart shows, each in its place in the chart order. The main chart hides
   * the latter, and the second chart the charts it does not show.
   */
  readonly mapCharts = computed<FBCharts>(() =>
    this.splitView.secondaryCharts() === undefined
      ? this.charts()
      : withSecondaryCharts(
          this.charts(),
          this.secondaryChartList(),
          untracked(() => this.app.config.selections.chartOrder) ?? []
        )
  );

  /**
   * @description Fetch the charts the second chart shows while it has charts
   * of its own; with it showing the main chart's, there are none to fetch.
   */
  private async refreshSecondaryCharts() {
    const fetch = ++this.secondaryChartsFetch;
    const ids = this.splitView.secondaryCharts();
    if (ids === undefined) {
      this.holdSecondaryInstants([]);
      this.secondaryChartList.set([]);
      return;
    }
    let available: FBCharts;
    try {
      available = this.appendOSM(await this.listChartsFromServer());
    } catch (err) {
      this.app.debug('** refreshSecondaryCharts:', err);
      available = this.appendOSM([]);
    }
    if (fetch !== this.secondaryChartsFetch) {
      return;
    }
    const list =
      ids === null
        ? available
        : available.filter((c: FBChart) => ids.includes(c[0]));
    // The instant each of its charts was showing, as the main chart's keep
    // theirs across a listing (see withShownInstants). Both charts draw the
    // same layer, so a chart the main chart shows too takes its instant.
    const shown = new Map(
      this.secondaryChartList().map((c: FBChart) => [c[0], c[1].timeValue])
    );
    this.chartCacheSignal().forEach((c: FBChart) =>
      shown.set(c[0], c[1]?.timeValue)
    );
    this.holdSecondaryInstants(list);
    this.secondaryChartList.set(
      this.arrangeChartLayers(this.sortByScaleDesc(list)).map((c: FBChart) => {
        if (!shown.has(c[0])) {
          return this.withHiddenInstant(c, true);
        }
        const instant = shown.get(c[0]);
        return typeof instant === 'string' && c[1].time
          ? this.chartAtInstant(c, instant)
          : c;
      })
    );
  }

  /**
   * @description Hold the instant of each chart leaving the second chart's
   * list that neither chart shows any more, as `holdInstants` does for the
   * main chart's.
   * @param next The second chart's charts from now on
   */
  private holdSecondaryInstants(next: FBCharts) {
    const kept = new Set(
      next.concat(this.chartCacheSignal()).map((c: FBChart) => c[0])
    );
    this.secondaryChartList().forEach((c: FBChart) => {
      if (typeof c[1]?.timeValue === 'string' && !kept.has(c[0])) {
        this.hiddenChartInstants.set(c[0], c[1].timeValue);
      }
    });
  }

  /**
   * @description A chart on the map: the main chart's entry, else the one
   * the second chart shows on its own.
   * @param id Chart identifier
   */
  private shownChart(id: string): FBChart | undefined {
    return (
      this.chartCacheSignal().find((c: FBChart) => c[0] === id) ??
      this.secondaryChartList().find((c: FBChart) => c[0] === id)
    );
  }

  /**
   * @description Replace a chart on the map with what `change` makes of it,
   * in each chart list that holds it, so its layer follows on whichever
   * pane shows it.
   * @param id Chart identifier
   * @param change Makes the new entry from the old
   */
  private updateShownChart(id: string, change: (chart: FBChart) => FBChart) {
    [this.chartCacheSignal, this.secondaryChartList].forEach((list) => {
      if (list().some((c: FBChart) => c[0] === id)) {
        list.update((current: FBCharts) =>
          current.map((c: FBChart) => (c[0] === id ? change(c) : c))
        );
      }
    });
  }

  // One re-read of the time dimension per displayed time-varying chart with
  // a refresh interval (see chartRefreshTimeDimension).
  private chartTimeRefreshers = new Map<
    string,
    {
      interval: number;
      timer: ReturnType<typeof setInterval>;
      // When the re-read in progress started, or null when none is.
      pending: number | null;
    }
  >();

  // The instants of charts that are not shown, which the cache does not
  // hold: set while hidden, or showing when hidden. A chart takes its instant
  // over when it is next shown.
  private hiddenChartInstants = new Map<string, string>();

  /**
   * @description Add OSM charts to supplied chart list
   * @param chtList List of FBChart objects
   * @returns Updated FBChart array
   */
  public appendOSM(chtList: FBCharts) {
    // ** default OSM charts **
    const OSM: FBCharts = [
      [
        'openstreetmap',
        new SKChart({
          name: 'World Map',
          description: 'Open Street Map'
        }),
        !this.app
          ? true
          : !this.selectionIsFiltered('charts')
            ? true
            : this.app.config.selections.charts.includes('openstreetmap')
      ],
      [
        'openseamap',
        new SKChart({
          name: 'Sea Map',
          description: 'Open Sea Map',
          url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
          minzoom: 1,
          maxzoom: 24,
          bounds: [-180, -90, 180, 90],
          type: 'tilelayer'
        }),
        !this.app
          ? true
          : !this.selectionIsFiltered('charts')
            ? true
            : this.app.config.selections.charts.includes('openseamap')
      ]
    ];
    // The built-in charts are constructed from scratch (not through
    // transformChart), so apply any user-set opacity from config here too —
    // otherwise a chart.setOpacity on openstreetmap/openseamap is lost on refresh.
    if (this.app) {
      OSM.forEach((c: FBChart) => {
        const op = this.app.config.selections.chartOpacity[c[0]];
        if (typeof op !== 'undefined') {
          c[1].defaultOpacity = op;
        }
        const adj = this.app.config.selections.chartImageAdjustment?.[c[0]];
        if (typeof adj !== 'undefined') {
          c[1].imageAdjustment = adj;
        }
        const dmz = this.app.config.selections.chartDisplayMinZoom?.[c[0]];
        if (typeof dmz !== 'undefined') {
          c[1].displayMinZoom = dmz;
        }
      });
    }
    chtList.push(OSM[1]);
    chtList.unshift(OSM[0]);
    return chtList;
  }

  /**
   * @description Refresh Chart cache with entries fetched from sk server
   * @param query Filter criteria for charts in placed in the cache
   */
  public async refreshCharts(query?: string) {
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshCharts(): ${query}`);
    try {
      const chts = await this.listChartsFromServer(query);
      this.appendOSM(chts);
      let flist = chts.filter((chart: FBChart) => chart[2]);
      flist = this.sortByScaleDesc(flist);
      flist = this.arrangeChartLayers(flist);
      this.chartCacheSignal.set(this.withShownInstants(flist));
      // set map zoom extent (derived from the cache, so populate it first)
      this.setMapZoomRange();
    } catch (err) {
      this.app.debug('** refreshCharts:', err);
      const flist = this.appendOSM([]);
      this.chartCacheSignal.set(this.withShownInstants(flist));
      this.setMapZoomRange();
    }
    this.migrateAdoptedOverlays();
    // Its own list too: one fetched before the server connection is made
    // never returns, and this is where the charts are first listed after it.
    this.refreshSecondaryCharts();
  }

  // **** CHARTS: Overlays adopted as charts (#784) ****

  // Overlays (`infolayers` entries) currently presented as charts without a
  // chart resource behind them, keyed by chart id → `infolayers` id. Rebuilt
  // on every listing; consulted by the chart delete / properties paths.
  private adoptedOverlays = new Map<string, string>();
  // Overlays whose chart already exists (a migration whose delete did not
  // land, or one another client completed): delete-only work for migration.
  private leftoverOverlays = new Map<string, string>();
  // Adopted chart ids seen for the first time, to be placed above every other
  // chart on the next arrange — an Overlay always rendered above the charts.
  private overlaysToTop = new Set<string>();
  // Set once the `infolayers` collection is known to be absent, so an
  // ordinary boat does not re-request it on every chart refresh.
  private overlaysUnavailable = false;
  // Migration is attempted once per session (it retries on the next load).
  private overlayMigrationTried = false;

  /**
   * @description List the available charts: the server's chart resources plus
   * any legacy Overlays (`infolayers` entries) adopted as charts. Every
   * consumer of the available-chart set goes through here so an adopted
   * Overlay is a chart everywhere -- the chart list, the rendered stack and
   * the host API alike.
   * @param query Filter criteria (charts only)
   * @returns FBChart array (rejects with HTTPErrorResponse)
   */
  public async listChartsFromServer(query?: string): Promise<FBCharts> {
    const charts = await this.listFromServer<FBChart>('charts', query);
    return this.adoptOverlays(charts);
  }

  /**
   * @description Fetch the `infolayers` collection.
   * @returns Entries keyed by id; empty when the collection is unavailable.
   */
  private listOverlays(): Promise<InfoLayers> {
    if (this.overlaysUnavailable) {
      return Promise.resolve({});
    }
    return new Promise((resolve) => {
      this.signalk.api
        .get(this.app.skApiVersion, '/resources/infolayers')
        .subscribe({
          next: (res: InfoLayers) =>
            resolve(res && typeof res === 'object' ? res : {}),
          error: (err: HttpErrorResponse) => {
            // 400 / 404: the collection is not enabled on this server.
            if (err?.status === 400 || err?.status === 404) {
              this.overlaysUnavailable = true;
            } else {
              this.app.debug('** listOverlays:', err);
            }
            resolve({});
          }
        });
    });
  }

  /**
   * @description Present each `infolayers` entry as a chart, alongside the
   * charts already listed. An Overlay whose chart already exists is not
   * adopted (the chart wins) but is remembered so migration can finish the
   * delete. On an Overlay's first sighting its selection is carried over to
   * the chart selection and it is queued to sit on top of the chart order.
   * @param charts Charts listed from the server
   * @returns The list with adopted Overlays appended
   */
  private async adoptOverlays(charts: FBCharts): Promise<FBCharts> {
    const overlays = await this.listOverlays();
    this.adoptedOverlays.clear();
    this.leftoverOverlays.clear();
    const known = new Set(charts.map((c: FBChart) => c[0]));
    const chartOrder = Array.isArray(this.app.config.selections.chartOrder)
      ? this.app.config.selections.chartOrder
      : [];
    let configChanged = false;
    Object.entries(overlays).forEach(([overlayId, overlay]) => {
      if (!isOverlayResource(overlay)) {
        return;
      }
      const chartId = overlayChartId(overlayId);
      if (known.has(chartId)) {
        this.leftoverOverlays.set(chartId, overlayId);
        return;
      }
      this.adoptedOverlays.set(chartId, overlayId);
      if (!chartOrder.includes(chartId)) {
        // first sighting: carry the Overlay's selection across and raise it
        const wasShown =
          !this.selectionIsFiltered('infolayers') ||
          this.selectionHas('infolayers', overlayId);
        if (
          wasShown &&
          this.selectionIsFiltered('charts') &&
          !this.app.config.selections.charts.includes(chartId)
        ) {
          this.app.config.selections.charts.push(chartId);
          configChanged = true;
        }
        this.overlaysToTop.add(chartId);
      }
      charts.push([
        chartId,
        this.transformChart(chartFromOverlay(overlayId, overlay), chartId),
        !this.selectionIsFiltered('charts')
          ? true
          : this.selectionHas('charts', chartId)
      ]);
    });
    if (configChanged) {
      this.app.saveConfig();
    }
    return charts;
  }

  /**
   * @description Convert each adopted Overlay into a real chart resource, then
   * delete the Overlay -- when the session can write charts. Attempted once
   * per load; when a write fails (read-only session, no `charts` collection in
   * resources-provider) the adopted entries keep working and migration is
   * retried on the next load. Idempotent: an Overlay whose chart already
   * exists is only deleted, so concurrent clients and repeated loads are safe.
   */
  private async migrateAdoptedOverlays() {
    if (
      this.overlayMigrationTried ||
      (this.adoptedOverlays.size === 0 && this.leftoverOverlays.size === 0)
    ) {
      return;
    }
    this.overlayMigrationTried = true;
    let migrated = 0;
    for (const [chartId, overlayId] of this.adoptedOverlays) {
      let overlay: InfoLayerResource;
      try {
        overlay = await this.fetchOverlay(overlayId);
      } catch (err) {
        this.app.debug(`** overlay ${overlayId}: not migrated (read)`, err);
        continue;
      }
      const chart = this.transformChart(
        chartFromOverlay(overlayId, overlay),
        chartId
      );
      try {
        await this.postToServer('charts', this.withoutLocalState(chart));
      } catch (err) {
        this.app.debug(`** overlay ${overlayId}: not migrated (write)`, err);
        // the first failure tells us charts are not writable this session
        break;
      }
      this.leftoverOverlays.set(chartId, overlayId);
      migrated++;
    }
    for (const [chartId, overlayId] of this.leftoverOverlays) {
      try {
        await this.deleteOverlay(overlayId);
        this.app.debug(`** overlay ${overlayId}: migrated to chart ${chartId}`);
      } catch (err) {
        this.app.debug(`** overlay ${overlayId}: not removed`, err);
      }
    }
    if (migrated > 0) {
      this.refreshCharts();
    }
  }

  /**
   * @description Fetch an `infolayers` entry.
   * @param overlayId Entry identifier
   * @returns Promise<InfoLayerResource> (rejects with HTTPErrorResponse)
   */
  private fetchOverlay(overlayId: string): Promise<InfoLayerResource> {
    return new Promise((resolve, reject) => {
      this.signalk.api
        .get(this.app.skApiVersion, `/resources/infolayers/${overlayId}`)
        .subscribe({
          next: (res: InfoLayerResource) => {
            if (isOverlayResource(res)) {
              resolve(res);
            } else {
              reject(new Error(`Overlay ${overlayId}: not an InfoLayer`));
            }
          },
          error: (err: HttpErrorResponse) => reject(err)
        });
    });
  }

  /**
   * @description Read a chart's current resource: the chart itself, or -- for
   * an adopted Overlay, which has no chart resource until it migrates -- the
   * `infolayers` entry it is built from.
   * @param id Chart identifier
   * @returns Promise<SKChart> (rejects with HTTPErrorResponse)
   */
  private async readChart(id: string): Promise<SKChart> {
    const overlayId = this.adoptedOverlays.get(id);
    return overlayId
      ? this.transformChart(
          chartFromOverlay(overlayId, await this.fetchOverlay(overlayId)),
          id
        )
      : this.fromServer('charts', id);
  }

  /**
   * @description Delete an `infolayers` entry; an entry already gone counts
   * as deleted.
   * @param overlayId Entry identifier
   */
  private async deleteOverlay(overlayId: string): Promise<void> {
    try {
      await this.deleteFromServer('infolayers', overlayId);
    } catch (err) {
      if ((err as HttpErrorResponse)?.status !== 404) {
        throw err;
      }
    }
  }

  /**
   * @description Migrate one adopted Overlay with the chart the user has
   * edited: create the chart resource under the adopted id, then delete the
   * Overlay. The write path for an adopted entry (Save in Properties).
   * @param chartId Adopted chart id
   * @param chart Edited chart
   */
  private async migrateOverlayWithEdits(chartId: string, chart: SKChart) {
    const overlayId = this.adoptedOverlays.get(chartId);
    chart.identifier = chartId;
    await this.postToServer('charts', this.withoutLocalState(chart));
    if (overlayId) {
      await this.deleteOverlay(overlayId);
    }
    this.selectionAdd('charts', chartId);
    this.refreshCharts();
  }

  /**
   * @description Carry the instant each time-varying chart is showing over
   * to a freshly listed chart set. The selection is session state held only
   * in the cache, and a refresh (toggling another chart, a chart-resource
   * update) rebuilds the cache from the server -- without this, every
   * scrubbed chart would silently snap back to live.
   * @param charts Freshly built chart set
   */
  private withShownInstants(charts: FBCharts): FBCharts {
    const shown = new Map<string, string>();
    // The second chart's first, so the main chart's own win: a chart the
    // second chart shows keeps its instant as the main chart takes it up.
    [this.secondaryChartList(), this.chartCacheSignal()].forEach((list) =>
      list.forEach((c: FBChart) => {
        if (typeof c[1]?.timeValue === 'string') {
          shown.set(c[0], c[1].timeValue);
        }
      })
    );
    const listed = new Set(charts.map((c: FBChart) => c[0]));
    this.holdInstants(
      this.chartCacheSignal().filter((c: FBChart) => !listed.has(c[0]))
    );
    return charts.map((c: FBChart) => {
      if (this.hiddenChartInstants.has(c[0])) {
        return this.withHiddenInstant(c, true);
      }
      const instant = shown.get(c[0]);
      if (instant === undefined || !c[1]?.time) {
        return c;
      }
      return this.chartAtInstant(c, instant);
    });
  }

  /**
   * @description Hold the instant each of a set of charts leaving the map is
   * showing, so it is shown at that instant again rather than live.
   * @param charts Chart entries no longer shown
   */
  private holdInstants(charts: FBCharts) {
    // One the second chart still shows keeps its instant there.
    const stillShown = new Set(
      this.secondaryChartList().map((c: FBChart) => c[0])
    );
    charts.forEach((c: FBChart) => {
      if (typeof c[1]?.timeValue === 'string' && !stillShown.has(c[0])) {
        this.hiddenChartInstants.set(c[0], c[1].timeValue);
      }
    });
  }

  /**
   * @description A chart entry showing the instant held for it while it was
   * not shown, if any (see `chartSetTime`).
   * @param chart Chart entry
   * @param take true when the chart is being shown, so the held instant
   * passes to the cache and is no longer held
   */
  private withHiddenInstant(chart: FBChart, take: boolean): FBChart {
    const instant = this.hiddenChartInstants.get(chart[0]);
    if (instant === undefined) {
      return chart;
    }
    if (take) {
      this.hiddenChartInstants.delete(chart[0]);
    }
    return this.chartIsTemporal(chart)
      ? this.chartAtInstant(chart, instant)
      : chart;
  }

  /**
   * @description A copy of a chart entry showing the given instant.
   * @param chart Chart entry
   * @param instant ISO 8601 instant, or null for the newest frame
   */
  private chartAtInstant(chart: FBChart, instant: string | null): FBChart {
    const updated = new SKChart(chart[1]);
    updated.timeValue = instant;
    return [chart[0], updated, chart[2]];
  }

  /**
   * @description Signal K v2 API transformation
   * @param chart Chart entry from server
   * @param id Chart resource identifier
   * @returns SKChart object
   */
  private transformChart(chart: LegacyChartResource, id: string): SKChart {
    // v1->2 alignment
    if (chart.tilemapUrl) {
      chart.url = chart.tilemapUrl;
    }
    if (chart.chartLayers) {
      chart.layers = chart.chartLayers;
    }
    if (chart.serverType && !chart.type) {
      chart.type = chart.serverType;
    }
    if (chart.url) {
      // ensure host is in url
      if (chart.url.startsWith('/') || !chart.url.startsWith('http')) {
        chart.url = this.app.hostDef.url + chart.url;
      }
    }
    // A time-varying chart's instant template is stated relative to the
    // server the same way; an untyped chart still renders (as raster tiles),
    // so it is resolved regardless of type.
    const time = chart.time;
    const timeUrl = time?.url;
    if (time && typeof timeUrl === 'string' && !/^https?:\/\//i.test(timeUrl)) {
      chart.time = {
        ...time,
        url: `${this.app.hostDef.url.replace(/\/+$/, '')}/${timeUrl.replace(/^\/+/, '')}`
      };
    }
    // Keep the resource's own opacity before the user's setting replaces it,
    // so a write back to the server carries it (withoutLocalState).
    const resourceOpacity =
      typeof chart.defaultOpacity === 'number' ? chart.defaultOpacity : null;
    // map local chart opacity (use a defined-check, not truthiness, so a fully
    // transparent 0 is honored rather than silently dropped on refresh)
    if (typeof this.app.config.selections.chartOpacity[id] !== 'undefined') {
      chart.defaultOpacity = this.app.config.selections.chartOpacity[id];
    }
    const adj = this.app.config.selections.chartImageAdjustment?.[id];
    if (typeof adj !== 'undefined') {
      chart.imageAdjustment = adj;
    }
    const dmz = this.app.config.selections.chartDisplayMinZoom?.[id];
    if (typeof dmz !== 'undefined') {
      chart.displayMinZoom = dmz;
    }
    const skChart = new SKChart(chart);
    skChart.resourceOpacity = resourceOpacity;
    return skChart;
  }

  /**
   * @description Calculate the aggregated min / max zoom from the selected charts
   * @param useDefault Uses the default extent when true
   */
  public setMapZoomRange(useDefault?: boolean) {
    const defaultExtent = {
      min: 2,
      max: 28
    };

    if (useDefault || !this.app.uiConfig().mapConstrainZoom) {
      this.app.MAP_ZOOM_EXTENT = defaultExtent;
    } else {
      const derivedExtent = {
        min: 1000,
        max: -1
      };
      this.chartCacheSignal().forEach((c) => {
        if (c[2]) {
          // selected
          if (c[1].minZoom < derivedExtent.min) {
            derivedExtent.min = c[1].minZoom;
          }
          if (c[1].maxZoom > derivedExtent.max) {
            derivedExtent.max = c[1].maxZoom;
          }
        }
      });
      // fall back to the default when no selected chart supplied a bound
      this.app.MAP_ZOOM_EXTENT = {
        min: derivedExtent.min === 1000 ? defaultExtent.min : derivedExtent.min,
        max: derivedExtent.max === -1 ? defaultExtent.max : derivedExtent.max
      };
      this.app.debug('*** MAP_ZOOM_EXTENT', this.app.MAP_ZOOM_EXTENT);
    }
  }

  /**
   * @description Confirm Chart Deletion
   * @param id Chart identifier
   */
  public deleteChart(id: string) {
    if (!id) {
      return;
    }
    this.app
      .showConfirm(
        'Do you want to delete this Chart source?\n',
        'Delete Chart:',
        'YES',
        'NO'
      )
      .subscribe((result: { ok: boolean }) => {
        if (result && result.ok) {
          this.deleteChartFromServer(id)
            .then(() => this.forgetChartSettings(id))
            .catch((err: HttpErrorResponse) =>
              this.app.parseHttpErrorResponse(err)
            );
        }
      });
  }

  /**
   * @description Delete a chart resource. For a chart that is (or was) an
   * Overlay, remove the `infolayers` entry too -- otherwise a leftover entry
   * would be adopted again on the next listing -- and accept either record
   * being already gone.
   * @param id Chart identifier
   */
  private async deleteChartFromServer(id: string): Promise<void> {
    const overlayId = overlayIdFromChartId(id);
    if (!overlayId) {
      return this.deleteFromServer('charts', id, 'resources-provider');
    }
    if (!this.adoptedOverlays.has(id)) {
      try {
        await this.deleteFromServer('charts', id, 'resources-provider');
      } catch (err) {
        if ((err as HttpErrorResponse)?.status !== 404) {
          throw err;
        }
      }
    }
    await this.deleteOverlay(overlayId);
    this.refreshCharts();
  }

  /**
   * @description Drop the per-chart settings held for a chart that is gone.
   * Called on a confirmed delete rather than when a chart is missing from a
   * listing: a provider that is down this session takes its charts out of the
   * list without them having been deleted, and the settings are the user's
   * work -- an opacity, an image adjustment, a minimum zoom, a loop range
   * tuned against a chart set. They cost a few config keys if a chart is deleted elsewhere,
   * and cannot be recovered if dropped while the chart is only away.
   * @param id Chart identifier
   */
  private forgetChartSettings(id: string) {
    const selections = this.app.config.selections;
    const held = [
      selections.chartOpacity,
      selections.chartImageAdjustment,
      selections.chartDisplayMinZoom,
      selections.chartTimeLoop
    ].filter((settings) => id in settings);
    if (held.length === 0) {
      return;
    }
    held.forEach((settings) => delete settings[id]);
    this.app.saveConfig();
  }

  /**
   * @description Sort charts by scale (descending)
   * @param chartList FBChart array
   * @returns Sorted FBChart array
   */
  private sortByScaleDesc(chartList: FBCharts) {
    return chartList.sort((a, b) => {
      return b[1].scale - a[1].scale;
    });
  }

  /**
   * @description Arrange chart layers in defined order (app.config.selections.chartOrder).
   * @param chartList FBChart array
   * @returns Ordered FBChart array
   */
  public arrangeChartLayers(chartList: FBCharts) {
    if (!Array.isArray(this.app.config.selections.chartOrder)) {
      this.app.config.selections.chartOrder = [];
    }
    const chartOrder = this.app.config.selections.chartOrder;
    // ensure chartList ids are included in chartOrder
    chartList.forEach((c: FBChart) => {
      if (!chartOrder.includes(c[0])) {
        chartOrder.push(c[0]);
      }
    });
    // a newly adopted Overlay goes above every chart (bottom-first order, so
    // last), once it is in the rendered set
    chartList.forEach((c: FBChart) => {
      if (this.overlaysToTop.has(c[0])) {
        this.overlaysToTop.delete(c[0]);
        chartOrder.splice(chartOrder.indexOf(c[0]), 1);
        chartOrder.push(c[0]);
      }
    });

    const chtIds = chartList.map((c: FBChart) => c[0]);
    const refList = chartOrder.filter((i: string) => chtIds.includes(i));

    for (let destidx = 0; destidx < refList.length; destidx++) {
      const srcidx = chartList.findIndex(
        (c: FBChart) => c[0] === refList[destidx]
      );
      if (srcidx !== -1) {
        moveItemInArray(chartList, srcidx, destidx + 1);
      }
    }
    return chartList.slice();
  }

  /**
   * @description Trigger re-order of chart cache entries
   */
  public chartReorder() {
    this.chartCacheSignal.update((current: FBCharts) => {
      return this.arrangeChartLayers(current);
    });
  }

  /**
   * @description Add FBChart objects to the Chart Cache
   * @param ids Array of chart identifiers. If not supplied all charts will be added.
   */
  public chartAddFromServer(ids?: string[]) {
    if (!ids) {
      // add all charts retrieved from server
      this.selectionUnfilter('charts');
    } else {
      if (this.selectionIsFiltered('charts')) {
        this.selectionAdd('charts', ids);
      }
    }
    this.refreshCharts();
  }

  /**
   * @description Add FBChart objects to the Chart Cache
   * @param charts FBChart array
   */
  public chartAdd(charts: FBCharts) {
    // A chart the second chart shows already keeps the instant it shows
    // there: both draw the one layer.
    const shown = new Map(
      this.secondaryChartList().map((c: FBChart) => [c[0], c[1]?.timeValue])
    );
    charts = charts.map((c: FBChart) => {
      const instant = shown.get(c[0]);
      return typeof instant === 'string' && this.chartIsTemporal(c)
        ? this.chartAtInstant(c, instant)
        : this.withHiddenInstant(c, true);
    });
    this.chartCacheSignal.update((current: FBCharts) => {
      if (this.selectionIsFiltered('charts')) {
        this.selectionAdd(
          'charts',
          charts.map((c: FBChart) => c[0])
        );
      }
      return this.arrangeChartLayers(current.concat(charts));
    });
  }

  /**
   * @description Remove FBChart objects from the Chart Cache
   * @param ids Array of chart identifiers. If not supplied all charts are removed.
   */
  public chartRemove(ids?: string[]) {
    this.holdInstants(
      ids
        ? this.chartCacheSignal().filter((c: FBChart) => ids.includes(c[0]))
        : this.chartCacheSignal()
    );
    this.chartCacheSignal.update((current: FBCharts) => {
      if (!ids) {
        // remove all entries
        this.selectionClear('charts');
        this.app.saveConfig();
        return [];
      } else {
        this.selectionRemove('charts', ids);
        return current.filter((c) => !ids.includes(c[0]));
      }
    });
  }

  /**
   * @description Update opacity value of Chart object in the Chart Cache
   * @param id Chart identifier
   * @param value Opacity value to set (0-1)
   */
  public chartSetOpacity(id: string, value: number) {
    if (!id || !Number.isFinite(value)) {
      return;
    }
    this.updateShownChart(id, (c: FBChart) => {
      const updated = new SKChart(c[1]);
      updated.defaultOpacity = value;
      return [c[0], updated, c[2]];
    });
  }

  /**
   * @description Update the image adjustment (brightness/contrast) of a Chart
   * object in the Chart Cache so a currently-visible layer re-renders.
   * @param id Chart identifier
   * @param value Image adjustment to set
   */
  public chartSetImageAdjustment(id: string, value: ChartImageAdjustment) {
    if (!id || !value) {
      return;
    }
    this.updateShownChart(id, (c: FBChart) => {
      const updated = new SKChart(c[1]);
      updated.imageAdjustment = value;
      return [c[0], updated, c[2]];
    });
  }

  /**
   * @description Update the display minimum zoom of a Chart object in the
   * Chart Cache so a currently-visible layer re-renders.
   * @param id Chart identifier
   * @param value Zoom level to set. Omit to clear it.
   */
  public chartSetDisplayMinZoom(id: string, value?: number) {
    if (!id) {
      return;
    }
    this.updateShownChart(id, (c: FBChart) => {
      const updated = new SKChart(c[1]);
      updated.displayMinZoom = value;
      return [c[0], updated, c[2]];
    });
  }

  /**
   * @description Show a time-varying chart at an instant, or its newest frame
   * (the live frame where the source serves one; the newest frame that exists
   * on an archival source, which the layer resolves as it requests it).
   * Session state only: it lands in the chart cache so the visible layer
   * retargets, and is never persisted -- every chart starts on its newest
   * frame on load. An explicit instant stays where it is put: nothing moves
   * it but another call here, or the time control closing (see
   * `openChartTime`). Charts without a time dimension are left untouched.
   * A chart that is not shown is not in the cache: its instant is held until
   * the chart is next shown, so it opens at that instant rather than live --
   * as does a chart hidden while showing one.
   * @param id Chart identifier
   * @param time ISO 8601 instant, or null for the newest frame. Passed
   * through to the source unchanged (no snapping or clamping): resolving it
   * to a frame is the provider's business.
   */
  public chartSetTime(id: string, time: string | null) {
    if (!id || (time !== null && !isChartTimeInstant(time))) {
      return;
    }
    const entry = this.shownChart(id);
    if (!entry) {
      if (time === null) {
        this.hiddenChartInstants.delete(id);
      } else {
        this.hiddenChartInstants.set(id, time);
      }
      return;
    }
    if (!this.chartIsTemporal(entry) || entry[1].timeValue === time) {
      return;
    }
    this.updateShownChart(id, (c: FBChart) => this.chartAtInstant(c, time));
  }

  /**
   * @description Keep a re-read of the time dimension going for every
   * displayed time-varying chart with a refresh interval, and drop the rest
   * -- a chart taken off the map, or whose interval changed (its timer
   * restarts on the new cadence). The layer's own tile refresh re-requests
   * the newest frame on the same cadence; this is what keeps the timeline
   * that frame is resolved against (and that the time control scrubs over)
   * current, so an archival source that keeps adding frames (IEM's NEXRAD
   * WMS-T, whose default is a fixed day in 2011) is not shown the frame it
   * opened on for ever.
   * @param charts The displayed-chart set
   */
  private syncChartTimeRefreshers(charts: FBCharts) {
    const wanted = new Map<string, FBChart>();
    charts.forEach((c: FBChart) => {
      if (
        this.chartIsTemporal(c) &&
        chartRefreshIntervalMs(c[1].refreshInterval) !== undefined
      ) {
        wanted.set(c[0], c);
      }
    });
    this.chartTimeRefreshers.forEach((refresher, id) => {
      const interval = chartRefreshIntervalMs(
        wanted.get(id)?.[1].refreshInterval
      );
      if (interval !== refresher.interval) {
        clearInterval(refresher.timer);
        this.chartTimeRefreshers.delete(id);
      }
    });
    wanted.forEach((c: FBChart, id: string) => {
      const interval = chartRefreshIntervalMs(c[1].refreshInterval);
      if (this.chartTimeRefreshers.has(id) || interval === undefined) {
        return;
      }
      this.chartTimeRefreshers.set(id, {
        interval,
        timer: setInterval(() => this.chartRefreshTimeDimension(id), interval),
        pending: null
      });
      // A user-added chart's stored dimension is as old as its last
      // write-back, so it is brought up to date at once rather than a whole
      // interval later; a plugin's resource was just listed and is current.
      if (this.chartIsUserAddedMapService(c)) {
        this.chartRefreshTimeDimension(id);
      }
    });
  }

  /**
   * @description One refresh tick of a time-varying chart: re-read its time
   * dimension so the timeline reflects the frames on offer now (a `values`
   * list grows, a rolling `from`/`to` moves on -- the copy taken when the
   * chart was listed never would). The selected instant is left alone: a
   * chart showing its newest frame (`null`) is re-resolved against the fresh
   * timeline by its layer, and an explicit instant never moves on its own.
   * A plugin-served chart is re-read from its resource, which the provider
   * keeps current; a user-added WMS / WMTS chart from the map service
   * itself, since its resource is only the snapshot of GetCapabilities taken
   * when it was saved (#804). A re-read that fails (offline) leaves the
   * timeline already held in place.
   * @param id Chart identifier
   */
  public async chartRefreshTimeDimension(id: string) {
    const refresher = this.chartTimeRefreshers.get(id);
    const chart = this.shownChart(id);
    if (!refresher || !chart) {
      return;
    }
    // One re-read at a time; one that has been out for a whole interval is
    // given up on (a request has no timeout of its own), so a stalled
    // connection cannot hold the chart on a stale timeline for ever.
    const started = Date.now();
    if (
      refresher.pending !== null &&
      started - refresher.pending < refresher.interval
    ) {
      return;
    }
    refresher.pending = started;
    try {
      const fresh = await Promise.race([
        this.chartIsUserAddedMapService(chart)
          ? this.chartTimeFromMapService(chart)
          : this.readChart(id),
        new Promise<undefined>((resolve) =>
          setTimeout(() => resolve(undefined), refresher.interval)
        )
      ]);
      if (
        fresh &&
        this.chartSetTimeDimension(id, fresh.time) &&
        this.chartIsUserAddedMapService(chart) &&
        !this.adoptedOverlays.has(id)
      ) {
        // Keep the stored resource current, so the next session (and any
        // other consumer of the resource) starts from this list rather than
        // the one saved when the chart was added. The delta this raises is
        // absorbed in place by every client (absorbChartDelta). An adopted
        // Overlay has no chart resource to keep current -- writing one would
        // be half a migration -- so it is only ever refreshed in memory.
        const updated = this.shownChart(id);
        if (updated) {
          this.putToServer(
            'charts',
            id,
            this.withoutLocalState(updated[1])
          ).catch((err) =>
            this.app.debug(
              `** chartRefreshTimeDimension(${id}): write-back failed`,
              err
            )
          );
        }
      }
    } catch (err) {
      this.app.debug(
        `** chartRefreshTimeDimension(${id}): re-read failed`,
        err
      );
    } finally {
      if (refresher.pending === started) {
        refresher.pending = null;
      }
    }
  }

  /**
   * @description True for a WMS / WMTS chart the user added through
   * Freeboard: it lives in the `resources-provider` store, so nothing keeps
   * its `time` block current but a fresh look at the service.
   * @param chart Chart entry
   */
  private chartIsUserAddedMapService(chart: FBChart): boolean {
    const type = chart[1]?.type?.toLowerCase();
    return (
      chart[1]?.source?.toLowerCase() === 'resources-provider' &&
      (type === 'wms' || type === 'wmts')
    );
  }

  /**
   * @description A user-added chart's time dimension as its map service
   * declares it now: GetCapabilities parsed in the worker (as the Properties
   * dialog does) and the dimension of the chart's layers taken from it. No
   * dimension means the layers are no longer time-varying, as it would in
   * the dialog. Rejects when the capabilities cannot be fetched or parsed,
   * so a chart is never stripped of its timeline by a network failure.
   * @param chart Chart entry
   */
  private async chartTimeFromMapService(
    chart: FBChart
  ): Promise<{ time?: ChartTimeDimension }> {
    const url = chart[1].url;
    if (!url) {
      throw new Error(`Chart ${chart[0]} has no url`);
    }
    const capabilities =
      chart[1].type?.toLowerCase() === 'wmts'
        ? await wmtsCapabilitiesInWorker(url)
        : await wmsCapabilitiesInWorker(url);
    return { time: chartTimeFromLayers(capabilities, chart[1].layers) };
  }

  /**
   * @description Replace a displayed chart's time dimension with a freshly
   * read one, when it differs. Session state like the selected instant is
   * kept; the Time palette and the layer follow the cache.
   * @param id Chart identifier
   * @param time The time dimension as the service states it now
   * @returns true when the dimension changed
   */
  private chartSetTimeDimension(
    id: string,
    time?: ChartTimeDimension
  ): boolean {
    const entry = this.shownChart(id);
    if (!entry || JSON.stringify(entry[1].time) === JSON.stringify(time)) {
      return false;
    }
    this.updateShownChart(id, (c: FBChart) => {
      const updated = new SKChart(c[1]);
      updated.time = time;
      return [c[0], updated, c[2]];
    });
    return true;
  }

  /**
   * @description Show a set of time-varying charts at an instant, or their
   * newest frame (`null`) -- the batch form of `chartSetTime`, for the host
   * API. Charts without a time dimension are left untouched.
   * @param ids Chart identifiers
   * @param time ISO 8601 instant, or null for the newest frame
   */
  public setChartsTime(ids: string[], time: string | null) {
    if (!Array.isArray(ids)) {
      return;
    }
    ids.forEach((id: string) => this.chartSetTime(id, time));
  }

  /**
   * @description True when a chart has a time dimension its layer can apply
   * -- a `time` block with a usable timeline, on a raster layer (an untyped
   * chart is drawn as raster tiles; a vector chart never applies one). The
   * URL-template sources (tilelayer, tileJSON) also need the `time.url`
   * template to request an instant with; WMS and WMTS take it through the
   * request parameter / dimension instead, and S-104 and S-111 charts read
   * the instant from their datasets. Without this a chart could be
   * "scrubbed" while still showing live tiles, its auto-refresh suspended.
   * @param chart Chart entry
   */
  public chartIsTemporal(chart: FBChart): boolean {
    const dim = chart?.[1]?.time;
    if (!dim || chartTimeline(dim) === null) {
      return false;
    }
    const type = chart[1].type?.toLowerCase();
    const format = chart[1].format?.toLowerCase();
    const hasTemplate = typeof dim.url === 'string' && dim.url.length > 0;
    if (!type) {
      return hasTemplate;
    }
    if (type === 'tilelayer') {
      return hasTemplate && !(format === 'pbf' || format === 'mvt');
    }
    if (type === 'tilejson') {
      return hasTemplate;
    }
    return (
      type === 'wms' || type === 'wmts' || type === 's-104' || type === 's-111'
    );
  }

  /**
   * @description Open the modeless, draggable Time palette for a time-varying
   * chart. Scrubbing takes effect live on the map. Scrubbing back in time is
   * something done with the palette in view: closing it returns the chart to
   * its newest frame, discarding whatever was scrubbed -- there is no use for
   * a chart left on an old frame with nothing on screen to say so. Owned
   * here (not the chart list) so the list can stay open beside it.
   * @param chart Chart to scrub
   */
  public openChartTime(chart: FBChart) {
    const id = chart[0];
    // The loop range is remembered per chart; written back when the palette
    // closes rather than on every drag of a handle.
    let loop: ChartTimeLoopOffsets | undefined;
    const ref = this.openChartPalette<ChartTimeDialog, void>(
      ChartTimeDialog,
      {
        width: '320px',
        data: {
          text: chart[1]?.name ?? '',
          // Read live: the dimension is re-read from the server on each
          // refresh tick (the frames a provider offers move on), and the
          // value can move under the palette (an extension retargeting the
          // chart) -- the bar must follow both.
          dimension: computed(() => this.shownChart(id)?.[1]?.time),
          value: computed(() => this.shownChart(id)?.[1]?.timeValue ?? null),
          onChange: (value: string | null) => {
            this.chartSetTime(id, value);
          },
          loop: this.app.config.selections.chartTimeLoop?.[id] ?? null,
          onLoopChange: (value: ChartTimeLoopOffsets) => {
            loop = value;
          },
          position: this.onScreenPalettePosition(
            this.app.config.timePalettePos,
            320
          ),
          onMoved: (position: PalettePosition) => {
            this.app.config.timePalettePos = position;
            this.app.saveConfig();
          }
        }
      },
      `time:${id}`
    );
    ref.afterClosed().subscribe(() => {
      // Reopened for the same chart before this one had closed: the palette
      // is still in view, so the selection is the replacement's to keep.
      const handedOver = this.paletteHandedOver(`time:${id}`, ref);
      this.releaseChartPalette(ref);
      if (!handedOver) {
        this.chartSetTime(id, null);
      }
      if (loop) {
        this.app.config.selections.chartTimeLoop[id] = loop;
        this.app.saveConfig();
      }
    });
  }

  /**
   * @description Open the modeless, draggable Image Adjustment palette for a
   * chart. Sliders take effect live; SAVE persists per-chart, closing (cancel)
   * reverts to the pre-edit values. Owned here (not the chart list) so the list
   * can stay open beside it while several charts are adjusted.
   * @param chart Chart to adjust
   */
  public openImageAdjustment(chart: FBChart) {
    const id = chart[0];
    const saved: Partial<ChartImageAdjustment> | undefined =
      this.app.config.selections.chartImageAdjustment[id] ??
      chart[1]?.imageAdjustment;
    const original: ChartImageAdjustment = {
      brightness: 1,
      contrast: 1,
      ...saved
    };

    const ref = this.openChartPalette<
      ImageAdjustmentDialog,
      ImageAdjustmentDialogResult
    >(
      ImageAdjustmentDialog,
      {
        width: '290px',
        data: {
          text: chart[1]?.name ?? '',
          value: { ...original },
          position: this.onScreenPalettePosition(
            this.app.config.imageAdjustPalettePos,
            290
          ),
          onChange: (value: ChartImageAdjustment) => {
            this.chartSetImageAdjustment(id, value);
          },
          onMoved: (position: PalettePosition) => {
            this.app.config.imageAdjustPalettePos = position;
            this.app.saveConfig();
          }
        }
      },
      `imageAdjustment:${id}`
    );

    ref.afterClosed().subscribe((result?: ImageAdjustmentDialogResult) => {
      const handedOver = this.paletteHandedOver(`imageAdjustment:${id}`, ref);
      this.releaseChartPalette(ref);
      if (result?.apply) {
        this.app.config.selections.chartImageAdjustment[id] = result.value;
        this.chartSetImageAdjustment(id, result.value);
        this.app.saveConfig();
      } else if (!handedOver) {
        // cancelled - restore the pre-edit adjustment
        this.chartSetImageAdjustment(id, original);
      }
    });
  }

  /**
   * @description Open the modeless Display Zoom dialog for a chart. The bound
   * takes effect live so the map can be zoomed to judge it; APPLY persists
   * per-chart, closing reverts to the pre-edit value. Owned here (not the chart
   * list) so the list can stay open alongside it while a set is balanced.
   * Opening one for another chart closes the current one, discarding its
   * preview.
   * @param chart Chart to bound
   * @param onApplied Called with the persisted value so the caller can mirror
   * it onto its own copy of the chart
   */
  public openDisplayMinZoom(
    chart: FBChart,
    onApplied?: (value?: number) => void
  ) {
    const id = chart[0];
    const original =
      this.app.config.selections.chartDisplayMinZoom[id] ??
      chart[1]?.displayMinZoom;

    const ref = this.openChartPalette<
      ChartMinZoomDialog,
      ChartMinZoomDialogResult
    >(
      ChartMinZoomDialog,
      {
        width: '300px',
        data: {
          text: chart[1]?.name ?? '',
          value: original,
          declaredMin: chart[1]?.minZoom,
          declaredMax: chart[1]?.maxZoom,
          currentZoom: () => this.app.mapZoom(),
          onChange: (value?: number) => {
            this.chartSetDisplayMinZoom(id, value);
          }
        }
      },
      `displayMinZoom:${id}`
    );

    ref.afterClosed().subscribe((result?: ChartMinZoomDialogResult) => {
      const handedOver = this.paletteHandedOver(`displayMinZoom:${id}`, ref);
      this.releaseChartPalette(ref);
      if (result?.apply) {
        if (typeof result.value === 'number') {
          this.app.config.selections.chartDisplayMinZoom[id] = result.value;
        } else {
          delete this.app.config.selections.chartDisplayMinZoom[id];
        }
        this.chartSetDisplayMinZoom(id, result.value);
        this.app.saveConfig();
        onApplied?.(result.value);
      } else if (!handedOver) {
        // closed without applying - restore the pre-edit value
        this.chartSetDisplayMinZoom(id, original);
      }
    });
  }

  /**
   * @description Open a modeless per-chart palette, replacing any already open.
   * They are backdrop-less and share a position, so only one may be on screen.
   * @param component Palette component
   * @param config Component-specific dialog config
   * @param edit What the palette edits, as `<setting>:<chart id>` -- the same
   * string identifies a later palette as a continuation of this edit rather
   * than a different one
   */
  private openChartPalette<T, R>(
    component: ComponentType<T>,
    config: MatDialogConfig<unknown>,
    edit: string
  ): MatDialogRef<T, R> {
    this.chartPaletteRef?.close();
    const ref = this.dialog.open<T, unknown, R>(component, {
      hasBackdrop: false,
      disableClose: true,
      autoFocus: false,
      restoreFocus: false,
      // Clear of the chart list, which stays open beside it, unless the
      // viewport is too narrow for both.
      position: {
        top: `${PALETTE_TOP}px`,
        left: `${this.chartDialogLeft()}px`
      },
      ...config
    });
    this.chartPaletteRef = ref;
    this.chartPaletteEdit = edit;
    return ref;
  }

  /**
   * @description Forget a closed palette. `afterClosed` fires after the next
   * `open()` has already stored its ref, so only clear the field when it still
   * points at the palette that closed.
   * @param ref Palette that closed
   */
  private releaseChartPalette(ref: MatDialogRef<unknown, unknown>) {
    if (this.chartPaletteRef === ref) {
      this.chartPaletteRef = undefined;
      this.chartPaletteEdit = undefined;
    }
  }

  /**
   * @description True when the palette that closed was replaced by a newer one
   * over the same edit. Its preview belongs to the replacement by then, so the
   * cancel path must leave it alone -- `afterClosed` arrives an exit animation
   * late, and on a slow client that is long enough for a queued click to have
   * opened the replacement and moved the value.
   * @param edit Edit the closing palette was opened for
   * @param ref Palette that closed
   */
  private paletteHandedOver(
    edit: string,
    ref: MatDialogRef<unknown, unknown>
  ): boolean {
    return this.chartPaletteRef !== ref && this.chartPaletteEdit === edit;
  }

  /**
   * @description A saved palette drag offset brought back on screen. The offset
   * is relative to where the palette opens, which moved to clear the chart list,
   * so an offset saved against the old origin could put the drag handle -- the
   * only way to move it back -- past the viewport edge.
   */
  private onScreenPalettePosition(
    position: PalettePosition | null,
    width: number
  ): PalettePosition | null {
    if (!position) {
      return position;
    }
    // The saved offset is relative to where the palette opens, which moved to
    // clear the chart list. Left as-is, a palette dragged right under the old
    // origin could land past the viewport edge, taking its drag handle with it.
    const left = this.chartDialogLeft();
    const maxX = window.innerWidth - left - width - 8;
    const minX = -(left - 8);
    // Downward too: an offset saved on a tall window drops the palette off the
    // bottom of a short one, which hides the same drag handle.
    const maxY = Math.max(0, window.innerHeight - PALETTE_TOP - PALETTE_HEADER);
    return {
      x: Math.max(minX, Math.min(position.x, maxX)),
      y: Math.max(0, Math.min(position.y, maxY))
    };
  }

  /**
   * @description Left offset that clears the chart list when both are open,
   * clamped so the palette stays on screen on a narrow display.
   */
  private chartDialogLeft(): number {
    // Matches .leftMenuPanel in app.component.css.
    const CHART_LIST_WIDTH = 315;
    const DIALOG_WIDTH = 300;
    const GAP = 8;
    return Math.max(
      GAP,
      Math.min(
        CHART_LIST_WIDTH + GAP,
        window.innerWidth - DIALOG_WIDTH - GAP * 2
      )
    );
  }

  /**
   * @description The second chart's chart selection to start from: its own,
   * or the main chart's while it shows those.
   * @returns Chart ids, or null for every chart
   */
  public secondaryChartSelection(): string[] | null {
    const own = this.splitView.secondaryCharts();
    if (own !== undefined) {
      return own;
    }
    const main = this.app.config.selections.charts;
    return Array.isArray(main) ? [...main] : null;
  }

  /**
   * @description Show or hide charts on the split view's second chart, as
   * chartSelected does on the main chart.
   * @param ids Chart identifiers
   */
  public async secondaryChartSelected(ids: string | string[]) {
    ids = !Array.isArray(ids) ? [ids] : ids;
    let selected = this.secondaryChartSelection();
    if (selected === null) {
      try {
        const all = this.appendOSM(await this.listChartsFromServer());
        // Another toggle may have given it a selection while this listed.
        selected =
          this.secondaryChartSelection() ?? all.map((c: FBChart) => c[0]);
      } catch (err) {
        this.app.debug('** secondaryChartSelected:', err);
        return;
      }
    }
    for (const id of ids) {
      selected = selected.includes(id)
        ? selected.filter((s: string) => s !== id)
        : selected.concat(id);
    }
    this.splitView.setCharts(selected);
  }

  /**
   * @description Select the charts with the supplied ids for inclusion into the cache.
   * @param ids Array of chart identifiers
   */
  public chartSelected(ids: string | string[]) {
    ids = !Array.isArray(ids) ? [ids] : ids;
    ids.forEach((id: string) => {
      if (!this.selectionHas('charts', id)) {
        this.selectionAdd('charts', id);
      } else {
        this.selectionRemove('charts', id);
      }
    });
    this.refreshCharts();
  }

  // **** CHARTS: Plotter Extensions host API (`charts` capability) ****

  /**
   * @description Full available chart set (server charts + built-in defaults)
   * in host-API display order: **topmost first**. Visible charts come first in
   * their current stacking order (the rendered order reversed); hidden charts
   * follow. Backs the `chart.list` host method.
   * @returns Promise resolving to an ordered FBChart array
   */
  public async chartsForHostApi(): Promise<FBCharts> {
    let available: FBCharts;
    try {
      available = this.appendOSM(await this.listChartsFromServer());
    } catch (err) {
      this.app.debug('** chartsForHostApi:', err);
      available = this.appendOSM([]);
    }
    // Reconcile the rendered set against the freshly-fetched available charts:
    // a chart dropped server-side may still linger in the cache, and callers
    // treat this list as the source of truth for which ids are managed.
    const availableIds = new Set(available.map((c: FBChart) => c[0]));
    const visibleKnown = this.chartCacheSignal()
      .slice()
      .reverse()
      .filter((c: FBChart) => availableIds.has(c[0]));
    const seen = new Set(visibleKnown.map((c: FBChart) => c[0]));
    const hidden = available
      .filter((c: FBChart) => !seen.has(c[0]))
      .map((c: FBChart) => this.withHiddenInstant(c, false));
    return visibleKnown.concat(hidden);
  }

  /**
   * @description Set the visibility of a set of charts to an explicit value
   * (idempotent). Mirrors the chart-list UI's selection algorithm: recompute
   * the visible id set, then either unfilter (all shown) or store the explicit
   * subset. Callers should pass ids already known to be managed charts.
   * @param ids Chart identifiers to show/hide
   * @param visible true to show, false to hide
   */
  public async setChartsVisibility(ids: string[], visible: boolean) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return;
    }
    let available: FBCharts;
    try {
      available = this.appendOSM(await this.listChartsFromServer());
    } catch (err) {
      // A transient fetch failure leaves us unable to reason about the current
      // visible set; degrade like the sibling chart methods and leave the
      // selection state untouched rather than corrupt it.
      this.app.debug('** setChartsVisibility:', err);
      return;
    }
    const nowVisible = new Set(
      available.filter((c: FBChart) => c[2]).map((c: FBChart) => c[0])
    );
    let changed = false;
    ids.forEach((id: string) => {
      if (nowVisible.has(id) === visible) {
        return;
      }
      changed = true;
      if (visible) {
        nowVisible.add(id);
      } else {
        nowVisible.delete(id);
      }
    });
    if (!changed) {
      return;
    }
    // Compare by id, not count: an id not listed yet (a chart just created)
    // must not stand in for a chart the user has hidden.
    if (available.every((c: FBChart) => nowVisible.has(c[0]))) {
      this.selectionUnfilter('charts');
    } else {
      this.selectionClear('charts');
      this.selectionAdd('charts', [...nowVisible]);
    }
    await this.refreshCharts();
  }

  /**
   * @description Display every chart, or none: a reset. Each change goes
   * through setChartsVisibility; the selection is then set to "all" or
   * "none" even where no chart changed, so a chart added later follows the
   * choice.
   * @param visible Display all when true, none when false
   */
  public async setAllChartsVisible(visible: boolean) {
    const charts = await this.chartsForHostApi();
    await this.setChartsVisibility(
      charts.map((c: FBChart) => c[0]),
      visible
    );
    const done = visible
      ? !this.selectionIsFiltered('charts')
      : this.selectionLists.charts?.length === 0;
    if (!done) {
      if (visible) {
        this.selectionUnfilter('charts');
      } else {
        this.selectionClear('charts');
      }
      await this.refreshCharts();
    }
  }

  /**
   * @description Set display opacity (0-1) on a set of charts. Persists to
   * config so the value survives a refresh and applies to a chart once it
   * becomes visible; also updates the rendered cache for currently-visible ones.
   * @param ids Chart identifiers
   * @param value Opacity value (0-1)
   */
  public setChartsOpacity(ids: string[], value: number) {
    if (
      !Array.isArray(ids) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 1
    ) {
      return;
    }
    ids.forEach((id: string) => {
      this.app.config.selections.chartOpacity[id] = value;
      this.chartSetOpacity(id, value);
    });
    this.app.saveConfig();
  }

  /**
   * @description Set the chart display/stacking order from a **topmost-first**
   * id list. Ids the caller omits keep their existing relative order below the
   * named ones. The stored `chartOrder` is bottom-first (see the chart-layers
   * reorder), so the request is reversed before storing; `chartReorder()` then
   * applies it to the rendered set (host-clamped to the visible charts).
   * @param orderTopmostFirst Chart identifiers, topmost first
   */
  public setChartsOrder(orderTopmostFirst: string[]) {
    if (!Array.isArray(orderTopmostFirst)) {
      return;
    }
    const existing = Array.isArray(this.app.config.selections.chartOrder)
      ? this.app.config.selections.chartOrder.slice()
      : [];
    const requestedBottomFirst = orderTopmostFirst.slice().reverse();
    const named = new Set(requestedBottomFirst);
    const remainder = existing.filter((id: string) => !named.has(id));
    this.app.config.selections.chartOrder =
      remainder.concat(requestedBottomFirst);
    this.app.saveConfig();
    this.chartReorder();
  }

  /**
   * @description Create new Chart and save to server
   * @param chart
   */
  public newChart(chart: SKChart) {
    if (!chart) {
      return;
    }
    this.dialog
      .open(ChartPropertiesDialog, {
        disableClose: true,
        data: chart
      })
      .afterClosed()
      .subscribe(async (r: { save: boolean; chart: SKChart }) => {
        if (r.save) {
          try {
            const cht = await this.postToServer(
              'charts',
              this.withoutLocalState(r.chart)
            );
            if (cht.id) {
              this.selectionAdd('charts', cht.id);
            }
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Fetch Chart with supplied id and display edit dialog
   * @param id chart identifier
   */
  public async editChartInfo(id: string) {
    if (!id) {
      return;
    }
    let chart: SKChart;
    if (['openseamap', 'openstreetmap'].includes(id)) {
      chart = new SKChart({
        name: id === 'openseamap' ? 'Sea Map' : 'World Map',
        description: id === 'openseamap' ? 'Open Sea Map' : 'Open Street Map',
        url: `https://${id === 'openseamap' ? 'tiles.openseamap.org/seamark' : 'tile.openstreetmap.org}/{z}/{x}/{y}.png'}`,
        minzoom: 1,
        maxzoom: 24,
        bounds: [-180, -90, 180, 90],
        type: 'tilelayer'
      });
    } else {
      try {
        this.app.sIsFetching.set(true);
        chart = await this.readChart(id);
        this.app.sIsFetching.set(false);
      } catch (err) {
        this.app.sIsFetching.set(false);
        this.app.parseHttpErrorResponse(err);
        return;
      }
    }
    this.dialog
      .open(ChartPropertiesDialog, {
        disableClose: true,
        data: chart
      })
      .afterClosed()
      .subscribe((r: { save: boolean; chart: SKChart }) => {
        if (r.save) {
          // an adopted Overlay has no chart resource to update: saving it
          // migrates it, with the edits, into one
          const write = this.adoptedOverlays.has(id)
            ? this.migrateOverlayWithEdits(id, r.chart)
            : this.putToServer('charts', id, this.withoutLocalState(r.chart));
          write.catch((err) => this.app.parseHttpErrorResponse(err));
        }
      });
  }

  /**
   * @description Copy of a chart without its local state, fit to send to the
   * server. The user's display preferences (opacity, image adjustment, display
   * minimum zoom) and the selected instant (session state) are this client's,
   * not the shared resource's: the image adjustment, minimum zoom and instant
   * are dropped, and the opacity goes back to the resource's own. Charts
   * fetched for editing come through `transformChart()`, so all of them are
   * present on the object the properties dialog hands back.
   * @param chart Chart to strip
   */
  private withoutLocalState(chart: SKChart): OutboundChart {
    const outbound: OutboundChart = { ...chart };
    if (chart.resourceOpacity === null) {
      delete outbound.defaultOpacity;
    } else if (typeof chart.resourceOpacity === 'number') {
      outbound.defaultOpacity = chart.resourceOpacity;
    }
    delete outbound.resourceOpacity;
    delete outbound.imageAdjustment;
    delete outbound.displayMinZoom;
    delete outbound.timeValue;
    return outbound;
  }

  /**
   * @description Seed chart cache for the selected area (charts-plugin)
   * @param chart FBChart entry ([id, SKChart])
   * @param bbox Bounding box
   */
  public async seedChartCache(chart: FBChart, bbox: Position[]) {
    if (!chart || !Array.isArray(bbox)) {
      this.app.showAlert('Selection Error', 'Invalid selection data!');
      return;
    }
    const parseBbox = (coords: Position[]) => {
      return {
        minLon: coords[0][0],
        minLat: coords[0][1],
        maxLon: coords[1][0],
        maxLat: coords[1][1]
      };
    };
    if (bbox.length !== 2) {
      this.app.showAlert('Selection Error', 'Invalid selection!');
      return;
    }
    // confirm cache seeding job submission
    this.dialog
      .open(ChartSeedJobDialog, {
        data: { chart: chart, bbox: bbox }
      })
      .afterClosed()
      .subscribe((maxZoom: number) => {
        if (maxZoom > 0) {
          const req = {
            bbox: parseBbox(bbox),
            maxZoom: maxZoom
          };
          this.app.debug(
            `Submit chart seed job ${JSON.stringify(req)} for chart ${chart[0]}`
          );
          this.signalk
            .post(`/signalk/chart-tiles/cache/${chart[0]}`, req)
            .subscribe({
              next: () => {
                this.app.showAlert(
                  'Chart Cache',
                  `Tile cache seed job created successfully.`
                );
              },
              error: (err) => {
                this.app.parseHttpErrorResponse(err);
              }
            });
        }
      });
  }

  // **** ROUTES ****

  private routeCacheSignal = signal<FBRoutes>([]);
  readonly routes = this.routeCacheSignal.asReadonly();

  /**
   * @description Refresh Route cache with entries fetched from sk server
   * @param query Filter criteria for routes in placed in the cache
   */
  public async refreshRoutes(query?: string) {
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshRoutes(): ${query}`);
    try {
      // The followed route is shown even when hidden; the selection keeps
      // the hide for when following ends.
      const rtes = await this.listFromServer<FBRoute>('routes', query);
      const active = this.app.data.activeRoute;
      const flist = rtes
        .filter((route: FBRoute) => route[2] || route[0] === active)
        .map((route: FBRoute): FBRoute => [route[0], route[1], true]);
      this.routeCacheSignal.set(flist);
      // The waypoints these routes link to are loaded wherever they are.
      this.loadAlwaysLoadedWaypoints(true);
    } catch (err) {
      this.app.debug('** refreshRoutes:', err);
      this.routeCacheSignal.set([]);
    }
  }

  /**
   * @description Signal K v2 API transformation
   * @param rte Route resource from server
   * @param id Route id
   * @returns SKRoute object
   */
  private transformRoute(rte: LegacyRouteResource, id: string): SKRoute {
    // parse as v2
    if (typeof rte.start !== 'undefined') {
      delete rte.start;
    }
    if (typeof rte.end !== 'undefined') {
      delete rte.end;
    }
    if (typeof rte.name === 'undefined') {
      rte.name = 'Rte-' + id.slice(-6);
    }
    if (rte.feature && !rte.feature.properties) {
      rte.feature.properties = {};
    }
    if (typeof rte.feature?.properties?.points !== 'undefined') {
      // check for v2 array
      if (!Array.isArray(rte.feature.properties.points)) {
        // legacy format
        if (
          rte.feature.properties.points.names &&
          Array.isArray(rte.feature.properties.points.names)
        ) {
          const pts: Array<{ name: string }> = [];
          rte.feature.properties.points.names.forEach((pt: string) => {
            if (pt) {
              pts.push({ name: pt });
            } else {
              pts.push({ name: '' });
            }
          });
          rte.feature.properties.coordinatesMeta = pts;
          delete rte.feature.properties.points;
        }
      }
    }
    // ensure coords & coordsMeta array lengths are aligned
    if (
      rte.feature?.properties?.coordinatesMeta &&
      rte.feature.properties.coordinatesMeta.length !==
        rte.feature.geometry.coordinates.length
    ) {
      delete rte.feature.properties.coordinatesMeta;
    }
    return new SKRoute(rte);
  }

  /**
   * @description Fetch routes from server and add to cache
   * @param ids Array of route identifiers. If not supplied all routes will be added.
   */
  public routeAddFromServer(ids?: string[]) {
    if (!ids) {
      // add all routes retrieved from server
      this.selectionUnfilter('routes');
    } else {
      if (this.selectionIsFiltered('routes')) {
        this.selectionAdd('routes', ids);
      }
    }
    this.refreshRoutes();
  }

  /**
   * @description Add FBRoute objects to the Route Cache
   * @param routes FBRoute array
   */
  public routeAdd(routes: FBRoutes) {
    this.routeCacheSignal.update((current: FBRoutes) => {
      if (this.selectionIsFiltered('routes')) {
        this.selectionAdd(
          'routes',
          routes.map((r: FBRoute) => r[0])
        );
      }
      // the active route stays cached when it is hidden (routeRemove), so
      // showing it again replaces that entry rather than adding a second one
      const ids = routes.map((r: FBRoute) => r[0]);
      return current.filter((r: FBRoute) => !ids.includes(r[0])).concat(routes);
    });
    // The waypoints these routes link to are loaded wherever they are.
    this.loadAlwaysLoadedWaypoints(true);
  }

  /**
   * @description Remove FBRoute objects from the Route Cache
   * @param ids Array of route identifiers. If not supplied all routes are removed.
   * The active route is never removed.
   */
  public routeRemove(ids?: string[]) {
    // The active route stays on the map while it is followed: its line shows
    // the way ahead. The selection still records the hide, so the route goes
    // once following ends.
    const active = this.app.data.activeRoute;
    this.routeCacheSignal.update((current: FBRoutes) => {
      if (!ids) {
        this.selectionClear('routes');
        return current.filter((r: FBRoute) => r[0] === active);
      } else {
        this.selectionRemove('routes', ids);
        return current.filter(
          (r: FBRoute) => r[0] === active || !ids.includes(r[0])
        );
      }
    });
  }

  /**
   * @description Hide a single route from the displayed set without deleting it.
   * The persistent equivalent of unchecking "Show on Map" in the Route list: it
   * updates the selection so the hide survives a route-cache refresh, then drops
   * the route from the live cache. While the collection is unfiltered ("show
   * all"), selectionRemove is a no-op, so the currently-shown routes are first
   * materialised into an explicit selection — otherwise the route would reappear
   * on the next refresh and the Route list checkbox would stay ticked.
   * @param id Route identifier
   */
  public routeHide(id: string) {
    this.hideStored('routes', [id]);
  }

  /**
   * @description Display stored resources in addition to those already shown,
   * as ticking them in the resource list does. Ids not fetched yet stay in the
   * selection, so a resource just created on the server appears once the
   * refresh brings it in. While the collection is unfiltered ("show all")
   * everything is already shown and only the refresh happens.
   * @param collection Resource collection
   * @param ids Resource identifiers
   */
  public async showStored(collection: StoredDisplayType, ids: string[]) {
    if (collection === 'waypoints') {
      this.setWaypointsShown(ids, true);
    } else {
      this.selectionAdd(collection, ids);
    }
    if (collection === 'routes') {
      await this.refreshRoutes();
    } else if (collection === 'waypoints') {
      await this.loadWaypointsById(ids);
    } else {
      await this.refreshRegions();
    }
  }

  /**
   * @description Stop displaying stored resources, leaving the rest shown, as
   * unticking them in the resource list does. While the collection is
   * unfiltered ("show all"), selectionRemove is a no-op, so the shown set is
   * first materialised into an explicit selection — otherwise the resources
   * would reappear on the next refresh. When none of the ids is shown, the
   * collection is left unfiltered, so resources created later still appear.
   * Waypoints have no unfiltered state: hiding one only clears its flag and
   * its explicit show (see setWaypointsShown).
   * @param collection Resource collection
   * @param ids Resource identifiers
   */
  public hideStored(collection: StoredDisplayType, ids: string[]) {
    if (collection === 'waypoints') {
      this.setWaypointsShown(ids, false);
      return;
    }
    if (!this.selectionIsFiltered(collection)) {
      const shown = this.storedCacheIds(collection);
      if (!ids.some((id) => shown.includes(id))) {
        return;
      }
      this.selectionClear(collection);
      this.selectionAdd(collection, shown);
    }
    if (collection === 'routes') {
      this.routeRemove(ids);
    } else {
      this.regionRemove(ids);
    }
  }

  /**
   * @description Display every stored resource of a collection, or none: a
   * reset, as checking or unchecking "all" in its resource list is. The
   * active route stays drawn while it is followed (see routeRemove).
   * @param collection Resource collection
   * @param visible Display all when true, none when false
   */
  public async setAllStoredVisible(
    collection: StoredDisplayType,
    visible: boolean
  ) {
    if (collection === 'waypoints') {
      this.resetWaypointDisplay(visible ? 'all' : 'none');
    } else if (collection === 'routes') {
      if (visible) {
        this.selectionUnfilter('routes');
        await this.refreshRoutes();
      } else {
        this.routeRemove();
      }
    } else if (visible) {
      this.selectionUnfilter('regions');
      await this.refreshRegions();
    } else {
      this.regionRemove();
    }
  }

  /** Ids of the resources currently in a collection's displayed cache. */
  private storedCacheIds(collection: 'routes' | 'regions'): string[] {
    const cache =
      collection === 'routes'
        ? this.routeCacheSignal()
        : this.regionCacheSignal();
    return cache.map((r) => r[0]);
  }

  /**
   * @description Return a FBRoute object using the supplied coordinates.
   * @params coordinates - Route points
   */
  public buildRoute(coordinates: LineString): FBRoute {
    const rte = new SKRoute();
    const rteUuid = this.signalk.uuid;
    rte.feature.geometry.coordinates = GeoUtils.normaliseCoords(coordinates);
    rte.distance = GeoUtils.routeLength(rte.feature.geometry.coordinates);
    return [rteUuid, rte, true];
  }

  /** Create new Route with supplied coordinates and metadata and edit dialog
   * @param coordinates Route points
   * @param meta Route point metadata.
   */
  public newRouteAt(coordinates: LineString, meta?: PointMeta[]) {
    if (!coordinates) {
      return;
    }
    const rte = this.buildRoute(coordinates);
    if (meta && Array.isArray(meta)) {
      rte[1].feature.properties = {
        ...rte[1].feature.properties,
        coordinatesMeta: meta
      };
    }
    this.newRoute(rte[1]);
  }

  /**
   * @description Create new Route and save to server
   * @param route
   */
  private newRoute(route: SKRoute) {
    if (!route) {
      return;
    }
    this.dialog
      .open(RouteDialog, {
        disableClose: true,
        data: {
          title: 'New Route',
          route: route
        }
      })
      .afterClosed()
      .subscribe(async (r: { save: boolean; route: SKRoute }) => {
        if (r.save) {
          try {
            const rte = await this.postToServer('routes', r.route);
            if (rte.id) {
              this.selectionAdd('routes', rte.id);
            }
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Open the Route Details dialog for an unsaved route and, on
   * save, persist it to the server. Resolves with the saved resource id, or
   * null if the user cancelled (closed the dialog without saving). Used to
   * persist a live edit buffer into a stored route.
   */
  public saveNewRoute(route: SKRoute): Promise<string | null> {
    return new Promise((resolve, reject) => {
      this.dialog
        .open(RouteDialog, {
          disableClose: true,
          data: { title: 'Route Details', route }
        })
        .afterClosed()
        .subscribe(async (r: { save: boolean; route: SKRoute }) => {
          if (r?.save) {
            try {
              const rte = await this.postToServer('routes', r.route);
              // Without an id the saved route cannot be found again, and
              // resolving null would report it as cancelled.
              if (!rte.id) {
                reject(new Error('Route response did not include an id'));
                return;
              }
              this.selectionAdd('routes', rte.id);
              resolve(rte.id);
            } catch (err) {
              // A server rejection is a real failure, not a cancel — reject so
              // callers don't mistake it for the user dismissing the dialog.
              this.app.parseHttpErrorResponse(err);
              reject(err);
            }
          } else {
            // User dismissed / chose not to save.
            resolve(null);
          }
        });
    });
  }

  /**
   * @description Fetch Route with supplied id and display edit dialog
   * @param id route identifier
   */
  public async editRouteInfo(id: string) {
    if (!id) {
      return;
    }
    let rte: SKRoute;
    try {
      this.app.sIsFetching.set(true);
      rte = await this.fromServer('routes', id);
      this.app.sIsFetching.set(false);
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      return;
    }
    if (this.plotterExt.runResourceHandler('edit', 'routes', id, rte)) {
      return;
    }
    this.dialog
      .open(RouteDialog, {
        disableClose: true,
        data: {
          title: 'Route Details',
          addMode: false,
          route: rte
        }
      })
      .afterClosed()
      .subscribe((r: { save: boolean; route: SKRoute }) => {
        if (r.save) {
          // Saving it under a name keeps it: a temporary route becomes an
          // ordinary one.
          promoteTemporaryRoute(r.route);
          this.putToServer('routes', id, r.route).catch((err) =>
            this.app.parseHttpErrorResponse(err)
          );
        }
      });
  }

  /**
   * @description Confirm deletion of Route with supplied id
   * @param id Route identifier
   * @param at Where the user selected it, when Delete was chosen on the chart
   * @returns true once the host deleted it; false when it did not, including
   * when an extension's handler took the Delete over
   */
  public async deleteRoute(
    id: string,
    at?: [number, number]
  ): Promise<boolean> {
    if (!id) {
      return false;
    }
    if (await this.deleteHandedOff('routes', id, at)) {
      return false;
    }
    // are there notes attached?
    const notes = this.unhandledNotes(
      await this.fetchRelatedNotes('routes', id)
    );
    const checkText = notes?.length !== 0 ? 'Delete attached Notes.' : '';
    // Resolve true only once the user confirms AND the server delete succeeds,
    // so callers can defer destructive local cleanup (dropping live buffers,
    // closing panels) until the route is actually gone.
    return new Promise<boolean>((resolve) => {
      this.app
        .showConfirm(
          'Do you want to delete this Route from the server?\n',
          'Delete Route:',
          'YES',
          'NO',
          checkText
        )
        .subscribe(async (result: { ok: boolean; checked: boolean }) => {
          if (result && result.ok) {
            try {
              await this.deleteFromServer('routes', id);
              if (result.checked) {
                // The route itself is gone; attached-note deletes are
                // best-effort — await them so a failure is surfaced (not an
                // unhandled rejection), but don't fail the route delete over one.
                const outcomes = await Promise.allSettled(
                  notes.map((note: FBNote) =>
                    this.deleteFromServer('notes', note[0])
                  )
                );
                for (const o of outcomes) {
                  if (o.status === 'rejected') {
                    this.app.parseHttpErrorResponse(o.reason);
                  }
                }
              }
              resolve(true);
            } catch (err) {
              this.app.parseHttpErrorResponse(err);
              resolve(false);
            }
          } else {
            resolve(false);
          }
        });
    });
  }

  // Modify Route point coordinates & refresh course
  /**
   * @description Modify Route point coordinates and push to server
   * @param id Route identifier
   * @param coords Route points
   * @param coordsMeta Array of point metadata
   */
  public updateRouteCoords(
    id: string,
    coords: Array<Position>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    coordsMeta?: Array<any>
  ): Promise<boolean> {
    // One write of a route's points at a time: each starts from what the one
    // before left in the cache (saved, or put back after failing), and they
    // reach the server in the order they were made.
    // A queued write runs later, so it takes the points as they are now.
    const points = coords.map((c) => [...c] as Position);
    const meta = coordsMeta?.map((m) => ({ ...m }));
    const previous = this.routeCoordWrites.get(id) ?? Promise.resolve(true);
    const write = previous.then(() => this.writeRouteCoords(id, points, meta));
    this.routeCoordWrites.set(id, write);
    write.then(() => {
      if (this.routeCoordWrites.get(id) === write) {
        this.routeCoordWrites.delete(id);
      }
    });
    return write;
  }

  // writes of a route's points in progress, by route id
  private routeCoordWrites = new Map<string, Promise<boolean>>();

  private writeRouteCoords(
    id: string,
    coords: Array<Position>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    coordsMeta?: Array<any>
  ): Promise<boolean> {
    const r = this.fromCache('routes', id);
    if (!r) {
      return Promise.resolve(false);
    }
    const rte = r[1];
    const props = (rte.feature.properties ??= {});
    // The cached route is changed before the write, so a failed write puts it
    // back: the chart must not show points the server never got.
    const before = {
      coordinates: rte.feature.geometry.coordinates,
      distance: rte.distance,
      hadMeta: 'coordinatesMeta' in props,
      coordinatesMeta: props.coordinatesMeta
    };
    rte['feature']['geometry']['coordinates'] =
      GeoUtils.normaliseCoords(coords);
    rte.distance = GeoUtils.routeLength(rte.feature.geometry.coordinates);

    if (coordsMeta) {
      props.coordinatesMeta = withPointNames(coordsMeta);
    }
    // The chart redraws when the route cache signal changes, not when a cached
    // route is changed in place, so the change (and any undo) is published.
    this.routeCacheSignal.update((routes) => [...routes]);
    // Resolves true on success, false on failure (the error is surfaced here);
    // callers that only fire-and-forget can ignore the result.
    return this.putToServer('routes', id, rte)
      .then(() => true)
      .catch((err) => {
        rte.feature.geometry.coordinates = before.coordinates;
        rte.distance = before.distance;
        if (before.hadMeta) {
          props.coordinatesMeta = before.coordinatesMeta;
        } else {
          delete props.coordinatesMeta;
        }
        this.routeCacheSignal.update((routes) => [...routes]);
        this.app.parseHttpErrorResponse(err);
        return false;
      });
  }

  // **** WAYPOINTS ****

  /**
   * Every waypoint loaded from the server, shown or not. `[2]` is whether it
   * is displayed: decided when it first enters the cache (see
   * mergeWaypoints), then changed only by a display choice.
   */
  private waypointCacheSignal = signal<FBWaypoints>([]);
  readonly waypoints = this.waypointCacheSignal.asReadonly();

  /** The shown flag of each cached waypoint, by id. */
  private waypointFlags = computed(
    () => new Map(this.waypointCacheSignal().map((w) => [w[0], w[2]]))
  );

  /**
   * The choices that selected each cached waypoint when its flag was last
   * decided. Kept apart from the cached resource, which an edit may change in
   * place, so a refetch can tell when an edit changed what selects it.
   */
  private waypointReasons = new Map<string, Reasons>();

  /**
   * Waypoints hidden while not in the cache (the Waypoints list holds the
   * whole store, the cache only what is loaded, and a failed refresh empties
   * the cache), each with the reasons its hide was made against. For this
   * session only, as no hide is saved: once loaded, such a waypoint stays
   * hidden unless a choice made later selects it.
   */
  private hiddenUnloaded = new Map<string, Reasons>();

  /**
   * @description Whether a waypoint is displayed: its cached flag, or for a
   * waypoint not loaded yet, what the display choices make of it. The one
   * answer for the map layer and the Waypoints list's checkbox.
   * @param id Waypoint identifier
   * @param resource The waypoint, to evaluate one not in the cache
   */
  public waypointShown(id: string, resource?: unknown): boolean {
    return this.waypointShownResolver()(id, resource);
  }

  /** waypointShown, built once to answer for many waypoints (a whole list). */
  public waypointShownResolver(): (id: string, resource?: unknown) => boolean {
    const flags = untracked(() => this.waypointFlags());
    const reasonsOf = this.waypointReasoner();
    const hidden = this.hiddenUnloaded;
    return (id, resource) => {
      const flag = flags.get(id);
      if (flag !== undefined) {
        return flag;
      }
      if (resource === undefined) {
        return false;
      }
      const now = reasonsOf(id, resource);
      const before = hidden.get(id);
      return before ? nextShown(false, before, now) : anyReason(now);
    };
  }

  /** The choices that select a waypoint, built once for one pass. */
  private waypointReasoner(): (id: string, resource: unknown) => Reasons {
    const choices = this.app.config.selections.waypointDisplay;
    const explicit = new Set(this.app.config.selections.waypoints);
    return (id, resource) => reasonsFor(choices, explicit, id, resource);
  }

  /** Record what selects each cached waypoint (all, or just `ids`). */
  private recordWaypointReasons(ids?: ReadonlySet<string>) {
    const reasonsOf = this.waypointReasoner();
    for (const [id, wpt] of untracked(() => this.waypointCacheSignal())) {
      if (!ids || ids.has(id)) {
        this.waypointReasons.set(id, reasonsOf(id, wpt));
      }
    }
  }

  /**
   * After a choice changes, decide each cached waypoint (all, or just `ids`)
   * again from what selected it before and what selects it now (see
   * nextShown), and record the new reasons. A cached waypoint edited in place
   * into a rule's match is shown here, not left for a refetch that would no
   * longer see the change.
   */
  private reconcileWaypoints(ids?: ReadonlySet<string>) {
    const reasonsOf = this.waypointReasoner();
    const cache = untracked(() => this.waypointCacheSignal());
    let changed = false;
    const next = cache.map((w): FBWaypoint => {
      if (ids && !ids.has(w[0])) {
        return w;
      }
      const now = reasonsOf(w[0], w[1]);
      const before = this.waypointReasons.get(w[0]) ?? now;
      this.waypointReasons.set(w[0], now);
      const shown = nextShown(!!w[2], before, now);
      if (shown === !!w[2]) {
        return w;
      }
      changed = true;
      return [w[0], w[1], shown];
    });
    if (changed) {
      this.waypointCacheSignal.set(next);
    }
  }

  /**
   * What a probe found each provider to be, kept for the session so a large
   * provider is not read in bulk again. A provider that refused the probe is
   * not kept: it is probed again on the next refresh.
   */
  private waypointProbes = new Map<string, WaypointLoadMode>();

  private waypointProviderSignal = signal<readonly WaypointProviderInfo[]>([]);
  /** Each waypoint provider and how its waypoints are loaded. */
  readonly waypointProviders = this.waypointProviderSignal.asReadonly();
  /**
   * Whether a provider is loaded by area, so the cache holds the waypoints
   * loaded so far rather than every stored waypoint.
   */
  readonly waypointsLoadedByArea = computed(() =>
    this.waypointProviderSignal().some((p) => p.mode === 'area')
  );

  /**
   * The provider that listed each cached waypoint, so a provider's full
   * reload can drop the waypoints it no longer has. A waypoint loaded by id
   * has none until a list includes it.
   */
  private waypointProviderOf = new Map<string, string>();
  /** The map view areas are loaded for, as last reported by the map. */
  private waypointView: WaypointView | null = null;
  /**
   * The area last asked of each provider loaded by area, and the area last
   * loaded from it. A failed request falls back to what was loaded.
   */
  private waypointAreas = new Map<string, WaypointArea>();
  private waypointAreasLoaded = new Map<string, WaypointArea>();
  /** When a provider whose area request failed may be asked again (ms). */
  private waypointAreaRetry = new Map<string, number>();
  /** Waypoints being loaded by id, each with the load that has it. */
  private waypointsLoading = new Map<string, Promise<void>>();
  /** Counts provider refreshes: a refresh overtaken by a later one publishes nothing. */
  private waypointRefreshGen = 0;
  /** Waypoints to load by id again once the load under way ends. */
  private waypointsReloadAfter = new Set<string>();
  /** The refresh under way, so a load that depends on it can wait for it. */
  private waypointRefresh: Promise<WaypointRefresh> | null = null;
  /**
   * A count of waypoint deltas, and the count at each waypoint's last delta.
   * A load that started before a waypoint's last delta carries an older copy
   * of it, and leaves it alone (see freshSince).
   */
  private waypointSeq = 0;
  private waypointDeltaSeq = new Map<string, number>();
  /**
   * A count of waypoint reads, and the read each cached waypoint last came
   * from. Reads can answer out of order (two overlapping areas): an older
   * read adds what it has, but never replaces a newer read's copy.
   */
  private waypointReads = 0;
  private waypointReadAt = new Map<string, number>();

  private waypointsCompleteSignal = signal(false);
  /**
   * Whether the last refresh read every provider in full, so the cache holds
   * every stored waypoint.
   */
  readonly waypointsComplete = this.waypointsCompleteSignal.asReadonly();

  /**
   * @description Load waypoints into the cache. Each small provider is read
   * in full, each large one by area around the map centre (see
   * setWaypointView), and the always-loaded waypoints by id. A server that
   * cannot list its providers is read in full in one request.
   * @param query Filter criteria: load only the waypoints it selects, keeping
   * the rest of the cache.
   * @returns Whether the waypoints loaded, and whether the cache now holds
   * every stored waypoint (each provider read in full).
   */
  public refreshWaypoints(query?: string): Promise<WaypointRefresh> {
    const refresh = this.doRefreshWaypoints(query);
    this.waypointRefresh = refresh;
    return refresh.finally(() => {
      if (this.waypointRefresh === refresh) {
        this.waypointRefresh = null;
      }
    });
  }

  private async doRefreshWaypoints(query?: string): Promise<WaypointRefresh> {
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshWaypoints(): ${query}`);
    if (this.app.data.activeWaypoint) {
      this.setWaypointsShown([this.app.data.activeWaypoint], true);
    }
    const gen = query ? this.waypointRefreshGen : ++this.waypointRefreshGen;
    const providers = query
      ? 'unsupported'
      : await this.listWaypointProviders();
    let result: WaypointRefresh;
    if (providers === 'failed') {
      // Keep what is loaded rather than read every provider unbounded.
      result = { ok: false, complete: false };
    } else if (providers === 'unsupported') {
      result = await this.listAllWaypoints(query, gen);
    } else {
      result = await this.loadWaypointProviders(providers, gen);
    }
    if (!query && gen === this.waypointRefreshGen) {
      this.waypointsCompleteSignal.set(result.ok && result.complete);
    }
    await this.loadAlwaysLoadedWaypoints();
    return result;
  }

  /**
   * The waypoint provider ids; `unsupported` for a server that cannot list
   * them, `failed` when the request failed.
   */
  private async listWaypointProviders(): Promise<
    string[] | 'unsupported' | 'failed'
  > {
    if (this.app.skApiVersion < 2) {
      return 'unsupported';
    }
    try {
      const res = await new Promise<unknown>((resolve, reject) =>
        this.signalk.api
          .get(2, '/resources/waypoints/_providers')
          .subscribe(resolve, reject)
      );
      return Array.isArray(res) && res.every((p) => typeof p === 'string')
        ? res
        : 'unsupported';
    } catch (err) {
      this.app.debug('** listWaypointProviders:', err);
      return (err as { status?: number })?.status === 404
        ? 'unsupported'
        : 'failed';
    }
  }

  /**
   * Load each provider by the mode the user set or a probe detects (see
   * classifyProbe), drop the waypoints of providers that are gone, then load
   * the area around the map centre from the large ones.
   */
  private async loadWaypointProviders(
    providers: string[],
    gen: number
  ): Promise<WaypointRefresh> {
    const since = this.waypointSeq;
    const overrides = this.app.config.resources.waypoints.providers;
    const results = await Promise.all(
      providers.map((id) => this.loadWaypointProvider(id, overrides[id]))
    );
    if (gen !== this.waypointRefreshGen) {
      // A later refresh, with later settings, decides.
      return { ok: true, complete: false };
    }
    const present = new Set(providers);
    this.removeWaypoints(
      [...this.waypointProviderOf]
        .filter(([, provider]) => !present.has(provider))
        .map(([id]) => id)
    );
    this.waypointProviderSignal.set(results.map((r) => r.info));
    const complete = results.every((r) => r.ok && r.info.mode === 'full');
    if (complete) {
      // The providers listed the whole store: anything else cached (loaded by
      // id, its delete missed) is gone, unless a delta has said otherwise.
      const listed = new Set(results.flatMap((r) => r.listed));
      this.removeWaypoints(
        untracked(() => this.waypointCacheSignal())
          .map((w) => w[0])
          .filter(
            (id) =>
              !listed.has(id) && (this.waypointDeltaSeq.get(id) ?? 0) <= since
          )
      );
    }
    this.waypointAreas.clear();
    this.waypointAreasLoaded.clear();
    this.waypointAreaRetry.clear();
    const areaOk = await this.loadWaypointArea();
    return { ok: results.every((r) => r.ok) && areaOk, complete };
  }

  /**
   * Load one provider. One read with `limit=N+1` both probes a provider and,
   * when it is small, loads it, so a small provider costs one request as
   * before. `complete` is whether the provider is now loaded in full.
   */
  private async loadWaypointProvider(
    id: string,
    override: WaypointLoadOverride | undefined
  ): Promise<{ info: WaypointProviderInfo; ok: boolean; listed: string[] }> {
    const detected = () => this.waypointProbes.get(id);
    const byArea = () => ({
      info: { id, detected: detected(), mode: 'area' as const },
      ok: true,
      listed: []
    });
    if (
      loadModeOf(override === 'full' ? undefined : detected(), override) ===
      'area'
    ) {
      return byArea();
    }
    const query =
      override === 'full'
        ? `provider=${encodeURIComponent(id)}`
        : probeQuery(id);
    const at = this.startRead();
    let list: FBWaypoints;
    try {
      list = await this.listFromServer<FBWaypoint>('waypoints', query);
    } catch (err) {
      this.app.debug(`** loadWaypointProvider(${id}):`, err);
      // The server answers 404 when a provider refuses the list: a source
      // that only answers by position. Anything else is a failure.
      if (override !== 'full' && (err as { status?: number })?.status === 404) {
        this.waypointProbes.delete(id);
        return {
          info: { id, detected: classifyProbe('rejected'), mode: 'area' },
          ok: true,
          listed: []
        };
      }
      return {
        info: { id, detected: detected(), mode: 'full', failed: true },
        ok: false,
        listed: []
      };
    }
    if (override !== 'full') {
      this.waypointProbes.set(id, classifyProbe(list.length));
      if (list.length > LARGE_PROVIDER_COUNT) {
        // The probe's sample is from anywhere: load by area only.
        return byArea();
      }
    }
    this.replaceProviderWaypoints(id, list, at);
    return {
      info: { id, detected: detected(), mode: 'full', count: list.length },
      ok: true,
      listed: list.map((w) => w[0])
    };
  }

  /**
   * A provider's whole store, listed by a read started at `at`: merge it and
   * drop what the provider no longer has.
   */
  private replaceProviderWaypoints(
    provider: string,
    list: FBWaypoints,
    at: WaypointRead
  ) {
    const listed = new Set(list.map((w) => w[0]));
    // Not listed, and no delta since the list was asked for: deleted.
    this.removeWaypoints(
      [...this.waypointProviderOf]
        .filter(
          ([id, p]) =>
            p === provider &&
            !listed.has(id) &&
            (this.waypointDeltaSeq.get(id) ?? 0) <= at.since
        )
        .map(([id]) => id)
    );
    const fresh = this.freshSince(list, at);
    fresh.forEach((w) => this.waypointProviderOf.set(w[0], provider));
    if (fresh.length) {
      this.mergeWaypoints(fresh, true);
    }
  }

  /** Forget the reads of waypoints no longer cached. */
  private pruneReadAt() {
    const cached = untracked(() => this.waypointFlags());
    [...this.waypointReadAt.keys()]
      .filter((id) => !cached.has(id))
      .forEach((id) => this.waypointReadAt.delete(id));
  }

  /** Mark the start of a read, for freshSince. */
  private startRead(): WaypointRead {
    return { since: this.waypointSeq, read: ++this.waypointReads };
  }

  /**
   * The waypoints of a read started at `at`, less those that a delta, or a
   * read started later, has given a newer copy of. Records the rest as
   * coming from this read.
   */
  private freshSince(list: FBWaypoints, at: WaypointRead): FBWaypoints {
    const fresh = list.filter(
      (w) =>
        (this.waypointDeltaSeq.get(w[0]) ?? 0) <= at.since &&
        (this.waypointReadAt.get(w[0]) ?? 0) < at.read
    );
    fresh.forEach((w) => this.waypointReadAt.set(w[0], at.read));
    return fresh;
  }

  /**
   * @description Resolves once a waypoint refresh under way has finished.
   */
  public async waypointsSettled() {
    // A refresh started meanwhile (a settings change) is waited for too.
    while (this.waypointRefresh) {
      await this.waypointRefresh;
    }
  }

  /**
   * @description Report the map view, so the providers loaded by area load
   * the area around its centre when it needs loading (see areaToLoad).
   * @param view The map view
   */
  public setWaypointView(view: WaypointView) {
    this.waypointView = view;
    this.loadWaypointArea();
  }

  /**
   * Load the area around the map centre from each large provider that needs
   * it. Each provider keeps its own loaded area, so one that fails is asked
   * again without asking the others, and not before AREA_RETRY_MS: a source
   * that is out of reach (offline at sea) is not asked on every move-end.
   */
  private async loadWaypointArea(): Promise<boolean> {
    const view = this.waypointView;
    if (!view) {
      return true;
    }
    const minZoom = this.app.config.resources.waypoints.minZoom;
    const now = Date.now();
    const requests = untracked(() => this.waypointProviderSignal())
      .filter(
        (p) =>
          p.mode === 'area' && (this.waypointAreaRetry.get(p.id) ?? 0) <= now
      )
      .map((p) => ({
        id: p.id,
        area: areaToLoad(view, this.waypointAreas.get(p.id) ?? null, minZoom)
      }))
      .filter((r): r is { id: string; area: WaypointArea } => r.area !== null);
    if (!requests.length) {
      return true;
    }
    // Counted as asked while under way, so a move meanwhile does not ask again.
    requests.forEach((r) => this.waypointAreas.set(r.id, r.area));
    const at = this.startRead();
    const results = await Promise.allSettled(
      requests.map((r) =>
        this.listFromServer<FBWaypoint>('waypoints', areaQuery(r.id, r.area))
      )
    );
    // Only the providers loaded by area now: one removed or switched to full
    // meanwhile has had its waypoints dealt with by the refresh.
    const byArea = new Set(
      untracked(() => this.waypointProviderSignal())
        .filter((p) => p.mode === 'area')
        .map((p) => p.id)
    );
    const loaded: FBWaypoints = [];
    let ok = true;
    results.forEach((result, i) => {
      const { id, area } = requests[i];
      if (result.status === 'fulfilled') {
        this.waypointAreaRetry.delete(id);
        if (!byArea.has(id)) {
          return;
        }
        this.waypointAreasLoaded.set(id, area);
        const fresh = this.freshSince(result.value, at);
        fresh.forEach((w) => this.waypointProviderOf.set(w[0], id));
        loaded.push(...fresh);
        return;
      }
      ok = false;
      this.app.debug(`** loadWaypointArea(${id}):`, result.reason);
      this.waypointAreaRetry.set(id, Date.now() + AREA_RETRY_MS);
      if (this.waypointAreas.get(id) === area) {
        const known = this.waypointAreasLoaded.get(id);
        if (known) {
          this.waypointAreas.set(id, known);
        } else {
          this.waypointAreas.delete(id);
        }
      }
    });
    if (loaded.length) {
      this.mergeWaypoints(loaded, true);
    }
    this.markAreaFailures(
      new Set(
        requests
          .filter((_r, i) => results[i].status === 'rejected')
          .map((r) => r.id)
      ),
      new Set(
        requests
          .filter((_r, i) => results[i].status === 'fulfilled')
          .map((r) => r.id)
      )
    );
    return ok;
  }

  /** Show in settings which area providers' last read failed. */
  private markAreaFailures(failed: Set<string>, loaded: Set<string>) {
    const providers = untracked(() => this.waypointProviderSignal());
    const changed = providers.some(
      (p) =>
        p.mode === 'area' &&
        ((failed.has(p.id) && !p.failed) || (loaded.has(p.id) && p.failed))
    );
    if (!changed) {
      return;
    }
    this.waypointProviderSignal.set(
      providers.map((p) =>
        p.mode !== 'area'
          ? p
          : failed.has(p.id)
            ? { ...p, failed: true }
            : loaded.has(p.id)
              ? { id: p.id, detected: p.detected, mode: p.mode }
              : p
      )
    );
  }

  /**
   * @description Load waypoints by id into the cache, from whichever
   * provider holds them.
   * @param ids Waypoint identifiers
   * @param reload Load the ones already cached too
   */
  public async loadWaypointsById(ids: Iterable<string>, reload = false) {
    const cached = untracked(() => this.waypointFlags());
    const unique = [...new Set(ids)];
    const pending: Promise<void>[] = [];
    unique.forEach((id) => {
      const loading = this.waypointsLoading.get(id);
      if (loading) {
        pending.push(loading);
        if (reload) {
          // Its answer may predate the change: ask again once it is in.
          this.waypointsReloadAfter.add(id);
        }
      }
    });
    const wanted = unique.filter(
      (id) => (reload || !cached.has(id)) && !this.waypointsLoading.has(id)
    );
    if (wanted.length) {
      const load = this.fetchWaypointsById(wanted);
      wanted.forEach((id) => this.waypointsLoading.set(id, load));
      pending.push(load);
    }
    await Promise.all(pending);
  }

  /** Ask the server for waypoints by id, a batch at a time, and merge them. */
  private async fetchWaypointsById(wanted: string[]) {
    try {
      for (let i = 0; i < wanted.length; i += BY_ID_BATCH) {
        const batch = wanted.slice(i, i + BY_ID_BATCH);
        const at = this.startRead();
        const results = await Promise.allSettled(
          batch.map((id) => this.fromServer('waypoints', id))
        );
        const loaded: FBWaypoints = [];
        results.forEach((r, j) => {
          if (r.status === 'fulfilled') {
            loaded.push([batch[j], r.value, false]);
          } else {
            this.app.debug(`** loadWaypointsById(${batch[j]}):`, r.reason);
          }
        });
        const fresh = this.freshSince(loaded, at);
        if (fresh.length) {
          this.mergeWaypoints(fresh, true);
        }
      }
    } finally {
      wanted.forEach((id) => this.waypointsLoading.delete(id));
    }
    const again = wanted.filter((id) => this.waypointsReloadAfter.delete(id));
    if (again.length) {
      await this.loadWaypointsById(again, true);
    }
  }

  /**
   * Load the waypoints needed wherever the map is (see
   * alwaysLoadedWaypointIds) that are not loaded yet.
   * @param afterRefresh Wait for a refresh under way first, so what it loads
   * is not also asked for one waypoint at a time.
   */
  private async loadAlwaysLoadedWaypoints(afterRefresh = false) {
    if (afterRefresh && this.waypointRefresh) {
      await this.waypointRefresh;
    }
    return this.loadWaypointsById(
      alwaysLoadedWaypointIds(
        this.app.data.activeWaypoint,
        untracked(() => this.routeCacheSignal())
      )
    );
  }

  /**
   * Apply waypoint deltas to the cache one waypoint at a time: a waypoint
   * with a value is merged (newer copy wins), one without is removed. A
   * value that is not a whole waypoint is loaded by id instead.
   */
  private applyWaypointDeltas(changes: Map<string, unknown>) {
    const seq = ++this.waypointSeq;
    changes.forEach((_value, id) => this.waypointDeltaSeq.set(id, seq));
    const removed: string[] = [];
    const updated: FBWaypoints = [];
    const reload: string[] = [];
    changes.forEach((value, id) => {
      if (!value) {
        removed.push(id);
      } else if (isWaypointValue(value)) {
        updated.push([
          id,
          this.transform('waypoints', structuredClone(value), id) as SKWaypoint,
          false
        ]);
      } else {
        reload.push(id);
      }
    });
    this.removeWaypoints(removed);
    if (updated.length) {
      this.mergeWaypoints(updated, true);
    }
    this.loadWaypointsById(reload, true);
  }

  /** Take waypoints out of the cache. */
  private removeWaypoints(ids: string[]) {
    if (!ids.length) {
      return;
    }
    const gone = new Set(ids);
    gone.forEach((id) => {
      this.waypointReasons.delete(id);
      this.waypointProviderOf.delete(id);
      this.waypointReadAt.delete(id);
    });
    this.waypointCacheSignal.update((cache) =>
      cache.filter((w) => !gone.has(w[0]))
    );
  }

  /**
   * Read every waypoint in one request, as a server that cannot list its
   * providers needs, or the waypoints a query selects.
   */
  private async listAllWaypoints(
    query: string | undefined,
    gen: number
  ): Promise<WaypointRefresh> {
    const at = this.startRead();
    const since = at.since;
    try {
      const raw = await this.listFromServer<FBWaypoint>('waypoints', query);
      if (!query && gen !== this.waypointRefreshGen) {
        // A later full read decides.
        return { ok: true, complete: false };
      }
      const wpts = this.freshSince(raw, at);
      if (query) {
        // A filtered listing is part of the store: keep what it leaves out.
        this.mergeWaypoints(wpts, true);
      } else {
        // The whole store. Where a delta or a later read has a newer copy of
        // a waypoint, the cached copy stays.
        const listed = new Set(raw.map((w) => w[0]));
        const fresh = new Set(wpts.map((w) => w[0]));
        const newer = untracked(() => this.waypointCacheSignal()).filter(
          (w) =>
            !fresh.has(w[0]) &&
            (listed.has(w[0]) || (this.waypointDeltaSeq.get(w[0]) ?? 0) > since)
        );
        this.mergeWaypoints(wpts.concat(newer), false);
        this.pruneReadAt();
      }
      if (!query) {
        this.waypointProviderSignal.set([]);
        this.waypointProviderOf.clear();
      }
      return { ok: true, complete: !query };
    } catch (err) {
      this.app.debug('** refreshWaypoints:', err);
      // Keep the session's hides through the empty cache, so a transient
      // failure does not act like a reload.
      for (const [id, , shown] of untracked(() => this.waypointCacheSignal())) {
        const reasons = this.waypointReasons.get(id);
        if (!shown && reasons) {
          this.hiddenUnloaded.set(id, reasons);
        }
      }
      // What a delta brought while the read was under way is kept.
      const newer = untracked(() => this.waypointCacheSignal()).filter(
        (w) => (this.waypointDeltaSeq.get(w[0]) ?? 0) > since
      );
      const kept = new Set(newer.map((w) => w[0]));
      [...this.waypointReasons.keys()]
        .filter((id) => !kept.has(id))
        .forEach((id) => this.waypointReasons.delete(id));
      this.waypointProviderOf.clear();
      this.waypointCacheSignal.set(newer);
      this.pruneReadAt();
      return { ok: false, complete: false };
    }
  }

  /**
   * @description Put loaded waypoints into the cache, deciding the shown flag
   * of each that is new to it and keeping the flag of each already there
   * (see mergeIntoCache). Every load goes through here, so a display choice
   * applies to waypoints loaded after it was made.
   * @param waypoints The loaded waypoints
   * @param keepUnloaded Keep cached waypoints that are not in `waypoints`:
   * true for a load of one part of the store (one area), false when
   * `waypoints` is the whole store.
   */
  public mergeWaypoints(waypoints: FBWaypoints, keepUnloaded = false) {
    const reasonsOf = this.waypointReasoner();
    const prior = (id: string) =>
      this.waypointReasons.get(id) ?? this.hiddenUnloaded.get(id);
    const { entries, reasons } = mergeIntoCache<SKWaypoint>(
      untracked(() => this.waypointCacheSignal()),
      waypoints,
      reasonsOf,
      prior,
      keepUnloaded
    );
    if (!keepUnloaded) {
      this.waypointReasons = reasons;
    } else {
      reasons.forEach((r, id) => this.waypointReasons.set(id, r));
    }
    // Loaded now: each flag carries its hide.
    reasons.forEach((_r, id) => this.hiddenUnloaded.delete(id));
    this.waypointCacheSignal.set(entries as FBWaypoints);
  }

  /**
   * @description Show or hide waypoints by id, as ticking or unticking them
   * in the Waypoints list does. A show is saved as an explicit show; a hide
   * only removes one, since hidden waypoints are never saved. Ids not loaded
   * yet are shown, or kept hidden, when they are.
   * @param ids Waypoint identifiers
   * @param shown Show when true, hide when false
   */
  public setWaypointsShown(ids: string[], shown: boolean) {
    const flags = untracked(() => this.waypointFlags());
    if (shown) {
      this.selectionAdd('waypoints', ids);
      ids.forEach((id) => this.hiddenUnloaded.delete(id));
    } else {
      this.selectionRemove('waypoints', ids);
      // Hidden against every choice made so far: only a later one shows it.
      const known: Reasons = {
        explicit: false,
        baseline: true,
        rules:
          this.app.config.selections.waypointDisplay.rules.map(ruleIdentity)
      };
      ids
        .filter((id) => !flags.has(id))
        .forEach((id) => this.hiddenUnloaded.set(id, known));
    }
    const listed = new Set(ids);
    this.waypointCacheSignal.update((cache) =>
      cache.map((w) =>
        listed.has(w[0]) && w[2] !== shown ? [w[0], w[1], shown] : w
      )
    );
    this.recordWaypointReasons(listed);
  }

  /**
   * @description Also show every waypoint a selection selects, now and as
   * more are loaded (`resources.show` with `match`). The choice is saved as a
   * rule, never as the ids it selects. It shows the matching cached waypoints,
   * including any the user hid, and leaves the rest as they are. Rules with
   * the same `match` are kept as one, so the saved list stays short however
   * often an extension calls.
   * @param selection The waypoints to show
   */
  public addWaypointShowRule(selection: DisplaySelection) {
    const display = this.app.config.selections.waypointDisplay;
    const identity = ruleIdentity(selection);
    display.rules = withRule(display.rules, selection);
    this.app.saveConfig();
    // A hide made before this call loses to it, once the rule selects the
    // waypoint as it loads.
    this.hiddenUnloaded.forEach((before, id) => {
      if (!selection.ids || selection.ids.includes(id)) {
        this.hiddenUnloaded.set(id, {
          ...before,
          rules: before.rules.filter((rule) => rule !== identity)
        });
      }
    });
    this.waypointCacheSignal.update((cache) =>
      cache.map((w) =>
        !w[2] && selects(selection, w[0], w[1]) ? [w[0], w[1], true] : w
      )
    );
    this.reconcileWaypoints();
  }

  /**
   * @description Display exactly the waypoints a selection selects, replacing
   * every earlier choice (`resources.show` with `exclusive`): a reset to none
   * with the selection as its one show rule, so it also selects the matching
   * waypoints loaded later. Saved once, so a failed save leaves the previous
   * choices saved rather than an empty reset.
   * @param selection The waypoints to show
   */
  public showWaypointsExactly(selection: DisplaySelection) {
    this.replaceWaypointDisplay({
      baseline: 'none',
      rules: withRule([], selection)
    });
  }

  /**
   * @description Replace every earlier waypoint display choice, the user's
   * included: display all or none, plus any waypoints listed in `explicit`.
   * Clears the show rules and the explicit shows.
   * @param baseline What to display
   * @param explicit Waypoints to show by id as well (a resource group)
   */
  public resetWaypointDisplay(
    baseline: DisplayBaseline,
    explicit: string[] = []
  ) {
    this.replaceWaypointDisplay({ baseline, rules: [] }, explicit);
  }

  /** Save new display choices and decide every cached flag again. */
  private replaceWaypointDisplay(
    choices: DisplayChoices,
    explicit: string[] = []
  ) {
    this.app.config.selections.waypointDisplay = choices;
    this.app.config.selections.waypoints = [...explicit];
    this.app.saveConfig();
    this.hiddenUnloaded.clear();
    this.recordWaypointReasons();
    this.waypointCacheSignal.update((cache) =>
      cache.map((w) => [
        w[0],
        w[1],
        anyReason(this.waypointReasons.get(w[0]) as Reasons)
      ])
    );
  }

  /**
   * @description Signal K v2 API transformation
   * @param wpt Waypoint resource from server
   * @param id Waypoint id
   * @returns SKWaypoint object
   */
  private transformWaypoint(
    wpt: LegacyWaypointResource,
    id: string
  ): SKWaypoint {
    if (typeof wpt.position !== 'undefined') {
      delete wpt.position;
    }
    const props = (wpt.feature.properties ??= {});
    if (!wpt.name) {
      if (props.name) {
        wpt.name = props.name;
        delete props.name;
      } else {
        const name = 'Wpt-' + id.slice(-6);
        wpt.name = name;
      }
    }
    if (!wpt.description) {
      if (props.description) {
        wpt.description = props.description;
        delete props.description;
      } else if (props.cmt) {
        wpt.description = props.cmt;
      }
    }
    if (props.skType) {
      wpt.type = props.skType;
      delete props.skType;
    }
    // `type` is kept exactly as received: this object is what a later save
    // (dialog or drag-move) sends back. Compare it with waypointCategory().
    return new SKWaypoint(wpt);
  }

  /**
   * @description Show waypoints and fetch them into the cache.
   * @param ids Waypoint identifiers
   */
  public waypointAddFromServer(ids: string[]) {
    this.setWaypointsShown(ids, true);
    this.loadWaypointsById(ids);
  }

  /**
   * @description Build and return FBWaypoint object with supplied coordinates
   * @param coordinates Waypoint position
   */
  public buildWaypoint(coordinates: Position): FBWaypoint {
    const wpt = new SKWaypoint();
    const wptUuid = this.signalk.uuid;
    wpt.feature.geometry.coordinates = GeoUtils.normaliseCoords(coordinates);
    return [wptUuid, wpt, true];
  }

  /**
   * @description Create new Waypoint at supplied position and display edit dialog
   * @param posiiton Waypoint position
   */
  public newWaypointAt(position: Position, name?: string) {
    if (!position) {
      return;
    }
    const wpt = this.buildWaypoint(position);
    wpt[1].name = name ?? `Wpt-${Date.now().toString().slice(-5)}`;
    this.newWaypoint(wpt[1]);
  }

  /**
   * @description Create new Waypoint and save to server
   * @param waypoint
   */
  private newWaypoint(waypoint: SKWaypoint) {
    if (!waypoint) {
      return;
    }
    this.dialog
      .open(WaypointDialog, {
        disableClose: true,
        data: {
          title: 'New Waypoint',
          waypoint: waypoint
        }
      })
      .afterClosed()
      .subscribe(async (r: { save: boolean; waypoint: SKWaypoint }) => {
        if (r.save) {
          try {
            const w = await this.postToServer('waypoints', r.waypoint);
            if (w.id) {
              this.setWaypointsShown([w.id], true);
            }
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Fetch Waypoint with supplied id and show its details, read
   * only, in a dialog: what the info panel shows, for when it isn't used.
   * Edit there opens the edit dialog.
   * @param id waypoint identifier
   */
  public async showWaypointInfo(id: string) {
    if (!id) {
      return;
    }
    let wpt: SKWaypoint;
    try {
      this.app.sIsFetching.set(true);
      wpt = await this.fromServer('waypoints', id);
      this.app.sIsFetching.set(false);
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      return;
    }
    this.dialog
      .open<
        WaypointInfoDialog,
        WaypointInfoDialogData,
        WaypointInfoDialogResult
      >(WaypointInfoDialog, {
        // Sized like Note Details (#462): it grows to fit a wide view, up to
        // 90% of the screen. A phone gets the whole width.
        width: 'fit-content',
        minWidth: 'min(350px, 100vw)',
        maxWidth: this.app.isNarrowScreen() ? '100vw' : '90vw',
        maxHeight: '100vh',
        data: {
          id,
          waypoint: wpt,
          canMove: this.canMoveWaypoint(id),
          noteCount: this.countRelatedNotes('waypoints', id).catch(() => 0)
        }
      })
      .afterClosed()
      .subscribe((r) => {
        if (r === 'edit') {
          this.editWaypointInfo(id);
        } else if (r === 'move') {
          this.startWaypointModify(id);
        } else if (r === 'delete') {
          this.deleteWaypoint(id);
        } else if (r === 'notes') {
          this.showRelatedNotes(id, 'waypoint');
        }
      });
  }

  /**
   * @description Fetch Waypoint with supplied id and display edit dialog
   * @param id waypoint identifier
   */
  public async editWaypointInfo(id: string) {
    if (!id) {
      return;
    }
    let wpt: SKWaypoint;
    try {
      this.app.sIsFetching.set(true);
      wpt = await this.fromServer('waypoints', id);
      this.app.sIsFetching.set(false);
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      return;
    }
    if (this.plotterExt.runResourceHandler('edit', 'waypoints', id, wpt)) {
      return;
    }
    this.dialog
      .open(WaypointDialog, {
        disableClose: true,
        data: {
          title: 'Waypoint Details',
          addMode: false,
          waypoint: wpt
        }
      })
      .afterClosed()
      .subscribe((r: { save: boolean; waypoint: SKWaypoint }) => {
        if (r.save) {
          this.putToServer('waypoints', id, r.waypoint).catch((err) =>
            this.app.parseHttpErrorResponse(err)
          );
        }
      });
  }

  /**
   * @description Confirm deletion of Waypoint with supplied id
   * @param id Waypoint identifier
   * @param at Where the user selected it, when Delete was chosen on the chart
   */
  public async deleteWaypoint(id: string, at?: [number, number]) {
    if (!id) {
      return;
    }
    if (await this.deleteHandedOff('waypoints', id, at)) {
      return;
    }
    // are there notes attached?
    const notes = this.unhandledNotes(
      await this.fetchRelatedNotes('waypoints', id)
    );
    const checkText = notes?.length !== 0 ? 'Delete attached Notes.' : '';
    this.app
      .showConfirm(
        'Do you want to delete this Waypoint from the server?\n',
        'Delete Waypoint:',
        'YES',
        'NO',
        checkText
      )
      .subscribe(async (result: { ok: boolean; checked: boolean }) => {
        if (result && result.ok) {
          try {
            await this.deleteFromServer('waypoints', id);
            if (result.checked) {
              notes.forEach((note: FBNote) => {
                this.deleteFromServer('notes', note[0]);
              });
            }
            // Only here is a waypoint known to be gone rather than unloaded.
            // Last, so a failed config save cannot stop the notes' delete.
            this.selectionRemove('waypoints', id);
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Update Waypoint position and push to server
   * @param id Waypoint identifier
   * @param position Position to assign to waypoint
   */
  public updateWaypointPosition(id: string, position: Position) {
    if (!id || !position) {
      return;
    }
    const w = this.fromCache('waypoints', id);
    if (!w) {
      return;
    }
    const wpt: SKWaypoint & { position?: SKPosition } = w[1];
    const before = {
      coordinates: wpt.feature.geometry.coordinates,
      position: wpt.position
    };
    wpt['feature']['geometry']['coordinates'] =
      GeoUtils.normaliseCoords(position);
    wpt.position = {
      latitude: wpt['feature']['geometry']['coordinates'][1],
      longitude: wpt['feature']['geometry']['coordinates'][0]
    };
    // A refused move (a provider with rules about position) puts the
    // waypoint back where the server has it, and the chart redraws it there.
    this.putToServer('waypoints', id, wpt).catch((err) => {
      wpt.feature.geometry.coordinates = before.coordinates;
      if (before.position) {
        wpt.position = before.position;
      } else {
        delete wpt.position;
      }
      this.waypointCacheSignal.update((ws) => [...ws]);
      this.app.parseHttpErrorResponse(err);
    });
  }

  // **** REGIONS ****

  private regionCacheSignal = signal<FBRegions>([]);
  readonly regions = this.regionCacheSignal.asReadonly();

  /**
   * @description Fill cache with regions fetched from sk server
   * @param query Filter criteria for regions placed in the cache
   */
  public async refreshRegions(query?: string) {
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshRegions->query: ${query}`);
    try {
      const regions = await this.listFromServer<FBRegion>('regions', query);
      const flist = regions.filter((region: FBRegion) => region[2]);
      this.regionCacheSignal.set(flist);
    } catch (err) {
      this.app.debug('** refreshRegions:', err);
    }
  }

  /**
   * @description Signal K v2 API transformation
   * @param region Region resource from server
   * @param id Resource id
   * @returns SKRegion object
   */
  private transformRegion(region: LegacyRegionResource, id: string): SKRegion {
    if (typeof region.geohash === 'string') {
      const gh = ngeohash.decode_bbox(region.geohash);
      const reg = new SKRegion();
      reg.name = 'Region-' + id.slice(-6);
      reg.feature.geometry.coordinates = [
        [
          [gh[1], gh[0]],
          [gh[3], gh[0]],
          [gh[3], gh[2]],
          [gh[1], gh[2]],
          [gh[1], gh[0]]
        ]
      ];
      return reg;
    } else {
      return new SKRegion(region);
    }
  }

  /**
   * @description Create new Region and save to server
   * @param region
   */
  public newRegion(region: SKRegion) {
    if (!region) {
      return;
    }
    this.dialog
      .open(RegionDialog, {
        disableClose: true,
        data: {
          region: region
        }
      })
      .afterClosed()
      .subscribe(async (r: { save: boolean; region: SKRegion }) => {
        if (r.save) {
          try {
            const reg = await this.postToServer('regions', r.region);
            if (reg.id) {
              this.selectionAdd('regions', reg.id);
            }
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  /**
   * @description Fetch Region with supplied id and display edit dialog
   * @param id region identifier
   */
  public async editRegionInfo(id: string) {
    if (!id) {
      return;
    }
    let region: SKRegion;
    try {
      this.app.sIsFetching.set(true);
      region = await this.fromServer('regions', id);
      this.app.sIsFetching.set(false);
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      return;
    }
    if (this.plotterExt.runResourceHandler('edit', 'regions', id, region)) {
      return;
    }
    this.dialog
      .open(RegionDialog, {
        disableClose: true,
        data: {
          region: region
        }
      })
      .afterClosed()
      .subscribe((r: { save: boolean; region: SKRegion }) => {
        if (r.save) {
          this.putToServer('regions', id, r.region).catch((err) =>
            this.app.parseHttpErrorResponse(err)
          );
        }
      });
  }

  /**
   * @description Confirm deletion of Region with supplied id
   * @param id Region identifier
   * @param at Where the user selected it, when Delete was chosen on the chart
   */
  public async deleteRegion(id: string, at?: [number, number]) {
    if (!id) {
      return;
    }
    if (await this.deleteHandedOff('regions', id, at)) {
      return;
    }
    // are there notes attached?
    const notes = this.unhandledNotes(
      await this.fetchRelatedNotes('regions', id)
    );
    const checkText = notes?.length !== 0 ? 'Delete attached Notes.' : '';
    this.app
      .showConfirm(
        'Do you want to delete this Region from the server?\n',
        'Delete Region:',
        'YES',
        'NO',
        checkText
      )
      .subscribe((result: { ok: boolean; checked: boolean }) => {
        if (result && result.ok) {
          this.deleteFromServer('regions', id)
            .then(() => {
              this.refreshRegions();
              if (result.checked) {
                // remove linked notes
                notes.forEach((note: FBNote) => {
                  this.deleteFromServer('notes', note[0]);
                });
              }
            })
            .catch((err: HttpErrorResponse) =>
              this.app.parseHttpErrorResponse(err)
            );
        }
      });
  }

  /**
   * @description Update Region coordinates and push to server
   * @param id Region identifier
   * @param coords Coordinates to assign to region
   */
  public updateRegionCoords(id: string, coords: Array<Position[]>) {
    if (!id || !coords) {
      return;
    }
    const r = this.fromCache('regions', id);
    if (!r) {
      return;
    }
    const region = r[1];
    const before = region.feature.geometry.coordinates;
    region['feature']['geometry']['coordinates'] =
      GeoUtils.normaliseCoords(coords);
    // A refused edit puts the region back as the server has it.
    this.putToServer('regions', id, region).catch((err) => {
      region.feature.geometry.coordinates = before;
      this.regionCacheSignal.update((rs) => [...rs]);
      this.app.parseHttpErrorResponse(err);
    });
  }

  /**
   * @description Add FBRegion objects to the Region Cache
   * @param ids Array of region identifiers. If not supplied all regions will be added.
   */
  public regionAddFromServer(ids?: string[]) {
    if (!ids) {
      // add all regions retrieved from server
      this.selectionUnfilter('regions');
    } else {
      if (this.selectionIsFiltered('regions')) {
        this.selectionAdd('regions', ids);
      }
    }
    this.refreshRegions();
  }

  /**
   * @description Add FBRegion objects to the Region Cache
   * @param regions FBRegion array
   */
  public regionAdd(regions: FBRegions) {
    this.regionCacheSignal.update((current: FBRegions) => {
      if (this.selectionIsFiltered('regions')) {
        this.selectionAdd(
          'regions',
          regions.map((c: FBRegion) => c[0])
        );
      }
      return current.concat(regions);
    });
  }

  /**
   * @description Remove FBRegion objects from the Region Cache
   * @param ids Array of region identifiers. If not supplied all regions are removed.
   */
  public regionRemove(ids?: string[]) {
    this.regionCacheSignal.update((current: FBRegions) => {
      if (!ids) {
        // remove all entries
        this.selectionClear('regions');
        this.app.saveConfig();
        return [];
      } else {
        this.selectionRemove('regions', ids);
        return current.filter((c) => !ids.includes(c[0]));
      }
    });
  }

  /**
   * @description Select the regions with the supplied ids for inclusion into the cache.
   * @param ids Array of region identifiers
   */
  public regionSelected(ids: string | string[]) {
    ids = !Array.isArray(ids) ? [ids] : ids;
    ids.forEach((id: string) => {
      if (!this.selectionHas('regions', id)) {
        this.selectionAdd('regions', id);
      } else {
        this.selectionRemove('regions', id);
      }
    });
    this.refreshRegions();
  }

  // **** NOTES ****

  private noteCacheSignal = signal<FBNotes>([]);
  readonly notes = this.noteCacheSignal.asReadonly();
  private notesChangedSignal = signal(0);
  /** Bumped when the server reports a note added, changed or deleted. The
   * note cache also reloads as the map moves, so it can't tell that. */
  readonly notesChanged = this.notesChangedSignal.asReadonly();

  /**
   * @description Fill cache with notes fetched from sk server
   * @param query Filter criteria for notes placed in the cache
   */
  public async refreshNotes(query?: string) {
    query =
      query ??
      processUrlTokens(
        this.app.config.resources.notes.rootFilter,
        this.app.config
      );
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshNotes->query: ${query}`);
    try {
      const notes = await this.listFromServer<FBNote>('notes', query);
      const flist = notes.filter((note: FBNote) => note[2]);
      this.noteCacheSignal.set(flist);
    } catch (err) {
      this.app.debug('** refreshNotes:', err);
    }
  }

  /**
   * @description Signal K v2 API transformation
   * @param note Note resource from server
   * @param id Note id
   * @returns SKNote object
   */
  private transformNote(note: LegacyNoteResource, id: string): SKNote {
    // replace title with name
    if (!note.name) {
      note.name = note['title'] ?? 'Note-' + id.slice(-6);
      if (note['title']) {
        delete note['title'];
      }
    }
    if (!note.href) {
      note.href = note['region'] ?? '';
      if (note['region']) {
        delete note['region'];
      }
      if (note.href && note.href.indexOf('resources/') !== -1) {
        const a = note.href.split('/');
        const h = a[a.length - 1].split(':').slice(-1)[0];
        a[a.length - 1] = h;
        note.href = a.join('/');
      }
    }
    if (typeof note['properties'] === 'undefined') {
      note['properties'] = {};
    }
    if (typeof note.position === 'undefined') {
      if (typeof note['geohash'] !== 'undefined') {
        // replace geohash with position
        const gh = ngeohash.decode(note['geohash']);
        note.position = { latitude: gh.latitude, longitude: gh.longitude };
        delete note['geohash'];
      }
    }
    return new SKNote(note);
  }

  /**
   * @description Handle note selection
   * @param id Note identifier
   * @param showRelated true = show related notes dialog, false = show Note information
   * @returns SKNote object
   */
  public noteSelected(id: string, showRelated: boolean) {
    if (showRelated) {
      this.showRelatedNotes(id, 'group');
    } else {
      this.showNoteDetails(id);
    }
  }

  /** The resource's map feature as the map click that opened its details
   * loaded it into the draw collection, or undefined when the details were
   * reached another way (from a list). */
  private clickedFeature(
    type: 'waypoint' | 'note',
    id: string
  ): Feature | undefined {
    const features = this.mapInteract.draw.features as Collection<Feature>;
    return features
      ?.getArray?.()
      .find((f: Feature) => f.getId() === `${type}.${id}`);
  }

  /**
   * Whether Move can start for this resource: it is the one the last map tap
   * opened, and that tap's feature is still loaded. Not after opening it from
   * a list, nor once a later tap has picked something else.
   */
  private canMoveTapped(type: 'waypoint' | 'note', id: string): boolean {
    return (
      this.mapInteract.tapped() === `${type}.${id}` &&
      !!this.clickedFeature(type, id)
    );
  }

  /**
   * Move a resource on the map from its details (info panel or dialog): the
   * map runs the popover's Move on the tapped feature, with its world-copy and
   * split-view handling. A no-op unless canMoveTapped(). Only that resource is
   * edited, whatever else the tap loaded.
   */
  private startTappedModify(type: 'waypoint' | 'note', id: string) {
    const target = this.clickedFeature(type, id);
    if (!target || !this.canMoveTapped(type, id)) {
      return;
    }
    // The tap may also have loaded features it didn't list, such as a trail
    // under the resource: Move edits only the resource, as a pick from the
    // feature list does.
    this.mapInteract.draw.features = new Collection([target]);
    this.mapInteract.moveTapped.next();
  }

  /** Whether Move can start for this note: see canMoveTapped(). */
  public canMoveNote(id: string): boolean {
    return this.canMoveTapped('note', id);
  }

  /**
   * @description Move a Note on the map from its details (info panel or
   * dialog). A no-op unless canMoveNote().
   * @param id Note identifier
   */
  public startNoteModify(id: string) {
    this.startTappedModify('note', id);
  }

  /** Whether Move can start for this waypoint: see canMoveTapped(). */
  public canMoveWaypoint(id: string): boolean {
    return this.canMoveTapped('waypoint', id);
  }

  /**
   * @description Move a Waypoint on the map from its details (info panel or
   * dialog). A no-op unless canMoveWaypoint().
   * @param id Waypoint identifier
   */
  public startWaypointModify(id: string) {
    this.startTappedModify('waypoint', id);
  }

  /**
   * @description Create note resource on the server
   * @param note SKNote object
   */
  private async createNote(note: SKNote) {
    try {
      await this.postToServer('notes', note);
      this.reopenRelatedDialog();
    } catch (err) {
      this.app.parseHttpErrorResponse(err);
    }
  }

  /** 
   * @description Open Note editing dialog
   * @param e {
      noteId: string,
      note: SKNote,
      editable: boolean,
      addNote: boolean,
      title: string,
      region: string,
      createRegion: boolean
    }
  */
  private openNoteForEdit(e: NoteEditorData) {
    this.dialog
      .open(NoteDialog, {
        disableClose: true,
        minWidth: '50vw',
        maxWidth: '400px',
        data: {
          note: e.note,
          editable: e.editable,
          addNote: e.addNote,
          title: e.title
        }
      })
      .afterClosed()
      .subscribe(async (r) => {
        if (r.result) {
          // ** save / update **
          const note = r.data;
          if (!e.noteId) {
            // add note
            this.createNote(note);
          } else {
            // update note
            if (typeof note.href !== 'undefined' && !note.href) {
              delete note.href;
            }
            try {
              await this.putToServer('notes', e.noteId, note);
              this.reopenRelatedDialog();
            } catch (err) {
              this.app.parseHttpErrorResponse(err);
            }
          }
        } else {
          // cancel
          this.reopenRelatedDialog();
        }
      });
  }

  /**
   * @description Reopen last related notes dialog
   * @param noReset true = does not reset reOpen object
   */
  private reopenRelatedDialog(noReset = false) {
    if (this.reOpen?.key && this.reOpen.value !== null) {
      this.showRelatedNotes(this.reOpen.value, this.reOpen.key);
      if (noReset) {
        return;
      } else {
        this.reOpen = { key: null, value: null };
      }
    }
  }

  /**
   * Fetch a list of related notes for the supplied resource identifier
   * @param collection - Type of resource
   * @param id - Resource identifier
   */
  public async getRelatedNotes(
    collection: SKResourceType,
    id: string
  ): Promise<FBNotes> {
    try {
      return await this.listLinkedNotes(`/resources/${collection}/${id}`);
    } catch {
      return [];
    }
  }

  /**
   * How many notes link to the resource. Rejects when the server can't be
   * asked, so a failure isn't mistaken for "no notes".
   */
  public async countRelatedNotes(
    collection: SKResourceType,
    id: string
  ): Promise<number> {
    const notes = await this.listLinkedNotes(`/resources/${collection}/${id}`);
    return notes.length;
  }

  /**
   * @description Fetch and display related Notes list
   * @param id Parent resource identifier
   * @param relatedBy How the notes to fetch are related to the parent
   * 'group' | destination | 'region' | 'waypoint' | 'route' | 'note'
   *
   * A note is its own resource, linked to the parent only by its href, so a
   * read-only parent (e.g. a provider plugin's waypoint) still takes new notes.
   * Each listed note's own readOnly decides whether it can be edited.
   */
  public async showRelatedNotes(id: string, relatedBy: string = 'region') {
    let paramName: string;
    if (!['group', 'destination'].includes(relatedBy)) {
      id = id.indexOf(relatedBy) === -1 ? `/resources/${relatedBy}s/${id}` : id;
      paramName = 'href';
    } else {
      paramName = relatedBy;
    }
    this.app.sIsFetching.set(true);
    try {
      const notes =
        paramName === 'href'
          ? await this.listLinkedNotes(id)
          : await this.listFromServer<FBNote>('notes', `${paramName}=${id}`);
      this.app.sIsFetching.set(false);
      this.dialog
        .open(RelatedNotesDialog, {
          disableClose: true,
          data: { notes: notes, relatedBy: relatedBy }
        })
        .afterClosed()
        .subscribe((r) => {
          if (r.result) {
            if (relatedBy) {
              this.reOpen = { key: relatedBy, value: id };
            } else {
              this.reOpen = { key: null, value: null };
            }
            switch (r.data) {
              case 'edit':
                this.showNoteEditor({ id: r.id });
                break;
              case 'add':
                if (relatedBy === 'group') {
                  /** @deprecated legacy notes group*/
                } else {
                  this.showNoteEditor({
                    type: relatedBy,
                    href: { id: id, exists: true }
                  });
                }
                break;
              case 'delete':
                this.deleteNote(r.id);
                break;
            }
          }
        });
    } catch {
      this.app.sIsFetching.set(false);
      this.app.showAlert(
        'ERROR',
        `Unable to retrieve Notes for specified ${groupBy}!`
      );
    }
  }

  /**
   * @description Display Add / Update Note Dialog
   * @param e The note to edit, or where to add a new one
   */
  public async showNoteEditor(e: NoteEditorRequest | null = null) {
    let note: SKNote;
    const data: NoteEditorData = {
      noteId: null,
      note: null,
      editable: true,
      addNote: true,
      title: null,
      region: null,
      createRegion: null
    };

    if (!e) {
      return;
    }
    if (!e.id && e.position) {
      // add note at provided position
      data.title = 'Add Note';
      note = new SKNote();
      if (e.group) {
        note.group = e.group;
      }
      e.position = GeoUtils.normaliseCoords(e.position);
      note.position = { latitude: e.position[1], longitude: e.position[0] };
      note.name = '';
      note.description = '';
      data.note = note;
      this.openNoteForEdit(data);
    } else if (!e.id && !e.position && e.group) {
      // add note in provided group with no position
      data.title = 'Add Note to Group';
      note = new SKNote();
      if (e.group) {
        note.group = e.group;
      }
      note.name = '';
      note.description = '';
      data.note = note;
      this.openNoteForEdit(data);
    } else if (!e.id && e.href) {
      // add note to exisitng resource or new/existing region
      note = new SKNote();
      note.href =
        !e.type || e.href.id.indexOf(e.type) === -1
          ? `/resources/${e.type}s/${e.href.id}`
          : e.href.id;
      note.name = '';
      note.description = '';

      data.title = `Add Note to ${e.type}`;
      data.region = e.href;
      data.note = note;
      data.createRegion = e.href.exists
        ? false
        : e.type === 'region'
          ? true
          : false;
      this.openNoteForEdit(data);
    } else if (e.id) {
      // edit selected note details
      this.app.sIsFetching.set(true);
      try {
        const res = await this.fromServer('notes', e.id);
        this.app.sIsFetching.set(false);
        if (this.plotterExt.runResourceHandler('edit', 'notes', e.id, res)) {
          // The extension's window is where the user is now: a host list
          // reopening over it later would be stale.
          this.reOpen = { key: null, value: null };
          return;
        }
        data.noteId = e.id;
        data.title = 'Edit Note';
        data.note = res;
        data.addNote = false;
        this.openNoteForEdit(data);
      } catch {
        this.app.sIsFetching.set(false);
        this.app.showAlert('ERROR', 'Unable to retrieve Note!');
      }
    }
  }

  /**
   * @description Fetch note with supplied id and display details dialog
   * @param id note identifier
   */
  public async showNoteDetails(id: string) {
    if (!id) {
      return;
    }
    let note: SKNote;
    try {
      this.app.sIsFetching.set(true);
      note = await this.fromServer('notes', id);
      this.app.sIsFetching.set(false);
    } catch {
      this.app.sIsFetching.set(false);
      this.app.showAlert('ERROR', 'Unable to retrieve Note!');
      return;
    }
    this.dialog
      .open(NoteDialog, {
        disableClose: true,
        width: 'fit-content',
        minWidth: '350px',
        maxWidth: '90vw',
        data: { note: note, editable: false, canMove: this.canMoveNote(id) }
      })
      .afterClosed()
      .subscribe((r) => {
        if (r.result) {
          if (r.data === 'url') {
            // ** open url in new tab **
            window.open(note['url'], 'note');
          }
          if (r.data === 'edit') {
            this.showNoteEditor({ id: id });
          }
          if (r.data === 'move') {
            this.startNoteModify(id);
          }
          if (r.data === 'delete') {
            this.deleteNote(id);
          }
          if (r.data === 'group') {
            this.showRelatedNotes(r.value, r.data);
          }
        }
      });
  }

  /**
   * @description Confirm Note Deletion
   * @param id Note identifier
   * @param at Where the user selected it, when Delete was chosen on the chart
   */
  public async deleteNote(id: string, at?: [number, number]) {
    if (!id) {
      return;
    }
    if (await this.deleteHandedOff('notes', id, at)) {
      this.reOpen = { key: null, value: null };
      return;
    }
    this.app
      .showConfirm(
        'Do you want to delete this Note from the server?\n',
        'Delete Note:',
        'YES',
        'NO'
      )
      .subscribe(async (ok) => {
        if (ok) {
          try {
            await this.deleteFromServer('notes', id);
            this.reopenRelatedDialog();
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        } else {
          this.reopenRelatedDialog();
        }
      });
  }

  /** modify Note position
   * @description Update the position of the specified note
   * @param id Note identifier
   * @param position New note position coordinates
   */
  public async updateNotePosition(id: string, position: Position) {
    if (!id) {
      return;
    }
    const t = this.fromCache('notes', id);
    if (!t) {
      return;
    }
    const note = t[1];
    const before = note.position;
    position = GeoUtils.normaliseCoords(position);
    note['position'] = { latitude: position[1], longitude: position[0] };
    // A note linked to no resource is cached with href '' (transformNote),
    // which the server rejects: save it without one, as the note editor does.
    const body = { ...note };
    if (!body.href) {
      delete body.href;
    }
    try {
      await this.putToServer('notes', id, body);
      this.reopenRelatedDialog();
    } catch (err) {
      // A refused move puts the note back where the server has it.
      note.position = before;
      this.noteCacheSignal.update((ns) => [...ns]);
      this.app.parseHttpErrorResponse(err);
    }
  }

  // **** TRACKS ****

  private trackCacheSignal = signal<FBTracks>([]);
  readonly tracks = this.trackCacheSignal.asReadonly();

  /**
   * @description Refresh Track cache with entries fetched from sk server
   * @param query Filter criteria for tracks in placed in the cache
   */
  public async refreshTracks(query?: string) {
    if (query && query[0] !== '?') {
      query = '?' + query;
    }
    this.app.debug(`** refreshTracks(): ${query}`);
    try {
      const trks = await this.listTracks(query);
      const flist = trks.filter((track: FBTrack) => track[2]);
      this.trackCacheSignal.set(flist);
    } catch (err) {
      this.app.debug('** refreshTracks:', err);
      this.trackCacheSignal.set([]);
    }
  }

  // The Track API sends no resource deltas, so lists watch this instead.
  private trackStoreVersionSignal = signal(0);
  readonly trackStoreVersion = this.trackStoreVersionSignal.asReadonly();

  /**
   * @description Whether the Track API can hold Freeboard's tracks: the server
   * has its by-id routes, and the tracks plugin lists the stored imports.
   */
  public async detectTrackStore(): Promise<boolean> {
    const byIdRoutes = new Promise<boolean>((resolve) => {
      this.signalk.api.get(2, TRACK_BY_ID_PROBE).subscribe({
        next: () => resolve(false),
        error: (err: HttpErrorResponse) => resolve(err.status === 400)
      });
    });
    const importList = new Promise<boolean>((resolve) => {
      this.signalk.get(TRACK_IMPORTS_LIST).subscribe({
        next: (res: unknown) => resolve(Array.isArray(res)),
        error: () => resolve(false)
      });
    });
    const [routes, list] = await Promise.all([byIdRoutes, importList]);
    return routes && list;
  }

  /**
   * @description List Freeboard's tracks. Tracks still in /resources/tracks
   * (not yet moved to the Track API) are listed beside the stored ones.
   * @param query Filter criteria for /resources/tracks
   * @returns Promise<FBTracks> (rejects with HTTPErrorResponse)
   */
  public async listTracks(query?: string): Promise<FBTracks> {
    const flags = this.app.featureFlags();
    const [stored, resources]: [FBTracks, FBTracks] = await Promise.all([
      // one source failing still lists the other's tracks
      flags.trackStore
        ? this.listStoredTracks().catch((err): FBTracks => {
            console.warn('Stored tracks not listed:', err);
            return [];
          })
        : [],
      flags.resourceTracks
        ? this.listFromServer<FBTrack>('tracks', query).catch(
            (err): FBTracks => {
              console.warn('Resource tracks not listed:', err);
              return [];
            }
          )
        : []
    ]);
    return stored.concat(resources);
  }

  /** Every stored import: listed by the tracks plugin, each then fetched
   * whole, with its point times, through the Track API. */
  private async listStoredTracks(): Promise<FBTracks> {
    const imports = await new Promise<Array<{ id?: string }>>(
      (resolve, reject) => {
        this.signalk.get(TRACK_IMPORTS_LIST).subscribe({
          next: (res: unknown) =>
            resolve(Array.isArray(res) ? (res as Array<{ id?: string }>) : []),
          error: (err: HttpErrorResponse) => reject(err)
        });
      }
    );
    const features = await Promise.all(
      imports
        .filter((i): i is { id: string } => typeof i?.id === 'string')
        .map(
          (i) =>
            new Promise<StoredTrackFeature | undefined>((resolve) => {
              this.signalk.api.get(2, trackStoreItemPath(i.id)).subscribe({
                next: (f: StoredTrackFeature) => resolve(f),
                // deleted since it was listed
                error: () => resolve(undefined)
              });
            })
        )
    );
    const list: FBTracks = [];
    features.forEach((f) => {
      const feature = f && toTrackFeature(f);
      if (feature) {
        list.push([
          feature.id,
          new SKTrack({ feature }),
          !this.selectionIsFiltered('tracks') ||
            this.selectionHas('tracks', feature.id)
        ]);
      }
    });
    return list;
  }

  /**
   * @description Store a track in Freeboard's track store: the Track API when
   * available, else /resources/tracks.
   * @param feature Track geometry and properties
   * @param coordTimes Time of every point, nested to match the segments
   * @returns Promise<string> id of the stored track (rejects with HTTPErrorResponse)
   */
  public async importTrack(
    feature: MultiLineStringFeature,
    coordTimes?: string[][]
  ): Promise<string> {
    if (this.app.featureFlags().trackStore) {
      const id = await this.storeTrack(storeTrackBody(feature, coordTimes));
      this.trackStoreVersionSignal.update((v) => v + 1);
      return id;
    }
    const res = await this.postToServer('tracks', new SKTrack({ feature }));
    if (Math.floor(Number(res.statusCode) / 100) !== 2 || !res.id) {
      throw new Error(res.message ?? 'Track not stored');
    }
    return res.id;
  }

  private storeTrack(body: StoreTrackBody): Promise<string> {
    return new Promise((resolve, reject) => {
      this.signalk.api.post(2, TRACK_STORE_PATH, body).subscribe({
        next: (res: { id?: string }) =>
          res?.id
            ? resolve(res.id)
            : reject(new Error('Track stored without an id')),
        error: (err: HttpErrorResponse) => reject(err)
      });
    });
  }

  private deleteStoredTrack(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.signalk.api.delete(2, trackStoreItemPath(id)).subscribe({
        next: () => resolve(),
        error: (err: HttpErrorResponse) => reject(err)
      });
    });
  }

  /**
   * @description Move every /resources/tracks track into the Track API, so
   * Freeboard keeps one track store. Each track is deleted from
   * /resources/tracks once stored; if that delete fails (another client moved
   * it first, or no permission), the new copy is removed again so the track
   * exists once. A track the Track API refuses as invalid stays where it is;
   * any other refusal stops the move.
   * @returns Number of tracks moved
   */
  public async migrateResourceTracks(): Promise<number> {
    let moved = 0;
    const old = await this.listFromServer<FBTrack>('tracks');
    for (const [oldId, trk] of old) {
      const feature: MultiLineStringFeature = {
        ...trk.feature,
        properties: {
          ...trk.feature.properties,
          name: trk.name || trk.feature.properties?.name,
          description: trk.description || trk.feature.properties?.description
        }
      };
      let newId: string;
      try {
        newId = await this.storeTrack(storeTrackBody(feature));
      } catch (err) {
        if (err instanceof HttpErrorResponse && err.status === 400) {
          console.warn(`Track ${oldId} not moved to the Track API:`, err);
          continue;
        }
        console.warn('Tracks not moved to the Track API:', err);
        break;
      }
      try {
        await this.deleteFromServer('tracks', oldId);
      } catch {
        await this.deleteStoredTrack(newId).catch((err) =>
          console.warn(`Track ${oldId} is now stored twice:`, err)
        );
        continue;
      }
      moved++;
      if (this.selectionHas('tracks', oldId)) {
        this.selectionRemove('tracks', oldId);
        this.selectionAdd('tracks', newId);
      }
    }
    if (moved !== 0) {
      this.trackStoreVersionSignal.update((v) => v + 1);
    }
    return moved;
  }

  /**
   * @description Signal K v2 API transformation
   * @param trk Track resource from server
   * @returns SKTrack object
   */
  private transformTrack(trk: TrackResource): SKTrack {
    return new SKTrack(trk);
  }

  /**
   * @description Fetch tracks from server and add to cache
   * @param ids Array of track identifiers. If not supplied all tracks will be added.
   */
  public trackAddFromServer(ids?: string[]) {
    if (!ids) {
      // add all tracks retrieved from server
      this.selectionUnfilter('tracks');
    } else {
      if (this.selectionIsFiltered('tracks')) {
        this.selectionAdd('tracks', ids);
      }
    }
    this.refreshTracks();
  }

  /**
   * @description Add FBTrack objects to the Track Cache
   * @param tracks FBTrack array
   */
  public trackAdd(tracks: FBTracks) {
    this.trackCacheSignal.update((current: FBTracks) => {
      if (this.selectionIsFiltered('tracks')) {
        this.selectionAdd(
          'tracks',
          tracks.map((r: FBTrack) => r[0])
        );
      }
      return current.concat(tracks);
    });
  }

  /**
   * @description Remove FBTrack objects from the Track Cache
   * @param ids Array of track identifiers. If not supplied all tracks are removed.
   */
  public trackRemove(ids?: string[]) {
    this.trackCacheSignal.update((current: FBTracks) => {
      if (!ids) {
        // remove all entries
        this.selectionClear('tracks');
        return [];
      } else {
        this.selectionRemove('tracks', ids);
        return current.filter((t: FBTrack) => !ids.includes(t[0]));
      }
    });
  }

  /**
   * @description Fetch Track with supplied id and display edit dialog
   * @param id track identifier
   */
  public async editTrackInfo(id: string) {
    if (!id) {
      return;
    }
    let trk: SKTrack;
    try {
      this.app.sIsFetching.set(true);
      trk = await this.fromServer('tracks', id);
      this.app.sIsFetching.set(false);
    } catch (err) {
      this.app.sIsFetching.set(false);
      this.app.parseHttpErrorResponse(err);
      return;
    }
    this.dialog
      .open(TrackDialog, {
        disableClose: true,
        data: {
          track: trk
        }
      })
      .afterClosed()
      .subscribe((r: { save: boolean; track: SKTrack }) => {
        if (r.save) {
          this.putToServer('tracks', id, r.track);
        }
      });
  }

  /**
   * @description Confirm deletion of Track with supplied id
   * @param id Track identifier
   * @param stored The track is held by the Track API, not /resources/tracks
   */
  public async deleteTrack(id: string, stored = false) {
    if (!id) {
      return;
    }
    this.app
      .showConfirm(
        'Do you want to delete this Track from the server?\n',
        'Delete Track:',
        'YES',
        'NO'
      )
      .subscribe(async (result: { ok: boolean; checked: boolean }) => {
        if (result && result.ok) {
          try {
            if (stored) {
              await this.deleteStoredTrack(id);
              this.trackRemove([id]);
              this.trackStoreVersionSignal.update((v) => v + 1);
            } else {
              await this.deleteFromServer('tracks', id);
            }
          } catch (err) {
            this.app.parseHttpErrorResponse(err);
          }
        }
      });
  }

  // *** Vessels ****
  /**
   * @description Fetch vessels from server
   * @param query  Filter criteria for vessels to return
   * @returns Promise<FBVessels> (rejects with HTTPErrorResponse)
   */
  public listVessels(query?: string): Promise<FBVessels> {
    if (query) {
      query = query.startsWith('?') ? query : `?${query}`;
    } else {
      query = '';
    }
    return new Promise((resolve, reject) => {
      const skf = this.signalk.api.get(`/vessels${query}`);
      skf?.subscribe(
        (res: Record<string, SKVesselResponse>) => {
          const list: FBVessels = [];
          Object.keys(res).forEach((id: string) => {
            const v: FBVessel = [
              id,
              this.transformVessel(res[id], id),
              !this.selectionIsFiltered('aisTargets')
                ? true
                : this.selectionHas('aisTargets', id)
            ];
            list.push(v);
          });
          resolve(list);
        },
        (err: HttpErrorResponse) => reject(err)
      );
    });
  }

  /** Transform response to SKVessel
   * @param vessel server vessel response object
   * @param id Vessel identifier
   * @returns SKVessel object
   */
  private transformVessel(vessel: SKVesselResponse, id: string): SKVessel {
    const v = new SKVessel();
    v.id = id;
    v.mmsi = vessel.mmsi ?? '';
    v.name = vessel.name ?? '';
    v.position = vessel.navigation?.position?.value
      ? [
          vessel.navigation?.position.value.longitude,
          vessel.navigation?.position.value.latitude
        ]
      : [0, 0];
    v.flag = vessel.flag?.value ?? undefined;
    v.port = vessel.port?.value ?? undefined;
    v.type = vessel.design?.aisShipType?.value ?? null;
    v.design.length = vessel.design?.length?.value ?? null;
    v.design.beam = vessel.design?.beam?.value ?? null;
    v.design.draft = vessel.design?.draft?.value ?? null;
    v.design.airHeight = vessel.design?.airHeight?.value ?? null;
    v.callsignVhf = vessel.communication?.callsignVhf ?? null;
    v.callsignHf = vessel.communication?.callsignHf ?? null;
    v.destination.name =
      vessel.navigation?.destination?.commonName?.value ?? null;
    v.destination.eta = null;
    if (vessel.navigation?.destination?.eta?.value) {
      const d = new Date(vessel.navigation?.destination?.eta?.value);
      v.destination.eta = d.toUTCString();
    }
    v.state = vessel.navigation?.state?.value ?? '';
    v.registrations = vessel.registrations ?? {};

    return v;
  }

  /**
   * @description Fetch vessel with specified identifier from Signal K server.
   * @returns Promise<SKVessel> (rejects with HTTPErrorResponse)
   */
  public vesselFromServer(id: string): Promise<SKVessel> {
    return new Promise((resolve, reject) => {
      this.signalk.api.get(`/vessels/${id}`).subscribe(
        (res: SKVesselResponse) => resolve(this.transformVessel(res, id)),
        (err: HttpErrorResponse) => reject(err)
      );
    });
  }
}
