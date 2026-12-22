/// <reference lib="webworker" />

import { SKStreamAPI, Alarm, AlarmState } from './stream-api';
import type { Subscription } from 'rxjs';
import type { HullType } from '@signalk/server-api/typebox';
import {
  SKVessel,
  SKAtoN,
  SKAircraft,
  SKSaR,
  SKMeteo
} from 'src/app/modules/skresources/resource-classes';
import { GeoUtils, Extent } from 'src/app/lib/geoutils';
import {
  NotificationMessage,
  UpdateMessage,
  TrailMessage,
  ResultPayload,
  ResourceMessage,
  RadarMessage,
  SKPosition,
  SKStreamMessage,
  MsgFromApp
} from 'src/app/types/stream';
import { SimplifyAP } from 'simplify-ts';
import { Convert } from 'src/app/lib/convert';
import { magneticToTrue } from 'src/app/lib/true-bearing';
import {
  isSilent,
  isStale,
  linkedContexts,
  linkingTargets,
  processSensorTarget
} from './sensor-targets';
import { IAppConfig, PathValue, Position } from 'src/app/types';
import {
  AUTO_ORIENTATION,
  ORIENTATION_SOURCE_PATHS,
  magneticPreferenceOrientation,
  orientationFromPath,
  resolveOrientation
} from './orientation';
import {
  AIS_TRACK_BBOX_PAD,
  aisTracksQuery,
  AIS_PICK_DEFAULT_HOURS,
  createRequestGate,
  detectTrackSource,
  needsAisRefetch,
  padExtent,
  NO_TRACK_SOURCE,
  parseAisTracks,
  parseSelfTrail,
  resolutionToIso,
  TrackSource,
  trackSourceUrls,
  tracksApiUrl,
  TRAIL_BBOX_PAD,
  TRAIL_DURATION_ALL,
  TRAIL_MAX_HOURS,
  TrailBand,
  trailBands,
  trailBandUrl,
  v1TrailResolution,
  viewportBbox
} from './track-source';
import {
  historyEpsilon,
  joinStretches,
  parseHistoryTrack,
  parseTimedTracks
} from './track-history';

interface AisStatus {
  updated: { [key: string]: boolean };
  stale: { [key: string]: boolean };
  expired: { [key: string]: boolean };
}

interface AisFilter {
  signalk: Partial<IAppConfig['signalk']>;
  aisState: string[];
}

/** Payload of the `settings` (and `open`) command from the app */
interface WorkerSettings {
  config?: IAppConfig;
  interval?: number;
  playback?: boolean;
}

interface VesselTrailConfig {
  trailDuration: number; // hours of trail to fetch from server; TRAIL_DURATION_ALL for the whole recorded track
  trailResolution: {
    // resolution at defined time horizons e.g. '5s', '1m', '5m'
    lastHour: string;
    next23: string;
    beyond24: string;
  };
}

type GroupFilter = Map<string, SKVessel | SKSaR | SKAircraft | SKAtoN>;

/** What `handleStreamEvent` receives from the stream's observables. */
type StreamEvent =
  | { action: 'onConnect' | 'onClose' | 'onError'; msg: Event }
  | { action: 'onMessage'; msg: SKStreamMessage };

interface OpenStreamOptions {
  url?: string;
  subscribe?: string;
  token?: string;
  playback?: boolean;
  playbackOptions?: {
    startTime?: string;
    playbackRate?: number;
    subscribe?: string;
  };
}

interface AlarmOptions {
  type: string;
  raise: boolean;
  message: string;
  state?: AlarmState;
}

// object value of a delta on the root path of an AIS target context
interface TargetInfoValue {
  name?: string;
  mmsi?: string;
  atonType?: SKAtoN['type'];
  communication?: { callsignVhf?: string; callsignHf?: string };
}

// preference source paths
const prefSourcePaths = [
  'environment.wind.speedTrue',
  'environment.wind.speedOverGround',
  'environment.wind.angleTrueGround',
  'environment.wind.angleTrueWater',
  'environment.wind.directionTrue',
  'environment.wind.directionMagnetic',
  'navigation.courseOverGroundTrue',
  'navigation.courseOverGroundMagnetic',
  'navigation.headingTrue',
  'navigation.headingMagnetic'
];

// server message reception watch dog
const watchDog = {
  active: false, // active only on connection
  maxMsgIntervals: 18, // max number of empty msgIntervals
  intervalCount: 0, // number empty intervals
  msgCount: 0, // number of messages received
  alarm: false // alarm condition
};

let vessels: ResultPayload; // post message payload
let stream: SKStreamAPI | null = null;
let skToken!: string;
const unsubscribe: Subscription[] = [];
let timers: ReturnType<typeof setInterval>[] = [];
let updateReceived = false;

let apiUrl: string; // path to Signal K api

// ** recorded tracks (#820) **
// where recorded tracks come from; re-detected on every (re)connect
let trackSource: TrackSource = NO_TRACK_SOURCE;
let trackSourceReady: Promise<TrackSource> = Promise.resolve(NO_TRACK_SOURCE);
// map viewport (lon/lat extent) + zoom, posted by the app on move-end
let mapView: { extent: Extent; zoom: number } | null = null;
// the view box (padded viewport) and zoom of the last AIS tracks request
let aisFetched: { extent: number[]; zoom: number } | null = null;
// AIS targets picked with the per-vessel TRACK toggle (session-only)
let aisTrackPicks: string[] = [];
let aisShowTrack = false;
// hours of track for a vessel picked with the TRACK toggle (vessels.aisTrackLength)
let aisPickHours = AIS_PICK_DEFAULT_HOURS;
let aisTrackTimer: ReturnType<typeof setTimeout>;
const AIS_TRACK_DEBOUNCE = 1000;
// AIS targets whose track came from the v2 Track API: their track is not cut
// back to the short client-side tail between polls
const serverTracked = new Set<string>();
// Vessels the server has flagged as buddies. The buddy list plugin sends the
// flag once, when a buddy is first seen, so a target that is dropped (quiet
// for longer than the AIS max age, outside the AIS radius, AIS vessels turned
// off) and then created again gets it from here.
const buddies = new Set<string>();
// AIS track requests overlap (poll, move-end, picks); only the latest applies
const aisTracksGate = createRequestGate();
// own-trail requests overlap (a zoom change with the trail length "All", a
// new track source); only the latest answers
const trailGate = createRequestGate();

/** How long a refresh of the recent trail may reuse the older bands: their
 * shared edge then moves on in steps of this, not with every refresh. */
const OLDER_BANDS_REUSE_MS = 3600000;

/** The older bands of the last full v2 trail fetch, with what the server
 * answered for them, and where the recent band they were fetched with began. */
let olderBands:
  | { key: string; bands: TrailBand[]; results: unknown[]; until: number }
  | undefined;
const SERVER_TRACK_TAIL_CAP = 5000;

// ** AIS target management **
const targetFilter: AisFilter = { signalk: {}, aisState: [] };
let targetExtent: Extent = [0, 0, 0, 0]; // ais target extent
let extRecalcInterval = 60; // number of message posts before re-calc of targetExtent
let extRecalcCounter = 0;
let targetStatus: AisStatus; // per interval ais target status

// ** settings **
let preferredPaths: Partial<IAppConfig['units']['preferredPaths']> = {};
let msgInterval = 500;
let playbackMode = false;
let playbackTime: string;
const aisMgr = {
  maxAge: 540000, // time since last update in ms (9 min)
  staleAge: 360000, // time since last update in ms (6 min)
  lastTick: new Date().valueOf(),
  maxTrack: 20 // max point count in track
};

