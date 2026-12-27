// Types for the plotter extension host (plotterExtensions resource type).
// Mirrors the plotter extension provider specification. Declared locally so
// the branch does not depend on a server-api release.

export const PLOTTER_EXTENSIONS_RESOURCE = 'plotterExtensions';

/** Host API major version implemented by this Freeboard build. */
export const HOST_API_VERSION = '1';

/** Capabilities advertised by this host build. */
export const HOST_CAPABILITIES = [
  'widgets',
  'panels.iframe',
  'panels.state',
  'buttons',
  'buttons.visibility',
  'buttons.decorations',
  'events.publish',
  'state.storage',
  'signalk.stream',
  'signalk.put',
  'units',
  'map',
  'resources',
  'resources.filter',
  'resources.display',
  'resources.displayMatch',
  'routes',
  'charts',
  'charts.time',
  'nightMode',
  'display',
  'resourceGroups',
  'background.iframe',
  'ui',
  'ui.reload',
  'windows',
  'panes',
  'overlays.image',
  'overlays.animated',
  'overlays.data',
  'actions',
  'actions.overlay',
  'actions.handlers',
  'map.pick'
];

export type WidgetSize = '1x1' | '2x1' | '1x2' | '2x2';

/** A widget's size in grid cells. */
export interface CellSize {
  cols: number;
  rows: number;
}

/**
 * A grid of cells widgets are placed on. Each map anchor is one; a host can
 * offer others. Placement rules for an area live in widget-placement.ts.
 */
export interface WidgetArea {
  label: string;
  cols: number;
  rows: number;
  /**
   * The edge widgets pack from: a widget not against that edge needs the
   * cells next to it on that side occupied. `none` lets a widget go on any
   * free cells.
   */
  gravity: 'top' | 'bottom' | 'none';
  /** The side columns fill from first. */
  colFill: 'left' | 'right';
}

/** A page of the widget panel (`plotterExtensions.panel.pages`). */
export interface WidgetPanelPage {
  id: string;
  title?: string;
  cols: number;
}

/** Column counts a widget panel page offers, and the one a new page has. */
export const PANEL_COLUMN_CHOICES = [2, 3, 4];
export const PANEL_DEFAULT_COLUMNS = 3;

/**
 * Widget anchor areas. The upper-left corner is deliberately not offered —
 * Freeboard's own controls live there.
 */
export type AnchorId = 'tr' | 'ct' | 'cb' | 'bl' | 'br';

export const ANCHORS: AnchorId[] = ['tr', 'ct', 'cb', 'bl', 'br'];

/**
 * The map's widget areas. Widgets build from the screen edge of their anchor
 * inward ("bottom up" for bottom anchors, top down for top anchors) and
 * toward the screen corner first. Corners are 4 wide so up to eight 1x1 (or
 * four 2x1) widgets can stack there; the center anchors stay 2 wide. Rows are
 * 2 everywhere — widgets are never taller than the gravity stack.
 */
export const MAP_AREAS: Record<AnchorId, WidgetArea> = {
  tr: {
    label: 'Top right',
    cols: 4,
    rows: 2,
    gravity: 'top',
    colFill: 'right'
  },
  ct: {
    label: 'Top center',
    cols: 2,
    rows: 2,
    gravity: 'top',
    colFill: 'left'
  },
  cb: {
    label: 'Bottom center',
    cols: 2,
    rows: 2,
    gravity: 'bottom',
    colFill: 'left'
  },
  bl: {
    label: 'Bottom left',
    cols: 4,
    rows: 2,
    gravity: 'bottom',
    colFill: 'left'
  },
  br: {
    label: 'Bottom right',
    cols: 4,
    rows: 2,
    gravity: 'bottom',
    colFill: 'right'
  }
};

export interface WidgetContribution {
  id: string;
  title: string;
  type: 'iframe';
  url: string;
  size: WidgetSize;
  configPanel?: string;
  lifecycle?: string;
  apiVersion?: string;
}

