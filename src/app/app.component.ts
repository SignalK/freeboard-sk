import {
  Component,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { GPXExportService } from 'src/app/modules/gpx/gpx-export.service';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { OverlayContainer } from '@angular/cdk/overlay';

import { CommonModule } from '@angular/common';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenu, MatMenuModule } from '@angular/material/menu';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import {
  ETADialComponent,
  FileInputComponent,
  InteractionHelpComponent,
  arrangeToolbar,
  MapToolbarComponent,
  MFBContainerComponent,
  MovablePanelDirective,
  PiPVideoComponent,
  ScrollPagerDirective,
  ToolbarItem,
  toolbarMenuLabel,
  TextDialComponent,
  TTGDialComponent
} from './lib/components';

import { AppFacade, COURSE_CALC_PATHS } from './app.facade';
import { InfoPanelFacade, InfoPanelComponent } from './modules/info-panel';
import { SignalKClient } from 'signalk-client-angular';
import { WakeLockService } from 'src/app/lib/services';

import {
  AISPropertiesModal,
  AtoNPropertiesModal,
  AircraftPropertiesModal,
  ActiveResourcePropertiesModal,
  SKStreamFacade,
  SKSTREAM_MODE,
  StreamOptions,
  AnchorService,
  SKResourceService,
  NoteEditorRequest,
  SKVessel,
  SKSaR,
  SKAircraft,
  SKAtoN,
  FBCustomResourceService,
  SKRegion,
  WeatherForecastModal,
  CourseSettingsModal,
  NotificationManager,
  alertTier,
  AlarmsPulse,
  MobService,
  CourseService,
  SettingsFacade,
  AutopilotService,
  FBMapComponent,
  ExperimentsComponent,
  AnchorWatchComponent,
  AlertComponent,
  AlertListComponent,
  AutopilotComponent,
  RouteNextPointComponent,
  RouteListComponent,
  WaypointListComponent,
  ChartListComponent,
  NoteListComponent,
  RegionListComponent,
  TrackListComponent,
  AISListComponent,
  GroupListComponent,
  BuildRouteComponent,
  NotePanel,
  RegionPanel,
  RadarPanel,
  WeatherListComponent
} from 'src/app/modules';

import { Convert, TARGET_UNIT } from 'src/app/lib/convert';
import { GeoUtils } from 'src/app/lib/geoutils';
import { isUndoKeyEvent } from 'src/app/lib/undo-keys';
import {
  NavPanelMode,
  loadNavPanelMode,
  saveNavPanelMode
} from 'src/app/lib/navdata-panel-mode';
import {
  buildRoutePoints,
  type PointMeta
} from 'src/app/modules/skresources/components/route-reorder.util';

import * as semver from 'semver';

import {
  NotificationMessage,
  UpdateMessage,
  LineString,
  MultiLineString,
  Polygon,
  FBChart,
  FBRoute,
  Position,
  ErrorList
} from './types';
import {
  DrawFeatureType,
  FBMapInteractService,
  DrawFeatureInfo,
  SelectionResultDef
} from './modules/map/fbmap-interact.service';
import { RadarAPIService } from './modules/radar/radar-api.service';
import { PlotterExtensionService } from './modules/plotterext/plotterext.service';
import type { PaneChoice } from './modules/plotterext/types';
import { LayoutService } from './modules/layouts/layout.service';
import { LayoutListComponent } from './modules/layouts/layoutlist';
import { decorationToolbarFields } from './modules/plotterext/button-decorations';
import {
  extensionButtonId,
  takeActionButton
} from './modules/plotterext/action-button';
import { WhatsNewService } from './modules/features/whats-new.service';
import { RouteBufferRegistry } from './modules/plotterext/route-buffer.registry';
import { TemporaryRouteService } from './modules/course/temporary-route.service';
import { PlotterExtensionOverlay } from './modules/plotterext/widget-overlay.component';
import { BottomClearanceDirective } from './modules/plotterext/bottom-clearance.directive';
import { PlotterBackgroundHost } from './modules/plotterext/background-runtime.component';
import { PlotterPanelDrawer } from './modules/plotterext/panel-drawer.component';
import { ExtWindowLayerComponent } from './modules/plotterext/windows/window-layer.component';
import { SplitMapComponent } from './modules/map/split-view/split-map.component';
import { SplitViewService } from './modules/map/split-view/split-view.service';
import {
  paneInset,
  paneRef,
  resolvePane,
  samePane,
  SPLIT_SHARE_VAR,
  TOOLBAR_INSET_PX
} from './modules/map/split-view/split-view';
import {
  RoutePanel,
  SKResourceType,
  WaypointPanel
} from './modules/skresources';
import { SymbolService, setSymbolRegistry } from './modules/icons';
import { ResourceTemplatesService } from './modules/skresources/templates/resource-templates.service';
import { unlinkedTargets } from './modules/skstream/sensor-targets';
import {
  trackApiNoticeMessage,
  TrackSource
} from './modules/skstream/track-source';

/** Per-device dismissal of the v1 track-interface notice. */
const TRACK_API_NOTICE_KEY = 'fb-track-api-notice-dismissed';
/** How often the timer refreshes the recent part of the server trail. */
const TRAIL_REFRESH_MS = 5 * 60 * 1000;

/** Distance units long enough that a cross-track error is a fraction of one. */
const LONG_DISTANCE_UNITS: readonly string[] = [
  'naut-mile',
  'mile',
  'kilometer',
  'league'
];

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  imports: [
    MatMenuModule,
    MatSidenavModule,
    MatBadgeModule,
    MatButtonModule,
    MatListModule,
    MatIconModule,
    MatTooltipModule,
    MatProgressBarModule,
    CommonModule,
    TextDialComponent,
    TTGDialComponent,
    ETADialComponent,
    FileInputComponent,
    PiPVideoComponent,
    MapToolbarComponent,
    MFBContainerComponent,
    InteractionHelpComponent,
    FBMapComponent,
    ExperimentsComponent,
    AnchorWatchComponent,
    AlertComponent,
    AlertListComponent,
    AutopilotComponent,
    RouteNextPointComponent,
    MovablePanelDirective,
    ScrollPagerDirective,
    BottomClearanceDirective,
    RouteListComponent,
    WaypointListComponent,
    ChartListComponent,
    NoteListComponent,
    RegionListComponent,
    TrackListComponent,
    AISListComponent,
    GroupListComponent,
    LayoutListComponent,
    BuildRouteComponent,
    InfoPanelComponent,
    NotePanel,
    RegionPanel,
    WaypointPanel,
    RoutePanel,
    RadarPanel,
    PlotterExtensionOverlay,
    PlotterBackgroundHost,
    PlotterPanelDrawer,
    ExtWindowLayerComponent,
    SplitMapComponent,
    WeatherListComponent
  ]
})
export class AppComponent {
  private sideright = viewChild<MatSidenav>('sideright');
  @ViewChild('fbMap', { static: false }) fbMap!: FBMapComponent;
  @ViewChild('layersmenu', { static: true }) private layersMenu!: MatMenu;
  @ViewChild('editmenu', { static: true }) private editMenu!: MatMenu;
  @ViewChild('splitmenu', { static: true }) private splitMenu!: MatMenu;
  @ViewChild('settingsmenu', { static: true }) private settingsMenu!: MatMenu;
  @ViewChild(ExperimentsComponent, { static: true })
  private experiments!: ExperimentsComponent;
  private pipVideo = viewChild(PiPVideoComponent);
  protected leftToolbar = viewChild<MapToolbarComponent>('leftToolbar');

  protected navDataPanel = signal<{
    show: boolean;
    nextPointCtrl: boolean;
    apEngaged: boolean;
    apModeText: string;
  }>({
    show: false,
    nextPointCtrl: false,
    apEngaged: false,
    apModeText: ''
  });

  protected playbackTime = signal<string | null>(null);

  protected leftMenuCtrl = signal<{
    leftMenuPanel: boolean;
    routeList: boolean;
    waypointList: boolean;
    chartList: boolean;
    noteList: boolean;
    regionList: boolean;
    trackList: boolean;
    aisList: boolean;
    resourceGroups: boolean;
    layoutList: boolean;
    anchorWatch: boolean;
    weatherList: boolean;
  }>({
    leftMenuPanel: false,
    routeList: false,
    waypointList: false,
    chartList: false,
    noteList: false,
    regionList: false,
    trackList: false,
    aisList: false,
    resourceGroups: false,
    layoutList: false,
    anchorWatch: false,
    weatherList: false
  });

  protected displayFullscreen = signal<{
    active: boolean;
    enabled: boolean;
  }>({
    active: false,
    enabled: document.fullscreenEnabled
  });

  // APP features / mode
  public features = { playbackAPI: true };
  public mode: SKSTREAM_MODE = SKSTREAM_MODE.REALTIME; // current mode

  private timers: ReturnType<typeof setInterval>[] = [];
  // when, and with the vessel where, the server trail was last asked for by the
  // timer or received
  private trailRefreshed: { at: number; position: Position | null } = {
    at: 0,
    position: null
  };
  private userConfigLoaded: Promise<boolean> = Promise.resolve(false);
  private trackApiNoticeShown = false; // this session

  // external resources
  protected vidUrl = signal<SafeResourceUrl | null>(null);

  protected courseCalcPaths = COURSE_CALC_PATHS;
  protected toolbarMenuLabel = toolbarMenuLabel;
  private obsList: Subscription[] = [];
  private streamOptions: {
    options: StreamOptions | null;
    toMode: SKSTREAM_MODE | null;
  } = {
    options: null,
    toMode: null
  };

  protected mapSetFocus = signal<string>('');
  protected mapCenter = signal<Position>([0, 0]);
  protected audioStatus = signal<string>('');
  protected cardAlerts = computed(() =>
    this.notiMgr.alerts().filter(([, a]) => alertTier(a) === 'card')
  );
  protected otherAlerts = computed(() =>
    this.notiMgr.alerts().filter(([, a]) => alertTier(a) !== 'card')
  );
  protected isInteracting = computed(() => {
    return (
      this.mapInteract.isMeasuring() ||
      this.mapInteract.isDrawing() ||
      this.mapInteract.isModifying() ||
      this.mapInteract.isBoxSelecting()
    );
  });

  protected app = inject(AppFacade);
  protected splitView = inject(SplitViewService);
  // The North up button shows the setting of the pane it acts on.
  protected viewNorthUp = computed(() =>
    this.splitView.secondaryActive()
      ? this.splitView.northUp()
      : this.app.uiConfig().mapNorthUp
  );
  protected infoPanel = inject(InfoPanelFacade);
  protected mapInteract = inject(FBMapInteractService);
  protected anchor = inject(AnchorService);
  protected notiMgr = inject(NotificationManager);
  private readonly alarmsPulse = new AlarmsPulse();
  private mob = inject(MobService);
  protected course = inject(CourseService);
  protected stream = inject(SKStreamFacade);
  protected skres = inject(SKResourceService);
  private gpxExport = inject(GPXExportService);
  protected skresOther = inject(FBCustomResourceService);
  protected signalk = inject(SignalKClient);
  private dom = inject(DomSanitizer);
  private overlayContainer = inject(OverlayContainer);
  private bottomSheet = inject(MatBottomSheet);
  private dialog = inject(MatDialog);
  protected wakeLock = inject(WakeLockService);
  private settings = inject(SettingsFacade);
  protected autopilot = inject(AutopilotService);
  protected radarApi = inject(RadarAPIService);
  private symbols = inject(SymbolService);
  private resourceTemplates = inject(ResourceTemplatesService);
  protected routeBuffers = inject(RouteBufferRegistry);
  protected plotterExt = inject(PlotterExtensionService);
  protected layouts = inject(LayoutService);
  private temporaryRoutes = inject(TemporaryRouteService);
  protected whatsNew = inject(WhatsNewService);