let vesselPrefs = { selfLines: { cog: { length: 10 } }, aisCogLine: 10 }; // selections.vessel

// ** Vessel trail management **
const trailMgr: VesselTrailConfig = {
  trailDuration: 24,
  trailResolution: {
    lastHour: '5s',
    next23: '10s',
    beyond24: '1m'
  }
};

// current delta update $source
let $source: string | undefined;
// current delta update timestamp
let $timestamp: string | undefined;
// autopilot device id
let apDeviceId = 'freeboard-sk';

// *******************************************************************

// ** Initialise message data structures **
// exported as a test seam: establishes the payload openStream() sets up
export function initVessels() {
  vessels = {
    self: new SKVessel(),
    aisTargets: new Map(),
    aisStatus: {
      updated: [],
      stale: [],
      expired: []
    },
    paths: {},
    atons: new Map(),
    aircraft: new Map(),
    sar: new Map(),
    meteo: new Map(),
    targets: new Map()
  };
  // flag to indicate at least one position data message received
  vessels.self.positionReceived = false;
  serverTracked.clear();
  // a new stream is sent the flags again
  buddies.clear();
  aisTracksGate.invalidate();

  initAisTargetStatus();
}

// ** Initialise ais target status data structure **
function initAisTargetStatus() {
  targetStatus = {
    updated: {},
    stale: {},
    expired: {}
  };
}

/** handle stream event and POST Message to App**
** stream event **
{ action: 'onConnect' | 'onClose' | 'onerror' | 'onMessage', msg: stream message }

** posted message **
{ 
    action: 'closed', 
    result: 'result / message'
} 
*/
export function handleStreamEvent({ action, msg }: StreamEvent) {
  switch (action) {
    case 'onConnect':
      postMessage({
        action: 'open',
        playback: playbackMode,
        result: (msg.target as WebSocket).readyState
      });
      refreshTrackSource();
      watchDog.msgCount = 0;
      watchDog.intervalCount = 0;
      watchDog.alarm = false;
      watchDog.active = true;
      break;
    case 'onClose':
      //console.warn('streamEvent: ', msg);
      closeStream(false);
      raiseWatchDogAlarm();
      break;
    case 'onError':
      //console.warn('streamEvent: ', msg);
      postMessage({
        action: 'error',
        playback: playbackMode,
        result: 'Connection error!'
      });
      raiseWatchDogAlarm();
      break;
    case 'onMessage':
      watchDog.msgCount++;
      parseStreamMessage(msg);
      break;
  }
}

/** Raise the watchdog alarm for a detected loss of connection.
 *
 * A close or error IS the "no server messages" condition the watchdog reports, so
 * it must set the alarm rather than disarm the watchdog. Disarming made the alarm
 * unreachable in exactly the case where the server is known to be gone: `onClose`
 * runs `closeStream()`, which clears the interval that measures the silence, so
 * the ~9s needed to trip the alarm could never elapse. The watchdog stays active
 * so that on the error path — where the timers keep running — the next interval
 * does not immediately clear the alarm again. `onConnect` re-arms and clears it. */
function raiseWatchDogAlarm() {
  watchDog.msgCount = 0;
  watchDog.intervalCount = 0;
  watchDog.active = true;
  watchDog.alarm = true;
  postUpdate(true);
}

// ******** MESSAGE FROM APP ************
// ** listen for posted messages from APP
addEventListener('message', ({ data }) => {
  handleCommand(data);
});

/** handle posted Message from APP: 
    { 
        cmd: 'open' | 'close' | 'subscribe' | 'settings' | 'alarm' | 'vessel | 'auth' | 'trail',
        options: {..}
    }
 * **************************/
function handleCommand(data: MsgFromApp) {
  if (!data.cmd) {
    return;
  }
  switch (data.cmd) {
    // { cmd: 'open', options: { url: string, subscribe: string, token: string} }
    case 'open':
      //console.log('Worker control: opening stream...');
      applySettings(data.options as WorkerSettings);
      openStream(data.options);
      break;
    //** { cmd: 'close', options: {terminate: boolean} }
    case 'close':
      //console.log('Worker control: closing stream...');
      closeStream(true);
      break;
    //** { cmd: 'subscribe' , options: {context: string, path: Array<any>} }
    case 'subscribe':
      //console.log('Worker control: subscribing to paths...');
      stream?.subscribe(data.options.context, data.options.path);
      break;
    //** { cmd: 'settings' , options: {..}
    case 'settings':
      //console.log('Worker control: settings...');
      applySettings(data.options as WorkerSettings);
      break;
    //** { cmd: 'alarm', options: {raise: boolean, type: string, message: string, state: AlarmState} }
    case 'alarm':
      //console.log('Worker control: alarm action...');
      actionAlarm(data.options as AlarmOptions);
      break;
    //** { cmd: 'vessel', options: {context: string, name: string} }
    case 'vessel':
      //console.log('Worker control: vessel setting...');
      if (data.options) {
        let v: SKVessel | undefined;
        if (data.options.context === 'self') {
          v = vessels.self;
        } else {
          v = vessels.aisTargets.get(data.options.context);
        }
        if (v && data.options.name) {
          v.name = data.options.name;
        }
      }
      break;
    //** { cmd: 'auth', options: {token: string} }
    case 'auth':
      //console.log('Worker control: auth token...');
      if (data.options && typeof data.options.token !== 'undefined') {
        skToken = data.options.token;
      }
      break;
    /** { cmd: 'trail',options: {
              duration: number,
              resolution: {
                  lastHour: string,
                  next23: string,
                  beyond24: string
              }
            } 
          }
      */
    case 'trail':
      //console.log('Worker control: Fetch vessel trail from server...');
      if (data.options) {
        trailMgr.trailDuration = data.options.trailDuration ?? 24;
        if (data.options.trailResolution) {
          trailMgr.trailResolution.lastHour =
            data.options.trailResolution.lastHour ?? '5s';
          trailMgr.trailResolution.next23 =
            data.options.trailResolution.next23 ?? '5s';
          trailMgr.trailResolution.beyond24 =
            data.options.trailResolution.beyond24 ?? '10s';
        }
      }
      requestVesselTrail(data.options?.recentOnly === true);
      break;
    //** { cmd: 'view', options: {extent: Extent, zoom: number} }
    case 'view':
      if (data.options?.extent) {
        mapView = { extent: data.options.extent, zoom: data.options.zoom };
        // picked vessels are fetched by context, whatever the view
        if (aisShowTrack && needsAisRefetch(aisFetched, mapView)) {
          scheduleAisTracks();
        }
      }
      break;
    //** { cmd: 'trackSelection', options: {ids: string[]} }
    case 'trackSelection':
      aisTrackPicks = Array.isArray(data.options?.ids) ? data.options.ids : [];
      scheduleAisTracks();
      break;
  }
}