export interface ButtonContribution {
  id: string;
  title: string;
  slot?: string;
  /** Material icon name, drawn when `symbol` is absent or unknown. */
  icon?: string;
  /** Symbols API reference (`namespace:id`) to the button's own art. */
  symbol?: string;
  /**
   * Button action. `openPanel`/`togglePanel` target a `panel` from the same
   * manifest; `openWindow`/`toggleWindow` show that panel in a window (capability
   * `windows`). `publish` (deprecated alias `sendMessage`) publishes `topic`
   * (with optional `params`) onto the host message bus, exactly as
   * `events.publish` would for this extension: `scope` `'all'` (default)
   * reaches every subscribed context in any extension, `'extension'` only this
   * extension's own (typically its background runtime).
   */
  action?: {
    type: string;
    panel?: string;
    topic?: string;
    params?: unknown;
    /** `publish` / `sendMessage`: who may receive it. Default `'all'`. */
    scope?: 'all' | 'extension';
    /** `openWindow` / `toggleWindow`: any `ui.openWindow` option. */
    [option: string]: unknown;
  };
  /** Shown before the extension says otherwise (`buttons.visibility`). Default `true`. */
  visible?: boolean;
  /**
   * How the button starts out drawn (`buttons.decorations`): `normal`,
   * `active`, `warning` or `alarm`. Default `normal`.
   */
  style?: string;
  /** Custom `#rrggbb` colours over the style's (`buttons.decorations`). */
  colors?: { fg?: string; bg?: string };
  /** A starting count shown on the button (`buttons.decorations`). Default `0`, none. */
  badge?: number;
  apiVersion?: string;
}

/**
 * An action (capability `actions`): something the user can do to a target on
 * the chart. Its `action` takes the button action vocabulary; see
 * `actions.ts` for how targets are matched and a choice is delivered.
 */
export interface ActionContribution {
  id: string;
  title: string;
  icon?: string;
  /** Symbols API reference (`namespace:id`), drawn in place of `icon`. */
  symbol?: string;
  /** Target kinds, or kinds narrowed with `match` / `self` (raw manifest JSON). */
  targets: unknown[];
  action: ButtonContribution['action'];
  /** Overlay features only (capability `actions.overlay`). */
  default?: boolean;
  /** Offered before the extension says otherwise. Default `true`. */
  visible?: boolean;
  /**
   * The host control the action takes over instead of being offered
   * (capability `actions.handlers`): Edit or Delete on the stored resources it
   * matches. Raw manifest JSON: `handlesOf` reads it.
   */
  handles?: unknown;
  apiVersion?: string;
}

export interface ResourceFilterCondition {
  path: string;
  op:
    | 'eq'
    | 'ne'
    | 'lt'
    | 'lte'
    | 'gt'
    | 'gte'
    | 'in'
    | 'contains'
    | 'regex'
    | 'exists';
  value?: unknown;
  /**
   * For eq/ne/in: when true, compare strictly and skip the namespace-tolerant
   * symbol-reference matching (so `anchorage` will NOT match `default:anchorage`).
   * Absent/false keeps the tolerant default. Ignored by other ops.
   */
  exact?: boolean;
}

export interface ResourceFilterSpec {
  mode: 'include' | 'exclude';
  ids?: string[];
  match?: ResourceFilterCondition[];
  label?: string;
}

/**
 * A display filter Freeboard itself sets, such as the Waypoints list's
 * filter. It applies its own test, which may read signals (the vessel's
 * position, the templates), so the map follows them.
 */
export interface HostResourceFilter {
  label: () => string;
  test: (id: string, resource: unknown) => boolean;
  /** Clear the filter at its source: the chip's ✕. */
  onClear: () => void;
}

/** An entry in the display-filter table. */
export type ResourceFilterEntry = ResourceFilterSpec | HostResourceFilter;

/**
 * A headless background runtime: a hidden iframe loaded while the extension is
 * present, with no UI. It runs the same bus client as widgets/panels and may
 * call the host API (state, signalk, resources, filters, map), letting a panel
 * close itself while a client-side service keeps state and work alive.
 */
export interface BackgroundContribution {
  id: string;
  title?: string;
  type: 'iframe';
  url: string;
  lifecycle?: string;
  apiVersion?: string;
}

/** Where a map overlay sits relative to Freeboard's own map content. */
export type OverlayBand = 'aboveCharts' | 'aboveResources';

/**
 * A map overlay. `image` (capability `overlays.image`): a layer whose pixels
 * the named background runtime draws on request. `data` (capability
 * `overlays.data`): a layer Freeboard draws from a MapLibre style.
 */
export interface OverlayContribution {
  id: string;
  title: string;
  type: 'image' | 'data';
  /** Image overlays: id of the background runtime (same manifest) that draws it. */
  runtime?: string;
  /** Data overlays: the MapLibre style, as a URL or the style object itself. */
  style?: string | Record<string, unknown>;
  band?: OverlayBand;
  /** Initial visibility, before the user chooses. */
  visible?: boolean;
  /** Initial opacity, 0..1. */
  opacity?: number;
  minZoom?: number;
  maxZoom?: number;
  /** Id of an iframe panel (same manifest) holding the overlay's settings. */
  configPanel?: string;
  /** Image overlays: pixel density it looks right at, used instead of the screen's. */
  preferredPixelRatio?: number;
  /** Image overlays: least ms between live frames it wants; marks it animated. */
  preferredLiveInterval?: number;
  /** Data overlays: its features are selectable (capability `actions.overlay`). */
  interactive?: boolean;
  /** Data overlays: the style layers whose features are selectable; all when unset. */
  interactiveLayers?: string[];
  /** Data overlays: the feature property that names a feature. Default `name`. */
  titleProperty?: string;
  apiVersion?: string;
}

