/** Application Information Service **
 * perform version checking etc. here
 * ************************************/
import {
  computed,
  effect,
  inject,
  Injectable,
  isDevMode,
  signal
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { MatIconRegistry } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  Observable,
  Subject,
  finalize,
  firstValueFrom,
  take,
  timeout
} from 'rxjs';

import { InfoService, IndexedDB, AppInfoDef } from './lib/services';
import { isTrackShown, toggleTrackSelection } from './lib/vessel-track';
import {
  resolveTrailSource,
  TrackSource
} from './modules/skstream/track-source';
import { TimedTrack, TrailStamps } from './modules/skstream/track-history';
import {
  MapViewport,
  mapCenterForOffset,
  mapCenterForZoomShift,
  resolvePan
} from './lib/follow-offset';

import {
  AlertDialog,
  ConfirmDialog,
  MessageBarComponent,
  MsgBox
} from './lib/components/dialogs';
import { ErrorListDialog } from './lib/components/dialogs/errorlist-dialog';

import { Convert, SI_BASE_UNIT, TARGET_UNIT } from './lib/convert';
import { serverUnit } from './lib/server-units';
import { APPDATA_CONTEXT, SignalKClient } from 'signalk-client-angular';
import { SKWorkerService } from './modules';

// Package version — single source of truth is package.json, bumped by `npm version`
import { version as PACKAGE_VERSION } from '../../package.json';

import {
  Position,
  ErrorList,
  IAppConfig,
  LineString,
  MultiLineString,
  SKServerUnitPrefs,
  SKPathDisplayUnits
} from './types';

import {
  defaultConfig,
  cleanConfig,
  initData,
  isSavedConfig
} from './app.config';

import { getSvgList } from './modules/icons';
import { HttpErrorResponse } from '@angular/common/http';
import { Extent } from 'ol/extent';
import { GeoUtils } from './lib/geoutils';
import { S57Service } from './modules/map/ol';
import { SplitViewService } from './modules/map/split-view/split-view.service';
import { WorkingCopyStore } from './modules/layouts/working-copy.store';
import {
  LineStyleDash,
  LineStyleDef
} from './modules/settings/components/linestyle-select.component';

/**
 * The `navigation.course.calcValues` paths whose display units the route bar
 * follows. `route.distance` is not a specification path, so the server has no
 * metadata for it; the route's DTG takes the units of `distance`.
 */
export const COURSE_CALC_PATHS = {
  bearingTrue: 'navigation.course.calcValues.bearingTrue',
  bearingMagnetic: 'navigation.course.calcValues.bearingMagnetic',
  crossTrackError: 'navigation.course.calcValues.crossTrackError',
  distance: 'navigation.course.calcValues.distance'
} as const;

/** Options for formatValueForDisplay() and formatValueParts(). */
export interface DisplayOptions {
  /** Signal K path the value came from, for its per-path display unit. */
  path?: string;
  /** 'depth' | 'length' disambiguation for a metre value. */
  category?: string;
  noSymbol?: boolean;
  /** Decimal places (default 1). */
  precision?: number;
  /** Show in this unit instead of the user's preference, as a template
   * view's `{{depth|foot}}` asks. Callers pass only a unit
   * `Convert.targetUnits(sourceUnit)` lists, or the source unit. */
  unit?: SI_BASE_UNIT | TARGET_UNIT;
}

/** Parent Window message */
interface ParentMessage {
  settings?: {
    autoNightMode?: boolean;
  };
  commands?: {
    nightModeEnable?: boolean;
  };
}

// App details
const FSK: AppInfoDef = {
  id: 'freeboard',
  name: 'Freeboard-SK',
  description: `Signal K Chart Plotter.`,
  version: PACKAGE_VERSION,
  url: 'https://github.com/signalk/freeboard-sk',
  logo: './assets/img/app_logo.png'
};

const SERVER_APPDATA_VERSION = '1.0.0';

/**
 * How long a reset waits for each answer from the server, and how long a
 * reload waits for the settings saves under way
 */
const RESET_CLEAR_TIMEOUT_MS = 10000;

@Injectable({ providedIn: 'root' })
export class AppFacade extends InfoService {
  // Signal K API version to use
  public skApiVersion = 2;

  /**Host server details */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public hostDef: any = {
    name: undefined,
    port: undefined,
    ssl: false,
    url: undefined,
    params: {}
  };

  /**
   * Auth token held for this session only: in memory, never written
   * anywhere. It comes from the `token` url param, or from a sign-in to a
   * server other than the one that served the app, which its session cookie
   * cannot reach. Served by the server it talks to, the server's HttpOnly
   * session cookie authenticates every request and stream, so no token is
   * held at all (#1388).
   */
  private sessionToken?: string;

  public readonly CUSTOM_RESOURCES: Array<{
    name: string;
    description: string;
    featureKey: string;
    // false: only report whether the collection exists (default: create it)
    createIfMissing?: boolean;
  }> = [
    {
      name: 'tracks',
      description: 'Freeboard GPX track imports.',
      featureKey: 'resourceTracks'
    },
    {
      // Legacy Overlays: read for adoption as charts (#784), never created.
      // The flag only gates the "Overlays have moved" menu signpost.
      name: 'infolayers',
      description: 'Freeboard map overlays.',
      featureKey: 'infoLayers',
      createIfMissing: false
    },
    {
      name: 'groups',
      description: 'Freeboard resource groups.',
      featureKey: 'resourceGroups'
    }
  ];

  public serverConfig = {
    unitPreferences: signal<SKServerUnitPrefs | undefined>(undefined),
    // Per-path display-unit overrides keyed by Signal K path (server
    // `meta.displayUnits`). Populated from path metadata; consumed by
    // formatValueForDisplay() when a path is supplied.
    pathDisplayUnits: signal<Record<string, SKPathDisplayUnits>>({})
  };

  // controls map zoom limits
  public MAP_ZOOM_EXTENT = {
    min: 2,
    max: 28
  };

  private AudioContext =
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    window.AudioContext || (window as any).webkitAudioContext;
  public audio = { context: new AudioContext() };

  public db: AppDB;

  public watchingSKLogin?: number; // watch interval timer

  // signals
  kioskMode = signal<boolean>(false); // kiosk mode flag
  isLoggedIn = signal<boolean>(false); // logged in to SK Server
  skAuthChange = signal<string | undefined>(undefined); // Signal K cookie change event

  sIsFetching = signal<boolean>(false); // show progress for fetching data from server
  sTrueMagChoice = signal<string>(''); // preferred path True / Magnetic

  // non-persisted UIstate attributes
  uiCtrl = signal<{
    alertList: boolean; // display AlertList
    autopilotConsole: boolean; // display AutopilotConsole
    radarLayer: boolean; // display Radar map Layer; starts from config.radars.overlay
    routeBuilder: boolean; // display BuildRoute
    suppressContextMenu: boolean; // prevent display of context menu
    forceNightMode: boolean; // force setting of night mode
    darkTheme: boolean; // the dark theme is applied (resolved by AppComponent)
  }>({
    alertList: false,
    autopilotConsole: false,
    radarLayer: false,
    routeBuilder: false,
    suppressContextMenu: false,
    forceNightMode: false,
    darkTheme: false
  });

  // persisted UI configuration items
  uiConfig = signal<{
    mapNorthUp: boolean; // map North / Heading Up
    mapMove: boolean; // move map mode
    mapConstrainZoom: boolean; // constrain zoom to chart min/max
    toolbarButtons: boolean; // show toolbar buttons (both left & right)
    invertColor: boolean; // invert feature label text color (for dark backgrounds)
    showCourseData: boolean; // show/hide course data
    showAisTargets: boolean; // show/hide AIS targets
    showNotes: boolean; // show/hide Notes
    autoNightMode: boolean;
  }>({
    mapNorthUp: true,
    mapMove: false,
    mapConstrainZoom: false,
    toolbarButtons: false,
    invertColor: false,
    showCourseData: true,
    showAisTargets: true,
    showNotes: true,
    autoNightMode: true
  });

