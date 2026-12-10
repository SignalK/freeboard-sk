import { Coordinate } from 'ol/coordinate';
import { Position } from 'src/app/types';
import type { PaneChoice } from 'src/app/modules/plotterext/types';

/**
 * The split view's state. Kept per device, not in the synced config: a layout
 * that suits a laptop rarely suits a phone.
 */
export interface SplitViewState {
  enabled: boolean;
  /** Share of the map area the main chart keeps; the second pane gets the rest. */
  ratio: number;
  northUp: boolean;
  follow: boolean;
  /** Where the second pane was last left; null until it has been moved. */
  zoom: number | null;
  center: Position | null;
  /** The extension panel the second pane shows; null for a second chart. */
  pane: PaneRef | null;
  /** The second pane goes left of the main chart (above it when stacked). */
  swapped: boolean;
  /**
   * The second chart shows the main chart's view: panning, zooming or turning
   * either one moves both. Its own view is kept for when this is turned off.
   */
  synced: boolean;
  /**
   * The second chart shows charts of its own choosing, `charts`, instead of
   * the main chart's.
   */
  ownCharts: boolean;
  /** The ids of the charts it shows; null for every chart, as in the config. */
  charts: string[] | null;
}

/** An extension's panel, by the extension's id and the panel's. */
export interface PaneRef {
  extension: string;
  panel: string;
}

export function samePane(a: PaneRef | null, b: PaneRef | null): boolean {
  return a?.extension === b?.extension && a?.panel === b?.panel;
}

/** Whether two chart choices of the second chart are the same. */
export function sameCharts(
  a: string[] | null | undefined,
  b: string[] | null | undefined
): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) {
    return a === b;
  }
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export function paneRef(choice: PaneChoice): PaneRef {
  return { extension: choice.extension, panel: choice.panel.id };
}

/**
 * What the pane's page is loaded for: a change of panel, or of the page its
 * manifest names, loads it again.
 */
export function paneFrameKey(choice: PaneChoice): string {
  return `${choice.extension}\n${choice.panel.id}\n${choice.panel.url ?? ''}`;
}

/**
 * The offered panel `chosen` names: while its extension offers it, that
 * panel; else null, and the pane shows a second chart.
 */
export function resolvePane(
  chosen: PaneRef | null,
  offered: PaneChoice[]
): PaneChoice | null {
  return (chosen && offered.find((c) => samePane(paneRef(c), chosen))) ?? null;
}

export const SPLIT_VIEW_STORAGE_KEY = 'fb-split-view';
/**
 * CSS variable on the map panel: the main chart's share while the divider is
 * dragged, so the panes resize live without a change detection run a frame.
 */
export const SPLIT_SHARE_VAR = '--split-main-share';
export const SPLIT_RATIO_MIN = 0.3;
export const SPLIT_RATIO_MAX = 0.7;
/**
 * The least a pane keeps along the split, so neither collapses to a strip.
 * Small enough that a phone (about 650 px along the split) still has nearly
 * the whole ratio range to drag the divider through.
 */
export const MIN_PANE_PX = 200;

/**
 * CSS variables on the document: where the main chart starts in the map panel,
 * for the chart controls Freeboard pins to the screen (zoom buttons, north
 * arrow), which go with the chart when the second pane is on its left or above
 * it.
 */
export const CHART_LEFT_VAR = '--fb-chart-left';
export const CHART_TOP_VAR = '--fb-chart-top';

/** How far the main chart is from the map panel's top left corner, in px. */
export function chartOffset(
  panel: { left: number; top: number },
  chart: { left: number; top: number }
): { left: number; top: number } {
  return {
    left: Math.max(0, Math.round(chart.left - panel.left)),
    top: Math.max(0, Math.round(chart.top - panel.top))
  };
}

/** The width of the map toolbars along the left and right edges of the panel. */
export const TOOLBAR_INSET_PX = 54;

/** Room an extension's page keeps clear on each side, in px. */
export interface PaneInset {
  left: number;
  right: number;
}

/**
 * The room a page in the second pane leaves for the map toolbars, which run
 * down the panel's outer edges over both panes: the one on the pane's outer
 * side beside the chart (the left one with the sides swapped), both when the
 * panes are stacked. A chart is drawn under the toolbars; a page would have
 * its own buttons covered.
 */
export function paneInset(
  toolbars: number,
  stacked: boolean,
  swapped = false
): PaneInset {
  return {
    left: stacked || swapped ? toolbars : 0,
    right: stacked || !swapped ? toolbars : 0
  };
}

export const DEFAULT_SPLIT_VIEW: SplitViewState = {
  enabled: false,
  ratio: 0.6,
  northUp: true,
  follow: false,
  zoom: null,
  center: null,
  pane: null,
  swapped: false,
  synced: false,
  ownCharts: false,
  charts: null
};

/** Where a pane of the split view sits on screen, as the user sees it. */
export type PanePlace = 'left side' | 'right side' | 'top' | 'bottom';

/**
 * Where the main chart (`second` false) or the second pane sits: the main
 * chart is the left (top) one unless the sides are swapped.
 */
export function panePlace(
  second: boolean,
  stacked: boolean,
  swapped: boolean
): PanePlace {
  const first = second === swapped;
  if (stacked) {
    return first ? 'top' : 'bottom';
  }
  return first ? 'left side' : 'right side';
}

