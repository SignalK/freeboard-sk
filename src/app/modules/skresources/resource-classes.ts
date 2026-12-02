// **** RESOURCE CLASSES **********

import type { Value } from '@signalk/server-api';
import {
  LineStringFeature,
  PointFeature,
  PolygonalFeature,
  MultiLineStringFeature,
  Position,
  TrackResource,
  SKPosition,
  RouteResource,
  WaypointResource,
  RegionResource,
  NoteResource,
  PathValue,
  ChartResource,
  ChartCoverage,
  ChartImageAdjustment,
  ChartTimeDimension,
  SKCourseApi,
  SKCourseCalcs,
  SKRegistrations,
  SKVesselDesign
} from 'src/app/types';

// ** Signal K route class
export class SKRoute {
  name: string;
  description: string;
  distance = 0;
  feature: LineStringFeature;

  constructor(route?: RouteResource) {
    this.name = route?.name ? route.name : '';
    this.description = route?.description ? route.description : '';
    this.distance = route?.distance ? route.distance : 0;
    this.feature = route?.feature ?? {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: []
      },
      properties: {},
      id: ''
    };
  }
}

// ** Signal K waypoint
export class SKWaypoint {
  name: string;
  description: string;
  feature: PointFeature;
  type: string;
  /**
   * The provider that published the waypoint, as the server lists it. Kept
   * non-enumerable: it is provenance, so a save must not send it back, and
   * the waypoint is serialised whole on save.
   */
  declare readonly $source?: string;

  constructor(wpt?: WaypointResource) {
    this.name = wpt?.name ? wpt.name : '';
    this.description = wpt?.description ? wpt.description : '';
    this.type = wpt?.type ? wpt.type : '';
    const source = (wpt as { $source?: unknown } | undefined)?.$source;
    if (typeof source === 'string' && source) {
      Object.defineProperty(this, '$source', {
        value: source,
        enumerable: false
      });
    }
    this.feature = wpt?.feature ?? {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [0, 0]
      },
      properties: {},
      id: ''
    };
  }
}

// ** Signal K Note
export class SKNote {
  name: string;
  description: string;
  position?: SKPosition;
  href?: string;
  mimeType: string;
  url: string;
  group?: string;
  timestamp?: string;
  authors: NoteResource['authors'];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  properties: Record<string, any>;

  constructor(note?: NoteResource) {
    this.name = note?.name ?? '';
    this.description = note?.description ?? '';
    this.position = note?.position;
    this.href = note?.href;
    this.mimeType = note?.mimeType ?? '';
    this.url = note?.url ?? '';
    // ca reports
    this.group = note?.group;
    this.timestamp = note?.timestamp;
    this.authors =
      note?.authors && Array.isArray(note?.authors) ? note.authors : [];
    this.properties =
      note?.properties && typeof note?.properties === 'object'
        ? note.properties
        : {};
  }
}

// ** Signal K Region **
export class SKRegion {
  name: string;
  description: string;
  feature: PolygonalFeature;

  constructor(region?: RegionResource) {
    this.name = region?.name ? region.name : '';
    this.description = region?.description ? region.description : '';
    this.feature = region?.feature ?? {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: []
      },
      properties: {},
      id: ''
    };
  }
}

// ** Signal K chart
export class SKChart {
  identifier?: string;
  name?: string;
  description?: string;
  region?: string;
  scale = 250000;
  layers: Array<string>;
  bounds?: Array<number>;
  format?: string;
  minZoom = 0;
  maxZoom = 24;
  tileSize = 256;
  type?: string;
  url?: string;
  source?: string;
  style?: string;
  // The opacity drawn at: the user's own setting where there is one, else the
  // resource's.
  defaultOpacity: number;
  // The resource's own `defaultOpacity`, kept so the user's setting never
  // reaches the server in its place. Set only on a chart read from the server
  // (null: the resource declares none); undefined on a chart built locally,
  // whose `defaultOpacity` is the resource's.
  resourceOpacity?: number | null;
  imageAdjustment?: ChartImageAdjustment;
  displayMinZoom?: number;
  proxy: boolean;
  refreshInterval?: number;
  time?: ChartTimeDimension;
  coverage?: ChartCoverage;
  // Instant the chart is currently showing, or null for its newest frame (the
  // live frame where the source serves one). Session state (never persisted)
  // — every chart starts on its newest frame on load. Optional only so it can
  // be stripped before a chart is sent to the server.
  timeValue?: string | null;

