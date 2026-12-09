// ** Resource Types **

import type { Static } from 'typebox';
import type { AppConfigSchema } from '../app.config.schema';
import type {
  Position,
  LineString,
  MultiLineString
} from './resources/geojson';
import type { FBCharts } from './resources/freeboard';
import type {
  SKMeteo,
  SKSaR,
  SKAtoN,
  SKAircraft,
  SKSensorTarget,
  SKVessel
} from '../modules/skresources/resource-classes';
import type { OverlayHit } from '../modules/map/ol/lib/data-overlay/overlay-hits';
import type {
  DisplaySelection,
  SavedDisplayBaseline
} from '../modules/skresources/waypoint-display';

export * from './resources/signalk';
export * from './resources/custom';
export * from './resources/geojson';
export * from './resources/freeboard';
export * from './stream';
export * from './vessel';

export type ErrorList = Array<{ status?: number; message: string }>;

// `ext:<extension>/<button id>` puts a plotter extension's button there.
export type MFBAction = 'wpt' | 'pob' | 'autopilot' | 'radar' | `ext:${string}`;

// Glyph used to render wind direction/speed on the weather overlays and meteo
// targets. Shared by the display config, the settings option map, and the layer
// component inputs.
export type WindIndicator = 'arrow' | 'barb';

// What panning the chart does while follow-vessel mode is on.
// 'offset' holds the panned-to look-ahead until follow is turned off,
// 'exit' releases follow mode, 'none' keeps the vessel centred (the map
// returns to it on the next position update).
export type MapPanBehavior = 'offset' | 'exit' | 'none';

// How routes are drawn: 'flags' marks the points with a start flag, waypoint
// pins and an end flag; 'classic' with small shapes in the route line's colour.
// 'chevrons' and 'chevrons-static' show the direction of travel with chevrons
// along the line, moving or still, and mark the points with plain shapes.
export type RouteStyle = 'flags' | 'classic' | 'chevrons' | 'chevrons-static';

// Screen-fixed offset of the map centre from the vessel: each axis is a whole
// percentage of the distance from the viewport centre to that edge. `x` is
// across the screen (positive = right), `y` up it (positive = above the vessel,
// i.e. look ahead). Fixed to the screen, so it does not rotate with the course.
export interface MapCenterOffset {
  x: number;
  y: number;
}

export interface SKApiResponse {
  state: 'FAILED' | 'COMPLETED' | 'PENDING';
  statusCode: number;
  message: string;
  requestId?: string;
  href?: string;
  token?: string;
}

/**
 * The course being followed. Distances (`dtg`, `route.dtg`, `xte`) are in
 * metres, bearings in radians and `vmg` in m/s, as the server sends them; `ttg`
 * is in minutes. Display them through formatValueForDisplay().
 */
export interface CourseData {
  dtg: number | null;
  ttg: number | null;
  eta: Date | null;
  route: {
    dtg: number | null;
    ttg: number | null;
    eta: Date | null;
  };
  vmg: number | null;
  bearing: { value: number | null; type: 'T' | 'M' | null };
  bearingTrue: number | null;
  bearingMagnetic: number | null;
  /** Cross-track error; signed, so a value below 0 is not a missing one. */
  xte: number | null;
  position: Position | null;
  pointIndex: number;
  pointTotal: number;
  arrivalCircle: number | null;
  startPosition: Position | null;
  pointNames: string[];
  activeRoutePoints: LineString | null;
  destPointName: string;
}

export type TemperatureUnitDef = 'C' | 'F';
export type DepthUnitDef = 'm' | 'foot' | 'fathom';
export type LengthUnitDef = 'm' | 'foot';
export type SpeedUnitDef = 'kn' | 'm/s' | 'km/h' | 'mph';
export type DistanceUnitDef = 'kilometer' | 'naut-mile';

export type PalettePosition = { x: number; y: number };

/** Positions of own vessel and another at their closest point of approach. */
export interface CpaPositions {
  self: Position;
  target: Position;
}

/** The app settings, as defined with their defaults by `AppConfigSchema`. */
export type IAppConfig = Static<typeof AppConfigSchema>;

/** A plotter extension widget placement (`IAppConfig.plotterExtensions.widgets`). */
export type PlotterExtensionWidget =
  IAppConfig['plotterExtensions']['widgets'][number];

/**
 * `IAppConfig` as it may be found in storage. A config saved by an earlier
 * release can still carry the pre-migration values and fields that
 * `cleanConfig()` upgrades in place. Every member is a superset of its
 * `IAppConfig` counterpart, so a current config is assignable to it.
 */
export type LegacyAppConfig = Omit<
  IAppConfig,
  'units' | 'vessels' | 'plotterExtensions' | 'selections'