  // Signal K server feature flags
  featureFlags = signal<{
    anchorApi: boolean;
    autopilotApi: boolean;
    weatherApi: boolean;
    radarApi: boolean;
    notificationApi: boolean;
    resourceGroups: boolean;
    resourceTracks: boolean;
    infoLayers: boolean;
    buddyList: boolean;
    tidalApi: boolean;
    tracksApi: boolean;
    trackStore: boolean;
  }>({
    anchorApi: true, // default true until API is available
    autopilotApi: false,
    weatherApi: false,
    radarApi: false,
    notificationApi: false,
    resourceGroups: false, // ability to store resource groups
    resourceTracks: false, // ability to store track resources
    infoLayers: false, // legacy Overlays collection present (#784 signpost)
    buddyList: false,
    tidalApi: false,
    tracksApi: false, // v2 Track API with a registered provider (#820)
    trackStore: false // Track API holds Freeboard's tracks (lists imports)
  });

  /** Freeboard can store tracks: in the Track API or /resources/tracks. */
  readonly tracksAvailable = computed(
    () => this.featureFlags().resourceTracks || this.featureFlags().trackStore
  );

  /** Where recorded tracks come from; null until detected at connect. */
  trackSource = signal<TrackSource | null>(null);
  /** Emits the per-vessel TRACK picks whenever they change. */
  readonly vesselTrackSelection$ = new Subject<string[]>();

  selfLines = signal<{ cog: LineStyleDef; heading: LineStyleDef }>({
    cog: {
      fill: { color: 'rgba(204, 12, 225, 0.7)' },
      stroke: {
        color: 'rgba(204, 12, 225, 0.7)',
        width: 1,
        lineDash: null
      }
    },
    heading: {
      fill: { color: 'rgba(221, 99, 0, 0.5)' },
      stroke: {
        color: 'rgba(221, 99, 0, 0.5)',
        width: 4,
        lineDash: null
      }
    }
  });
  selfTrail = signal<LineString>([]); // vessel trail from indexedDB
  // when each local trail point was logged (see stampTrailPoint)
  private trailStamps = new TrailStamps();
  selfTrailFromServer = signal<MultiLineString>([]); // vessel trail from server
  /** The server trail as recorded, with each point's time, for answering a tap
   * on the trail (v2 Track API only; null otherwise). */
  selfTrailTimed = signal<{ lines: Position[][]; times: string[][] } | null>(
    null
  );
  /** AIS tracks from the v2 Track API as recorded, with each point's time,
   * keyed by context, for answering a tap on a track. */
  aisTracksTimed = signal<
    Map<string, { lines: Position[][]; times: string[][] }>
  >(new Map());
  mapExtent = signal<Extent>([]); // map viewport extent
  mapViewTopCenter = signal<Position>([0, 0]); // top-centre of viewport (rotation-aware)
  mapViewRightCenter = signal<Position>([0, 0]); // right-centre of viewport (rotation-aware)
  mapViewRotation = signal<number>(0); // OL view rotation in radians, clockwise positive, 0 = north up
  // Current map zoom, mirroring config.map.zoomLevel for consumers that need to
  // react to it (chart display zoom ranges). Seeded from the restored config so
  // it is correct before the first map move.
  mapZoom = signal<number>(0);
  // programmatic map move request (e.g. from a plotter extension). A new
  // object reference each time so the consuming effect always reacts.
  mapMoveRequest = signal<{
    center: Position;
    zoom?: number;
    /** Show it on the active pane of the split view, not the main chart. */
    activePane?: boolean;
    /** The zoom fits something: the split view's pane zooms out to it too. */
    exactZoom?: boolean;
  } | null>(null);

  protected signalk = inject(SignalKClient);
  private worker = inject(SKWorkerService);
  private dialog = inject(MatDialog);
  private snackbar = inject(MatSnackBar);
  private iconReg = inject(MatIconRegistry);
  private dom = inject(DomSanitizer);
  private s57 = inject(S57Service);
  private splitView = inject(SplitViewService);
  private layoutCopy = inject(WorkingCopyStore);

  /**
   * Whether the chart the map buttons act on follows the vessel: the main
   * chart, or the split view's second pane while that pane is active.
   */
  readonly activePaneFollows = computed(() =>
    this.splitView.secondaryActive()
      ? this.splitView.follow()
      : this.uiConfig().mapMove
  );

  constructor() {
    /** Initialise and apply defaults */
    super(FSK);
    this.config = defaultConfig();
    this.data = initData();
    this.suppressPersist = true; //suppress persisting of config until doPostConfigLoad() is complete

    /** initialise IndexedDB and subscribe to events */
    this.db = new AppDB();
    this.db.dbUpdate$.subscribe((res) => {
      if (res.action) {
        switch (res.action) {
          case 'db_init':
            if (res.value) {
              if (this.config.vessels.trail) {
                this.db.getTrail().then((t) => {
                  this.selfTrail.update(() => (t && t.value ? t.value : []));
                });
              }
            }
            break;
          case 'trail_save':
            if (!res.value) {
              this.debug('app.trail.save.error', 'warn');
            }
            break;
        }
      }
    });

    /** Signal K server App config attributes */
    this.signalk.setAppId(FSK.id); // server stored config appId
    this.signalk.setAppVersion(SERVER_APPDATA_VERSION); // server stored app data version

    /** Initialise IconRegistry */
    this.initAppIcons();

    /** sets hostDef, kiosk flag and session token */
    this.parseLaunchUrl();
    this.clearLegacyTokenCookies();

    /** test for launch within iframe */
    if (!this.isTopWindow()) {
      // listen for messages from parent
      window.addEventListener('message', (event) => {
        this.parseMessageFromParent(event);
      });
    }

    /** check for internet connection */
    this.testForInternet();

    /** Load persisted configuration */
    this.loadConfig();
    this.parseLocalConfig();

    // respond to signals
    // the first run only reads the config just loaded: saving it would store
    // the built-in defaults as if the visitor had chosen them
    let uiConfigLoaded = false;
    effect(() => {
      this.uiConfig();
      this.debug(`AppFacade.effect().uiConfig`, this.uiConfig());
      this.config.ui = this.uiConfig();
      if (uiConfigLoaded) {
        this.saveConfigDebounced();
      }
      uiConfigLoaded = true;
    });
    effect(() => {
      this.alignUnitPrefs(this.serverConfig.unitPreferences());
    });
  }

  /**
   * Detemine whether InfoPanel is used to display resource details based
   * on the device screen width.
   */
  public useInfoPanel(): boolean {
    return !this.isNarrowScreen() && this.config.display.preferInfoPanel;
  }

  /** A phone-sized screen, where resource details always open in dialogs. */
  public isNarrowScreen(): boolean {
    return window.matchMedia('(max-width: 760px)').matches;
  }

  /**
   * Retrieve unit preferences from the signal k server
   * Sets serverConfig.unitPreferences signal
   */
  public fetchUnitPrefsFromSKServer() {
    (
      this.signalk.get(
        '/signalk/v1/unitpreferences/active'
      ) as Observable<SKServerUnitPrefs>
    ).subscribe({
      next: (res) => {
        this.serverConfig.unitPreferences.set(res);
        this.refreshPathDisplayUnits();
      },
      error: () => {
        this.debug('No server unit preferences...using fallback!');
      }
    });
  }

  /**
   * True-wind path used as the per-path display-unit cache key and lookup. Shared
   * with display consumers (e.g. the vessel popover) so the key always matches.
   */
  public twsDisplayUnitPath(): string {
    return this.config.units.preferredPaths.tws ?? 'environment.wind.speedTrue';
  }

  /**
   * Paths whose per-path display-unit override (`meta.displayUnits`) Freeboard
   * honors so they can display in a different unit than their category preset:
   * wind speed (#304; the true-wind path is the user's preferred TWS path) and
   * the course values in the route bar (#1542).
   */
  private displayUnitPaths(): string[] {
    return [
      this.twsDisplayUnitPath(),
      'environment.wind.speedApparent',
      ...Object.values(COURSE_CALC_PATHS)
    ];
  }