export interface PanelContribution {
  id: string;
  title: string;
  type: 'iframe' | 'customElement';
  url?: string;
  moduleUrl?: string;
  tagName?: string;
  lifecycle?: string;
  apiVersion?: string;
  /** Offered for the split view's second pane (capability `panes`). */
  pane?: boolean;
}

/** A panel the user may show in the split view's second pane. */
export interface PaneChoice {
  extension: string;
  extensionName: string;
  panel: PanelContribution;
}

export interface PlotterExtensionManifest {
  name: string;
  description?: string;
  version?: string;
  apiVersion: string;
  requires?: string[];
  optional?: string[];
  widgets?: WidgetContribution[];
  panels?: PanelContribution[];
  buttons?: ButtonContribution[];
  background?: BackgroundContribution[];
  overlays?: OverlayContribution[];
  actions?: ActionContribution[];
  // Future contribution sections (buttons, background, resourceFilters) are
  // tolerated but not consumed by this build.
  [key: string]: unknown;
}

/** A widget placement persisted in app config (see IAppConfig). */
export interface PlacedWidget {
  instanceId: string;
  extension: string;
  widget: string;
  /** Its widget area: a map anchor (AnchorId), or a widget panel page id. */
  anchor: string;
  col: number;
  row: number;
  /** Hidden on screens smaller than this class; absent shows it everywhere. */
  minScreen?: string;
}

export type ScreenClass = 'phone' | 'tablet' | 'monitor';

export const SCREEN_CLASSES: ScreenClass[] = ['phone', 'tablet', 'monitor'];

export const SCREEN_CLASS_LABELS: Record<ScreenClass, string> = {
  phone: 'All screens',
  tablet: 'Tablet and up',
  monitor: 'Monitor only'
};

/** Viewport widths (CSS px) where the tablet and monitor classes start. */
export const TABLET_MIN_WIDTH = 760;
export const MONITOR_MIN_WIDTH = 1400;
/**
 * A phone turned on its side is as wide as a tablet but leaves no height for
 * a row of widgets under the map, so a viewport this low stays a phone.
 */
export const TABLET_MIN_HEIGHT = 500;

export function screenClassOf(width: number, height: number): ScreenClass {
  if (height < TABLET_MIN_HEIGHT || width < TABLET_MIN_WIDTH) return 'phone';
  return width >= MONITOR_MIN_WIDTH ? 'monitor' : 'tablet';
}

/**
 * The smallest screen class a placement shows on. A class this build doesn't
 * know (stored by a later release) counts as every screen.
 */
export function minScreenOf(placed: PlacedWidget): ScreenClass {
  return SCREEN_CLASSES.find((c) => c === placed.minScreen) ?? 'phone';
}

export function shownOn(placed: PlacedWidget, screen: ScreenClass): boolean {
  return (
    SCREEN_CLASSES.indexOf(screen) >=
    SCREEN_CLASSES.indexOf(minScreenOf(placed))
  );
}

/** A widget that could be added at a pressed anchor cell. */
export interface WidgetCandidate {
  extension: string;
  extensionName: string;
  widget: WidgetContribution;
  origin: { col: number; row: number };
}

/** Grid gap in px. Keep in sync with --pe-gap in the overlay component. */
export const WIDGET_CELL_GAP = 6;

/**
 * Widget cell width in px for the current viewport. Keep in sync with
 * --pe-cell-w (clamp(96px, 11vw, 150px)) in the overlay component.
 */
export function cellWidthPx(): number {
  return Math.min(150, Math.max(96, 0.11 * window.innerWidth));
}

/**
 * Widget cell height in px for the current viewport. Keep in sync with
 * --pe-cell-h (clamp(84px, 9.5vw, 124px)) in the overlay component.
 */
export function cellHeightPx(): number {
  return Math.min(124, Math.max(84, 0.095 * window.innerWidth));
}

export function parseSize(size: WidgetSize | string): CellSize {
  const m = /^([12])x([12])$/.exec(size ?? '');
  if (!m) return { cols: 1, rows: 1 };
  return { cols: Number(m[1]), rows: Number(m[2]) };
}