> & {
  units: Omit<
    IAppConfig['units'],
    'depth' | 'speed' | 'distance' | 'useServerPrefs'
  > & {
    depth: DepthUnitDef | 'ft'; // 'ft' -> 'foot'
    speed: SpeedUnitDef | 'msec' | 'kmh'; // 'msec' -> 'm/s', 'kmh' -> 'km/h'
    distance: DistanceUnitDef | 'm' | 'ft'; // 'm' -> 'kilometer', 'ft' -> 'naut-mile'
    useServerPrefs?: boolean; // absent before 2.20 -> false
  };
  vessels: Omit<IAppConfig['vessels'], 'selfLines' | 'trailSource'> & {
    selfLines?: IAppConfig['vessels']['selfLines']; // created from cogLine / headingLineSize
    trailSource?: IAppConfig['vessels']['trailSource']; // created from trailFromServer
    trailFromServer?: boolean; // -> trailSource (true -> 'server', false -> 'auto')
    cogLine?: number; // -> selfLines.cog.length
    headingLineSize?: number; // -> selfLines.heading.length
  };
  plotterExtensions: {
    enabled?: unknown; // early builds kept an enabled list; dropped
    widgets?: Array<
      Omit<PlotterExtensionWidget, 'anchor'> & {
        anchor?: PlotterExtensionWidget['anchor'];
        corner?: 'tl' | PlotterExtensionWidget['anchor']; // -> anchor ('tl' -> 'tr')
      }
    >;
  };
  selections: Omit<
    IAppConfig['selections'],
    'chartsInViewOnly' | 'waypointDisplay'
  > & {
    chartsInViewOnly?: IAppConfig['selections']['chartsInViewOnly']; // added later; filled in as false
    notes?: unknown; // legacy notes selections section; dropped
    // before #1459 an `exclusive` show was saved as a selection baseline
    waypointDisplay?: {
      baseline: SavedDisplayBaseline;
      rules: DisplaySelection[];
    };
  };
  anchorRadius?: number; // layout before 2.17 -> anchor.radius
};

export interface FBAppData {
  loginRequired: boolean;
  chartBounds: {
    show: boolean;
    charts: FBCharts;
  };
  selfId: string | null;
  activeRoute: string | null;
  activeRouteReversed: boolean;
  activeRouteCircular: boolean;
  activeRouteIsEditing: boolean;
  editingId: string | null;
  activeWaypoint: string | null;
  serverTrail: boolean; // trail received from server
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  server: { [key: string]: any } | null; // SK server info
  lastGet: Position | null; // map position of last resources GET
  map: {
    atClick: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      features: any[];
      /** Selectable data-overlay features under the click. */
      overlayHits?: OverlayHit[];
      lonlat: Position;
    };
  };
  vessels: {
    // received vessel data
    showSelf: boolean;
    self: SKVessel;
    aisTargets: Map<string, SKVessel>;
    aisTracks: Map<string, MultiLineString>; // AIS targets track (tracks plugin)
    activeId: string | null;
    active: SKVessel;
    closest: string[];
    cpaPositions: Map<string, CpaPositions>; // keyed by the ids in closest
    prefAvailablePaths: { [key: string]: null }; // preference paths available from source
    flagged: string[];
    showTrack: string[]; // ais targets to display track for (session-only, independent of aisShowTrack)
  };
  aircraft: Map<string, SKAircraft>; // received AIS aircraft data
  atons: Map<string, SKAtoN>; // received AIS AtoN data
  sar: Map<string, SKSaR>; // received AIS SaR data
  meteo: Map<string, SKMeteo>; // received AIS Meteo data
  targets: Map<string, SKSensorTarget>; // radar, camera and other sensor targets
  racing: {
    startLine: LineString;
  };
}

export interface SKServerUnitPrefs {
  name: string;
  categories: Record<string, SKUnitCategory | undefined>;
}

export type SKUnitCategory = {
  baseUnit: string;
  targetUnit: string;
  displayFormat: string;
  symbol: string;
};

/**
 * Per-path display-unit override as published by the Signal K server in a path's
 * metadata (`meta.displayUnits`). Carries the user's preferred unit for that
 * specific path, which can differ from the category preset (e.g. wind speed in m/s
 * while boat speed is in knots).
 *
 * `formatValueForDisplay()` currently consumes `targetUnit` and `symbol`. The
 * `formula`/`inverseFormula` (Math.js) and `displayFormat` fields are part of the
 * server contract but not yet consumed — reserved for future use.
 */
export type SKPathDisplayUnits = {
  category: string;
  targetUnit: string;
  formula?: string;
  inverseFormula?: string;
  symbol?: string;
  displayFormat?: string;
};