  // Accepts a server chart resource or an existing SKChart: the chart cache
  // re-constructs an entry from an instance to trigger a re-render, and the
  // instance spells these three fields differently to the resource.
  constructor(chart?: ChartResource | SKChart) {
    const src = chart as (ChartResource & SKChart) | undefined;
    this.identifier = chart?.identifier ? chart.identifier : undefined;
    this.name = chart?.name ? chart.name : undefined;
    this.description = chart?.description ? chart.description : undefined;
    this.layers = chart?.layers ? chart.layers : [];
    this.bounds = chart?.bounds ? chart.bounds : undefined;
    this.format = chart?.format ? chart.format : undefined;
    this.minZoom = src?.minzoom ?? src?.minZoom ?? this.minZoom;
    this.maxZoom = src?.maxzoom ?? src?.maxZoom ?? this.maxZoom;
    this.tileSize =
      typeof chart?.tileSize !== 'undefined' ? chart.tileSize : this.tileSize;
    this.type = chart?.type ? chart.type : undefined;
    this.url = chart?.url ? chart.url : undefined;
    this.scale =
      typeof chart?.scale !== 'undefined' && !isNaN(chart?.scale)
        ? chart.scale
        : this.scale;
    this.style = chart?.style ?? undefined;
    this.source = src?.$source ?? src?.source ?? undefined;
    this.defaultOpacity = chart?.defaultOpacity ?? 1;
    this.resourceOpacity = src?.resourceOpacity;
    this.imageAdjustment = chart?.imageAdjustment;
    this.displayMinZoom = chart?.displayMinZoom;
    this.proxy = chart?.proxy ?? false;
    this.refreshInterval = chart?.refreshInterval;
    this.time = chart?.time;
    this.coverage = chart?.coverage;
    // A resource carries no selection; an instance carries the session's.
    this.timeValue = src?.timeValue !== undefined ? src.timeValue : null;
  }
}

// ** Signal K Track
export class SKTrack {
  name: string;
  description: string;
  feature: MultiLineStringFeature;

  constructor(trk?: TrackResource) {
    this.feature = trk?.feature ?? {
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: []
      },
      properties: {},
      id: ''
    };
    this.name = this.feature.properties?.name ?? '';
    this.description = this.feature.properties?.description ?? '';
  }
}

// ** SK Target Base class **
class SKTargetBase {
  id?: string;
  name?: string;
  mmsi?: string;
  // null for a target whose position is not known yet
  position: Position | null = [0, 0];
  positionReceived = false;
  positionTimestamp: string = '';
  /** Client-clock epoch ms at which the last position delta was received
   * (0 = none yet). Stamped locally rather than derived from
   * `positionTimestamp` so position age is immune to server clock skew. */
  positionUpdatedAt = 0;
  state?: string;
  type: { id: number | null; name: string } | null = { id: -1, name: '' };
  // delta values not mapped to a field above, keyed by path
  properties: Record<string, Value> = {};
  lastUpdated = new Date();
  callsignVhf?: string | null;
  callsignHf?: string | null;
  orientation = 0;
  virtual?: boolean;
}