  // The nav data panel's bottom offset, lifted above the bottom widgets it
  // would cover (until the user moves it).
  protected navDataBottom = signal<number | null>(null);
  /** The nav data panel's resting place reaches the left toolbar's buttons. */
  protected navDataBesideToolbar = signal(false);
  // Flush with the left edge, like the bottom-left widgets it sits on.
  protected navDataFlush = computed(() =>
    this.plotterExt.shownWidgets().some((p) => p.anchor === 'bl')
  );
  /** The mode picked with the panel's button on this device, if any. */
  private navDataChosenMode = signal<NavPanelMode | null>(loadNavPanelMode());
  /**
   * The panel can be hidden only while the left toolbar, which holds the
   * button that brings it back, is on screen: not in kiosk mode and not
   * with the toolbars turned off.
   */
  protected navDataCanHide = computed(
    () => !this.app.kioskMode() && !!this.app.uiConfig().toolbarButtons
  );
  /**
   * The cross-track error as the route bar shows it: to three decimals in a
   * unit as long as a mile or a kilometre, where it is a fraction of one, and in
   * whole feet or metres, as the funnel shows any short distance. The unit is
   * the one the funnel will use: a per-path override it cannot convert falls
   * back to the distance setting.
   */
  protected xteDisplay(xte: number): { value: string; symbol: string } {
    const path = COURSE_CALC_PATHS.crossTrackError;
    const override = this.app.getPathDisplayUnits(path)?.targetUnit;
    const unit =
      override && Convert.targetUnits('m').includes(override as TARGET_UNIT)
        ? override
        : this.app.config.units.distance;
    const precision = LONG_DISTANCE_UNITS.includes(unit) ? 3 : 0;
    return this.app.formatValueParts(xte, 'm', { path, precision });
  }

  /** How much of the nav data panel shows: full until the user picks. */
  protected navDataMode = computed(() => {
    const mode = this.navDataChosenMode() ?? 'full';
    return mode === 'hidden' && !this.navDataCanHide() ? 'full' : mode;
  });

  // The right-hand toolbar stops above the Action Button (56 px tall, 23 px
  // from the bottom unless widgets lift it).
  protected rightToolbarBottom = computed(() => {
    const lift = this.plotterExt.actionButtonLift();
    return (lift > 0 ? lift : 23) + 57;
  });

  constructor() {
    // set self to active vessel
    this.app.data.vessels.active = this.app.data.vessels.self;

    // handle skAuthChange signal
    effect(() => {
      this.app.debug('** skAuthChange Event:', this.app.skAuthChange());
      this.handleSKAuthChange();
    });
    // handle kioskMode signal
    effect(() => {
      this.app.debug('** kioskMode Event:', this.app.kioskMode());
      this.toggleSuppressContextMenu(this.app.kioskMode());
    });
    // handle map interaction selection signal
    effect(() => {
      this.handleSelectionEnded(this.mapInteract.selection());
    });
    // handle uiConfig signal
    effect(() => {
      this.app.uiConfig();
      this.handleSettingChangeEvent();
    });

    // the drawer exists only once the view is built, which a settings load
    // or a panel opening at start-up can precede
    effect(() => {
      const drawer = this.sideright();
      if (!drawer) {
        return;
      }
      if (this.infoPanel.opened()) {
        if (!drawer.opened) {
          this.openDrawer();
        }
      } else if (drawer.opened) {
        this.closeDrawer();
      }
    });

    // apply programmatic map move requests (e.g. from plotter extensions)
    // through Freeboard's own centering path so chart layers refresh.
    effect(() => {
      const req = this.app.mapMoveRequest();
      if (req) {
        untracked(() => this.applyMapMove(req));
      }
    });
  }

  // ********* LIFECYCLE ****************

  ngAfterViewInit() {
    setTimeout(() => {
      if (!this.app.config.display.disableWakelock) {
        this.wakeLock.enable();
      }
    }, 500);
  }

  protected enableAudio() {
    if (this.app.audio.context) {
      this.app.audio.context.resume();
    }
  }

  ngOnInit() {
    // evaluate the "What's New" indicator (non-blocking)
    this.whatsNew.init();

    // ** audio context handing **
    this.audioStatus.update(() => this.app.audio.context.state);
    this.app.debug('audio state:', this.audioStatus());
    this.app.audio.context.onstatechange = () => {
      this.app.debug('audio statechange:', this.app.audio.context.state);
      this.audioStatus.update(() => this.app.audio.context.state);
    };

    // ** apply loaded app config
    this.mapCenter.update(() => this.app.config.map.center);
    // overlay dark-theme
    this.setDarkTheme();

    this.vidUrl.update(() =>
      this.dom.bypassSecurityTrustResourceUrl(
        `${this.app.config.resources.video.url}`
      )
    );

    // ** connect to signalk server and intialise
    this.connectSignalKServer();

    // ********************* SUBSCRIPTIONS *****************
    // ** SIGNAL K STREAM **
    this.obsList.push(
      this.stream
        .delta$()
        .subscribe((msg: NotificationMessage | UpdateMessage) =>
          this.onMessage(msg)
        )
    );
    this.obsList.push(
      this.stream
        .connect$()
        .subscribe((msg: UpdateMessage<number>) => this.onConnect(msg))
    );
    this.obsList.push(
      this.stream
        .close$()
        .subscribe((msg: UpdateMessage<boolean>) => this.onClose(msg))
    );
    this.obsList.push(
      this.stream
        .error$()
        .subscribe((msg: UpdateMessage<string>) => this.onError(msg))
    );
    // ** TRAIL$ update event
    this.obsList.push(
      this.stream.trail$().subscribe((msg) => this.handleTrailUpdate(msg))
    );
    // ** TRACKSOURCE$ - recorded-track source detected on (re)connect
    this.obsList.push(
      this.stream
        .trackSource$()
        .subscribe((source) => this.handleTrackSource(source))
    );

    // ** SETTINGS.CHANGE$ - handle settings.change$ event
    this.obsList.push(
      this.settings.change$.subscribe((value: string[]) =>
        this.handleSettingChangeEvent(value)
      )
    );

    // fullscreen event handlers
    document.addEventListener('fullscreenchange', () => {
      this.displayFullscreen.update((current) =>
        Object.assign({}, current, {
          active: document.fullscreenElement ? true : false
        })
      );
    });
    document.addEventListener('fullscreenerror', () => {
      this.displayFullscreen.update((current) =>
        Object.assign({}, current, { active: false })
      );
    });
  }

  ngOnDestroy() {
    // ** clean up
    this.stopTimers();
    this.stream.terminate();
    this.signalk.disconnect();
    this.obsList.forEach((i) => i.unsubscribe());
  }

  /** There is a course or a route for the nav data panel to show. */
  protected navDataHasContent(): boolean {
    return (
      this.navDataPanel().nextPointCtrl ||
      (!!this.app.config.ui.showCourseData && this.navDataPanel().show)
    );
  }

  /** Shows the nav data panel in `mode`, and remembers the pick. */
  protected setNavDataMode(mode: NavPanelMode) {
    this.navDataChosenMode.set(mode);
    // A kiosk screen is shared: its choice lasts until the page reloads.
    if (!this.app.kioskMode()) {
      saveNavPanelMode(mode);
    }
  }

  // ********* DISPLAY / APPEARANCE ****************

  // ** return the map orientation **
  protected getOrientation() {
    return this.app.uiConfig().mapNorthUp
      ? 'rotate(' + 0 + 'deg)'
      : 'rotate(' + (0 - this.app.data.vessels.active.orientation) + 'rad)';
  }

  /** TOOLBAR ACTIONS */

  protected showRadarPanel() {
    if (!this.radarApi.hasWebGL) {
      this.radarApi.showNoWebGLMessage();
      return;
    }
    this.connectRadar();
    this.infoPanel.openRadar(this.radarApi.radar());
    this.focusMap();
  }

  /** Open the radar panel, or close it when it is already showing. Closing it
   *  leaves the radar overlay on; the overlay is switched off in the panel. */
  protected toggleRadarPanel() {
    const item = this.infoPanel.item();
    if (item?.type === 'radars') {
      this.infoPanel.close();
      this.closeDrawer();
    } else {
      this.showRadarPanel();
    }
  }

  protected connectRadar() {
    this.app.showRadarOverlay(true);
  }

  /** The Radar Overlay menu item: hides the radar on this screen when it is
   *  shown, otherwise shows it and opens the radar panel. */
  protected toggleRadarOverlay() {
    if (this.app.uiCtrl().radarLayer) {
      this.disconnectRadar();
    } else {
      this.showRadarPanel();
    }
  }

  protected disconnectRadar() {
    this.app.showRadarOverlay(false);
  }

  protected toggleMoveMap(exit = false) {
    this.app.uiConfig.update((current) => {
      const mm = exit ? false : !current.mapMove;
      return Object.assign({}, current, { mapMove: mm });
    });
    this.focusMap();
  }

  /** Follow mode resumed by the idle timer after a pan released it (#714). */
  protected resumeMoveMap() {
    this.app.uiConfig.update((current) => {
      return Object.assign({}, current, { mapMove: true });
    });
    this.focusMap();
  }

  /** The Follow button: the active pane follows the vessel, or stops. */
  protected toggleFollow() {
    if (this.splitView.secondaryActive()) {
      this.splitView.setFollow(!this.splitView.follow());
      this.focusMap();
      return;
    }
    this.toggleMoveMap();
  }

  protected toggleNorthUp() {
    if (this.splitView.secondaryActive()) {
      this.splitView.setNorthUp(!this.splitView.northUp());
      this.focusMap();
      return;
    }
    this.app.uiConfig.update((current) => {
      return Object.assign({}, current, { mapNorthUp: !current.mapNorthUp });
    });
    this.focusMap();
  }

  protected toggleToolbarButtons() {
    this.app.uiConfig.update((current) => {
      return Object.assign({}, current, {
        toolbarButtons: !current.toolbarButtons
      });
    });
    this.focusMap();
  }

  /** The What's New button: unseen feature changes, unless turned off. */
  protected showWhatsNew(): boolean {
    return this.app.config.display.whatsNew && this.whatsNew.hasUnseen();
  }