function applySettings(opt: WorkerSettings = {}) {
  if (opt.interval && typeof opt.interval === 'number') {
    msgInterval = opt.interval;
    clearTimers();
    startTimers();
    extRecalcInterval = (1 / (msgInterval / 1000)) * 60;
  }
  playbackMode = opt.playback ? true : false;
  if (opt.config) {
    // Preferred path selection
    if (typeof opt.config.units.preferredPaths !== 'undefined') {
      preferredPaths = opt.config.units.preferredPaths;
    }
    if (
      opt.config.vessels.aisMaxAge &&
      typeof opt.config.vessels.aisMaxAge === 'number'
    ) {
      aisMgr.maxAge = opt.config.vessels.aisMaxAge;
    }
    if (
      opt.config.vessels.aisStaleAge &&
      typeof opt.config.vessels.aisStaleAge === 'number'
    ) {
      aisMgr.staleAge = opt.config.vessels.aisStaleAge;
    }
    if (typeof opt.config.signalk.maxRadius === 'number') {
      targetFilter.signalk = opt.config.signalk;
    }
    if (
      typeof opt.config.selections.aisState !== 'undefined' &&
      Array.isArray(opt.config.selections.aisState)
    ) {
      targetFilter.aisState = opt.config.selections.aisState;
    }

    vesselPrefs = opt.config.vessels;
    if (opt.config.vessels.aisShowTrack !== aisShowTrack) {
      aisShowTrack = opt.config.vessels.aisShowTrack;
      scheduleAisTracks();
    }
    const pickHours =
      opt.config.vessels.aisTrackLength ?? AIS_PICK_DEFAULT_HOURS;
    if (pickHours !== aisPickHours) {
      aisPickHours = pickHours;
      scheduleAisTracks();
    }

    //console.log('Worker: AIS Filter...', targetFilter);
  }
}

// **************************************

function closeStream(fromCommand = false) {
  clearTimers();
  unsubscribe.forEach((i) => i.unsubscribe());
  if (stream && fromCommand) {
    stream.close();
  }
  stream = null;
  postMessage({
    action: 'close',
    result: fromCommand,
    playback: playbackMode
  });
}

// fetch from api endpoint
// NOTE: must stay safe under concurrency — getVesselTrail() fires several of
// these in parallel and awaits them with Promise.all. A shared in-flight guard
// here caused all but the first concurrent call to resolve to undefined, which
// broke server-side trail/track fetching (#492).
export function apiGet(url: string): Promise<unknown> {
  return fetch(url).then((r: Response) => r.json());
}

// ******** recorded tracks (#820) ********

/** fetch for the Track API and its detection probes. Sends the token held for
 * this session when there is one (a `token` url param or a sign-in to another
 * server), as the app's own HTTP client does; otherwise the server's
 * same-origin session cookie authenticates it. */
export function trackFetch(url: string): Promise<Response> {
  return fetch(
    url,
    skToken ? { headers: { Authorization: `Bearer ${skToken}` } } : undefined
  );
}

/** GET a Track API url, rejecting on a non-2xx answer. */
function trackApiGet(url: string): Promise<unknown> {
  return trackFetch(url).then((r) => {
    if (!r.ok) {
      throw new Error(`${r.status}`);
    }
    return r.json();
  });
}

/** (Re)detect where recorded tracks come from and tell the app. Runs on every
 * stream (re)connect, so a track plugin started after Freeboard connected is
 * picked up on the next reconnect rather than never. */
function refreshTrackSource() {
  if (!apiUrl) {
    return;
  }
  trackSourceReady = detectTrackSource(trackFetch, trackSourceUrls(apiUrl))
    .catch(() => NO_TRACK_SOURCE)
    .then((source) => {
      trackSource = source;
      postMessage({
        action: 'trackSource',
        playback: playbackMode,
        result: source
      });
      pollAisTracks();
      return source;
    });
}

/** Fetch the own-vessel trail from whichever interface the server offers.
 * With none, answer with an empty result so the app falls back to its local
 * trail. */
function requestVesselTrail(recentOnly = false) {
  const token = trailGate.begin();
  trackSourceReady.then((source) => {
    if (source.api === 'v2') {
      getVesselTrailV2(
        tracksApiUrl(apiUrl),
        trailMgr,
        source.provider,
        token,
        recentOnly
      );
    } else if (source.api === 'v1' && source.v1SelfTrack) {
      getVesselTrail(trailMgr, token);
    } else if (trailGate.isCurrent(token)) {
      const msg = new TrailMessage();
      msg.playback = playbackMode;
      msg.result = null;
      postMessage(msg);
    }
  });
}

/** Fetch the own-vessel trail from the v2 Track API: the same three bands as
 * v1, as absolute from/to, from the default provider only. Every band but the
 * last hour is simplified by the server to a pixel at the map's zoom; with
 * "All" the oldest band is asked for only in the padded map view.
 * `token` is the request's trailGate token; it answers only while current.
 *
 * `recentOnly` with the length "All" asks again for the recent band alone,
 * from where the last full fetch's recent band began, and keeps that fetch's
 * older bands: they reach back over the whole recorded history and change
 * only at their edge. Their edge moves on once the recent band is an hour
 * longer than usual, and whenever the settings or provider differ. A trail of
 * a fixed length is fetched whole, so its start keeps up with now. */
export function getVesselTrailV2(
  url: string,
  opt: VesselTrailConfig,
  provider?: string,
  token = trailGate.begin(),
  recentOnly = false
) {
  const now = Date.now();
  const key = JSON.stringify([
    url,
    provider,
    opt.trailDuration,
    opt.trailResolution.next23,
    opt.trailResolution.beyond24
  ]);
  const reuse =
    recentOnly &&
    opt.trailDuration === TRAIL_DURATION_ALL &&
    olderBands?.key === key &&
    now - olderBands.until < 2 * OLDER_BANDS_REUSE_MS
      ? olderBands
      : undefined;
  if (!reuse) {
    // A full fetch is for the current view: bands fetched for an earlier one
    // must not be reused while it is in flight.
    olderBands = undefined;
  }
  // sized as for Track history: a pixel at the deepest zoom of the level
  const epsilon =
    (mapView && historyEpsilon(mapView.zoom, mapView.extent)) ?? undefined;
  const bbox =
    (mapView && viewportBbox(padExtent(mapView.extent, TRAIL_BBOX_PAD))) ??
    undefined;
  const bands = reuse
    ? [
        ...reuse.bands,
        {
          from: new Date(reuse.until).toISOString(),
          resolution: resolutionToIso(opt.trailResolution.lastHour)
        }
      ]
    : trailBands(opt.trailDuration, opt.trailResolution, now, epsilon, bbox);
  const msg = new TrailMessage();
  msg.playback = playbackMode;
  Promise.all(
    bands.map((b, i) =>
      reuse && i < reuse.results.length
        ? reuse.results[i]
        : trackApiGet(trailBandUrl(url, b, provider))
    )
  )
    .then((fcs) => {
      if (!trailGate.isCurrent(token)) {
        return;
      }
      if (!reuse) {
        const recent = bands[bands.length - 1];
        olderBands = {
          key,
          bands: bands.slice(0, -1),
          results: fcs.slice(0, -1),
          until: recent.from ? Date.parse(recent.from) : now
        };
      }
      msg.result = assembleTrail(
        fcs.map((fc) => parseSelfTrail(fc) ?? null),
        bands.map((b) => b.epsilon !== undefined || b.simplify === true)
      );
      msg.timed = timedTrail(fcs, provider);
      postMessage(msg);
    })
    .catch(() => {
      if (!trailGate.isCurrent(token)) {
        return;
      }
      msg.result = null;
      postMessage(msg);
    });
}

/** The trail bands as recorded, each point with its time, or undefined when
 * the provider sent no times. Kept apart from the drawn trail because
 * assembleTrail() simplifies and re-splits the older bands. Bands that follow
 * on in time are joined, so a tapped stretch reports when the passage began,
 * not the band. */
export function timedTrail(
  bands: unknown[],
  provider?: string
): TrailMessage['timed'] {
  let timed = { lines: [] as Position[][], times: [] as string[][] };
  for (const fc of bands) {
    const t = parseHistoryTrack('self', fc, provider);
    if (!t) {
      continue;
    }
    if (!t.times) {
      return undefined;
    }
    timed = joinStretches(timed, { lines: t.lines, times: t.times });
  }
  return timed.lines.length ? timed : undefined;
}