  /**
   * Refresh the per-path display-unit cache from the server. Only applied when
   * the user has opted into server unit preferences; otherwise the cache is
   * cleared so display falls back to the category preset.
   */
  public refreshPathDisplayUnits() {
    if (!this.config.units.useServerPrefs) {
      this.serverConfig.pathDisplayUnits.set({});
      return;
    }
    this.displayUnitPaths().forEach((path) => this.fetchPathDisplayUnits(path));
  }

  /**
   * Fetch a path's per-path display-unit override (`meta.displayUnits`) from the
   * server and cache it. Paths with no published override are left uncached and
   * fall back to the category preset.
   */
  public fetchPathDisplayUnits(path: string) {
    const p = path.split('.').join('/');
    this.signalk.get(`/signalk/v1/api/vessels/self/${p}/meta`).subscribe({
      next: (meta: { displayUnits?: SKPathDisplayUnits }) => {
        // Re-check useServerPrefs: it may have been turned off while this
        // request was in flight (a stale response must not re-add an override).
        if (
          this.config.units.useServerPrefs &&
          meta?.displayUnits?.targetUnit
        ) {
          this.setPathDisplayUnits(path, meta.displayUnits);
        } else {
          this.clearPathDisplayUnits(path);
        }
      },
      error: () => {
        this.debug(`No display units for path: ${path}`);
        this.clearPathDisplayUnits(path);
      }
    });
  }

  /**
   * Process message from parent window to respond to configuration
   * requests
   * @param data MessageEvent data from parent
   */
  parseMessageFromParent(event: MessageEvent<ParentMessage>) {
    // trust only the origin that served the app, never the (url-supplied)
    // hostDef, which a crafted link controls
    if (isDevMode() || event.origin === window.location.origin) {
      this.debug('parseMessageFromParent()', event.origin, event.data);
      const { settings, commands } = event.data;
      if (!settings && !commands) {
        this.debug('parseMessageFromParent() - invalid data!');
        return;
      }

      if (typeof settings?.autoNightMode === 'boolean') {
        // set auto night mode
        this.config.display.nightMode = settings.autoNightMode;
        this.uiConfig.update((current) => {
          return Object.assign({}, current, {
            autoNightMode: this.config.display.nightMode
          });
        });
      }

      if (typeof commands?.nightModeEnable === 'boolean') {
        // force dimming the display
        this.uiCtrl.update((current) => {
          return Object.assign({}, current, {
            forceNightMode: commands.nightModeEnable
          });
        });
      }
    } else {
      // We don't trust the sender of this message?
      this.debug('parseMessageFromParent() - untrusted origin!', event.origin);
      return;
    }
  }

  /** Parse, clean loaded config */
  private parseLocalConfig() {
    cleanConfig(this.config, this.hostDef.params);
    this.s57.init(this.config.map.s57Options);
    this.doPostConfigLoad();
  }

  // line dash style helpers
  get lineDashMap() {
    return new Map([
      ['none', 'none'],
      ['short', '2 2'],
      ['medium', '4 4'],
      ['long', '8 4'],
      ['alt', '8 4 2 4']
    ]);
  }

  // line dash style format helpers
  // A style this release doesn't know, saved by a later one, draws solid.
  formatLineDashArray(value: LineStyleDash): number[] | null {
    const pattern = this.lineDashMap.get(value);
    return !pattern || pattern === 'none'
      ? null
      : pattern.split(' ').map((i) => Number(i));
  }

  /** Initialise and raise "settings$.load" event */
  private doPostConfigLoad() {
    // this screen keeps its own widgets, whatever the loaded settings hold
    this.layoutCopy.overlay(this.config);
    // initialise signals
    this.uiConfig.update(() => this.config.ui);
    Object.assign(this.config.radars, this.radarChoicesWhileLoading);
    this.uiCtrl.update((current) =>
      Object.assign({}, current, {
        radarLayer: this.config.radars.overlay,
        // closed, so turning the setting back on doesn't reopen it unasked
        autopilotConsole:
          current.autopilotConsole && this.config.display.autopilotConsole
      })
    );
    if (this.config.vessels.fixedLocationMode) {
      this.data.vessels.self.position = [
        ...this.config.vessels.fixedPosition
      ] as Position;
      this.data.vessels.showSelf = true;
      this.config.map.center = [...this.config.vessels.fixedPosition];
    }

    this.selfLines.update(() => {
      const c = {
        cog: {
          fill: { color: this.config.vessels.selfLines.cog.color },
          stroke: {
            color: this.config.vessels.selfLines.cog.color,
            width: this.config.vessels.selfLines.cog.weight,
            lineDash: this.formatLineDashArray(
              this.config.vessels.selfLines.cog.dash
            )
          }
        },
        heading: {
          fill: { color: this.config.vessels.selfLines.heading.color },
          stroke: {
            color: this.config.vessels.selfLines.heading.color,
            width: this.config.vessels.selfLines.heading.weight,
            lineDash: this.formatLineDashArray(
              this.config.vessels.selfLines.heading.dash
            )
          }
        }
      };
      return c;
    });

    this.sTrueMagChoice.set(this.config.units.headingAttribute);
    this.s57.setOptions(this.config.map.s57Options);
    this.mapZoom.set(this.config.map.zoomLevel);

    // emit settings$.ready
    this.debug(`doPostConfigLoad(): emit config$.ready`);
    this.emitConfigEvent('ready');
    this.suppressPersist = false; // allow persisting of config.
  }

  /**
   * Retrieve and apply the user's saved config from the server. Without one,
   * neither on the server nor in this browser, the server's global default
   * config (applicationData `global`, written by an admin) applies, so a
   * server can preset what a first-time visitor sees.
   */
  public async loadUserConfigfromServer(): Promise<boolean> {
    // connecting and logging in can each start a load; only the latest applies
    const load = ++this.configLoads;
    this.configLoading = true;
    try {
      return await this.loadConfigFromServer(load);
    } finally {
      if (load === this.configLoads) {
        this.configLoading = false;
        this.radarChoicesWhileLoading = {};
        this.startConfigKnown = true;
        if (this.configSavePending) {
          this.saveConfig();
        }
      }
    }
  }

  private configLoads = 0;

  private async loadConfigFromServer(load: number): Promise<boolean> {
    const loggedIn = await new Promise<boolean>((resolve) => {
      this.signalk.isLoggedIn().subscribe({
        next: (r: boolean) => resolve(r),
        error: () => {
          this.debug('loadUserConfigfromServer(): Error fetching loginStatus!');
          resolve(false);
        }
      });
    });
    if (load !== this.configLoads) {
      return false;
    }
    this.isLoggedIn.set(loggedIn);
    if (loggedIn) {
      const demo = await this.readDemoMode(load);
      if (demo === 'stale') {
        return false;
      }
      // without knowing, saving to the account could overwrite a shared one
      this.userConfigUnreadable = demo === 'unreadable';
      if (demo === 'unreadable') {
        return false;
      }
      this.demoMode = demo;
    }
    if (loggedIn && !this.isDemoMode()) {
      this.debug(
        'loadUserConfigfromServer(): Is authenticated. Fetching config from SK Server...'
      );
      const user = await this.applyServerConfig(APPDATA_CONTEXT.USER, load);
      if (user === 'stale') {
        return false;
      }
      this.userConfigUnreadable = user === 'unreadable';
      if (user === 'applied') {
        return true;
      }
      // the user may have settings the server could not hand out just now,
      // which the global defaults must not replace
      if (user === 'unreadable') {
        return false;
      }
    } else {
      this.debug('loadUserConfigfromServer(): Not authenticated to SK Server!');
    }
    if (this.hasStoredConfig) {
      return false;
    }
    this.debug('loadUserConfigfromServer(): Fetching global default config...');
    return (
      (await this.applyServerConfig(APPDATA_CONTEXT.GLOBAL, load)) === 'applied'
    );
  }

  /**
   * Whether the server's global default config puts Freeboard in demo mode,
   * where everyone shares one login: the account's settings are then neither
   * loaded nor saved, and each browser keeps its own.
   */
  private async readDemoMode(
    load: number
  ): Promise<boolean | 'unreadable' | 'stale'> {
    const demo = await this.readGlobalDemoMode();
    return load === this.configLoads ? demo : 'stale';
  }