  /**
   * Left toolbar buttons, top to bottom. Built on every change detection
   * pass because several conditions are plain (non-signal) state.
   */
  protected leftToolbarItems(): ToolbarItem[] {
    const interacting = this.isInteracting();
    const northUp = this.viewNorthUp();
    const follows = this.app.activePaneFollows();
    const pulseKey = this.alarmsPulse.key(this.notiMgr.alerts());
    const items: ToolbarItem[] = [
      {
        id: 'alarms',
        svgIcon: 'alert-list',
        iconClass: 'ob',
        tooltip: 'Alarms',
        buttonClass: 'button-warn',
        badge: this.notiMgr.alerts().length,
        pulse: pulseKey !== undefined,
        pulseKey,
        action: () => this.toggleAlertList(true)
      },
      {
        id: 'layers',
        icon: 'layers',
        tooltip: 'Routes, Waypoints, Notes, etc.',
        buttonClass: 'button-accent',
        disabled: interacting,
        menu: this.layersMenu
      },
      {
        id: 'draw',
        icon: 'edit',
        tooltip: 'Draw / Measure / Select',
        disabled: interacting,
        menu: this.editMenu
      },
      {
        id: 'northUp',
        svgIcon: northUp ? 'heading-n-up' : 'heading-h-up',
        iconClass: 'ob',
        tooltip: northUp ? 'Show Heading Up' : 'Show North Up',
        active: !northUp,
        action: () => this.toggleNorthUp()
      },
      {
        id: 'follow',
        svgIcon: 'cent-iec',
        iconClass: 'ob',
        tooltip: follows ? 'Turn off Follow Vessel' : 'Center & Follow Vessel',
        active: follows,
        disabled: !this.app.data.vessels.showSelf,
        action: () => this.toggleFollow()
      },
      {
        id: 'more',
        icon: 'more_horiz',
        tooltip: 'More actions',
        disabled: interacting,
        menu: this.settingsMenu,
        overflowAnchor: true
      }
    ];
    if (this.mode === SKSTREAM_MODE.PLAYBACK) {
      items.push({
        id: 'exitPlayback',
        icon: 'cancel',
        tooltip: 'Exit playback mode',
        buttonClass: 'button-warn',
        active: true,
        action: () => this.showSelectMode()
      });
    }
    // A passive indicator, present only while unseen feature changes exist.
    if (this.showWhatsNew()) {
      items.push({
        id: 'whatsNew',
        icon: 'tips_and_updates',
        tooltip: "What's New",
        buttonClass: 'button-accent',
        active: true,
        action: () => this.openFeatureBrowser()
      });
    }
    // Last and pinned: away from Alarms, so neither is pressed for the other.
    // Left out while the POB action button is on screen, so there is only one;
    // that button hides while drawing, so this one comes back then.
    if (this.app.config.display.fab !== 'pob' || interacting) {
      items.push({
        id: 'mob',
        svgIcon: 'alarm-mob',
        iconClass: 'ob',
        tooltip: 'Person Overboard',
        buttonClass: 'button-warn',
        pinned: true,
        action: () => void this.mob.raise()
      });
    }
    // Pinned under Person Overboard: the route panel is part of navigating,
    // so the way back to it stays on screen however few buttons fit.
    if (this.navDataMode() === 'hidden' && this.navDataHasContent()) {
      items.push({
        id: 'routePanel',
        svgIcon: 'navigation-route',
        iconClass: 'ob',
        tooltip: 'Show route panel',
        pinned: true,
        action: () => this.setNavDataMode('full')
      });
    }
    return items;
  }

  protected overflowHas(overflow: ToolbarItem[], id: string): boolean {
    return overflow.some((i) => i.id === id);
  }

  /**
   * Right-hand toolbar buttons, top to bottom, with plotter extension buttons
   * last unless the user arranged them in Settings. Built on every change
   * detection pass, like leftToolbarItems().
   */
  protected rightToolbarItems(): ToolbarItem[] {
    const items: ToolbarItem[] = [];
    const ui = this.app.uiConfig();
    if (this.app.config.display.widgetPanel) {
      const open = this.plotterExt.widgetPanelOpen();
      items.push({
        id: 'widgets',
        icon: 'av_timer',
        tooltip: 'Widgets',
        active: open,
        pressed: open,
        action: () => this.plotterExt.setWidgetPanelOpen(!open)
      });
    }
    if (this.audioStatus() !== 'running') {
      items.push({
        id: 'audio',
        icon: 'volume_off',
        iconClass: 'icon-warn',
        tooltip: 'Web Audio off! Click to enable.',
        buttonClass: 'button-toolbar',
        active: true,
        action: () => this.enableAudio()
      });
    }
    if (this.app.isTopWindow() && this.displayFullscreen().enabled) {
      const fullscreen = this.displayFullscreen().active;
      items.push({
        id: 'fullscreen',
        icon: fullscreen ? 'fullscreen_exit' : 'fullscreen',
        tooltip: fullscreen ? 'Exit Fullscreen' : 'Go Fullscreen',
        active: fullscreen,
        action: () => this.toggleFullscreen()
      });
    }
    items.push(
      {
        id: 'constrainZoom',
        icon: 'zoom_in_map',
        tooltip: 'Constrain map zoom',
        active: ui.mapConstrainZoom,
        action: () => this.toggleConstrainMapZoom()
      },
      {
        id: 'invertColor',
        icon: 'invert_colors',
        tooltip: 'Invert feature text color',
        active: ui.invertColor,
        action: () => this.invertFeatureLabelColor()
      }
    );
    if (this.app.config.display.splitView) {
      const split = this.splitView.enabled();
      // With extension panels to choose from, the button asks what the second
      // pane shows.
      const choose = this.plotterExt.paneChoices().length > 0;
      items.push({
        id: 'splitView',
        icon: 'vertical_split',
        tooltip: choose
          ? 'Split view'
          : split
            ? 'Close split view'
            : 'Split view: a second chart',
        active: split,
        ...(choose
          ? { menu: this.splitMenu }
          : { action: () => this.splitView.toggle() })
      });
    }
    if (this.app.config.experiments) {
      items.push({
        id: 'experiments',
        icon: 'science',
        tooltip: 'Experiments',
        menu: this.experiments.menu
      });
    }
    if (
      this.app.config.resources.video.enable &&
      this.app.config.resources.video.url
    ) {
      items.push({
        id: 'pip',
        icon: 'videocam',
        tooltip: 'Show Video',
        disabled: !this.pipVideo()?.canStart(),
        action: () => this.pipVideo()?.initPiP()
      });
    }
    if (
      this.app.config.display.autopilotConsole &&
      this.app.featureFlags().autopilotApi &&
      this.app.data.vessels.self.autopilot.default &&
      this.app.config.display.fab !== 'autopilot'
    ) {
      items.push({
        id: 'autopilot',
        svgIcon: 'command-autopilot',
        iconClass: 'ob',
        tooltip: 'Autopilot',
        active: this.app.data.vessels.self.autopilot.enabled,
        action: () =>
          this.toggleAutopilotConsole(!this.app.uiCtrl().autopilotConsole)
      });
    }
    if (
      this.app.featureFlags().radarApi &&
      this.radarApi.radarId() &&
      this.app.config.display.fab !== 'radar'
    ) {
      items.push({
        id: 'radar',
        svgIcon: 'radar-iec',
        iconClass: 'ob',
        tooltip: 'Radar',
        active: this.app.uiCtrl().radarLayer,
        action: () => this.toggleRadarPanel()
      });
    }
    items.push(
      ...takeActionButton(
        this.extensionToolbarItems(),
        this.app.config.display.fab
      ).toolbar
    );
    // The Web Audio warning keeps its place and stays on the toolbar whatever
    // a saved config says: Settings never offers it, as the crew must see it.
    const arrangeable = (id: string) => id !== 'audio';
    const display = this.app.config.display;
    const inMenu = new Set(display.rightToolbarInMenu.filter(arrangeable));
    return arrangeToolbar(
      items,
      display.rightToolbarOrder.filter(arrangeable)
    ).map((item) => (inMenu.has(item.id) ? { ...item, inMenu: true } : item));
  }

  /** The extension button the user put in the Action Button's place, if available. */
  protected extensionActionButton(): ToolbarItem | undefined {
    return takeActionButton(
      this.extensionToolbarItems(),
      this.app.config.display.fab
    ).actionButton;
  }

  private extensionToolbarItems(): ToolbarItem[] {
    return this.plotterExt.toolbarButtons().map((entry) => ({
      id: extensionButtonId(entry.extension, entry.button.id),
      icon: entry.button.icon || 'extension',
      svgIcon: this.symbols.extensionIcon(entry.button.symbol),
      // the title becomes a visible menu label, so never leave it blank
      tooltip: entry.button.title || entry.extensionName,
      ...decorationToolbarFields(entry.decoration),
      action: () =>
        this.plotterExt.handleButtonAction(entry.extension, entry.button)
    }));
  }

  /**
   * The split view shows only while it is enabled in Settings → Display. Kiosk
   * mode keeps the layout set before it, as a fixed helm display (chart beside
   * radar), though its toolbar and so the split view button are hidden.
   */
  protected splitActive(): boolean {
    return !!this.app.config.display.splitView && this.splitView.enabled();
  }

  /**
   * The frame marks the pane the map buttons act on; kiosk mode hides those
   * buttons, so it frames nothing there.
   */
  protected mainPaneFramed(): boolean {
    return (
      this.splitActive() &&
      !this.app.kioskMode() &&
      !this.splitView.secondaryActive()
    );
  }

  /**
   * The extension panel the second pane shows: the one chosen, while its
   * extension still offers it. Null shows a second chart.
   */
  protected splitPane = computed(() =>
    resolvePane(this.splitView.pane(), this.plotterExt.paneChoices())
  );

  protected splitPaneInset = computed(() =>
    paneInset(
      this.app.uiCtrl().suppressContextMenu ? 0 : TOOLBAR_INSET_PX,
      this.splitView.stacked(),
      this.splitView.swapped()
    )
  );

  /** Whether the open split view shows `choice`; null for a second chart. */
  protected isSplitPane(choice: PaneChoice | null): boolean {
    const shown = this.splitPane();
    return (
      this.splitView.enabled() &&
      samePane(shown && paneRef(shown), choice && paneRef(choice))
    );
  }

  protected showSplitPane(choice: PaneChoice | null) {
    this.splitView.show(choice && paneRef(choice));
  }

  /** The main chart's share of the panel; a dragged divider overrides it. */
  protected mainShare = computed(
    () => `var(${SPLIT_SHARE_VAR}, ${this.splitView.shownRatio() * 100}%)`
  );

  protected toggleConstrainMapZoom() {
    this.app.uiConfig.update((current) => {
      return Object.assign({}, current, {
        mapConstrainZoom: !current.mapConstrainZoom
      });
    });
    this.skres.setMapZoomRange();
    this.focusMap();
  }

  protected invertFeatureLabelColor() {
    this.app.uiConfig.update((current) => {
      return Object.assign({}, current, { invertColor: !current.invertColor });
    });
    this.focusMap();
  }

  protected toggleAlertList(show: boolean) {
    this.app.uiCtrl.update((current) => {
      return Object.assign({}, current, { alertList: show });
    });
  }

  protected toggleAutopilotConsole(show: boolean) {
    this.app.uiCtrl.update((current) => {
      return Object.assign({}, current, { autopilotConsole: show });
    });
  }

  protected toggleRouteBuilderConsole(show: boolean) {
    this.app.uiCtrl.update((current) => {
      return Object.assign({}, current, { routeBuilder: show });
    });
  }

  protected toggleSuppressContextMenu(value: boolean) {
    this.app.uiCtrl.update((current) => {
      return Object.assign({}, current, { suppressContextMenu: value });
    });
  }