/** Re-query AIS tracks shortly after the view or the picks settle, so a flurry
 * of pans collapses into one request. */
function scheduleAisTracks() {
  // the view, picks or Show Track changed: anything in flight is for the old one
  aisTracksGate.invalidate();
  clearTimeout(aisTrackTimer);
  aisTrackTimer = setTimeout(() => {
    if (trackSource.api === 'v2') {
      pollAisTracks();
    }
  }, AIS_TRACK_DEBOUNCE);
}

/** Fetch AIS tracks from the detected source (never during playback: the
 * tracks would be of now, not of the playback time). */
function pollAisTracks() {
  if (playbackMode || !vessels) {
    return;
  }
  if (trackSource.api === 'v2') {
    getAISTracksV2(trackSource.provider);
  } else if (trackSource.api === 'v1' && trackSource.v1AisTracks) {
    getAISTracks();
  }
}

/** AIS tracks from the v2 Track API. "Show Track" on: every track in the map
 * viewport (intersected with the AIS max radius, when one is set). Off: only
 * the vessels picked with the per-vessel TRACK toggle. Nothing is fetched
 * below the zoom at which the track layer draws. */
function getAISTracksV2(provider?: string) {
  const view = mapView && {
    extent: padExtent(mapView.extent, AIS_TRACK_BBOX_PAD),
    zoom: mapView.zoom
  };
  aisFetched = view;
  const query = aisTracksQuery({
    view,
    showAll: aisShowTrack,
    picks: aisTrackPicks,
    targets: vessels.aisTargets,
    radiusBox:
      targetFilter.signalk.maxRadius &&
      vessels.self.positionReceived &&
      vessels.self.position
        ? GeoUtils.calcMapifiedExtent(
            vessels.self.position,
            targetFilter.signalk.maxRadius
          )
        : undefined,
    pickHours: aisPickHours,
    provider
  });
  if (!query) {
    // nothing to fetch now (e.g. the last pick removed): drop any in flight
    aisTracksGate.invalidate();
    return;
  }
  const token = aisTracksGate.begin();
  trackApiGet(`${tracksApiUrl(apiUrl)}?${query}`)
    .then((fc) => {
      // a later request (or a new stream / playback) supersedes this one
      if (aisTracksGate.isCurrent(token) && !playbackMode) {
        applyServerAisTracks(vessels.aisTargets, parseAisTracks(fc, provider));
        // with their recording times, once per fetch rather than in every
        // vessel update, for answering a tap on a track
        postMessage({
          action: 'aisTracksTimed',
          playback: playbackMode,
          result: parseTimedTracks(fc, provider)
        });
      }
    })
    .catch(() => {
      //console.warn('Unable to fetch AIS tracks!');
    });
}

/** Apply AIS tracks from a v2 response to the held targets. The set of
 * server-tracked targets is rebuilt from each response, and a target that
 * drops out of it is cut back to the short client tail straight away. A
 * target that has not reported a position yet is skipped: appendTrack()
 * extends the track with the current position. */
export function applyServerAisTracks(
  targets: Map<string, SKVessel>,
  tracks: Map<string, Position[][]>
) {
  const previous = [...serverTracked];
  serverTracked.clear();
  tracks.forEach((lines, context) => {
    const v = targets.get(context);
    const track = lines.filter((l) => Array.isArray(l) && l.length > 0);
    if (v?.positionReceived && v.position && track.length > 0) {
      v.track = track;
      serverTracked.add(context);
      appendTrack(v);
    }
  });
  previous
    .filter((context) => !serverTracked.has(context))
    .forEach((context) => {
      const v = targets.get(context);
      const last = v?.track?.[v.track.length - 1];
      if (last) {
        v.track = [last.slice(0 - aisMgr.maxTrack)];
      }
    });
}

// fetch other vessel tracks
function getAISTracks() {
  const filter: string =
    targetFilter && targetFilter.signalk && targetFilter.signalk.maxRadius
      ? `?radius=${targetFilter.signalk.maxRadius}`
      : `?radius=10000`; // default radius if none supplied
  apiGet(apiUrl + '/tracks' + filter)
    .then((r) => {
      // update ais vessels track data
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Object.entries(r as object).forEach((t: any) => {
        const v = vessels.aisTargets.get(t[0]);
        if (v) {
          v.track = t[1].coordinates;
          appendTrack(v);
        }
      });
    })
    .catch(() => {
      //console.warn('Unable to fetch AIS tracks!');
    });
}

/** Fetch the own-vessel trail from the v1 interface. `token` is the request's
 * trailGate token; it answers only while current. */
export function getVesselTrail(
  opt: VesselTrailConfig,
  token = trailGate.begin()
) {
  //console.info('Worker: Fetching vessel trail from server', opt);
  const url = apiUrl + '/self/track?';
  const resolution = v1TrailResolution(opt.trailResolution);
  // v1 has no open-ended query: "All" asks for its longest length
  const hours =
    opt.trailDuration === TRAIL_DURATION_ALL
      ? TRAIL_MAX_HOURS
      : opt.trailDuration;
  const req: Promise<unknown>[] = [];
  // set up fetch requests
  if (hours > 24) {
    // beyond last 24hrs
    req.push(
      apiGet(
        `${url}timespan=${hours - 24}h&resolution=${
          resolution.beyond24
        }&timespanOffset=24`
      )
    );
    req.push(
      apiGet(
        `${url}timespan=23h&resolution=${resolution.next23}&timespanOffset=1`
      )
    );
  }
  if (hours > 1 && hours < 25) {
    // last 24hrs
    req.push(
      apiGet(
        `${url}timespan=${hours - 1}h&resolution=${
          resolution.next23
        }&timespanOffset=1`
      )
    );
  }
  // lastHour
  req.push(apiGet(`${url}timespan=1h&resolution=${resolution.lastHour}`));

  const msg = new TrailMessage();
  msg.playback = playbackMode;

  Promise.all(req)
    .then((res) => {
      if (!trailGate.isCurrent(token)) {
        return;
      }
      msg.result = assembleTrail(
        res.map((r) => {
          const line = r as {
            type?: string;
            coordinates?: Position[][];
          } | null;
          return line?.type === 'MultiLineString' &&
            Array.isArray(line.coordinates)
            ? line.coordinates
            : null;
        })
      );
      postMessage(msg);
    })
    .catch(() => {
      if (!trailGate.isCurrent(token)) {
        return;
      }
      msg.result = null;
      postMessage(msg);
    });
}

/** Join trail bands (oldest first, the LAST one being the last hour) into one
 * trail. Older bands are simplified and cut into segments for OL rendering,
 * each recorded stretch on its own; the last hour is kept as received. A null band contributes nothing. A band
 * the server already simplified to the map's zoom (`serverSimplified`) is only
 * cut into segments: a fixed tolerance would undo its zoomed-in detail. */
export function assembleTrail(
  bands: Array<Position[][] | null>,
  serverSimplified: boolean[] = []
) {
  const tolerance = 0.0005; //0.0001
  const highQuality = true;
  const segLen = 60; // max line segment length (OL rendering treatment)
  const lastIdx = bands.length - 1;
  let trail: Position[][] = [];
  bands.forEach((lines, idx) => {
    if (!lines) {
      return;
    }
    if (idx !== lastIdx) {
      // > 1hr simplify trail, each recorded stretch on its own: joined, the
      // trail would run straight across a gap in the recording
      lines.forEach((line) => {
        let coords = serverSimplified[idx]
          ? line
          : SimplifyAP(line as [number, number][], tolerance, highQuality);
        // break up into segments for OL rendering
        while (coords.length > segLen) {
          const ls = coords.slice(0, segLen);
          trail.push(ls);
          coords = coords.slice(segLen - 1); // ensure segments join
          // offset first point so OL renders
          coords[0] = [coords[0][0] + 0.000000005, coords[0][1] + 0.000000005];
        }
        if (coords.length !== 0) {
          trail.push(coords);
        }
      });
    } else {
      // last Hour
      trail = trail.concat(lines);
    }
  });
  return trail;
}