  private readGlobalDemoMode(
    limitMs?: number
  ): Promise<boolean | 'unreadable'> {
    const request = this.signalk.appDataGet(
      '/',
      APPDATA_CONTEXT.GLOBAL
    ) as Observable<{ display?: { demoMode?: unknown } }>;
    return firstValueFrom(
      limitMs === undefined ? request : request.pipe(timeout(limitMs))
    ).then(
      (global) => global?.display?.demoMode === true,
      (error: unknown) => {
        // a server that serves no global defaults cannot ask for demo mode
        if (error instanceof HttpErrorResponse && error.status === 404) {
          return false;
        }
        console.info(
          'applicationData: Unable to retrieve global settings from server!'
        );
        return 'unreadable';
      }
    );
  }

  private isDemoMode(): boolean {
    return this.demoMode;
  }

  private demoMode = false;

  /** Fetch a config stored on the server and apply it if it is a saved one */
  private applyServerConfig(
    context: APPDATA_CONTEXT,
    load: number
  ): Promise<'applied' | 'none' | 'unreadable' | 'stale'> {
    return new Promise((resolve) => {
      (
        this.signalk.appDataGet('/', context) as Observable<IAppConfig>
      ).subscribe({
        next: (serverSettings) => {
          if (load !== this.configLoads) {
            resolve('stale');
            return;
          }
          if (!isSavedConfig(serverSettings)) {
            resolve('none');
            return;
          }
          cleanConfig(serverSettings, this.hostDef.params);
          this.config = serverSettings;
          this.doPostConfigLoad();
          this.alignUnitPrefs(this.serverConfig.unitPreferences());
          this.startConfigKnown = true;
          this.saveConfig();
          // what the visitor changes from here on is theirs, even on a later login
          this.hasStoredConfig = true;
          resolve('applied');
        },
        error: () => {
          console.info(
            `applicationData: Unable to retrieve ${context} settings from server!`
          );
          resolve(load === this.configLoads ? 'unreadable' : 'stale');
        }
      });
    });
  }

  /** Per-path display units already warned about as unusable (path|unit). */
  private invalidDisplayUnits = new Set<string>();

  /**
   * Returns the per-path display-unit override for a Signal K path, or undefined
   * when the server has published none for it.
   */
  public getPathDisplayUnits(path: string): SKPathDisplayUnits | undefined {
    return this.serverConfig.pathDisplayUnits()[path];
  }

  /**
   * Store the per-path display-unit override for a Signal K path (from the path's
   * `meta.displayUnits`).
   */
  public setPathDisplayUnits(path: string, displayUnits: SKPathDisplayUnits) {
    this.serverConfig.pathDisplayUnits.update((m) => ({
      ...m,
      [path]: displayUnits
    }));
  }

  /**
   * Remove the cached per-path display-unit override for a Signal K path, so it
   * reverts to the category preset.
   */
  public clearPathDisplayUnits(path: string) {
    this.serverConfig.pathDisplayUnits.update((m) => {
      if (!(path in m)) return m;
      const next = { ...m };
      delete next[path];
      return next;
    });
  }

  /**
   * Align server unit prefernce settings with FB units config.
   */
  public alignUnitPrefs(units: SKServerUnitPrefs | undefined) {
    if (!this.config.units.useServerPrefs) return;
    this.debug('Aligning Unit preferences from server:', units);
    if (!units?.categories) {
      this.debug('No Unit preferences available!');
      return;
    }
    if (units.categories.speed) {
      this.config.units.speed =
        serverUnit(units, 'speed') ?? this.config.units.speed;
      Convert.setSymbol(
        units.categories.speed.targetUnit as TARGET_UNIT,
        units.categories.speed.symbol
      );
    }
    if (units.categories.temperature) {
      this.config.units.temperature =
        serverUnit(units, 'temperature') ?? this.config.units.temperature;

      Convert.setSymbol(
        units.categories.temperature.targetUnit as TARGET_UNIT,
        units.categories.temperature.symbol
      );
    }

    if (units.categories.distance) {
      this.config.units.distance =
        serverUnit(units, 'distance') ?? this.config.units.distance;

      Convert.setSymbol(
        units.categories.distance.targetUnit as TARGET_UNIT,
        units.categories.distance.symbol
      );
    }

    if (units.categories.depth) {
      this.config.units.depth =
        serverUnit(units, 'depth') ?? this.config.units.depth;

      Convert.setSymbol(
        units.categories.depth.targetUnit as TARGET_UNIT,
        units.categories.depth.symbol
      );
    }

    if (units.categories.length) {
      this.config.units.length =
        serverUnit(units, 'length') ?? this.config.units.length;

      Convert.setSymbol(
        units.categories.length.targetUnit as TARGET_UNIT,
        units.categories.length.symbol
      );
    }
  }

  /** Initialises Material IconRegistry with custom icons */
  private initAppIcons() {
    getSvgList().forEach((s: { id: string; path: string }) => {
      this.iconReg.addSvgIcon(
        s.id,
        this.dom.bypassSecurityTrustResourceUrl(s.path)
      );
    });
    // UI icons: registered here, not in getSvgList(), which is also the set of
    // built-in map symbols.
    this.iconReg.addSvgIcon(
      'bearing-distance',
      this.dom.bypassSecurityTrustResourceUrl(
        './assets/img/bearing-distance.svg'
      )
    );
  }

  /**
   * Parse the launch url and set hostDef & kiosk flag
   * @param loc location to parse (defaults to window.location)
   */
  private parseLaunchUrl(
    loc: Pick<
      Location,
      'search' | 'hostname' | 'protocol' | 'port'
    > = window.location
  ) {
    // process url params
    if (loc.search) {
      const p = loc.search.slice(1).split('&');
      p.forEach((i: string) => {
        const a = i.split('=');
        this.hostDef.params[a[0]] = a.length > 1 ? a[1] : null;
      });
    }

    // host name
    this.hostDef.name =
      typeof this.hostDef.params?.host !== 'undefined'
        ? this.hostDef.params.host
        : loc.hostname;

    this.hostDef.ssl = loc.protocol === 'https:';

    this.hostDef.port =
      typeof this.hostDef.params.port !== 'undefined'
        ? parseInt(this.hostDef.params.port)
        : parseInt(loc.port);

    // if no port specified then set to 80 | 443
    this.hostDef.port = isNaN(this.hostDef.port)
      ? this.hostDef.ssl
        ? 443
        : 80
      : this.hostDef.port;

    this.hostDef.url = `${this.hostDef.ssl ? 'https:' : 'http:'}//${
      this.hostDef.name
    }:${this.hostDef.port}`;

    // update kiosk flag
    this.kioskMode.update(() => {
      const k = typeof this.hostDef.params.kiosk !== 'undefined' ? true : false;
      return k;
    });

    //** token from url params applies to this session only (never persisted)
    if (typeof this.hostDef.params.token !== 'undefined') {
      this.setAuthToken(this.hostDef.params.token);
    }

    this.debug('host:', this.hostDef);
  }

  /** Test for / Warn if no Internet connection */
  private testForInternet() {
    window
      .fetch('https://tile.openstreetmap.org')
      .then(() => {
        console.info('Internet connection detected.');
      })
      .catch(() => {
        console.warn('No Internet connection detected!');
        const mapsel = this.config.selections.charts;
        if (mapsel.includes('openstreetmap') || mapsel.includes('openseamap')) {
          if (!this.kioskMode()) {
            this.showAlert(
              'Internet Map Service Unavailable: ',
              `Unable to display Open Street / Sea Maps!\n
              Please check your Internet connection or select maps from the local network.\n
              `
            );
          }
        }
      });
  }

  /** returns true if not embedded (is top window)*/
  public isTopWindow(): boolean {
    try {
      return window.self === window.top;
    } catch {
      return false;
    }
  }

  /**
   * Hold a token for this session (null = drop it). The token stays in
   * memory only and is presented explicitly on requests and streams.
   * @param value token issued by the server at hostDef.url
   */
  setAuthToken(value: string | null) {
    this.holdToken(value ?? undefined);
    if (!value) {
      this.isLoggedIn.set(false);
    }
  }