  /** fullscreen mode */
  protected toggleFullscreen() {
    // Prefixed variants for browsers without the standard Fullscreen API.
    const docel = document.documentElement as HTMLElement & {
      webkitRequestFullScreen?: () => void;
      mozRequestFullscreen?: () => void;
      msRequestFullscreen?: () => void;
    };
    const fscreen: (() => Promise<void> | void) | undefined =
      docel.requestFullscreen ||
      docel.webkitRequestFullScreen ||
      docel.mozRequestFullscreen ||
      docel.msRequestFullscreen;
    if (fscreen) {
      if (!document.fullscreenElement) {
        fscreen.call(docel);
      } else {
        if (document.exitFullscreen) document.exitFullscreen();
      }
      this.focusMap();
    }
  }

  /** ************* */

  private darkThemeApplied?: boolean;
  private setDarkTheme() {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const enabled =
      (this.app.config.display.darkMode.source === 0 && mq.matches) ||
      (this.app.config.display.darkMode.source === 1 &&
        this.app.data.vessels.self.environment.mode === 'night') ||
      this.app.config.display.darkMode.source === -1;
    // called on every realtime delta — skip the DOM work when unchanged
    if (enabled === this.darkThemeApplied) {
      return;
    }
    this.darkThemeApplied = enabled;
    const el = this.overlayContainer.getContainerElement();
    if (enabled) {
      el.classList.add('dark-theme');
    } else {
      el.classList.remove('dark-theme');
    }
    this.app.config.display.darkMode.enabled = enabled;
    this.app.uiCtrl.update((c) => ({ ...c, darkTheme: enabled }));
  }

  /**
   * Overlays were folded into charts (#784). The menu item stays for now as a
   * signpost, so a user looking for an Overlay in its old place is told where
   * it went.
   */
  protected showOverlaysMoved() {
    this.app.showMsgBox(
      'Overlays have moved',
      'Overlays have moved to the Chart list.\n\nYour existing overlays appear there as charts, with the same Time control and auto-refresh.'
    );
  }

  // ** handle map context menu selections **
  protected handleContextMenuSelection(action: string) {
    switch (action) {
      case 'cleartrail':
        this.clearTrail(this.app.data.serverTrail);
        break;
      case 'trail2route':
        this.trailToRoute();
        break;
      case 'cleardestination':
        this.clearDestination();
        break;
      case 'anchor':
        this.displayLeftMenu('anchorWatch', true);
        break;
      case 'weather_forecast':
        this.showWeather('forecast');
        break;
    }
  }
  // ** create route from vessel trail **
  protected async trailToRoute() {
    const { Trail2RouteDialog } =
      await import('src/app/lib/components/dialogs/trail2route-dialog');
    this.dialog
      .open(Trail2RouteDialog, {
        disableClose: true,
        data: { trail: this.app.selfTrail() }
      })
      .afterClosed()
      .subscribe((r) => {
        if (r.result) {
          this.skres.newRouteAt(r.data);
        }
        this.focusMap();
      });
  }

  protected showWeather(mode: string) {
    if (mode === 'forecast') {
      this.bottomSheet
        .open(WeatherForecastModal, {
          disableClose: true,
          data: {
            title: 'Forecast',
            position: this.app.data.vessels.self.position,
            subTitle: 'Location: Vessel Position'
          }
        })
        .afterDismissed()
        .subscribe(() => {
          this.focusMap();
        });
    }
  }

  // display selected experiment UI
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected openExperiment(e: { choice: string; value?: any }) {
    switch (e.choice) {
      case 'debugCapture':
        if (window.isSecureContext) {
          navigator.clipboard.writeText(
            JSON.stringify({
              data: this.app.data,
              config: this.app.config
            })
          );
          this.app.showMessage('Debug data catpured to clipboard.');
        } else {
          this.app.showAlert(
            'Feature Unavailable',
            'This feature is only available in a secure context!\n e.g. https, http://localhost, http://127.0.0.1'
          );
        }
        break;
    }
  }

  // ** display course settings screen **
  protected openCourseSettings() {
    this.bottomSheet
      .open(CourseSettingsModal, {
        disableClose: true,
        data: { title: 'Course Settings' }
      })
      .afterDismissed()
      .subscribe(() => {
        this.focusMap();
      });
  }

  // ************************************************
  /** Handle SignalK Auth token value change */
  protected handleSKAuthChange() {
    const user = this.app.signedInUser();
    if (
      this.app.settingsUser !== null &&
      user &&
      user !== this.app.settingsUser
    ) {
      // signed in as someone else in another app: their settings replace
      // these before the next save, which would otherwise store these in
      // their account
      this.app.settingsUser = user;
      untracked(() => this.refreshAfterSignIn());
    }
    this.signalk.getLoginStatus().subscribe({
      next: (r) => {
        this.app.data.loginRequired = r.authenticationRequired ?? false;
        // the request carries the session cookie, or the token held for
        // this session, so this is that login's state; an admin-only probe
        // would count every non-admin as logged out
        this.app.isLoggedIn.set(r.status === 'loggedIn');
      },
      // an unreachable server leaves the login state as it is
      error: () => this.app.debug('Login status not available')
    });
  }

  /** establish connection to server */
  private connectSignalKServer() {
    this.app.data.selfId = null;
    this.app.data.server = null;
    this.signalk.proxied = this.app.config.signalk.proxied;
    this.signalk
      .connect(
        this.app.hostDef.name,
        this.app.hostDef.port,
        this.app.hostDef.ssl
      )
      .subscribe({
        next: () => {
          // the client accepts no token, though its setter is typed string
          this.signalk.authToken = this.app.getFBToken() as string;
          this.app.watchSKLogin();
          this.app.settingsUser = this.app.signedInUser();
          this.userConfigLoaded = this.loadUserConfig().finally(() => {
            this.loadSymbolsThenFetchResources();
            // after user config is final so persisted widget placements
            // reflect the server-stored layout, not a stale local copy;
            // the screen's layout is settled before the widgets are placed
            void this.layouts.init().finally(() => this.plotterExt.init());
          });
          this.getFeatures();
          this.app.data.server = this.signalk.server.info;
          this.openSKStream();
        },
        error: () => {
          this.app.showMessage(
            'Unable to contact Signal K server! (Retrying in 5 secs)',
            false,
            5000
          );
          setTimeout(() => this.connectSignalKServer(), 5000);
        }
      });
  }

  // ** discover server features **
  private async getFeatures() {
    // check server features
    const ff = {
      anchorApi: false,
      autopilotApi: false,
      weatherApi: false,
      radarApi: false,
      notificationApi: false,
      buddyList: false,
      tidalApi: false
    };
    (
      this.signalk.get('/signalk/v2/features?enabled=1') as Observable<{
        apis: string[];
        plugins: Array<{ id: string; version: string }>;
      }>
    ).subscribe(
      (res) => {
        // detect apis
        ff.weatherApi = res.apis.includes('weather');
        ff.autopilotApi = res.apis.includes('autopilot');
        ff.radarApi = res.apis.includes('radar');
        ff.notificationApi = res.apis.includes('notifications');

        // detect plugins
        const hasPlugin = {
          charts: false,
          pmTiles: false,
          anchorAlarm: false,
          hoekensAnchorAlarm: false
        };

        res.plugins.forEach((p: { id: string; version: string }) => {
          // anchor alarm
          if (p.id === 'anchoralarm') {
            this.app.debug('*** found anchoralarm plugin');
            ff.anchorApi = true;
            hasPlugin.anchorAlarm = true;
          }
          // 2.12.0 moves the anchor through setZone, which Anchor Watch uses.
          if (
            p.id === 'hoekens-anchor-alarm' &&
            semver.satisfies(p.version, '>=2.12.0')
          ) {
            this.app.debug('*** found hoekens-anchor-alarm plugin');
            ff.anchorApi = true;
            hasPlugin.hoekensAnchorAlarm = true;
          }
          // buddy list
          if (p.id === 'signalk-buddylist-plugin') {
            this.app.debug('*** found buddylist plugin');
            ff.buddyList = semver.satisfies(p.version, '>1.2.0') ? true : false;
          }
          // PMTiles support
          if (p.id === 'signalk-pmtiles-plugin') {
            this.app.debug('*** found PMTiles plugin');
            hasPlugin.pmTiles = true;
          }
          // tidal currents
          if (p.id === 'signalk-tidal-currents') {
            this.app.debug('*** found signalk-tidal-currents plugin');
            ff.tidalApi = true;
          }
        });
        // With both installed, keep the plugin Anchor Watch was built on.
        this.anchor.setPlugin(
          hasPlugin.hoekensAnchorAlarm && !hasPlugin.anchorAlarm
            ? 'hoekens-anchor-alarm'
            : 'anchoralarm'
        );
        this.app.featureFlags.update((current) => {
          return Object.assign({}, current, ff);
        });
      },
      () => {
        this.app.debug('*** Features API not present!');
      }
    );

    // Get unit preferences from the signal k server
    this.app.fetchUnitPrefsFromSKServer();

    // Tracks go to the Track API when it can hold them; /resources/tracks is
    // then only read, to move what it still holds.
    const trackStore = await this.skres.detectTrackStore();
    // Check for custom resource collections
    const rcs = await this.skresOther.initCustomCollections(
      trackStore ? ['tracks'] : []
    );
    this.app.featureFlags.update((current) => {
      return Object.assign({}, current, rcs, { trackStore });
    });
    if (trackStore) {
      if (this.app.featureFlags().resourceTracks) {
        // Moving rewrites track selections and saves the config, which must
        // be the user's config from the server, not the local one it replaces.
        // If a signed-in user's config could not be read, the move waits for
        // a later connect: the tracks stay where they are until then.
        const configLoaded = await this.userConfigLoaded;
        if (configLoaded || !this.app.isLoggedIn()) {
          await this.moveResourceTracks();
        }
      }
    }
    // The startup refresh can run before the flags above are set and list
    // nothing, so tracks are listed again once their source is known.
    if (this.app.tracksAvailable()) {
      this.skres.refreshTracks();
    }
  }

  /** Move Freeboard's tracks from /resources/tracks into the Track API. */
  private async moveResourceTracks() {
    try {
      const moved = await this.skres.migrateResourceTracks();
      if (moved !== 0) {
        this.app.saveConfig();
        this.app.showMessage(
          `Moved ${moved} track${moved === 1 ? '' : 's'} to the Track API.`
        );
      }
    } catch (err) {
      console.warn('Tracks not moved to the Track API:', err);
    }
  }

  // ** start trail / AIS timers
  private startTimers() {
    // ** start trail logging interval timer
    this.app.debug(`Starting Trail logging timer...`);
    this.timers.push(
      setInterval(() => {
        this.processTrail();
      }, 5000)
    );
  }
  // ** stop timers
  private stopTimers() {
    this.app.debug(`Stopping timers:`);
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
  }