export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_VIEW.ratio;
  }
  return Math.min(SPLIT_RATIO_MAX, Math.max(SPLIT_RATIO_MIN, ratio));
}

/**
 * The ratio for a divider dragged to client point (x, y). `stacked` is true
 * when the panes are above each other (the panel is taller than wide), and
 * `swapped` when the main chart is the right (lower) one. Null when the panel
 * has no size along the divider's axis, so the divider stays put.
 */
export function ratioFromPointer(
  rect: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
  stacked: boolean,
  swapped = false
): number | null {
  const size = stacked ? rect.height : rect.width;
  if (!(size > 0)) {
    return null;
  }
  const along = stacked ? (y - rect.top) / size : (x - rect.left) / size;
  return clampRatio(swapped ? 1 - along : along);
}

/**
 * Where the divider sits along the panel, from its left (top) edge, for the
 * main chart's `share`.
 */
export function dividerAt(share: number, swapped: boolean): number {
  return swapped ? 1 - share : share;
}

/**
 * The share the main chart actually gets of a panel `size` pixels long along
 * the split: `ratio`, moved in so neither pane is under `minPane` pixels.
 * When the panel cannot give both panes that much, they share it equally.
 */
export function fitRatio(
  ratio: number,
  size: number,
  minPane = MIN_PANE_PX
): number {
  if (!(size > 0)) {
    return ratio;
  }
  const floor = minPane / size;
  if (floor >= 0.5) {
    return 0.5;
  }
  return Math.min(1 - floor, Math.max(floor, ratio));
}

const isPaneRef = (p: unknown): p is PaneRef =>
  typeof p === 'object' &&
  p !== null &&
  typeof (p as PaneRef).extension === 'string' &&
  typeof (p as PaneRef).panel === 'string';

const isPosition = (p: unknown): p is Position =>
  Array.isArray(p) &&
  p.length >= 2 &&
  p.slice(0, 2).every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;

/** Reads stored state, falling back field by field on anything malformed. */
export function parseSplitViewState(raw: string | null): SplitViewState {
  let v: Partial<Record<keyof SplitViewState, unknown>> = {};
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      v = parsed;
    }
  } catch {
    // Corrupt entry: start from the defaults.
  }
  const flag = (value: unknown, fallback: boolean) =>
    typeof value === 'boolean' ? value : fallback;
  return {
    enabled: flag(v.enabled, DEFAULT_SPLIT_VIEW.enabled),
    ratio:
      typeof v.ratio === 'number'
        ? clampRatio(v.ratio)
        : DEFAULT_SPLIT_VIEW.ratio,
    northUp: flag(v.northUp, DEFAULT_SPLIT_VIEW.northUp),
    follow: flag(v.follow, DEFAULT_SPLIT_VIEW.follow),
    zoom: typeof v.zoom === 'number' && Number.isFinite(v.zoom) ? v.zoom : null,
    center: isPosition(v.center) ? [v.center[0], v.center[1]] : null,
    pane: isPaneRef(v.pane)
      ? { extension: v.pane.extension, panel: v.pane.panel }
      : null,
    swapped: flag(v.swapped, DEFAULT_SPLIT_VIEW.swapped),
    synced: flag(v.synced, DEFAULT_SPLIT_VIEW.synced),
    ownCharts: flag(v.ownCharts, DEFAULT_SPLIT_VIEW.ownCharts),
    charts: Array.isArray(v.charts)
      ? v.charts.filter((id): id is string => typeof id === 'string')
      : null
  };
}

/**
 * The zoom a layer shown from some zoom on is gated by: the closer in of the
 * two charts, as it shows on whichever is zoomed in far enough (each chart
 * applies the layer's minZoom itself). `paneZoom` is null with the second
 * pane closed.
 */
export function gateZoom(mainZoom: number, paneZoom: number | null): number {
  return Math.max(mainZoom, paneZoom ?? 0);
}

/**
 * The zoom of the chart the zoom buttons act on: the second pane's while it
 * is the active one and has reported its zoom, else the main chart's.
 */
export function activeZoom(
  mainZoom: number,
  paneZoom: number | null,
  paneActive: boolean
): number {
  return paneActive ? (paneZoom ?? mainZoom) : mainZoom;
}

/**
 * The room to leave under the status bar for widgets along the bottom of the
 * screen. The bar is in the active pane, and needs it wherever that pane
 * reaches the bottom of the screen: everywhere but in the main chart while it
 * is the top one of two stacked panes.
 */
export function paneStatusBarLift(
  widgetLift: number,
  paneOpen: boolean,
  stacked: boolean,
  paneActive: boolean
): number {
  return paneOpen && stacked && !paneActive ? 0 : widgetLift;
}

/** The part of an OpenLayers map the footprint reads. */
export interface FootprintSource {
  getSize(): number[] | undefined;
  getCoordinateFromPixel(pixel: number[]): Coordinate | null;
}

/**
 * The viewport of `map` as a closed ring of render-space coordinates, rotation
 * included. Null until the map has a size and has rendered.
 */
export function viewFootprint(map: FootprintSource): Coordinate[] | null {
  const size = map.getSize();
  if (!size || !size[0] || !size[1]) {
    return null;
  }
  const [w, h] = size;
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h]
  ].map((pixel) => map.getCoordinateFromPixel(pixel));
  if (!corners.every((c): c is Coordinate => !!c)) {
    return null;
  }
  return [...corners, corners[0]];
}