// ** Vessel Data **
export class SKVessel extends SKTargetBase {
  // stream sourced attributes
  anchor: {
    maxRadius: number | null;
    radius: number | null;
    position: SKPosition | null;
  } = {
    maxRadius: null,
    radius: null,
    position: null
  };
  autopilot: {
    state: string | null;
    mode: string | null;
    target: number | null;
    enabled: boolean;
    default: string | null;
    availableActions: string[];
  } = {
    state: null,
    mode: null,
    target: null,
    enabled: false,
    default: null,
    availableActions: []
  };
  /** AIS transponder class from `sensors.ais.class`, which sets how often
   * the vessel reports its position. */
  aisClass?: 'A' | 'B';
  buddy = false;
  closestApproach: { distance: number | null; timeTo: number | null } = {
    distance: null,
    timeTo: null
  };
  /** Client-clock epoch ms at which `closestApproach` was received, so its
   * `timeTo` can count down between updates (0 = none yet). */
  closestApproachUpdatedAt = 0;
  cog?: number | null;
  cogTrue: number | null = null;
  cogMagnetic: number | null = null;
  courseApi: SKCourseApi = {
    arrivalCircle: 0,
    activeRoute: {},
    nextPoint: {},
    previousPoint: {}
  };
  courseCalcs: SKCourseCalcs = {};
  distanceToSelf?: number;
  environment: { mode: string | null; sun: string | null } = {
    mode: null, // day | night
    sun: null // dawn| sunrise | day | sunset | dusk | night
  };
  heading?: number | null;
  headingTrue: number | null = null;
  headingMagnetic: number | null = null;
  // Local receipt times for the heading sources, stamped in the stream worker
  // (only it sees per-path deltas). Automatic orientation needs to know a
  // heading is still arriving, not merely that a value was received once —
  // headingTrue can stop while headingMagnetic continues (e.g. variation goes
  // away), so the two are stamped separately.
  headingTrueUpdatedAt = 0;
  headingMagneticUpdatedAt = 0;
  // navigation.magneticVariation (radians, easterly positive): derives true
  // angles for drawing when only magnetic ones are reported (#858)
  magneticVariation: number | null = null;
  performance: { beatAngle: number | null; gybeAngle: number | null } = {
    beatAngle: null,
    gybeAngle: null
  };
  // radars.<id>.* delta values, keyed by radar id then path remainder
  radars: Record<string, Record<string, Value>> = {};
  registrations: SKRegistrations = {};
  resourceUpdates: PathValue[] = []; // resource deltas
  sog?: number;
  // local receipt times of SOG and COG: the current worked out from them must
  // not outlive the GPS that reports them
  sogUpdatedAt = 0;
  cogTrueUpdatedAt = 0;
  cogMagneticUpdatedAt = 0;
  // navigation.speedThroughWater and when it last arrived: a log that stops
  // reporting must not keep feeding the current worked out from it
  stw: number | null = null;
  stwUpdatedAt = 0;
  // environment.current, when a source on board publishes it
  current: {
    setTrue: number | null;
    setMagnetic: number | null;
    drift: number | null;
  } = { setTrue: null, setMagnetic: null, drift: null };
  // per value, as the three can arrive in separate deltas
  currentUpdatedAt = { setTrue: 0, setMagnetic: 0, drift: 0 };
  track: Array<Position[]> = [];
  vectors: { cog: Position[] } = {
    cog: [] // cog vector
  };
  wind: {
    direction: number | null;
    mwd: number | null;
    twd: number | null;
    tws: number | null;
    speedTrue: number | null;
    sog: number | null;
    awa: number | null;
    aws: number | null;
  } = {
    direction: null,
    mwd: null,
    twd: null,
    tws: null,
    speedTrue: null,
    sog: null,
    awa: null,
    aws: null
  };

  // http api sourced attributes
  design: SKVesselDesign = {
    airHeight: null,
    beam: null,
    hullType: null,
    draft: {
      current: null,
      maximum: null
    },
    length: null
  };
  destination: { name: string | null; eta: string | null } = {
    name: null,
    eta: null
  };
  flag?: string;
  port?: string;
}

// ** SaR class **
export class SKSaR extends SKTargetBase {
  constructor() {
    super();
  }
}

// ** Aircraft Data **
export class SKAircraft extends SKTargetBase {
  sog = 0;
  track: Array<Position[]> = [];
  constructor() {
    super();
  }
}

// ** Sensor target class: a `targets.<type>:<id>` context (radar, camera) **
export class SKSensorTarget extends SKTargetBase {
  sog?: number;
  /** Course over ground; undefined until the sensor reports one. */
  cog?: number;
  /** Course line from the target's position; null until it reports a course. */
  vectors: { cog: Position[] | null } = { cog: null };
  /** Context this target is the same object as (an AIS vessel or another
   * target), set by a fusion plugin; `null` when it stands on its own. */
  sameAs: string | null = null;
  constructor() {
    super();
  }
}

// ** AtoN class **
export class SKAtoN extends SKTargetBase {
  constructor() {
    super();
  }
}

// ** Meteo / weather class **
export class SKMeteo extends SKAtoN {
  twd?: number;
  tws?: number;
  temperature?: number;
  constructor() {
    super();
  }
}