  /**
   * Apply the token a sign-in returned. Served by that server, the session
   * cookie the same response set carries the login, so no token is kept,
   * and a `token` url param is dropped: presented explicitly, it would
   * outrank the new session on the stream. Pointed at another server, which
   * the cookie cannot reach, the token is held for this session only, so a
   * reload asks to sign in again.
   */
  applyLoginToken(token: string) {
    this.holdToken(this.isServedByHost() ? undefined : token);
  }

  /**
   * Sign out: the server ends its session and clears its cookie, which signs
   * out every app using it, and any token held for this session is dropped.
   */
  signOut() {
    // sent now, while any held token can still go with the request
    const done = this.signalk.logout();
    this.holdToken(undefined);
    done.pipe(take(1)).subscribe((signedOut) => {
      if (signedOut) {
        this.isLoggedIn.set(false);
        return;
      }
      // not taken: ask the server, and leave the state as it is when the
      // server can't be asked either
      this.signalk
        .getLoginStatus()
        .pipe(take(1))
        .subscribe({
          next: (r: { status?: string }) =>
            this.isLoggedIn.set(r?.status === 'loggedIn'),
          error: () => this.debug('signOut: login status not available')
        });
    });
  }

  private holdToken(value: string | undefined) {
    this.sessionToken = value;
    // the client takes null as no token, though its setter is typed string
    this.signalk.authToken = (value ?? null)!;
    this.worker.postMessage({
      cmd: 'auth',
      options: {
        token: value ?? null
      }
    });
  }

  /** Start watching for change in skLoginInfo cookie */
  watchSKLogin() {
    if (this.watchingSKLogin) return;
    this.watchingSKLogin = window.setInterval(() => {
      const currentCookie = this.getLoginInfoCookie(document.cookie);
      this.skAuthChange.set(currentCookie);
    }, 2000);
  }

  /**
   * Return the token to present explicitly to the server at hostDef.url:
   * the one held for this session, if any. Undefined when the server's
   * session cookie carries authentication.
   */
  getFBToken(): string | undefined {
    return this.sessionToken;
  }

  /**
   * The user signed in when the settings were loaded; null until the first
   * load. A save never stores these settings in another user's account.
   */
  settingsUser: string | undefined | null = null;

  /**
   * The user the server's session is signed in as, from its skLoginInfo
   * cookie. That cookie belongs to the server that served the app, so it
   * says nothing about another server named by the `host` param.
   */
  signedInUser(): string | undefined {
    if (!this.isServedByHost()) {
      return undefined;
    }
    const info = this.getLoginInfoCookie(document.cookie);
    if (!info) {
      return undefined;
    }
    try {
      const login = JSON.parse(decodeURIComponent(info)) as {
        status?: string;
        user?: string;
      };
      return login.status === 'loggedIn' ? login.user : undefined;
    } catch {
      return undefined;
    }
  }

  /** whether the server at hostDef.url is the one that served the app */
  private isServedByHost(): boolean {
    return this.hostDef.url === this.servingOrigin();
  }

  /** origin the app was served from, in hostDef.url form (explicit port) */
  private servingOrigin(): string {
    const loc = window.location;
    const ssl = loc.protocol === 'https:';
    const port = loc.port ? parseInt(loc.port) : ssl ? 443 : 80;
    return `${ssl ? 'https:' : 'http:'}//${loc.hostname}:${port}`;
  }

  /**
   * Remove the token cookies earlier versions wrote: script-readable copies
   * of the token that the server's session cookie now replaces.
   */
  private clearLegacyTokenCookies() {
    for (const name of ['sktoken', 'sktokenhost']) {
      document.cookie = `${name}=; SameSite=Strict; max-age=0`;
    }
  }

  /** return the server's skLoginInfo cookie */
  private getLoginInfoCookie(cookies: string): string | undefined {
    if (!cookies) {
      return undefined;
    }
    const tk = new Map<string, string>();
    cookies.split(';').forEach((i) => {
      const c = i.trim().split('=');
      tk.set(c[0], c[1]);
    });
    return tk.get('skLoginInfo');
  }

  /** return True / Magenetic preference */
  get useMagnetic(): boolean {
    return this.config.units.headingAttribute === 'navigation.headingMagnetic'
      ? true
      : false;
  }

  /** Record when a point was added to the local trail, so a tap on the
   * trail can say when the vessel was there. The time belongs to the logged
   * point itself (see TrailStamps), kept beside the trail rather than in it:
   * the trail is persisted and rewritten in several places, and a point
   * restored without a time simply has none. */
  stampTrailPoint(pt: Position, time?: string) {
    this.trailStamps.stamp(
      pt,
      time ||
        this.data.vessels.self?.positionTimestamp ||
        new Date().toISOString()
    );
  }

  /** The local trail as drawn, with the time each point was logged. */
  localTrailTimed(): TimedTrack {
    return this.trailStamps.timed(this.selfTrail());
  }

  /** add point to self vessel track */
  addToSelfTrail(pt: Position) {
    this.selfTrail.update((current) => {
      if (current.length === 0) {
        return current;
      }
      const lastPoint = current.slice(-1)[0];
      if (pt[0] === lastPoint[0] && pt[1] === lastPoint[1]) {
        return current;
      }
      this.stampTrailPoint(pt);
      const st = ([] as Position[]).concat(current);
      st.push(pt);
      return st;
    });
  }

  /** Whether the AIS vessel's individual track is displayed (session-only) */
  isVesselTrackShown(id: string): boolean {
    return isTrackShown(this.data.vessels.showTrack, id);
  }

  /** Toggle display of an AIS vessel's individual track on the map (session-only) */
  toggleVesselTrack(id: string) {
    this.data.vessels.showTrack = toggleTrackSelection(
      this.data.vessels.showTrack,
      id
    );
    this.vesselTrackSelection$.next(this.data.vessels.showTrack);
  }

  /** Whether the own-vessel trail should come from the server: the trail
   * source setting resolved against what the server can supply. */
  serverTrailWanted(): boolean {
    return (
      resolveTrailSource(
        this.config.vessels.trailSource,
        this.trackSource()
      ) === 'server'
    );
  }

  /**
   * The viewport an offset is measured against, or null until the map has
   * reported an extent — the viewport signals hold [0, 0] until then, which
   * would size the offset against the distance to null island.
   */
  private mapViewport(rotation?: number): MapViewport | null {
    if (!this.mapExtent().length) {
      return null;
    }
    return {
      halfWidth: GeoUtils.distanceTo(
        this.config.map.center as Position,
        this.mapViewRightCenter()
      ),
      halfHeight: GeoUtils.distanceTo(
        this.config.map.center as Position,
        this.mapViewTopCenter()
      ),
      // mapViewRotation() is only written on move-end, so it lags a rotation the
      // caller is applying in this same render; `rotation` lets it pass that
      // pending value in. See calcMapCenter().
      rotation: rotation ?? this.mapViewRotation()
    };
  }

  /** Calculate the position to center the map.
   * @param applyOffset false to centre the vessel exactly, ignoring the
   * configured vessel centre offset.
   * @param zoomShift zoom levels about to be applied; when non-zero the centre is
   * computed for the post-zoom viewport so the offset stays fixed on screen
   * through the zoom rather than snapping back after it.
   * @param rotation the view rotation the centre should be resolved against,
   * for a caller that is applying a new rotation in the same render as this
   * centre. Omitted, the last rotation move-end reported is used — which is a
   * frame behind in heading-up, leaving the vessel rotated off its screen-fixed
   * spot by the per-update heading change (#715).
   */
  calcMapCenter(
    applyOffset = true,
    zoomShift = 0,
    rotation?: number
  ): Position {
    const position = this.data.vessels.active.position;
    // nothing to follow until the vessel reports a position: stay put
    if (!position) {
      return this.config.map.center;
    }
    const offset = this.config.map.centerOffset;
    const viewport =
      applyOffset && (offset.x || offset.y) ? this.mapViewport(rotation) : null;
    if (!viewport) {
      return position;
    }
    return zoomShift
      ? mapCenterForZoomShift(position, viewport, offset, zoomShift)
      : mapCenterForOffset(position, viewport, offset);
  }

