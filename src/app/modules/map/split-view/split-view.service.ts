import { computed, Injectable, signal } from '@angular/core';
import { Map as OlMap } from 'ol';
import { Coordinate } from 'ol/coordinate';
import { Extent } from 'ol/extent';
import { FeatureLike } from 'ol/Feature';
import { Subject } from 'rxjs';
import { FBClickEvent } from 'src/app/modules/map/ol/lib/map.component';
import type { OverlayHit } from 'src/app/modules/map/ol/lib/data-overlay/overlay-hits';
import { Position } from 'src/app/types';
import {
  clampRatio,
  sameCharts,
  samePane,
  fitRatio,
  PaneRef,
  parseSplitViewState,
  SplitViewState,
  SPLIT_RATIO_MAX,
  SPLIT_RATIO_MIN,
  SPLIT_VIEW_STORAGE_KEY
} from './split-view';

/** The pointer over the second pane, for the main chart's position readout. */
export interface SecondaryPointer {
  lonlat: Position;
  pointerType?: string;
}

/**
 * A tap on the second pane, handed to the main chart to handle as its own:
 * the second pane shows the main chart's own features (see layer-mirror), so
 * the same popovers and actions apply.
 */
export type SecondaryTap =
  | {
      kind: 'click';
      event: FBClickEvent;
      map: OlMap;
      /** When the tap pressed down (Date.now()), to tell a tap from a hold. */
      pressedAt: number;
    }
  | {
      kind: 'contextmenu';
      event: MouseEvent;
      features: FeatureLike[];
      overlayHits: OverlayHit[];
      lonlat: Coordinate;
      worldOffset: number;
      map: OlMap;
      /** The pane's zoom: menu items that need a zoom go by it. */
      zoom: number;
    };

/** The two chart panes. The shared map buttons act on the active one. */
export type SplitPane = 'main' | 'secondary';

/** A shared map button's action, for the second pane to apply to its view. */
export type PaneCommand =
  | { kind: 'zoom'; step: number }
  | {
      kind: 'center';
      position: Position;
      zoom?: number;
      /** Set the zoom even when it zooms out: the view must fit something. */
      exactZoom?: boolean;
    };