function openStream(opt: OpenStreamOptions) {
  if (stream) {
    return;
  }
  if (!opt.url) {
    postMessage({ action: 'error', result: 'Valid options not provided!' });
    return;
  }
  // compose apiUrl
  const u = opt.url.split('/');
  u.pop();
  u.push('api');
  u[0] = u[0] === 'wss:' ? 'https:' : 'http:';
  apiUrl = u.join('/');

  initVessels();
  const s = new SKStreamAPI();
  stream = s;
  unsubscribe.push(
    s.onConnect.subscribe((r) =>
      handleStreamEvent({ action: 'onConnect', msg: r })
    )
  );
  unsubscribe.push(
    s.onClose.subscribe((r) => handleStreamEvent({ action: 'onClose', msg: r }))
  );
  unsubscribe.push(
    s.onError.subscribe((r) => handleStreamEvent({ action: 'onError', msg: r }))
  );
  unsubscribe.push(
    s.onMessage.subscribe((r) =>
      handleStreamEvent({ action: 'onMessage', msg: r })
    )
  );
  s.authToken = skToken;
  if (opt.playback) {
    //playback?subscribe=self&startTime=2018-08-24T15:19:09Z&playbackRate=5
    const pb = opt.playbackOptions ?? {};
    const st = pb.startTime ? `?startTime=${pb.startTime}` : null;
    let pbr = pb.playbackRate ? `playbackRate=${pb.playbackRate}` : null;
    pbr = pbr ? (st ? '&' + pbr : '?' + pbr) : null;
    const url = `${opt.url}${st ? st : ''}${pbr ? pbr : ''}`;
    s.open(url, pb.subscribe, opt.token);
  } else {
    s.open(opt.url, opt.subscribe, opt.token);
  }
}

function actionAlarm(opt: AlarmOptions) {
  const n =
    opt.type.indexOf('notifications.') === -1
      ? `notifications.${opt.type}`
      : opt.type;
  if (opt.raise) {
    // raise alarm
    stream?.raiseAlarm(
      'self',
      n,
      new Alarm(opt.message, opt.state, true, true)
    );
  } else {
    stream?.clearAlarm('self', n);
  } // clear alarm
}

// **************************************

// ** process Signal K message **
function parseStreamMessage(data: SKStreamMessage) {
  // messages only arrive while a stream is open
  const s = stream;
  if (!s) {
    return;
  }
  if (s.isHello(data)) {
    // hello
    postMessage({
      action: 'hello',
      result: data,
      self: data.self,
      playback: playbackMode
    });
    if (msgInterval) {
      startTimers();
    }
  } else if (s.isDelta(data)) {
    // update
    updateReceived = true;
    data.updates.forEach((u) => {
      if (!('values' in u) || !u.values) {
        return;
      }
      $source = u.$source;
      $timestamp = u.timestamp;
      u.values.forEach((v) => {
        playbackTime = u.timestamp ?? playbackTime;
        if (!data.context) {
          return;
        }
        switch (data.context.split('.')[0]) {
          case 'shore': // shore
          case 'atons': // aids to navigation
            if (targetFilter?.signalk.atons) {
              processAtoN(data.context, v);
            }
            filterContext(
              data.context,
              vessels.atons,
              targetFilter?.signalk.atons
            );
            break;
          case 'sar': // search and rescue
            if (targetFilter?.signalk.sar) {
              processSaR(data.context, v);
            }
            filterContext(data.context, vessels.sar, targetFilter?.signalk.sar);
            break;
          case 'aircraft': // aircraft
            if (targetFilter?.signalk.aircraft) {
              processAircraft(data.context, v);
            }
            filterContext(
              data.context,
              vessels.aircraft,
              targetFilter?.signalk.aircraft
            );
            break;
          case 'meteo': // weather station
            if (targetFilter?.signalk.meteo) {
              processMeteo(data.context, v);
              processNotifications(v);
            }
            filterContext(
              data.context,
              vessels.meteo,
              targetFilter?.signalk.meteo
            );
            break;

          case 'targets': {
            // radar, camera and other sensor targets, shown whatever the
            // AIS vessel filter, as they come from the boat's own sensors
            // A boat drawn at a context the target links to, directly or
            // through other targets, may move with it, so it is redrawn,
            // under the old link and the new one. A position appearing or
            // going also decides whether the targets linking to this one
            // are drawn on their own.
            const before = linkedContexts(data.context, vessels.targets);
            const dependants =
              v.path === 'navigation.position'
                ? linkingTargets(data.context, vessels.targets)
                : [];
            const kept = processSensorTarget(
              vessels.targets,
              data.context,
              v,
              vesselPrefs.aisCogLine
            );
            new Set([
              ...before,
              ...dependants,
              ...linkedContexts(data.context, vessels.targets)
            ]).forEach((linked) => {
              if (
                vessels.aisTargets.has(linked) ||
                vessels.targets.has(linked)
              ) {
                targetStatus.updated[linked] = true;
              }
            });
            if (!kept) {
              targetStatus.expired[data.context] = true;
              break;
            }
            // The radius filter waits for the first position, so a link
            // that arrives before it is kept.
            if (!vessels.targets.get(data.context)?.positionReceived) {
              break;
            }
            filterContext(data.context, vessels.targets);
            break;
          }

          case 'vessels': // vessels
            if (s.isSelf(data)) {
              // self
              if (!vessels.self.id) {
                vessels.self.id = data.context;
              }
              processVessel(vessels.self, v, true);
              processNotifications(v);
            } else {
              // other vessels
              rememberBuddy(data.context, v);
              if (targetFilter?.signalk.vessels) {
                const oVessel = selectVessel(data.context);
                processVessel(oVessel, v);
              }
              filterContext(
                data.context,
                vessels.aisTargets,
                targetFilter?.signalk.vessels,
                targetFilter?.aisState
              );
            }
            break;
        }
      });
    });
    postUpdate();
  } else if (s.isResponse(data)) {
    // request response
    postMessage({
      action: 'response',
      result: data
    });
  }
}

// ** parse and filter a context update
function filterContext(
  context: string,
  group: GroupFilter,
  enabled = true,
  state: Array<string> = []
) {
  if (enabled) {
    let obj = group.get(context);
    // filter on state
    if (obj?.state !== undefined && state.includes(obj.state)) {
      //console.log(`state match => ${state}, ${context}`);
      targetStatus.expired[context] = true;
      obj = undefined; // skip subsequent filters
    }
    // filter on max radius
    if (obj && targetFilter.signalk.maxRadius) {
      if (
        obj.positionReceived &&
        obj.position &&
        GeoUtils.inBounds(obj.position, targetExtent)
      ) {
        targetStatus.updated[context] = true;
      } else {
        group.delete(context);
        targetStatus.expired[context] = true;
      }
    } else {
      targetStatus.updated[context] = true;
    }
  } else {
    if (group.size !== 0) {
      group.forEach((v, k) => {
        targetStatus.expired[k] = true;
      });
      group.clear();
    }
  }
}