  /** process local vessel trail
   * @param trailData Vessel trail data from server (stream.trail$), empty when
   * the server has none recorded; omitted when called from the timer
   */
  private processTrail(trailData?: MultiLineString) {
    if (!this.app.config.vessels.trail) {
      return;
    }
    if (trailData) {
      // Also when the server has nothing recorded: the next request is left to
      // the timer, as asking from here would repeat as fast as it replies.
      this.markTrailRefreshed();
    }
    // ** update vessel trail **
    const t = this.app.selfTrail().slice(-1);
    const position = this.app.data.vessels.self.position;
    if (this.app.data.vessels.showSelf && position) {
      if (t.length === 0) {
        this.app.stampTrailPoint(position);
        this.app.selfTrail.update((current) => {
          const st = ([] as Position[]).concat(current);
          st.push(position);
          return st;
        });
        return;
      }
      if (position[0] !== t[0][0] || position[1] !== t[0][1]) {
        this.app.stampTrailPoint(position);
        this.app.selfTrail.update((current) => {
          const st = ([] as Position[]).concat(current);
          st.push(position);
          return st;
        });
      }
    }

    if (!trailData || trailData.length === 0) {
      if (!trailData && this.trailRefreshDue()) {
        this.markTrailRefreshed();
        // Only the recent part has moved on; the older bands can reach
        // back over the whole recorded history.
        this.stream.requestTrailFromServer(true);
      }
      this.app.selfTrail.update((current) => current.slice(-5000));
    } else {
      // use server trail data, keep minimal local trail data
      const lastseg = trailData.slice(-1);
      const lastpt: LineString =
        lastseg.length !== 0
          ? lastseg[0].slice(-1)
          : trailData.length > 1
            ? trailData[trailData.length - 2].slice(-1)
            : [];
      // the local trail carries on from the server trail's last point: give
      // it the server's time for it, so the two join into one passage
      const timed = this.app.selfTrailTimed()?.times;
      const lastTime = timed?.[timed.length - 1]?.slice(-1)[0];
      if (lastpt[0] && lastTime) {
        this.app.stampTrailPoint(lastpt[0], lastTime);
      }
      this.app.selfTrail.update(() => lastpt);
    }
    const trailId = this.mode === SKSTREAM_MODE.PLAYBACK ? 'history' : 'self';
    this.app.db.saveTrail(trailId, this.app.selfTrail());
  }

  private markTrailRefreshed() {
    this.trailRefreshed = {
      at: Date.now(),
      position: this.app.data.vessels.self.position
    };
  }

  /** Whether the timer should refresh the server trail: TRAIL_REFRESH_MS after
   * the last time, once the vessel has moved. The length of the local trail
   * can't tell, as points are also added to it with each vessel update. Not in
   * history playback, whose trail is drawn from the positions played back. */
  private trailRefreshDue(): boolean {
    const { at, position: last } = this.trailRefreshed;
    const position = this.app.data.vessels.self.position;
    return (
      this.mode === SKSTREAM_MODE.REALTIME &&
      this.app.data.serverTrail &&
      this.app.serverTrailWanted() &&
      Date.now() - at >= TRAIL_REFRESH_MS &&
      (position?.[0] !== last?.[0] || position?.[1] !== last?.[1])
    );
  }

  /** stream.trackSource$ handler: the server's recorded-track source is known
   * (on every (re)connect), so the trail can now be fetched from it. */
  private handleTrackSource(source: TrackSource) {
    this.app.debug('Track source:', source);
    if (this.app.config.vessels.trail && this.app.serverTrailWanted()) {
      this.stream.requestTrailFromServer();
    }
    this.showTrackApiNotice(source);
  }

  /** Back in view after the page was hidden. Meanwhile the browser held back
   * the timer that extends the local trail, or froze the page, so the trail
   * would run straight from where it stopped to the vessel. The server trail
   * has the points in between: fetch it again. Not in history playback,
   * whose trail is drawn from the positions played back. */
  @HostListener('document:visibilitychange')
  protected onVisibilityChange() {
    if (
      document.visibilityState === 'visible' &&
      this.mode === SKSTREAM_MODE.REALTIME &&
      this.app.config.vessels.trail &&
      this.app.serverTrailWanted()
    ) {
      this.stream.requestTrailFromServer();
    }
  }

  /** While tracks come from the v1 fallback, say once per session that the
   * interface is going away, until the user ticks "Don't show this message
   * again" (remembered on this device). */
  private showTrackApiNotice(source: TrackSource) {
    if (source.api !== 'v1' || this.trackApiNoticeShown) {
      return;
    }
    try {
      if (localStorage.getItem(TRACK_API_NOTICE_KEY)) {
        return;
      }
    } catch {
      // storage unavailable — show the notice
    }
    this.trackApiNoticeShown = true;
    this.app
      .showAlert(
        'Vessel Tracks',
        trackApiNoticeMessage(source),
        'OK',
        "Don't show this message again"
      )
      .subscribe((r: { checked?: boolean }) => {
        if (r?.checked) {
          try {
            localStorage.setItem(TRACK_API_NOTICE_KEY, '1');
          } catch {
            // storage unavailable — the notice shows again next start
          }
        }
      });
  }

  // ** stream.trail$ event handler (vessel trail from server) **
  private handleTrailUpdate(e: {
    action: string;
    mode: string;
    data: MultiLineString;
  }) {
    if (e.action === 'get' && e.mode === 'trail') {
      if (this.app.serverTrailWanted()) {
        this.app.selfTrailFromServer.update(() => {
          return e.data;
        });
      }
      this.processTrail(e.data);
    }
  }

  /** Handle setting change events
   * @param e setting change identifier
   */
  private handleSettingChangeEvent(e?: string[]) {
    if (e?.includes('darkTheme')) {
      this.setDarkTheme();
    }

    if (e?.includes('headingAttribute')) {
      this.app.debug('True / Magnetic selection changed..');
      this.app.data.vessels.self.heading = this.app.useMagnetic
        ? this.app.data.vessels.self.headingMagnetic
        : this.app.data.vessels.self.headingTrue;
      this.app.data.vessels.self.cog = this.app.useMagnetic
        ? this.app.data.vessels.self.cogMagnetic
        : this.app.data.vessels.self.cogTrue;
      this.app.data.vessels.self.wind.direction = this.app.useMagnetic
        ? this.app.data.vessels.self.wind.mwd
        : this.app.data.vessels.self.wind.twd;

      this.app.data.vessels.aisTargets.forEach((v) => {
        v.heading = this.app.useMagnetic ? v.headingMagnetic : v.headingTrue;
        v.cog = this.app.useMagnetic ? v.cogMagnetic : v.cogTrue;
        v.wind.direction = this.app.useMagnetic ? v.wind.mwd : v.wind.twd;
      });
      this.app.sTrueMagChoice.set(this.app.config.units.headingAttribute);
    }

    if (e?.includes('videoUrl')) {
      this.vidUrl.update(() =>
        this.dom.bypassSecurityTrustResourceUrl(
          `${this.app.config.resources.video.url}`
        )
      );
    }

    // ** trail **
    if (e?.includes('vesselTrail') || e?.includes('trailSource')) {
      if (this.app.config.vessels.trail) {
        // show trail
        if (this.app.serverTrailWanted()) {
          this.stream.requestTrailFromServer();
        } else {
          this.app.data.serverTrail = false;
        }
      }
    }
  }

  // ** trigger focus of the map so keyboard controls work
  protected focusMap() {
    // Keys go to the chart with focus: the active pane of the split view.
    const pane = this.splitView.secondaryActive()
      ? this.splitView.secondaryMap()
      : null;
    if (pane) {
      pane.getTargetElement()?.focus();
      return;
    }
    this.mapSetFocus.update(() => Date().valueOf());
  }

  // ********* SIDENAV ACTIONS *************

  protected openDrawer() {
    void this.sideright()?.open();
  }

  protected closeDrawer() {
    void this.sideright()?.close();
  }

  /** control left menu display  */
  protected displayLeftMenu(menulist = '', show = false) {
    const lm = {
      leftMenuPanel: show,
      routeList: false,
      waypointList: false,
      chartList: false,
      noteList: false,
      regionList: false,
      trackList: false,
      aisList: false,
      resourceGroups: false,
      layoutList: false,
      anchorWatch: false,
      weatherList: false
    };
    switch (menulist) {
      case 'routeList':
        lm.routeList = show;
        break;
      case 'waypointList':
        lm.waypointList = show;
        break;
      case 'chartList':
        lm.chartList = show;
        break;
      case 'noteList':
        lm.noteList = show;
        break;
      case 'regionList':
        lm.regionList = show;
        break;
      case 'trackList':
        lm.trackList = show;
        break;
      case 'anchorWatch':
        lm.anchorWatch = show;
        break;
      case 'aisList':
        lm.aisList = show;
        break;
      case 'resourceGroups':
        lm.resourceGroups = show;
        break;
      case 'layoutList':
        lm.layoutList = show;
        break;
      case 'weatherList':
        lm.weatherList = show;
        break;
      default:
        lm.leftMenuPanel = false;
    }
    this.leftMenuCtrl.update(() => lm);
    if (!show) {
      this.focusMap();
    }
  }

  /** handle resource info event */
  protected handleResourceInfo(collection: SKResourceType, id: string) {
    // Details opened from a list: Move belongs to a waypoint or note tapped on
    // the map, so forget the last tap, even if it was this resource. Any list:
    // a region's or route's panel lists its notes too.
    this.mapInteract.tapped.set(null);
    if (collection === 'notes' && !this.app.useInfoPanel()) {
      this.skres.noteSelected(id, false);
    } else if (collection === 'regions' && !this.app.useInfoPanel()) {
      this.skres.editRegionInfo(id);
    } else if (collection === 'waypoints' && !this.app.useInfoPanel()) {
      this.skres.showWaypointInfo(id);
    } else if (collection === 'routes' && !this.app.useInfoPanel()) {
      this.skres.editRouteInfo(id);
    } else {
      this.infoPanel.open(collection, id);
    }
  }

  /** Start moving a Note from the info panel (close the panel first so the
   * map's Modify interaction is unobstructed). */
  protected onNoteMove(id: string) {
    if (this.infoPanel.opened()) {
      this.infoPanel.close();
      this.closeDrawer();
    }
    this.skres.startNoteModify(id);
  }

  /** Start moving a Waypoint from the info panel, closing it first so the
   * map's Modify interaction is unobstructed (as for notes). */
  protected onWaypointMove(id: string) {
    if (this.infoPanel.opened()) {
      this.infoPanel.close();
      this.closeDrawer();
    }
    this.skres.startWaypointModify(id);
  }

  // ********* MAIN MENU ACTIONS *************

  // ** open about dialog **
  protected async openAbout() {
    const { AboutDialog } =
      await import('src/app/lib/components/dialogs/common-dialogs');
    this.dialog
      .open(AboutDialog, {
        disableClose: false,
        data: {
          name: this.app.name,
          version: this.app.version,
          description: this.app.description,
          logo: this.app.logo,
          url: this.app.url
        }
      })
      .afterClosed()
      .subscribe(() => this.focusMap());
  }

  // ** open settings dialog **
  protected async openSettings() {
    const { SettingsDialog } =
      await import('src/app/modules/settings/components/settings-dialog');
    this.dialog
      .open(SettingsDialog, {
        disableClose: true,
        data: {},
        width: '1000px',
        maxWidth: '96vw',
        height: '80vh'
      })
      .afterClosed()
      .subscribe(() => {
        this.focusMap();
      });
  }