  /**
   * Resolve a settled follow-mode pan.
   * @returns 'release' when the vessel was dragged off screen (the caller drops
   * follow mode), 'adopted' when a new screen-fixed offset was stored, or
   * 'unchanged' when nothing needs persisting.
   */
  applyPanGesture(mapCenter: Position): 'release' | 'adopted' | 'unchanged' {
    const viewport = this.mapViewport();
    const position = this.data.vessels.active.position;
    if (!viewport || !position) {
      return 'unchanged';
    }
    const outcome = resolvePan(position, mapCenter, viewport);
    if (outcome.action === 'release') {
      return 'release';
    }
    if (outcome.action === 'ignore') {
      return 'unchanged';
    }
    const current = this.config.map.centerOffset;
    if (outcome.offset.x === current.x && outcome.offset.y === current.y) {
      return 'unchanged';
    }
    this.config.map.centerOffset = outcome.offset;
    return 'adopted';
  }

  /**
   * Set once the server has been asked for the config to start from. Saving
   * before then would store the built-in defaults in this browser, which then
   * count as the visitor's own and keep the server's global defaults out.
   */
  private startConfigKnown = false;

  /**
   * Set while the logged-in user's server settings could not be read: saving
   * this browser's config to the server then would overwrite them.
   */
  private userConfigUnreadable = false;

  /**
   * A save was asked for before the start config was known, or while a
   * settings load was under way: saving then could store settings the load
   * is about to replace, over the user's own ones on the server.
   */
  private configSavePending = false;

  /**
   * The settings in use are the user's own: the start config is known and no
   * settings load is under way.
   */
  get configReady(): boolean {
    return this.startConfigKnown && !this.configLoading;
  }

  private resettingConfig = false;
  private reset?: Promise<boolean>;

  /**
   * Drop the settings saved in this browser, and the logged-in user's on the
   * server outside demo mode, then start afresh: the server's global defaults apply as on a
   * first visit, the built-in defaults when it has none. Resolves false, with
   * nothing dropped, when the server does not clear the user's settings,
   * since those would come back on the next start.
   */
  public resetToServerDefaults(): Promise<boolean> {
    this.reset ??= this.runReset().finally(() => (this.reset = undefined));
    return this.reset;
  }

  private async runReset(): Promise<boolean> {
    this.resettingConfig = true;
    this.cancelDebouncedSave();
    const loggedIn = await this.askLoggedIn();
    // a shared demo account keeps its settings; only this browser resets
    const demo = loggedIn
      ? await this.readGlobalDemoMode(RESET_CLEAR_TIMEOUT_MS)
      : false;
    const stored =
      loggedIn && demo === false ? await this.userConfigStored() : false;
    if (
      loggedIn === undefined ||
      demo === 'unreadable' ||
      stored === undefined ||
      (stored && !(await this.clearServerConfig()))
    ) {
      this.resettingConfig = false;
      // the saves held back while the reset ran, and the debounced one it cancelled
      this.saveConfig();
      return false;
    }
    this.clearConfig();
    // resettingConfig stays set, so the reload saves nothing back
    void this.restartApp();
    return true;
  }

  /**
   * Asked afresh: a reset may run before the start-up login check answered.
   * The login status request itself, as `isLoggedIn()` reads a failure as
   * logged out, and a logged-in user's settings would then stay on the server.
   */
  private askLoggedIn(): Promise<boolean | undefined> {
    return firstValueFrom(
      this.signalk.getLoginStatus().pipe(timeout(RESET_CLEAR_TIMEOUT_MS))
    ).then(
      (status: { status?: string }) => status?.status === 'loggedIn',
      () => undefined
    );
  }

  /**
   * Whether the logged-in user has settings stored on the server, read once
   * the save under way has landed, as it may store some. A read-only user
   * cannot clear them, so a reset that finds none skips the clear. Settings
   * that cannot be read may exist, so they count as stored. Undefined when
   * the save under way does not land within the time limit.
   */
  private async userConfigStored(): Promise<boolean | undefined> {
    if (!(await this.serverSaveSettledWithin(RESET_CLEAR_TIMEOUT_MS))) {
      return undefined;
    }
    return firstValueFrom(
      (
        this.signalk.appDataGet(
          '/',
          APPDATA_CONTEXT.USER
        ) as Observable<IAppConfig>
      ).pipe(timeout(RESET_CLEAR_TIMEOUT_MS))
    ).then(isSavedConfig, () => true);
  }

  /**
   * Sent as a server save, once the save under way has landed, so no save
   * can overtake it either way: a save after a failed reset goes out only
   * when the clear has settled, even one that outlasts the time limit.
   */
  private clearServerConfig(): Promise<boolean> {
    return new Promise((resolve) => {
      let abandoned = false;
      const limit = setTimeout(() => {
        abandoned = true;
        resolve(false);
      }, RESET_CLEAR_TIMEOUT_MS);
      const settle = (cleared: boolean) => {
        clearTimeout(limit);
        resolve(cleared);
      };
      void this.serverSaveSettled().then(() => {
        if (abandoned) {
          return;
        }
        const request = this.signalk.appDataSet('/', {});
        if (!request) {
          settle(false);
          return;
        }
        this.serverSave = 'busy';
        request.pipe(finalize(() => this.serverSaveFinished())).subscribe({
          next: () => settle(true),
          error: () => settle(false),
          complete: () => settle(false)
        });
      });
    });
  }

  /**
   * Reload Freeboard so every part starts from the settings now in force.
   * A logged-in user's settings come back from the server, so a change made
   * just before must reach it first: a debounced save runs now, and the
   * reload waits for the server save under way, one queued behind it, and a
   * debounced save started while it waits. A server that does not answer
   * holds the reload up to the time limit, and a failed save never stops it.
   *
   * A change made while a settings load runs is held until the load ends
   * (see saveConfig()), so a reload during a load does not wait for it.
   */
  async restartApp(): Promise<void> {
    const deadline = Date.now() + RESET_CLEAR_TIMEOUT_MS;
    try {
      for (;;) {
        if (this.cancelDebouncedSave()) {
          this.saveConfig();
        }
        const left = deadline - Date.now();
        if (this.serverSave === 'idle' || left <= 0) {
          break;
        }
        await this.serverSaveSettledWithin(left);
      }
    } finally {
      this.reloadPage();
    }
  }

  /** Apart from restartApp() so a spec can stand in for it */
  reloadPage() {
    window.location.reload();
  }

  /** overloaded saveConfig() */
  override saveConfig() {
    if (this.resettingConfig) {
      return;
    }
    // this screen's widgets are put back over the settings a load brings, so
    // a change made while one runs must be in the working copy already
    this.layoutCopy.snapshot(this.config);
    if (!this.startConfigKnown || this.configLoading) {
      this.debug('saveConfig: settings still loading, saved once they are.');
      this.configSavePending = true;
      return;
    }
    this.configSavePending = false;
    super.saveConfig();
    this.saveConfigToServer();
  }

  /**
   * One save to the server at a time: two requests in flight can land in
   * either order, and an older config landing last would undo the newer one.
   */
  private serverSave: 'idle' | 'busy' | 'again' = 'idle';
  private serverSaveIdle: Array<() => void> = [];

  private serverSaveSettled(): Promise<void> {
    return this.serverSave === 'idle'
      ? Promise.resolve()
      : new Promise((settled) => this.serverSaveIdle.push(settled));
  }

  /** Whether the server save under way settles within `ms` */
  private async serverSaveSettledWithin(ms: number): Promise<boolean> {
    let limit: ReturnType<typeof setTimeout> | undefined;
    const settled = await Promise.race([
      this.serverSaveSettled().then(() => true),
      new Promise<false>((resolve) => {
        limit = setTimeout(() => resolve(false), ms);
      })
    ]);
    clearTimeout(limit);
    return settled;
  }