//** POST message to App**
function postUpdate(immediate = false) {
  if (!msgInterval || immediate) {
    // drop expired targets first, so this update carries their removal
    processAISStatus();
    const msg = new UpdateMessage();
    msg.watchDogAlarm = watchDog.alarm;
    msg.playback = playbackMode;
    vessels.aisStatus.updated = Object.keys(targetStatus.updated);
    vessels.aisStatus.stale = Object.keys(targetStatus.stale);
    vessels.aisStatus.expired = Object.keys(targetStatus.expired);
    msg.result = vessels;
    msg.timestamp = playbackMode
      ? playbackTime
      : vessels.self.lastUpdated.toISOString();
    postMessage(msg);
    initAisTargetStatus();
    vessels.self.resourceUpdates = [];
    // extent calc
    if (extRecalcCounter === 0) {
      if (
        vessels.self.positionReceived &&
        vessels.self.position &&
        targetFilter?.signalk.maxRadius
      ) {
        targetExtent = GeoUtils.calcMapifiedExtent(
          vessels.self.position,
          targetFilter.signalk.maxRadius
        );
        extRecalcCounter++;
        //console.log('** AIS status & targetExtent**', targetExtent);
      }
    }
    extRecalcCounter =
      extRecalcCounter >= extRecalcInterval ? 0 : extRecalcCounter + 1;
  }
}

// **************************************

// ** start message timers
function startTimers() {
  if (msgInterval && typeof msgInterval === 'number') {
    timers.push(
      setInterval(() => {
        // check watchDog
        if (watchDog.active && !watchDog.msgCount) {
          watchDog.intervalCount = watchDog.intervalCount + 1;
          // console.log(`WATCHDOG ALARM: ${watchDog.alarm} - Interval count: ${watchDog.intervalCount}`);
          if (watchDog.intervalCount >= watchDog.maxMsgIntervals) {
            // raise watchdog alarm
            // console.log('WATCHDOG ALARM: No messages received from Server!');
            watchDog.intervalCount = 0;
            watchDog.alarm = true;
            postUpdate(true);
          }
        } else {
          watchDog.intervalCount = 0;
          watchDog.msgCount = 0;
          watchDog.alarm = false;
        }
        if (updateReceived) {
          postUpdate(true);
          updateReceived = false;
        }
      }, msgInterval)
    );
  }
  timers.push(setInterval(() => pollAisTracks(), 60000));
}

// ** clear message timers
function clearTimers() {
  timers.forEach((t) => clearInterval(t));
  timers = [];
}

// ********** Process vessel data *******

// ** record a buddy flag, also for a vessel that has no target now
function rememberBuddy(id: string, v: PathValue) {
  if (v.path !== '' || !v.value || typeof v.value !== 'object') {
    return;
  }
  const buddy = (v.value as { buddy?: boolean }).buddy;
  if (buddy === true) {
    buddies.add(id);
  } else if (buddy === false) {
    buddies.delete(id);
  }
}

// ** return selected SKVessel from vessels.aisTargets
function selectVessel(id: string): SKVessel {
  let vessel = vessels.aisTargets.get(id);
  if (!vessel) {
    vessel = new SKVessel();
    vessel.id = id;
    vessel.position = null;
    vessel.buddy = buddies.has(id);
    vessels.aisTargets.set(id, vessel);
  }
  return vessel;
}

const HULL_TYPES = new Set<HullType>(['monohull', 'catamaran', 'trimaran']);

const CURRENT_KEYS = ['setTrue', 'setMagnetic', 'drift'] as const;
type CurrentKey = (typeof CURRENT_KEYS)[number];
const isCurrentKey = (key: string): key is CurrentKey =>
  (CURRENT_KEYS as readonly string[]).includes(key);

function setCurrentValue(d: SKVessel, key: CurrentKey, value: unknown) {
  d.current = {
    ...d.current,
    [key]: typeof value === 'number' ? value : null
  };
  d.currentUpdatedAt = { ...d.currentUpdatedAt, [key]: Date.now() };
}