  protected async openFeatureBrowser() {
    // opening the browser (any entry point) marks all change events seen
    this.whatsNew.markAllSeen();
    const { FeatureBrowserDialog } =
      await import('src/app/modules/features/feature-browser-dialog');
    this.dialog
      .open(FeatureBrowserDialog, {
        data: {},
        width: '900px',
        maxWidth: '96vw'
      })
      .afterClosed()
      .subscribe(() => {
        this.focusMap();
      });
  }

  /** GPX / GeoJSON imports */
  protected importFile(f: { data: string | ArrayBuffer; name: string }) {
    if ((f.data as string).indexOf('<gpx ') !== -1) {
      this.processGPX(f);
    } else if (
      (f.data as string).indexOf(`"type": "FeatureCollection",`) !== -1
    ) {
      this.processGeoJSON(f);
    } else {
      this.app.showAlert('Import', 'File format not supported!');
    }
    this.focusMap();
  }

  /** process GPX file */
  protected async processGPX(f: { data: string | ArrayBuffer; name: string }) {
    const { GPXImportDialog } =
      await import('src/app/modules/gpx/gpxload-dialog');
    this.dialog
      .open(GPXImportDialog, {
        disableClose: true,
        data: {
          fileData: f.data,
          fileName: f.name
        }
      })
      .afterClosed()
      .subscribe((res: { errCount: number; errList: ErrorList }) => {
        if (typeof res.errCount === 'undefined' || res.errCount < 0) {
          // cancelled
          this.focusMap();
          return;
        }
        this.fetchResources();
        if (res.errCount === 0) {
          this.app.showMsgBox(
            'GPX Load',
            'GPX file resources loaded successfully.'
          );
        } else {
          this.app.showErrorList(res.errList);
        }
        this.focusMap();
      });
  }

  /** Export resources to GPX file */
  protected async exportToGPX() {
    await this.gpxExport.exportResources();
    this.focusMap();
  }

  /** process GeoJSON file */
  protected async processGeoJSON(f: {
    data: string | ArrayBuffer;
    name: string;
  }) {
    const { GeoJSONImportDialog } =
      await import('src/app/lib/components/dialogs/geojson/geojson-dialog');
    this.dialog
      .open(GeoJSONImportDialog, {
        disableClose: true,
        data: {
          fileData: f.data,
          fileName: f.name
        }
      })
      .afterClosed()
      .subscribe((errCount) => {
        if (errCount < 0) {
          return;
        } // cancelled
        this.fetchResources();
        if (errCount === 0) {
          this.app.showMsgBox(
            'GeoJSON Load',
            'GeoJSON features loaded successfully.'
          );
        } else {
          this.app.showAlert(
            'GeoJSON Load',
            'Completed with errors!\nNot all features were loaded.'
          );
        }
        this.focusMap();
      });
  }

  // ** show login dialog **
  protected async showLogin(
    message?: string | null,
    cancelWarning = true,
    onConnect?: boolean
  ): Promise<void> {
    const { LoginDialog } =
      await import('src/app/lib/components/dialogs/common-dialogs');
    this.dialog
      .open(LoginDialog, {
        disableClose: true,
        data: { message: message || 'Login to Signal K server.' }
      })
      .afterClosed()
      .subscribe((res) => {
        if (!res.cancel) {
          this.signalk.login(res.user, res.pwd).subscribe({
            next: (r) => {
              // ** authenticated
              this.app.applyLoginToken((r as { token: string }).token);
              this.app.settingsUser = res.user;
              this.refreshAfterSignIn();
              if (onConnect) {
                this.queryAfterConnect();
              }
              this.app.isLoggedIn.set(true);
            },
            error: () => {
              // ** auth failed
              this.app.setAuthToken(null);
              this.signalk.isLoggedIn().subscribe((r) => {
                this.app.isLoggedIn.set(r);
              });
              if (onConnect) {
                this.app
                  .showConfirm(
                    'Invalid Username or Password.',
                    'Authentication Failed:',
                    'Try Again'
                  )
                  .subscribe(() => {
                    this.showLogin(null, false, true);
                  });
              } else {
                this.app
                  .showConfirm(
                    'Invalid Username or Password.\nNote: Choosing CLOSE may make operations requiring authentication unavailable.',
                    'Authentication Failed:',
                    'Try Again',
                    'Close'
                  )
                  .subscribe((r) => {
                    if (r) {
                      this.showLogin();
                    }
                  });
              }
            }
          });
        } else {
          this.signalk.isLoggedIn().subscribe((r: boolean) => {
            this.app.isLoggedIn.set(r);
          });
          if (onConnect) {
            this.showLogin(null, false, true);
          } else {
            if (cancelWarning) {
              this.app.showAlert(
                'Login Cancelled:',
                `Update operations are NOT available until you have authenticated to the Signal K server.`
              );
            }
          }
        }
        this.focusMap();
      });
  }

  protected async showPlaybackSettings() {
    const { PlaybackDialog } =
      await import('src/app/lib/components/dialogs/playback-dialog');
    this.dialog
      .open(PlaybackDialog, {
        disableClose: false
      })
      .afterClosed()
      .subscribe((r) => {
        if (r.result) {
          // OK: switch to playback mode
          this.switchMode(SKSTREAM_MODE.PLAYBACK, r.query);
        } else {
          // cancel: restarts realtime mode
          this.switchMode(SKSTREAM_MODE.REALTIME);
        }
        this.focusMap();
      });
  }

  // ***** OPTIONS MENU ACTONS *******

  /**
   * Shows a place on the active chart pane
   * @param position Location to center the map
   * @param zoomTo The least zoom the place needs: a pane already further in
   * keeps its zoom
   */
  protected centerAndZoom(position: Position, zoomTo?: number | null) {
    if (this.splitView.secondaryActive()) {
      this.splitView.centerOn(position, zoomTo ?? undefined);
      return;
    }
    this.centerMainChart(
      position,
      typeof zoomTo === 'number' && zoomTo > this.app.config.map.zoomLevel
        ? zoomTo
        : undefined
    );
  }

  /** A programmatic map move (a plotter extension, a buddy's LOCATE). */
  private applyMapMove(req: {
    center: Position;
    zoom?: number;
    activePane?: boolean;
    exactZoom?: boolean;
  }) {
    // A place to show goes to the active pane, as from the lists, which
    // stops following there. Extensions move the main chart: they don't know
    // about the split.
    if (req.activePane && this.splitView.secondaryActive()) {
      this.splitView.centerOn(req.center, req.zoom, req.exactZoom);
      return;
    }
    // An explicit reposition outranks follow-vessel mode: turn it off so the
    // requested view isn't immediately re-centered on the vessel.
    this.app.uiConfig.update((c) => (c.mapMove ? { ...c, mapMove: false } : c));
    this.centerMainChart(req.center, req.zoom);
  }

  /** Load a newly signed-in user's settings and what depends on them */
  private refreshAfterSignIn() {
    void this.loadUserConfig().finally(() => {
      // also when the settings stay as they were: signed in, the
      // server may hand out resources it withheld before
      this.loadSymbolsThenFetchResources();
      // signed in: the screen's layout can settle now, even when
      // the user has no settings stored yet; then re-run plotter
      // extension discovery, so auth-gated extensions and the
      // server-stored widget layout appear without a page reload
      void this.layouts.init().finally(() => this.plotterExt.init());
    });
  }

  /**
   * Load the user's config from the server. When it replaces this browser's
   * config, move the map to the new centre. The zoom follows the config
   * already; without this the view stays put while the stored centre changes,
   * so a screen nobody touches keeps saving a centre it never showed.
   */
  private loadUserConfig(): Promise<boolean> {
    return this.app.loadUserConfigfromServer().then((applied) => {
      if (applied) {
        this.mapCenter.update(() => this.app.config.map.center);
      }
      return applied;
    });
  }

  private centerMainChart(position: Position, zoomTo?: number) {
    this.mapCenter.update(() => position);
    if (typeof zoomTo === 'number') {
      this.app.config.map.zoomLevel = zoomTo;
    }
  }

  protected toggleAisTargets() {
    this.app.config.ui.showAisTargets = !this.app.config.ui.showAisTargets;
    if (this.app.config.ui.showAisTargets) {
      this.stream.aisTargetUpdated();
    }
    this.app.saveConfig();
  }

  protected toggleCourseData() {
    this.app.config.ui.showCourseData = !this.app.config.ui.showCourseData;
    this.app.saveConfig();
  }

  protected toggleNotes() {
    this.app.config.ui.showNotes = !this.app.config.ui.showNotes;
    this.app.saveConfig();
  }

  // ** delete vessel trail **
  protected clearTrail(noprompt = false) {
    const doClear = () => {
      if (!this.app.data.serverTrail) {
        this.app.selfTrail.set([]);
      } else {
        if (this.app.serverTrailWanted()) {
          this.stream.requestTrailFromServer(); // request trail from server
        }
      }
    };
    if (noprompt) {
      doClear();
    } else {
      if (!this.app.data.serverTrail) {
        this.app
          .showConfirm(
            'Clear Vessel Trail',
            'Do you want to delete the vessel trail?'
          )
          .subscribe((res) => {
            if (res) {
              doClear();
            }
          });
      }
    }
  }

  // ** clear course / navigation data **
  protected clearCourseData() {
    this.course.initCourseData();
  }

  // ** clear active destination **
  protected clearDestination() {
    this.course.clearCourse();
  }

  /** Stop navigating from the course panel once the user confirms: its
   * button is easy to hit by accident in rough seas. */
  protected confirmStopNavigating() {
    this.app
      .showConfirm(
        'Stop navigating? This clears the active route or destination.',
        'Stop Navigating',
        'Stop',
        'Cancel'
      )
      .subscribe((r) => {
        if (r) {
          this.clearDestination();
        }
      });
  }

  // ********** MAP / UI ACTIONS **********

  // ** set active route starting at nearest point **
  // A drawn route that was never saved is followed as a temporary route.
  protected async activateRoute(id: string) {
    // A stored draft keeps its draft id (e.g. in a popover opened before it
    // was stored); navigate the stored route it now points at.
    const buffer = this.routeBuffers.get(id);
    if (buffer?.saved && buffer.href) {
      id = buffer.href;
    }
    const isDraft = this.temporaryRoutes.isDraft(id);
    let coordinates = isDraft
      ? (this.routeBuffers.get(id)?.points.map((p) => p.position) as
          LineString | undefined)
      : this.skres.fromCache('routes', id)?.[1].feature.geometry.coordinates;
    if (!coordinates) {
      // Only routes displayed on the map are cached; the Routes list can open
      // the info panel of any route.
      try {
        coordinates = (await this.skres.fromServer('routes', id)).feature
          .geometry.coordinates;
      } catch (err) {
        this.app.parseHttpErrorResponse(err);
        return;
      }
    }
    const start = (pointIndex?: number) =>
      isDraft
        ? this.temporaryRoutes.start(id, pointIndex)
        : this.course.activateRoute(id, pointIndex);
    const cpi = GeoUtils.closestForwardPoint(
      coordinates,
      this.app.data.vessels.self.position,
      Convert.radiansToDegrees(this.app.data.vessels.self.heading ?? undefined)
    );
    if (cpi === -1) {
      this.app
        .showConfirm(
          'Closest point is behind vessel!\nDo you want to start from the first point?',
          'Start Route'
        )
        .subscribe((r) => {
          if (r) {
            start();
          }
        });
      return;
    }
    start(cpi);
  }