  private saveConfigToServer() {
    if (!this.isLoggedIn() || this.userConfigUnreadable || this.isDemoMode()) {
      return;
    }
    // the session can move to another user between two login polls; these
    // settings are not theirs, so prompt the reload instead of saving
    const user = this.signedInUser();
    if (user && this.settingsUser != null && user !== this.settingsUser) {
      this.debug('saveConfig: signed in as another user; not saved.');
      this.skAuthChange.set(this.getLoginInfoCookie(document.cookie));
      return;
    }
    if (this.serverSave !== 'idle') {
      this.serverSave = 'again';
      return;
    }
    const request = this.signalk.appDataSet('/', this.config);
    if (!request) {
      return;
    }
    this.serverSave = 'busy';
    request.pipe(finalize(() => this.serverSaveFinished())).subscribe({
      next: () => this.debug('saveConfig: config saved to server.'),
      error: () => this.debug('saveConfig: Cannot save config to server!')
    });
  }

  private serverSaveFinished() {
    const again = this.serverSave === 'again';
    this.serverSave = 'idle';
    // through saveConfig(), which holds it while a settings load runs
    if (again) {
      this.saveConfig();
    }
    if (this.serverSave === 'idle') {
      this.serverSaveIdle.splice(0).forEach((settled) => settled());
    }
  }

  private saveCfgTimer?: ReturnType<typeof setTimeout>;
  /** Debounced saveConfig — collapses a flurry of saves (e.g. repeated map
   * pans or rapid UI toggles) into a single localStorage write + server PUT. */
  saveConfigDebounced(ms = 1000) {
    clearTimeout(this.saveCfgTimer);
    this.saveCfgTimer = setTimeout(() => {
      this.saveCfgTimer = undefined;
      this.saveConfig();
    }, ms);
  }

  /** Cancel the debounced save; true when one was waiting to run */
  private cancelDebouncedSave(): boolean {
    const pending = this.saveCfgTimer !== undefined;
    clearTimeout(this.saveCfgTimer);
    this.saveCfgTimer = undefined;
    return pending;
  }

  private configLoading = false;

  /**
   * Radar choices made before the server settings are known, or while they
   * load, are the user's latest ones, which the settings arriving after them
   * must not undo.
   */
  private radarChoicesWhileLoading: Partial<IAppConfig['radars']> = {};

  /** Keep a radar choice through a settings load that is under way */
  keepRadarChoice(choice: Partial<IAppConfig['radars']>) {
    if (!this.startConfigKnown || this.configLoading) {
      Object.assign(this.radarChoicesWhileLoading, choice);
    }
  }

  /** Show or hide the radar picture on the chart. The choice is saved, so a
   *  screen that reloads unattended (a kiosk after a restart) shows the radar
   *  again once it transmits. */
  showRadarOverlay(show: boolean) {
    this.keepRadarChoice({ overlay: show });
    if (this.uiCtrl().radarLayer !== show) {
      this.uiCtrl.update((current) =>
        Object.assign({}, current, { radarLayer: show })
      );
    }
    if (this.config.radars.overlay !== show) {
      this.config.radars.overlay = show;
      this.saveConfig();
    }
  }

  /** show Help at specified anchor */
  showHelp(anchor?: string) {
    const url = `./assets/help/index.html${anchor ? '#' + anchor : ''}`;
    window.open(url, 'help');
  }

  // ** display MsgBox dialog
  showMsgBox(title: string, message: string, btn?: string) {
    return this.dialog
      .open(MsgBox, {
        disableClose: false,
        data: {
          message: message,
          title: title,
          buttonText: btn
        }
      })
      .afterClosed();
  }

  /** display alert dialog
   * @param checkText optional check box text; the dialog then closes with
   * `{ checked }` (or undefined when dismissed without the button) */
  showAlert(title: string, message: string, btn?: string, checkText?: string) {
    return this.dialog
      .open(AlertDialog, {
        disableClose: false,
        data: {
          message: message,
          title: title,
          buttonText: btn,
          checkText: checkText
        }
      })
      .afterClosed();
  }

  /** display error list dialog */
  showErrorList(errList: ErrorList, btn?: string) {
    return this.dialog
      .open(ErrorListDialog, {
        disableClose: false,
        data: {
          errorList: errList,
          buttonText: btn
        }
      })
      .afterClosed();
  }

  /** display message bar */
  /** Show a message at the bottom of the screen. With `action`, it offers a
   *  button of that label; the returned ref's onAction() emits when pressed. */
  showMessage(
    message: string,
    sound = false,
    duration = 5000,
    action?: string
  ) {
    return this.snackbar.openFromComponent(MessageBarComponent, {
      duration: duration,
      data: { message: message, sound: sound, action }
    });
  }

  /** display confirm dialog */
  showConfirm(
    message: string,
    title: string,
    btn1?: string,
    btn2?: string,
    checkText?: string
  ) {
    return this.dialog
      .open(ConfirmDialog, {
        disableClose: true,
        data: {
          message: message,
          title: title,
          button1Text: btn1,
          button2Text: btn2,
          checkText: checkText
        }
      })
      .afterClosed();
  }

  /**
   * @description Parse and display error message
   * @param err Error response
   */
  parseHttpErrorResponse(err: unknown) {
    const http = err instanceof HttpErrorResponse ? err : undefined;
    let msg = 'Operation could not be completed!\n';
    // With "Allow Readonly Access" on, the server admits a request without a
    // token as a read-only user and refuses its writes with 403, not 401.
    // So a 403 only means missing permissions when the user is logged in.
    if (http?.status === 401 || (http?.status === 403 && !this.isLoggedIn())) {
      msg =
        'Signal K server requires authentication to update resources.\nPlease login and try again.\n';
    } else if (http?.status === 403) {
      msg =
        'You do not have permission to make this change.\nUse an account with write access or ask the server administrator for access.\n';
    }
    this.showAlert(
      `${http?.status ?? 'Error'}`,
      msg + `${http?.error?.message ?? ''}`
    );
  }

  /** returns a formatted string containing the value (converted to the preferred units)
   * and units. (e.g. 12.5 knots, 8.8 m/s)
   * Numbers are fixed to 1 decimal point unless precision is specified.
   *
   * When `options.path` is supplied and the server has published a per-path
   * display-unit override for it (`meta.displayUnits`), that override takes
   * precedence over the category preset — so a path can display in a different
   * unit than others in its category. Otherwise the category / source-unit
   * preset is used.
   */
  formatValueForDisplay(
    value: number | null | undefined,
    sourceUnit: SI_BASE_UNIT,
    options?: DisplayOptions
  ): string {
    const parts = this.formatValueParts(value, sourceUnit, options);
    return options?.noSymbol ? parts.value : `${parts.value}${parts.symbol}`;
  }