// ** process common vessel data and true / magnetic preference **
export function processVessel(d: SKVessel, v: PathValue, isSelf = false) {
  // The value's shape is selected by `path` (a number for speeds, an object
  // for position, ...), so it is read untyped here rather than cast on each
  // of the branches below.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const value: any = v.value;
  if (isSelf) {
    d.lastUpdated = new Date();
    if (v.path.startsWith('resources.')) {
      // Null on a resource path means deleted, but a timed-out one only means
      // the server has not heard about the resource lately: it still exists,
      // so there is nothing to pass on.
      if (!v.state?.timedOut) {
        // resource deltas
        d.resourceUpdates.push(v);
        // emit immediate resource update for single path
        processResourceUpdate(v);
      }
    } else if (v.path.startsWith('radars')) {
      // emit immediate radar update for single path
      processRadarUpdate(v);
    } else if (v.path.startsWith('navigation.racing')) {
      d.properties[v.path] = value;
    } else if (v.path === 'performance.beatAngle') {
      d.performance.beatAngle = value;
    } else if (v.path === 'performance.gybeAngle') {
      d.performance.gybeAngle = value;
    } else if (v.path === 'navigation.speedThroughWater') {
      d.stw = value;
      d.stwUpdatedAt = Date.now();
    } else if (v.path === 'environment.current') {
      for (const key of CURRENT_KEYS) {
        if (value && typeof value[key] !== 'undefined') {
          setCurrentValue(d, key, value[key]);
        }
      }
    } else if (v.path.startsWith('environment.current.')) {
      const key = v.path.slice('environment.current.'.length);
      if (isCurrentKey(key)) {
        setCurrentValue(d, key, value);
      }
    }
    // ** course API data
    else if (v.path.startsWith('navigation.course.')) {
      // ** course calcValues
      if (v.path.startsWith('navigation.course.calcValues.')) {
        const p = v.path.split('.').slice(3).join('.');
        d.courseCalcs[p] = value;
      } else if (v.path.includes('activeRoute')) {
        d.courseApi.activeRoute = value;
      } else if (v.path.includes('nextPoint')) {
        d.courseApi.nextPoint = value;
      } else if (v.path.includes('previousPoint')) {
        d.courseApi.previousPoint = value;
      } else if (v.path.includes('arrivalCircle')) {
        d.courseApi.arrivalCircle = value;
      }
    }
    // ** radar data
    else if (v.path.startsWith('radars.')) {
      const pk = v.path.split('.');
      const p = pk.slice(2).join('.');
      if (!d.radars[pk[1]]) {
        d.radars[pk[1]] = {};
      }
      d.radars[pk[1]][p] = value;
    }
    // ** record received preferred path names for selection
    const cp =
      v.path.indexOf('course') !== -1
        ? v.path.split('.').slice(0, 2).join('.')
        : v.path;
    if (prefSourcePaths.indexOf(cp) !== -1) {
      vessels.paths[cp] = null;
    }
  } else {
    // not self
    if (v.path === 'navigation.distanceToSelf') {
      d.distanceToSelf = value;
    }
    if (v.path === 'navigation.closestApproach') {
      d.closestApproach = value;
      d.closestApproachUpdatedAt = Date.now();
    }
  }
  // ** all vessels
  if (v.path === '') {
    if (typeof value.name !== 'undefined') {
      d.name = value.name;
    }
    if (typeof value.mmsi !== 'undefined') {
      d.mmsi = value.mmsi;
      d.lastUpdated = new Date();
    }
    if (typeof value.registrations !== 'undefined') {
      d.registrations = value.registrations;
    }
    if (typeof value.buddy !== 'undefined') {
      d.buddy = value.buddy;
    }
    if (typeof value.communication !== 'undefined') {
      d.callsignVhf = value.communication.callsignVhf ?? '';
      d.callsignHf = value.communication.callsignHf ?? '';
    }
  } else if (v.path === 'communication.callsignVhf') {
    d.callsignVhf = value;
  } else if (v.path === 'communication.callsignHf') {
    d.callsignHf = value;
  } else if (v.path === 'design.aisShipType') {
    d.type = value;
  } else if (v.path === 'sensors.ais.class') {
    d.aisClass = value === 'A' || value === 'B' ? value : undefined;
  } else if (v.path === 'design.length') {
    d.design.length = value ?? null;
  } else if (v.path === 'design.beam') {
    d.design.beam = value ?? null;
  } else if (v.path === 'design.hullType') {
    d.design.hullType = HULL_TYPES.has(value) ? value : null;
  } else if (v.path === 'navigation.position' && value) {
    // position is not null
    if (
      typeof value.latitude === 'undefined' ||
      typeof value.longitude === 'undefined'
    ) {
      return;
    } // invalid
    d.position = GeoUtils.normaliseCoords([value.longitude, value.latitude]);
    d.positionReceived = true;
    d.positionTimestamp = $timestamp ?? '';
    d.positionUpdatedAt = Date.now();
    d.lastUpdated = new Date();
    if (!isSelf) {
      appendTrack(d);
    }
  } else if (v.path === 'navigation.state') {
    d.state = value;
  } else if (v.path === 'navigation.speedOverGround') {
    d.sog = value;
    d.sogUpdatedAt = Date.now();
  }
  // ** environment sun / mode
  else if (v.path === 'environment.mode') {
    d.environment.mode = value;
  } else if (v.path === 'environment.sun') {
    d.environment.sun = value;
  }
  // ** environment.wind **
  else if (v.path === 'environment.wind.angleApparent') {
    d.wind.awa = value;
  } else if (v.path === 'environment.wind.speedApparent') {
    d.wind.aws = value;
  }

  // ** tws **
  else if (v.path === 'environment.wind.speedTrue') {
    d.wind.speedTrue = value;
  } else if (v.path === 'environment.wind.speedOverGround') {
    d.wind.sog = value;
  }

  // ** wind direction **
  else if (v.path === 'environment.wind.directionTrue') {
    d.wind.twd = value;
  } else if (v.path === 'environment.wind.directionMagnetic') {
    d.wind.mwd = value;
  }

  // anchor radius / position
  else if (v.path === 'navigation.anchor.position') {
    d.anchor.position = value;
  } else if (v.path === 'navigation.anchor.maxRadius') {
    d.anchor.maxRadius = value;
  } else if (v.path === 'navigation.anchor.currentRadius') {
    d.anchor.radius = value;
  }

  // steering.autopilot
  else if (v.path === 'steering.autopilot.state' && $source === apDeviceId) {
    d.autopilot.state = value;
  } else if (v.path === 'steering.autopilot.mode' && $source === apDeviceId) {
    d.autopilot.mode = value;
  } else if (v.path === 'steering.autopilot.target' && $source === apDeviceId) {
    d.autopilot.target = value;
  } else if (
    v.path === 'steering.autopilot.engaged' &&
    $source === apDeviceId
  ) {
    d.autopilot.enabled = value;
  } else if (v.path === 'steering.autopilot.defaultPilot') {
    d.autopilot.default = value;
    apDeviceId = value;
  } else if (
    v.path === 'steering.autopilot.availableActions' &&
    $source === apDeviceId
  ) {
    d.autopilot.availableActions = value ?? [];
  }

  // ** cog **
  else if (v.path === 'navigation.courseOverGroundTrue') {
    d.cogTrue = value;
    d.cogTrueUpdatedAt = Date.now();
  } else if (v.path === 'navigation.courseOverGroundMagnetic') {
    d.cogMagnetic = value;
    d.cogMagneticUpdatedAt = Date.now();
  }

  // ** heading **
  else if (v.path === 'navigation.headingTrue') {
    d.headingTrue = value;
    d.headingTrueUpdatedAt = Date.now();
  } else if (v.path === 'navigation.headingMagnetic') {
    d.headingMagnetic = value;
    d.headingMagneticUpdatedAt = Date.now();
  } else if (v.path === 'navigation.magneticVariation') {
    d.magneticVariation = value;
  }

  // ** orientation **
  // 'auto' (the default) resolves the best available source; an explicit path
  // selection is honoured verbatim so a user can still lock orientation to one
  // path. preferredPaths is empty until the config message arrives, so an
  // unset preference resolves automatically too.
  const headingPref = preferredPaths['heading'];
  if (typeof headingPref === 'undefined' || headingPref === AUTO_ORIENTATION) {
    if (ORIENTATION_SOURCE_PATHS.has(v.path)) {
      resolveOrientation(d);
    }
  } else if (v.path === headingPref) {
    d.orientation = orientationFromPath(v.path, value, d.magneticVariation);
  } else if (v.path === 'navigation.magneticVariation') {
    d.orientation =
      magneticPreferenceOrientation(d, headingPref) ?? d.orientation;
  }

  // use preferred path value for tws **
  if (
    typeof preferredPaths['tws'] !== 'undefined' &&
    v.path === preferredPaths['tws']
  ) {
    d.wind.tws = value;
  }
  // use preferred path value for twd **
  if (
    typeof preferredPaths['twd'] !== 'undefined' &&
    v.path === preferredPaths['twd']
  ) {
    d.wind.direction =
      v.path === 'environment.wind.angleTrueGround' ||
      v.path === 'environment.wind.angleTrueWater'
        ? Convert.angleToDirection(value, d.orientation ?? 0)
        : value;
  }

  // ** cog vector **
  const cog =
    d.cogTrue ??
    magneticToTrue(d.cogMagnetic, d.magneticVariation) ??
    d.cogMagnetic ??
    undefined;
  if (typeof cog !== 'undefined' && d.position) {
    const cogLen = isSelf
      ? vesselPrefs.selfLines.cog.length
      : vesselPrefs.aisCogLine;
    const cvlen = (d.sog ?? 0) * (cogLen * 60);
    d.vectors.cog = [
      d.position,
      GeoUtils.rhumbDestination(d.position, cog, cvlen)
    ];
  }
}

// process radar messages **
function processRadarUpdate(v: PathValue) {
  const msg: ResourceMessage = new RadarMessage();
  msg.playback = playbackMode;
  msg.result = {
    path: v.path,
    value: v.value,
    sourceRef: $source
  };
  postMessage(msg);
}

// process resources messages **
function processResourceUpdate(v: PathValue) {
  const msg: ResourceMessage = new ResourceMessage();
  msg.playback = playbackMode;
  msg.result = {
    path: v.path,
    value: v.value,
    sourceRef: $source
  };
  postMessage(msg);
}

// process notification messages **
function processNotifications(v: PathValue) {
  if (v.path.includes('notifications.')) {
    const msg: NotificationMessage = new NotificationMessage();
    msg.playback = playbackMode;
    msg.result = {
      path: v.path,
      value: v.value,
      sourceRef: $source
    };
    postMessage(msg);
  }
}