  // ** Increment / decrement next active route point **
  // Stepping is a manual skip, so like Skip it heads straight from the vessel.
  protected routeNextPoint(pointIndex: number) {
    this.course.rejoinRouteAt(pointIndex);
    this.focusMap();
  }

  // ** show feature (vessel/AtoN/Aircraft/Route points) properties **
  protected async featureProperties(e: {
    id: string;
    type: string;
    resource?: FBRoute;
  }) {
    let v: FBRoute | SKVessel | SKSaR | SKAircraft | SKAtoN | undefined;
    if (e.type === 'route') {
      try {
        // A route with a live edit buffer — a never-saved draft, or a stored
        // route with pending edits — is opened from the buffer-derived route the
        // map passes (no server fetch), and reorders persist back to the buffer
        // (#583). Navigation is hidden for the whole buffer case (noButtons):
        // Start/Go-to act on the *persisted* route via its href, but a draft has
        // none and a dirty route's buffer id isn't its server href — and either
        // way navigation would ignore the unsaved reordered geometry.
        const isBuffer = !!e.resource;
        let route: FBRoute[1];
        if (e.resource) {
          route = e.resource[1];
        } else {
          this.app.sIsFetching.set(true);
          route = await this.skres.fromServer('routes', e.id);
          this.app.sIsFetching.set(false);
        }
        if (route) {
          this.bottomSheet
            .open(ActiveResourcePropertiesModal, {
              disableClose: true,
              data: {
                title: 'Route Properties',
                resource: [e.id, route, false],
                type: e.type,
                noButtons: isBuffer
              }
            })
            .afterDismissed()
            .subscribe((deactivate: boolean) => {
              if (deactivate) {
                this.clearDestination();
              }
              this.focusMap();
            });
        }
      } catch (err) {
        this.app.sIsFetching.set(false);
        this.app.parseHttpErrorResponse(err);
      }
    } else if (e.type === 'aton' || e.type === 'meteo') {
      let title: string;
      let icon: string;
      let atonType: string;
      if (e.type === 'meteo') {
        v = this.app.data.meteo.get(e.id);
        title = 'Meteo Properties';
        icon = 'air';
        atonType = e.type;
      } else if (e.id.slice(0, 3) === 'sar') {
        v = this.app.data.sar.get(e.id);
        title = 'SaR Properties';
        icon = 'tour';
        atonType = 'sar';
      } else if (e.id.startsWith('targets.')) {
        // the target as the chart draws it, which takes its position and
        // motion from whichever linked sensor reported last
        v =
          unlinkedTargets(
            this.app.data.targets,
            new Map(),
            this.app.data.vessels.self
          ).get(e.id) ?? this.app.data.targets.get(e.id);
        title = 'Target Properties';
        icon = 'radar';
        atonType = 'aton';
      } else {
        v = this.app.data.atons.get(e.id);
        title = 'AtoN Properties';
        icon = 'beenhere';
        atonType = 'aton';
      }
      if (v) {
        this.bottomSheet
          .open(AtoNPropertiesModal, {
            disableClose: true,
            data: {
              title: title,
              target: v,
              id: e.id,
              icon: icon,
              type: atonType
            }
          })
          .afterDismissed()
          .subscribe(() => this.focusMap());
      }
    } else if (e.type === 'aircraft') {
      v = this.app.data.aircraft.get(e.id);
      if (v) {
        this.bottomSheet
          .open(AircraftPropertiesModal, {
            disableClose: true,
            data: {
              title: 'Aircraft Properties',
              target: v,
              id: e.id
            }
          })
          .afterDismissed()
          .subscribe(() => this.focusMap());
      }
    } else if (e.type === 'alarm') {
      this.notiMgr.showAlertInfo(e.id);
    } else {
      // vessel
      const id =
        e.type === 'self'
          ? e.type
          : e.id.includes('vessels.')
            ? e.id.split('.')[1]
            : e.id;
      try {
        this.app.sIsFetching.set(true);
        v = await this.skres.vesselFromServer(id);
        this.app.sIsFetching.set(false);
        if (v) {
          this.bottomSheet
            .open(AISPropertiesModal, {
              disableClose: true,
              data: {
                title: 'Vessel Properties',
                target: v
              }
            })
            .afterDismissed()
            .subscribe(() => this.focusMap());
        }
      } catch (err) {
        this.app.sIsFetching.set(false);
        this.app.parseHttpErrorResponse(err);
      }
    }
  }

  // ** handle drag and drop of files onto map container**
  protected mapDragOver(e: DragEvent) {
    e.preventDefault();
  }

  protected mapDrop(e: DragEvent) {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (files) {
      if (files.length > 1) {
        this.app.showAlert(
          'Load Resources',
          'Multiple files provided!\nPlease select only one file for processing.'
        );
      } else {
        const reader = new FileReader();
        reader.onerror = () => {
          this.app.showAlert(
            'File Load error',
            `There was an error reading the file contents!`
          );
        };
        // text or a link dropped on the map arrives with no file
        if (!files[0]?.name) {
          return;
        }
        const fname = files[0].name;
        reader.onload = () => {
          // readAsText yields a string once loaded
          this.processGPX({ name: fname, data: reader.result as string });
        };
        reader.readAsText(files[0]);
      }
    }
  }

  // ********* MODE ACTIONS *************

  // ** set the active vessel to the supplied UUID **
  protected switchActiveVessel(uuid: string | null = null) {
    this.app.data.vessels.activeId = uuid;
    if (!uuid) {
      this.app.data.vessels.active = this.app.data.vessels.self;
    } else {
      const av = this.app.data.vessels.aisTargets.get(uuid);
      if (!av) {
        this.app.data.vessels.active = this.app.data.vessels.self;
        this.app.data.vessels.activeId = null;
      } else {
        this.app.data.vessels.active = av;
        this.infoPanel.close();
      }
    }
    this.app.data.activeRoute = null;
    this.clearCourseData();
    this.app.debug(`** Active vessel: ${this.app.data.vessels.activeId} `);
    this.app.debug(this.app.data.vessels.active);
  }

  // ** switch between realtime and history playback modes
  protected switchMode(toMode: SKSTREAM_MODE, options?: StreamOptions) {
    this.app.debug(`switchMode from: ${this.mode} to ${toMode}`);
    if (toMode === SKSTREAM_MODE.PLAYBACK) {
      // ** history playback
      this.app.db.saveTrail('self', this.app.selfTrail());
      this.app.selfTrail.set([]);
    } else {
      // ** realtime data
      this.app.db.getTrail('self').then((t) => {
        this.app.selfTrail.update(() => (t && t.value ? t.value : []));
      });
    }
    this.switchActiveVessel();
    this.openSKStream(options, toMode, true);
  }

  // ** show select mode dialog
  protected showSelectMode() {
    if (this.mode === SKSTREAM_MODE.REALTIME) {
      // request history playback
      this.app
        .showConfirm(
          'Do you want to change to History Playback mode?',
          'Switch Mode'
        )
        .subscribe((r) => {
          if (r) {
            this.showPlaybackSettings();
          }
        });
    } else {
      // request realtime
      this.app
        .showConfirm(
          'Do you want to exit History Playback mode?',
          'Exit History Playback'
        )
        .subscribe((r) => {
          if (r) {
            this.switchMode(SKSTREAM_MODE.REALTIME);
          }
        });
    }
  }

  // ******** DRAW / EDIT EVENT HANDLERS ************

  /** Handle OL selection end event and prompt */
  protected handleSelectionEnded(selection: SelectionResultDef) {
    if (selection.mode === 'seedChart') {
      // seedChartCache alerts when the chart is missing
      this.skres.seedChartCache(
        selection.data as FBChart,
        selection.bbox as Position[]
      );
    }
  }

  /**
   * Start feature drawing mode
   * @param f type of feature to draw
   */
  protected drawFeature(f: DrawFeatureType) {
    this.mapInteract.startDrawing(f);
  }

  /** Add a waypoint at the active vessel, once it reports a position. */
  protected newWaypointAtVessel() {
    const position = this.app.data.vessels.active.position;
    if (position) {
      this.skres.newWaypointAt(position);
    }
  }

  /** Handle feature DrawEnded event and prompt to save */
  /**
   * Route info-panel "edit" action. For an unsaved live buffer this is the
   * "Save" button: persist it to a stored route. For a saved route it edits
   * the name/description as before.
   */
  protected onRouteInfoEdit(id: string) {
    // The registry also mirrors clean saved routes, so route only an unsaved
    // draft / pending-edit buffer to the save flow; a clean saved route uses the
    // normal route-details edit path. A saved drawing's buffer stays keyed
    // under the drawing's id, so the stored route's id finds it by its href.
    const b = this.routeBuffers.getForRoute(id);
    if (b && (!b.saved || b.dirty)) {
      this.saveRouteBuffer(b.routeId);
    } else {
      this.skres.editRouteInfo(id);
    }
  }

  /**
   * Persist an unsaved route edit buffer to a stored route via the Route
   * Details dialog (name/description). On save, discard the buffer and re-open
   * the info panel on the now-saved route (so its action becomes "Edit").
   * Cancelling the dialog leaves the buffer unsaved.
   */
  protected async saveRouteBuffer(bufferId: string) {
    // The shared save bridge handles the naming dialog, the server write,
    // the route.saved event and discarding the buffer; we just re-open the
    // info panel on the now-saved route so its action becomes "Edit".
    // dialog: true — the FSK SAVE button always prompts for a name.
    try {
      const result = await this.plotterExt.saveBuffer(bufferId, {
        dialog: true,
        promote: true
      });
      if (result) {
        this.infoPanel.open('routes', result.href);
      }
    } catch {
      // saveBuffer already surfaced the server error via parseHttpErrorResponse;
      // the buffer stays dirty so the user can retry.
    }
  }

  protected handleDrawEnded(e: DrawFeatureInfo) {
    this.mapInteract.isDrawing();
    // A completed draw is no longer being edited — clear the marker (set on
    // modify drags during the draw, otherwise never reset) so resource-list
    // visibility checkboxes don't stay disabled.
    this.app.data.editingId = '';
    switch (this.mapInteract.draw.resourceType) {
      case 'note': {
        const params: NoteEditorRequest = {
          position: e.coordinates as Position
        };
        if (this.mapInteract.draw.properties['group']) {
          params.group = this.mapInteract.draw.properties['group'];
        }
        this.skres.showNoteEditor(params);
        break;
      }
      case 'waypoint':
        this.skres.newWaypointAt(e.coordinates as Position);
        break;
      case 'route':
        // Draw a route into a live edit buffer (rendered as an amber draft)
        // rather than immediately prompting to save. This lets routes-capable
        // extensions (e.g. auto-routing) lock onto and rewrite the route before
        // the user decides to persist it. Saving a buffer to a stored route
        // (route.save) is a later slice.
        this.routeBuffers.create({
          points: buildRoutePoints(
            e.coordinates as LineString,
            e.coordsMetadata
          )
        });
        break;
      case 'region': {
        const region = new SKRegion();
        region.feature.geometry.coordinates = [
          GeoUtils.normaliseCoords(e.coordinates as Polygon)
        ];
        this.skres.newRegion(region);
        break;
      }
    }
  }