  /**
   * formatValueForDisplay() with the value and its unit symbol apart, for a
   * display that shows them separately (e.g. a dial's value and units lines).
   * `symbol` is empty for a value already formatted as text (a duration, or
   * `--` for a missing value).
   */
  formatValueParts(
    value: number | null | undefined,
    sourceUnit: SI_BASE_UNIT,
    options?: DisplayOptions
  ): { value: string; symbol: string } {
    if (typeof value === 'number') {
      const precision = options?.precision ?? 1;
      let symbol = '';
      let nv: string;

      if (options?.unit) {
        nv = this.formatNumericDisplay(
          Convert.transform(value, sourceUnit, options.unit as TARGET_UNIT),
          precision
        );
        symbol = Convert.getSymbol(options.unit);
        return { value: nv, symbol };
      }

      const displayUnits = options?.path
        ? this.getPathDisplayUnits(options.path)
        : undefined;
      if (displayUnits) {
        try {
          // Ratios format like the category preset (0-1 → %, out-of-range shown raw)
          // rather than a plain unit transform, so keep parity here.
          nv =
            sourceUnit === 'ratio'
              ? this.formatNumericDisplay(
                  Math.abs(value) <= 1 ? value * 100 : value,
                  Math.abs(value) <= 1 ? precision : 4
                )
              : this.formatNumericDisplay(
                  Convert.transform(
                    value,
                    sourceUnit,
                    displayUnits.targetUnit as TARGET_UNIT
                  ),
                  precision
                );
          symbol =
            displayUnits.symbol ??
            Convert.getSymbol(displayUnits.targetUnit as TARGET_UNIT);
          return { value: nv, symbol };
        } catch {
          // Malformed server-published displayUnits (e.g. unknown targetUnit) —
          // warn and fall back to the category preset. Once per path and unit:
          // a panel such as the route bar formats on every change detection.
          const key = `${options?.path}|${displayUnits.targetUnit}`;
          if (!this.invalidDisplayUnits.has(key)) {
            this.invalidDisplayUnits.add(key);
            console.warn(
              `formatValueForDisplay: invalid displayUnits for path "${options?.path}" — falling back to category preset.`
            );
          }
        }
      }

      if (sourceUnit === 'K') {
        symbol = Convert.getSymbol(this.config.units.temperature);
        nv = this.formatNumericDisplay(
          Convert.transform(
            value,
            sourceUnit,
            this.config.units.temperature as TARGET_UNIT
          ),
          precision
        );
      } else if (sourceUnit === 'rad') {
        symbol = Convert.getSymbol('degree');
        nv = this.formatNumericDisplay(
          Convert.transform(value, sourceUnit, 'degree'),
          precision
        );
      } else if (sourceUnit === 'm/s') {
        symbol = Convert.getSymbol(this.config.units.speed);
        nv = this.formatNumericDisplay(
          Convert.transform(
            value,
            sourceUnit,
            this.config.units.speed as TARGET_UNIT
          ),
          precision
        );
      } else if (sourceUnit === 'ratio') {
        symbol = Convert.getSymbol('percent');
        nv =
          Math.abs(value) <= 1
            ? this.formatNumericDisplay(value * 100, precision)
            : this.formatNumericDisplay(value, 4);
      } else if (sourceUnit === 'deg') {
        symbol = Convert.getSymbol('degree');
        nv = this.formatNumericDisplay(value, precision);
      } else if (sourceUnit === 'm') {
        if (options?.category === 'depth') {
          symbol = Convert.getSymbol(this.config.units.depth);
          nv = this.formatNumericDisplay(
            Convert.transform(
              value,
              sourceUnit,
              this.config.units.depth as TARGET_UNIT
            ),
            precision
          );
        } else if (options?.category === 'length') {
          ({ nv, symbol } = this.formatAsLengthUnit(
            value,
            sourceUnit,
            precision
          ));
        } else {
          // distance; a signed one (cross-track error) switches unit by size
          if (
            this.config.units.distance === 'kilometer' &&
            Math.abs(value) < 1000
          ) {
            symbol = Convert.getSymbol('m');
            nv = this.formatNumericDisplay(value, 0);
          } else if (this.config.units.distance === 'naut-mile') {
            const nm = Convert.transform(
              value,
              sourceUnit,
              this.config.units.distance
            );
            if (nm === null || Math.abs(nm) < 0.5) {
              ({ nv, symbol } = this.formatAsLengthUnit(value, sourceUnit, 0));
            } else {
              symbol = Convert.getSymbol(this.config.units.distance);
              nv = this.formatNumericDisplay(nm, precision);
            }
          } else {
            symbol = Convert.getSymbol(this.config.units.distance);
            nv = this.formatNumericDisplay(
              Convert.transform(
                value,
                sourceUnit,
                this.config.units.distance as TARGET_UNIT
              ),
              precision
            );
          }
        }
      } else if (sourceUnit === 's') {
        const minutes = Math.floor(value / 60);
        const hr = minutes / 60;
        if (hr >= 24) {
          const fh = Math.floor(hr % 24);
          const fhs = fh !== 0 ? `${fh}`.slice(-2) + `h` : '';
          return { value: `${Math.floor(hr / 24)}d ${fhs}`, symbol: '' };
        }
        if (minutes >= 60) {
          const fm = Math.floor((hr % 1) * 60);
          const fms = fm !== 0 ? `00${fm}`.slice(-2) + `m` : '';
          return { value: `${Math.floor(hr)}h ${fms}`, symbol: '' };
        }
        return { value: `${minutes} min`, symbol: '' };
      } else {
        nv = this.formatNumericDisplay(
          Convert.transform(value, sourceUnit, sourceUnit as TARGET_UNIT),
          precision
        );
      }
      return { value: nv, symbol };
    } else {
      // Signal K publishes null when a source loses a value
      if (value === null || value === undefined) {
        return { value: '--', symbol: '' };
      }
      // timestamp
      if (typeof value === 'string') {
        if (value[String(value).length - 1] === 'Z' && value[10] === 'T') {
          return { value: new Date(value).toLocaleString(), symbol: '' };
        }
      }
      return { value: `${value}`, symbol: sourceUnit };
    }
  }

  /**
   * Formats numeric value as text for display
   * @param value Numeric value
   * @param precision Number of decimal places
   * @returns Formatted string value '--' when value is non-numeric
   */
  formatNumericDisplay(
    value: number | null | undefined,
    precision?: number
  ): string {
    const digits =
      typeof precision === 'number' && Number.isFinite(precision)
        ? precision
        : 1;
    return typeof value !== 'number' || !Number.isFinite(value)
      ? '---'.slice(0 - digits)
      : value.toFixed(digits);
  }

  /**
   * Formats a metre value in the user's configured length unit (m/ft/…),
   * returning the numeric text and its symbol.
   */
  private formatAsLengthUnit(
    value: number,
    sourceUnit: SI_BASE_UNIT,
    precision: number
  ): { nv: string; symbol: string } {
    return {
      nv: this.formatNumericDisplay(
        Convert.transform(
          value,
          sourceUnit,
          this.config.units.length as TARGET_UNIT
        ),
        precision
      ),
      symbol: Convert.getSymbol(this.config.units.length)
    };
  }

  // convert speed value and set the value of this.app.formattedSpeedUnits
  formatSpeed(
    value: number | null | undefined,
    asString?: false
  ): number | null;
  formatSpeed(value: number | null | undefined, asString: true): string;
  formatSpeed(
    value: number | null | undefined,
    asString = false
  ): string | number | null {
    this.formattedSpeedUnits = Convert.getSymbol(this.config.units.speed);
    let speed: number | null;
    try {
      speed =
        value === null || value === undefined
          ? null
          : Convert.transform(
              value,
              'm/s',
              this.config.units.speed as TARGET_UNIT
            );
    } catch {
      speed = null;
    }
    return asString ? this.formatNumericDisplay(speed) : speed;
  }

  formattedSpeedUnits = Convert.getSymbol('kn');
}

/******************
 ** App Database  **
 ******************/
interface DbUpdate {
  action: 'db_init' | 'trail_save';
  value: boolean;
}

export class AppDB {
  private db: IndexedDB;
  private dbUpdateSource: Subject<DbUpdate>;
  public dbUpdate$: Observable<DbUpdate>;

  constructor() {
    this.dbUpdateSource = new Subject<DbUpdate>();
    this.dbUpdate$ = this.dbUpdateSource.asObservable();
    this.db = new IndexedDB('freeboard', 1);

    this.db
      .openDatabase(1, (evt) => {
        const db = (evt.currentTarget as IDBOpenDBRequest).result;
        const trail = db.createObjectStore('trail', {
          keyPath: 'uuid'
        });
        trail.createIndex('uuid_idx', 'uuid', { unique: true });
      })
      .then(
        () => {
          this.emitDbUpdate({ action: 'db_init', value: true });
        },
        () => {
          this.emitDbUpdate({ action: 'db_init', value: false });
        }
      );
  }

  // ** emit dbUpdate message **
  emitDbUpdate(value: DbUpdate) {
    this.dbUpdateSource.next(value);
  }

  // ** get veesel trail **
  getTrail(id = 'self') {
    return this.db.getByIndex('trail', 'uuid_idx', id);
  }

  // ** create / update vessel trail entry**
  saveTrail(id = 'self', trailData: LineString) {
    this.db.update('trail', { uuid: id, value: trailData }).then(
      () => {
        this.emitDbUpdate({ action: 'trail_save', value: true });
      },
      () => {
        this.db.add('trail', { uuid: id, value: trailData }).then(
          () => {
            this.emitDbUpdate({ action: 'trail_save', value: true });
          },
          () => {
            this.emitDbUpdate({ action: 'trail_save', value: false });
          }
        );
      }
    );
  }
}