// process / cleanup stale / obsolete AIS vessels, aircraft, SaR targets
function processAISStatus() {
  const now = new Date().valueOf();
  vessels.aisTargets.forEach((v, k) => {
    //if not present then mark for deletion
    if (v.lastUpdated.valueOf() < now - aisMgr.maxAge) {
      targetStatus.expired[k] = true;
      vessels.aisTargets.delete(k);
    } else if (v.lastUpdated.valueOf() < now - aisMgr.staleAge) {
      //if stale then mark inactive
      targetStatus.stale[k] = true;
    }
  });
  vessels.aircraft.forEach((v, k) => {
    //if not present then mark for deletion
    if (v.lastUpdated.valueOf() < now - aisMgr.maxAge) {
      targetStatus.expired[k] = true;
      vessels.aircraft.delete(k);
    } else if (v.lastUpdated.valueOf() < now - aisMgr.staleAge) {
      //if stale then mark inactive
      targetStatus.stale[k] = true;
    }
  });
  vessels.sar.forEach((v, k) => {
    //if not present then mark for deletion
    if (v.lastUpdated.valueOf() < now - aisMgr.maxAge) {
      targetStatus.expired[k] = true;
      vessels.sar.delete(k);
    } else if (v.lastUpdated.valueOf() < now - aisMgr.staleAge) {
      //if stale then mark inactive
      targetStatus.stale[k] = true;
    }
  });
  vessels.targets.forEach((v, k) => {
    if (isSilent(v, now)) {
      const linked = [
        ...linkedContexts(k, vessels.targets),
        ...linkingTargets(k, vessels.targets)
      ];
      targetStatus.expired[k] = true;
      vessels.targets.delete(k);
      linked.forEach((context) => {
        if (vessels.aisTargets.has(context) || vessels.targets.has(context)) {
          targetStatus.updated[context] = true;
        }
      });
    } else if (isStale(v, now)) {
      targetStatus.stale[k] = true;
    }
  });
}

const BASE_STATION_TYPE = { id: -2, name: 'Basestation' };

// process AtoN values
function processAtoN(id: string, v: PathValue): string {
  let isBaseStation = false;
  if (id.indexOf('shore.basestations') !== -1) {
    isBaseStation = true;
  }
  let d = vessels.atons.get(id);
  if (!d) {
    d = new SKAtoN();
    d.id = id;
    d.position = null;
    d.type = isBaseStation ? { ...BASE_STATION_TYPE } : { id: null, name: '' };
    vessels.atons.set(id, d);
  }
  if (v.path === '') {
    const info = v.value as TargetInfoValue;
    if (typeof info.name !== 'undefined') {
      d.name = info.name;
    }
    if (typeof info.mmsi !== 'undefined') {
      d.mmsi = info.mmsi;
    }
    if (typeof info.atonType !== 'undefined') {
      d.type = info.atonType;
    }
  } else if (v.path === 'atonType') {
    d.type = v.value as SKAtoN['type'];
  } else if (v.path === 'virtual') {
    d.virtual = v.value as boolean;
  } else if (v.path === 'navigation.position') {
    const pos = v.value as SKPosition;
    d.position = [pos.longitude, pos.latitude];
    d.positionReceived = true;
  }
  // properties
  else {
    // The NMEA 0183 parser reports a base station as an AtoN without a type
    if (v.path === 'sensors.ais.class' && v.value === 'BASE') {
      d.type = { ...BASE_STATION_TYPE };
    }
    d.properties[v.path] = v.value;
  }

  return id;
}

// process SaR values
function processSaR(id: string, v: PathValue) {
  let d = vessels.sar.get(id);
  if (!d) {
    d = new SKSaR();
    d.id = id;
    d.position = null;
    d.type = { id: -1, name: 'SaR Beacon' };
    vessels.sar.set(id, d);
  }
  if (v.path === '') {
    const info = v.value as TargetInfoValue;
    if (typeof info.name !== 'undefined') {
      d.name = info.name;
    }
    if (typeof info.mmsi !== 'undefined') {
      d.mmsi = info.mmsi;
    }
    if (typeof info.communication !== 'undefined') {
      d.callsignVhf = info.communication.callsignVhf ?? '';
      d.callsignHf = info.communication.callsignHf ?? '';
    }
  } else if (v.path === 'communication.callsignVhf') {
    d.callsignVhf = v.value as string;
  } else if (v.path === 'communication.callsignHf') {
    d.callsignHf = v.value as string;
  } else if (v.path === 'navigation.position' && v.value) {
    const pos = v.value as SKPosition;
    d.position = GeoUtils.normaliseCoords([pos.longitude, pos.latitude]);
    d.positionReceived = true;
  }
}

// process Meteo values
function processMeteo(id: string, v: PathValue) {
  let d = vessels.meteo.get(id);
  if (!d) {
    d = new SKMeteo();
    d.id = id;
    d.position = null;
    d.type = { id: -1, name: 'Weather Station' };
    vessels.meteo.set(id, d);
  }
  if (v.path === '') {
    const info = v.value as TargetInfoValue;
    if (typeof info.name !== 'undefined') {
      d.name = info.name;
    }
    if (typeof info.mmsi !== 'undefined') {
      const nid = id.split(':').slice(-2); //meteo extended id
      d.mmsi = nid.length === 2 ? `${nid[0]}:${nid[1]}` : info.mmsi;
    }
    if (typeof info.communication !== 'undefined') {
      d.callsignVhf = info.communication.callsignVhf ?? '';
      d.callsignHf = info.communication.callsignHf ?? '';
    }
  } else if (v.path === 'communication.callsignVhf') {
    d.callsignVhf = v.value as string;
  } else if (v.path === 'communication.callsignHf') {
    d.callsignHf = v.value as string;
  } else if (v.path === 'environment.outside.temperature') {
    d.temperature = v.value as number;
  } else if (v.path === 'environment.wind.directionTrue') {
    d.twd = v.value as number;
  } else if (v.path === 'environment.wind.averageSpeed') {
    d.tws = v.value as number;
  } else if (v.path === 'navigation.position' && v.value) {
    const pos = v.value as SKPosition;
    d.position = GeoUtils.normaliseCoords([pos.longitude, pos.latitude]);
    d.positionReceived = true;
  }
}

function processAircraft(id: string, v: PathValue) {
  let d = vessels.aircraft.get(id);
  if (!d) {
    d = new SKAircraft();
    d.id = id;
    d.position = null;
    vessels.aircraft.set(id, d);
  }
  if (v.path === '') {
    const info = v.value as TargetInfoValue;
    if (typeof info.name !== 'undefined') {
      d.name = info.name;
    }
    if (typeof info.mmsi !== 'undefined') {
      d.mmsi = info.mmsi;
    }
    if (typeof info.communication !== 'undefined') {
      d.callsignVhf = info.communication.callsignVhf ?? '';
      d.callsignHf = info.communication.callsignHf ?? '';
    }
  } else if (v.path === 'communication.callsignVhf') {
    d.callsignVhf = v.value as string;
  } else if (v.path === 'communication.callsignHf') {
    d.callsignHf = v.value as string;
  } else if (v.path === 'navigation.position' && v.value) {
    const pos = v.value as SKPosition;
    d.position = GeoUtils.normaliseCoords([pos.longitude, pos.latitude]);
    d.positionReceived = true;
    appendTrack(d);
  } else if (v.path === 'navigation.courseOverGroundTrue') {
    d.orientation = v.value as number;
  } else if (v.path === 'navigation.speedOverGround') {
    d.sog = v.value as number;
  }
}

// ** append track data to up to value of maxTrack **
function appendTrack(d: SKAircraft | SKVessel) {
  const position = d.position;
  if (!position) {
    return;
  }
  if (d.track && d.track.length === 0) {
    d.track.push([position]);
  } else {
    const l = d.track[d.track.length - 1].length;
    const lastPoint = d.track[d.track.length - 1][l - 1];
    if (lastPoint[0] !== position[0] || lastPoint[1] !== position[1]) {
      d.track[d.track.length - 1].push(position);
    }
  }
  const serverTrack = d.id !== undefined && serverTracked.has(d.id);
  d.track[d.track.length - 1] = d.track[d.track.length - 1].slice(
    0 - (serverTrack ? SERVER_TRACK_TAIL_CAP : aisMgr.maxTrack)
  );
}