  /**
   * "Finish" from the route draw/modify helper. Drawing completes the sketch
   * (which flows through onDrawEnd → handleDrawEnded); modifying saves the edit
   * directly (no save-changes prompt — the ✕/Cancel path discards it instead).
   */
  protected handleInteractionFinish() {
    if (this.mapInteract.isDrawing()) {
      this.fbMap.finishDrawing();
    } else {
      this.closeInteraction(true);
    }
  }

  /**
   * "Undo" from the route draw/modify helper (button or Ctrl/Cmd-Z): step a
   * draw back one point, or revert the last modify operation (#542).
   */
  protected handleInteractionUndo() {
    this.fbMap.undoInteraction();
  }

  /**
   * Ctrl-Z / Cmd-Z undoes the last route edit while drawing or modifying.
   * Ignored when there is nothing to undo (`isUndoKeyEvent` already excludes
   * text-editing targets, where the browser's own undo should win).
   */
  @HostListener('document:keydown', ['$event'])
  protected onDocumentKeydown(e: KeyboardEvent) {
    if (!isUndoKeyEvent(e) || !this.mapInteract.canUndo()) {
      return;
    }
    // A bottom sheet covers the map, and the route Points sheet has its own
    // Undo, so the key must not also undo the drawing behind it.
    if (this.bottomSheet._openedBottomSheetRef) {
      return;
    }
    e.preventDefault();
    this.handleInteractionUndo();
  }

  /**
   * End interaction mode. `routeModifySave` decides a pending route edit: the
   * helper's Finish passes `true` (save), its ✕/Cancel passes `false` (discard);
   * non-route modifies still confirm before saving.
   */
  protected closeInteraction(routeModifySave = false) {
    // No feature is being edited once an interaction ends — clear the marker
    // (it is set on every modify drag and otherwise never reset), so dependent
    // UI such as the route-list visibility checkboxes re-enables.
    this.app.data.editingId = '';
    if (this.mapInteract.isBoxSelecting()) {
      this.mapInteract.stopBoxSelection();
    }
    if (this.mapInteract.isMeasuring()) {
      this.mapInteract.stopMeasuring();
    }
    if (this.mapInteract.isDrawing()) {
      this.mapInteract.stopDrawing();
    }
    if (this.mapInteract.isModifying()) {
      this.mapInteract.stopModifying();
      this.app.data.activeRouteIsEditing = false;

      if (this.mapInteract.draw.forSave?.id) {
        // anchor moved
        if (this.mapInteract.draw.forSave.id === 'anchor') {
          this.mapInteract.draw.forSave = null;
          this.focusMap();
          return;
        }

        const fsParts = this.mapInteract.draw.forSave.id.split('.');
        if (fsParts[0] === 'route') {
          // The route helper commits directly (issue #545): Finish saves,
          // ✕/Cancel discards — no save-changes prompt.
          this.applyModifyResult(routeModifySave);
          return;
        }

        // Other resource types still confirm before saving a modify.
        this.app
          .showConfirm(
            `Do you want to save the changes made to ${fsParts[0]}?`,
            'Save Changes'
          )
          .subscribe((result) => this.applyModifyResult(result));
      }
    }
  }

  /**
   * Apply (`save`) or revert the pending modify edit described by
   * `draw.forSave`, then clear it. Shared by the route helper's direct
   * Finish/Cancel and the confirm prompt used for other resource types.
   */
  private applyModifyResult(save: boolean) {
    const forSave = this.mapInteract.draw.forSave;
    if (!forSave?.id) {
      return;
    }
    const r = forSave.id.split('.');
    // The edited geometry's nesting follows the resource type (r[0]).
    const coords = forSave.coords;
    if (save) {
      if (r[0] === 'route') {
        const buf = this.routeBuffers.get(r[1]);
        if (buf && !buf.saved) {
          // Unsaved draft: stage the modified geometry to the buffer (emits
          // route.dirty). Persisted only via an explicit Save. Carry the
          // per-point name/description/waypoint link so metadata is not
          // dropped on a later Save.
          const meta = forSave.coordsMetadata as PointMeta[] | undefined;
          this.routeBuffers.replace(
            r[1],
            buildRoutePoints(coords as Position[], meta)
          );
        } else {
          // Saved route (plain resource or a saved buffer): persist the edit,
          // mirrored through the registry so extensions observe it
          // (route.visible/dirty → route.saved).
          this.plotterExt.saveNativeRouteEdit(
            r[1],
            coords as Position[],
            forSave.coordsMetadata
          );
        }
      }
      if (r[0] === 'waypoint') {
        this.skres.updateWaypointPosition(r[1], coords as Position);
        // if waypoint the target destination update nextPoint
        if (r[1] === this.app.data.activeWaypoint) {
          this.course.setDestination({
            latitude: (coords as Position)[1],
            longitude: (coords as Position)[0]
          });
        }
      }
      if (r[0] === 'note') {
        this.skres.updateNotePosition(r[1], coords as Position);
      }
      if (r[0] === 'region') {
        this.skres.updateRegionCoords(r[1], coords as Position[][]);
      }
    } else {
      if (r[0] === 'route') {
        const buf = this.routeBuffers.get(r[1]);
        if (buf && (!buf.saved || buf.dirty)) {
          // Restore the draft (or dirty saved buffer): the Modify interaction
          // moved the map feature, but the buffer itself was never changed.
          this.routeBuffers.refresh();
        } else {
          // Clean saved route — re-render from the resource to revert the
          // unsaved geometry move.
          this.skres.refreshRoutes();
        }
      }
      if (r[0] === 'waypoint') {
        this.skres.refreshWaypoints();
      }
      if (r[0] === 'note') {
        this.skres.refreshNotes();
      }
      if (r[0] === 'region') {
        this.skres.refreshRegions();
      }
    }
    this.mapInteract.draw.forSave = null;
    this.focusMap();
  }

  // ******** SIGNAL K STREAM *************

  /** Load external symbols then fetch all resource types. */
  private async loadSymbolsThenFetchResources(): Promise<void> {
    this.resourceTemplates.refresh();
    await this.symbols.load();
    // Register SymbolService with the module-level hook so pure functions
    // in app.icons.ts can resolve external symbols without DI injection.
    setSymbolRegistry(this.symbols);
    this.fetchResources(true);
  }

  /** fetch resource types from server */
  private fetchResources(allTypes = false) {
    this.skres.refreshRoutes();
    this.skres.refreshWaypoints();
    this.skres.refreshCharts();
    // this.skres.refreshNotes(); // triggered via map center change
    this.skres.refreshRegions();
    if (allTypes) {
      this.fetchOtherResources();
    }
  }

  /** fetch tracks, the one non-standard resource Freeboard reads */
  private fetchOtherResources() {
    this.skres.refreshTracks();
  }

  /** open WS Stream */
  private openSKStream(
    options: StreamOptions | null = null,
    toMode: SKSTREAM_MODE | null = SKSTREAM_MODE.REALTIME,
    restart = false
  ) {
    if (restart) {
      this.streamOptions = { options: options, toMode: toMode };
      this.stream.close();
      return;
    }
    this.stream.sendConfig(this.app.config);
    this.stream.open(options ?? undefined);
  }

  /** query server for current values */
  private queryAfterConnect() {
    if (this.signalk.server.info.version.split('.')[0] === '1') {
      this.app.showAlert(
        'Unsupported Server Version:',
        'The connected Signal K server is not supported by this version of Freeboard-SK.\n Signal K server version 2 or later is required!'
      );
    }
    this.signalk.api.getSelf().subscribe(
      (r: { name?: string }) => {
        this.stream.post({
          cmd: 'vessel',
          options: { context: 'self', name: r.name }
        });
        // query anchor alarm status
        this.anchor.queryAnchorStatus(
          'self',
          this.app.data.vessels.self.position ?? undefined
        );
        // query radars / align defaultId
        this.radarApi.init();
      },
      (err: HttpErrorResponse) => {
        if (err.status && err.status === 401) {
          this.showLogin(null, false, true);
        }
        this.app.debug('No vessel data available!');
      }
    );
  }

  /** handle connection established */
  private onConnect(e?: UpdateMessage<number>) {
    this.app.showMessage('Connection Open.', false, 2000);
    this.app.debug(e);
    // ** query server for status
    this.queryAfterConnect();
    // ** start trail timer
    this.startTimers();
    this.temporaryRoutes.sweep();
    // ** alerts a restarted server no longer has
    void this.notiMgr.dropStaleAlerts();
  }

  // ** handle connection closure
  private onClose(e: UpdateMessage<boolean>) {
    this.app.debug('onClose: STREAM connection closed...');
    this.app.debug(e);
    this.stopTimers();
    if (e.result) {
      // closed by command then restart
      this.openSKStream(this.streamOptions.options, this.streamOptions.toMode);
    } else {
      const data = {
        title: 'Connection Closed:',
        buttonText: 'Re-connect',
        message: ''
      };
      if (e.playback) {
        data.buttonText = 'OK';
        data.message = 'Unable to open Playback connection.';

        this.app
          .showAlert(data.message, data.title, data.buttonText)
          .subscribe(() => {
            if (this.mode === SKSTREAM_MODE.REALTIME) {
              this.switchMode(this.mode);
            } else {
              this.showPlaybackSettings();
            }
          });
      } else {
        if (!this.reconnecting) {
          this.reconnecting = true;
          setTimeout(() => {
            this.reconnecting = false;
            this.openSKStream(this.streamOptions.options, this.mode);
          }, 5000);
        }
      }
    }
  }

  private reconnecting = false;

  // ** handle error message
  private onError(e?: UpdateMessage<string>) {
    this.app.showMessage('Connection Error!', false, 2000);
    console.warn('Stream Error!', e);
  }

  // ** handle delta message received
  private onMessage(e: NotificationMessage | UpdateMessage) {
    if (e.action === 'hello') {
      // ** hello message
      this.app.debug(e);
      this.mob.playback = !!e.playback;
      if (e.playback) {
        this.mode = SKSTREAM_MODE.PLAYBACK;
      } else {
        this.mode = SKSTREAM_MODE.REALTIME;
        this.stream.subscribe();
      }
      this.app.data.selfId = e.self;
      return;
    } else if (e.action === 'update') {
      // delta message
      if (this.mode === SKSTREAM_MODE.PLAYBACK) {
        const d = new Date(e.timestamp);
        this.playbackTime.update(
          () => `${d.toDateString().slice(4)} ${d.toTimeString().slice(0, 8)}`
        );
      } else {
        this.playbackTime.set(null);
        this.setDarkTheme();
      }
      this.updateNavPanel();
    }
  }

  // ** Update NavData Panel display **
  private updateNavPanel() {
    this.navDataPanel.update(() => {
      return {
        show:
          this.app.data.activeRoute ||
          this.app.data.activeWaypoint ||
          this.course.courseData().position
            ? true
            : false,

        nextPointCtrl: this.app.data.activeRoute ? true : false,

        //autopilot
        apEngaged: !!this.app.data.vessels.self.autopilot.enabled,

        apModeText: this.app.data.vessels.self.autopilot.default
          ? `Autopilot: ${this.app.data.vessels.self.autopilot.default}`
          : ''
      };
    });
  }
}