/** Whether the chart is split in two, and how the second pane is set up. */
@Injectable({ providedIn: 'root' })
export class SplitViewService {
  private state = signal<SplitViewState>(this.read());
  private secondary = signal<OlMap | null>(null);
  private secondaryView = signal<Extent>([]);
  private taps = new Subject<SecondaryTap>();
  private pointer = new Subject<SecondaryPointer>();
  private active = signal<SplitPane>('main');
  private commands = new Subject<PaneCommand>();
  private syncedPans = new Subject<void>();
  private syncedZooms = new Subject<number>();
  private panel = signal<{ width: number; height: number } | null>(null);
  private dividerHeld = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // A view still waiting to be written goes with a page that is closed or
    // reloaded.
    window.addEventListener('pagehide', () => this.flush());
  }

  /** The second pane's map while the pane is open. */
  readonly secondaryMap = this.secondary.asReadonly();
  /**
   * The area the second chart shows of its own, in lon/lat as the main
   * chart's `mapExtent`; it is not kept up while synced.
   */
  readonly secondaryExtent = this.secondaryView.asReadonly();
  readonly taps$ = this.taps.asObservable();
  /** Where the pointer is over the second pane, for the position readout. */
  readonly pointer$ = this.pointer.asObservable();
  readonly commands$ = this.commands.asObservable();
  /**
   * The user panned the second chart while it shows the main chart's view:
   * the main chart takes it as a pan of its own (it stops following).
   */
  readonly syncedPans$ = this.syncedPans.asObservable();
  /**
   * A zoom step asked of the second chart while synced, for the main chart's
   * own zoom: it keeps the vessel where follow mode places it.
   */
  readonly syncedZooms$ = this.syncedZooms.asObservable();

  readonly enabled = computed(() => this.state().enabled);
  readonly ratio = computed(() => this.state().ratio);
  readonly northUp = computed(() => this.state().northUp);
  readonly follow = computed(() => this.state().follow);
  /** The extension panel chosen for the second pane; null for a chart. */
  readonly pane = computed(() => this.state().pane, { equal: samePane });
  /** Whether the second pane is left of (above) the main chart. */
  readonly swapped = computed(() => this.state().swapped);
  /** The second pane's zoom as last reported by its map. */
  readonly zoom = computed(() => this.state().zoom);
  /** Whether the second chart shows the main chart's view. */
  readonly synced = computed(() => this.state().synced);
  readonly ownCharts = computed(() => this.state().ownCharts);

  /**
   * The charts the second chart shows when they are its own: their ids, or
   * null for every chart. Undefined while it shows the main chart's, or no
   * second chart is open.
   */
  readonly secondaryCharts = computed(
    () => {
      const s = this.state();
      // A chosen extension panel that is no longer offered gives way to a
      // second chart, which has a map although a panel is still chosen.
      const chart = s.pane === null || this.secondary() !== null;
      return s.enabled && chart && s.ownCharts ? s.charts : undefined;
    },
    { equal: sameCharts }
  );

  /**
   * True while the chart list acts on the second chart: the last chart
   * pressed. Synced or not, as comparing charts means showing another chart
   * of the same place.
   */
  readonly chartListOnSecondary = computed(
    () => this.active() === 'secondary' && this.secondary() !== null
  );

  /**
   * Whether the panes are stacked: when the map panel is taller than it is
   * wide (a phone held upright, or a side panel taking the width).
   */
  readonly stacked = computed(() => {
    const panel = this.panel();
    return !!panel && panel.height > panel.width;
  });

  /**
   * The share the main chart gets on screen: the chosen ratio, moved in so
   * neither pane is too narrow to show a popover.
   */
  readonly shownRatio = computed(() => {
    const panel = this.panel();
    if (!panel) {
      return this.ratio();
    }
    return fitRatio(this.ratio(), this.stacked() ? panel.height : panel.width);
  });

  /** The shares the main chart can be shown at, as the divider can reach. */
  readonly shownRange = computed(() => {
    const panel = this.panel();
    if (!panel) {
      return { min: SPLIT_RATIO_MIN, max: SPLIT_RATIO_MAX };
    }
    const size = this.stacked() ? panel.height : panel.width;
    return {
      min: fitRatio(SPLIT_RATIO_MIN, size),
      max: fitRatio(SPLIT_RATIO_MAX, size)
    };
  });

  /**
   * True while the shared map buttons act on the second pane. Never while the
   * charts are synced: then they share the main chart's view, and the buttons
   * act on that.
   */
  readonly secondaryActive = computed(
    () =>
      this.active() === 'secondary' &&
      this.secondary() !== null &&
      !this.state().synced
  );

  /** The second pane's last view, for reopening it where it was left. */
  lastView(): Pick<SplitViewState, 'zoom' | 'center'> {
    const { zoom, center } = this.state();
    return { zoom, center };
  }

  toggle() {
    const enabled = !this.state().enabled;
    // A pane that has just opened is the one the user is about to set up.
    this.active.set(enabled ? 'secondary' : 'main');
    this.update({ enabled });
  }

  /**
   * Opens the split view, if it is closed, with `pane` in the second pane: an
   * extension's panel, or null for a second chart.
   */
  show(pane: PaneRef | null) {
    if (!this.state().enabled) {
      this.active.set('secondary');
    }
    this.update({ enabled: true, pane });
  }

  /**
   * Puts the second pane on the other side of the main chart, unless the
   * divider is being dragged: a swap would move it from under the finger.
   */
  swapSides() {
    if (!this.dividerHeld) {
      this.update({ swapped: !this.state().swapped });
    }
  }

  /** Lets the second chart show the main chart's view, or its own again. */
  toggleSync() {
    this.update({ synced: !this.state().synced });
  }

  /** Gives the second chart charts of its own: their ids, or null for all. */
  setCharts(ids: string[] | null) {
    this.update({ ownCharts: true, charts: ids ? [...ids] : null });
  }

  /** Lets the second chart show the main chart's charts again. */
  sameChartsAsMain() {
    this.update({ ownCharts: false, charts: null });
  }

  /** Called by the second chart when the user pans it while synced. */
  panSynced() {
    this.syncedPans.next();
  }

  /** Called by the second chart for a zoom key while synced. */
  zoomSynced(step: number) {
    this.syncedZooms.next(step);
  }

  /** Set by the second pane while its divider is being dragged. */
  holdDivider(held: boolean) {
    this.dividerHeld = held;
  }

  close() {
    if (this.state().enabled) {
      this.toggle();
    }
  }

  activate(pane: SplitPane) {
    this.active.set(pane);
  }

  setRatio(ratio: number) {
    this.update({ ratio: clampRatio(ratio) });
  }

  /** The size of the panel the two panes share, as laid out. */
  setPanelSize(width: number, height: number) {
    this.panel.set({ width, height });
  }

  setNorthUp(northUp: boolean) {
    this.update({ northUp });
  }

  setFollow(follow: boolean) {
    this.update({ follow });
  }

  /**
   * Called on every settled move of the second pane's map, each fix included
   * while it follows the vessel: the write to storage waits for the moves to
   * settle, or is left to the next save.
   */
  rememberView(zoom: number, center: Position, write = true) {
    this.update({ zoom, center }, false);
    if (!write) {
      return;
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
  }

  setSecondaryMap(map: OlMap | null) {
    this.secondary.set(map);
  }

  setSecondaryExtent(extent: Extent) {
    this.secondaryView.set(extent);
  }

  forwardTap(tap: SecondaryTap) {
    this.taps.next(tap);
  }

  forwardPointer(lonlat: Position, pointerType?: string) {
    this.pointer.next({ lonlat, pointerType });
  }

  zoomBy(step: number) {
    this.commands.next({ kind: 'zoom', step });
  }

  centerOn(position: Position, zoom?: number, exactZoom = false) {
    this.commands.next({ kind: 'center', position, zoom, exactZoom });
  }

  private update(patch: Partial<SplitViewState>, save = true) {
    this.state.update((s) => ({ ...s, ...patch }));
    if (save) {
      this.save();
    }
  }

  /** Writes a view still waiting for the pane's moves to settle. */
  flush() {
    if (this.saveTimer !== undefined) {
      this.save();
    }
  }

  /** Writes the current state to storage. */
  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    try {
      localStorage.setItem(
        SPLIT_VIEW_STORAGE_KEY,
        JSON.stringify(this.state())
      );
    } catch {
      // Storage full or unavailable: the layout just won't be remembered.
    }
  }

  private read(): SplitViewState {
    try {
      return parseSplitViewState(localStorage.getItem(SPLIT_VIEW_STORAGE_KEY));
    } catch {
      return parseSplitViewState(null);
    }
  }
}
