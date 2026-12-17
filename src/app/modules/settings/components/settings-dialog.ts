import {
  Component,
  OnInit,
  ElementRef,
  signal,
  effect,
  inject
} from '@angular/core';

import { FormsModule, NgModel } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatRadioModule } from '@angular/material/radio';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSliderModule } from '@angular/material/slider';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatMenuModule } from '@angular/material/menu';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  CdkDragDrop,
  DragDropModule,
  moveItemInArray
} from '@angular/cdk/drag-drop';

import {
  LineStyleConfig,
  LineStyleDef,
  LineStyleSelectComponent
} from './linestyle-select.component';
import { SignalKPreferredPathsComponent } from './signalk-preferredpaths.component';
import { SettingsFacade } from '../settings.facade';
import { WakeLockService } from 'src/app/lib/services';
import { defaultConfig } from 'src/app/app.config';
import { SettingsOptions } from '../settings.facade';
import { S57Service } from '../../map/ol';
import { MapImageRegistry } from 'src/app/modules/map/ol/lib/map-image-registry.service';
import {
  selfVesselIconType,
  selfVesselOverride
} from 'src/app/modules/map/ol/lib/vessel/layer-vessel.component';
import { AppFacade } from 'src/app/app.facade';
import { OwnVesselIcons } from 'src/app/modules/icons/vessels';
import {
  serverTrailAvailable,
  TRAIL_DURATION_ALL,
  TRAIL_MAX_HOURS
} from 'src/app/modules/skstream/track-source';
import { Convert, TARGET_UNIT } from 'src/app/lib/convert';
import { ServerUnitCategory, serverUnit } from 'src/app/lib/server-units';
import {
  CENTER_OFFSET_LIMIT,
  clampCenterOffset
} from 'src/app/lib/follow-offset';
import { RadarAPIService, SKRadar } from '../../radar/radar-api.service';
import {
  AutoAdvance,
  CourseService
} from 'src/app/modules/course/course.service';
import { IAppConfig } from 'src/app/types';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import {
  actionButtonLabel,
  actionButtonOptions,
  extensionButtonId,
  withoutAutopilot
} from 'src/app/modules/plotterext/action-button';
import {
  arrangeToolbar,
  mergeToolbarOrder,
  RIGHT_TOOLBAR_BUTTONS,
  ToolbarButtonEntry
} from 'src/app/lib/components/map-toolbar/toolbar-arrangement';
import { SKResourceService } from 'src/app/modules/skresources/resources.service';
import type {
  WaypointLoadOverride,
  WaypointProviderInfo
} from 'src/app/modules/skresources/waypoint-area';

interface PreferredPathsResult {
  save: boolean;
  value: IAppConfig['units']['preferredPaths'];
}

type AisState = 'moored' | 'anchored';

//** Settings **
@Component({
  selector: 'settings-dialog',
  imports: [
    FormsModule,
    MatDialogModule,
    MatCheckboxModule,
    MatRadioModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatSliderModule,
    MatSlideToggleModule,
    MatSelectModule,
    MatFormFieldModule,
    MatInputModule,
    MatMenuModule,
    MatToolbarModule,
    MatTabsModule,
    DragDropModule,
    SignalKPreferredPathsComponent,
    LineStyleSelectComponent
  ],
  templateUrl: './settings-dialog.html',
  styleUrls: ['./settings-dialog.css']
})
export class SettingsDialog implements OnInit {
  protected options: SettingsOptions;
  protected readonly centerOffsetLimit = CENTER_OFFSET_LIMIT;

  protected aisStateFilter: Record<AisState, boolean> = {
    moored: false,
    anchored: false
  };

  // model to hold numbers that require unit conversion
  protected formattedNumberModel = {
    rangeCirclesDistance: 1000
  };

  protected unitsChangedSignal = signal<number>(0);
  protected radarList = signal<SKRadar[]>([]);
  /** Ranges (m) the radar emulator can be set to open at for watching. */
  protected watchRanges = [926, 1852, 2778, 5556, 11112];
  /** The server's route advance setting; undefined where the server has none. */
  protected serverAutoAdvance = signal<AutoAdvance | undefined>(undefined);
  /** Whether the server reported a route advance setting when Settings opened. */
  protected serverHasAutoAdvance = signal(false);
  protected readonly autoAdvanceOptions: Array<[AutoAdvance, string]> = [
    ['either', 'Arrival circle or perpendicular'],
    ['arrivalCircle', 'Arrival circle'],
    ['perpendicular', 'Perpendicular passed'],
    ['off', 'Off']
  ];
  private autoAdvanceChoice = 0;

  private saveOnClose = false;
  private arrivalCircleChanged = false;

  protected facade = inject(SettingsFacade);
  protected myElement = inject(ElementRef);
  protected dialogRef = inject(MatDialogRef<SettingsDialog>);
  protected wakeLock = inject(WakeLockService);
  private s57 = inject(S57Service);
  protected app = inject(AppFacade);
  protected radarApi = inject(RadarAPIService);
  private plotterExt = inject(PlotterExtensionService);
  private mapImages = inject(MapImageRegistry);
  protected skres = inject(SKResourceService);

  /** A waypoint provider's load setting: automatic unless the user set one. */
  protected waypointLoadOverride(id: string): WaypointLoadOverride {
    return this.facade.settings.resources.waypoints.providers[id] ?? 'auto';
  }

  /** Set how a waypoint provider is loaded, and load it that way now. */
  protected setWaypointLoadOverride(id: string, value: WaypointLoadOverride) {
    const providers = this.facade.settings.resources.waypoints.providers;
    if (value === 'auto') {
      delete providers[id];
    } else {
      providers[id] = value;
    }
    this.persistModel();
    this.skres.refreshWaypoints();
  }

  /**
   * What the check found a waypoint provider to be (small or large), and how
   * it is loaded now, which an override may have changed. A provider never
   * checked (one set to load in full) makes no claim about its size.
   */
  protected waypointProviderStatus(p: WaypointProviderInfo): string {
    if (p.failed) {
      return 'Could not be loaded';
    }
    const how =
      p.mode === 'area'
        ? 'loading by area'
        : p.count === undefined
          ? 'fully loaded'
          : `fully loaded ${p.count} ${p.count === 1 ? 'waypoint' : 'waypoints'}`;
    if (p.detected === 'area') {
      return `Waypoint list is large: ${how}`;
    }
    if (p.detected === 'full') {
      return `Waypoint list is small: ${how}`;
    }
    return how.charAt(0).toUpperCase() + how.slice(1);
  }

  protected fabOptions(): Array<[string, string]> {
    return actionButtonOptions(
      this.facade.settings.display.autopilotConsole
        ? this.options.buttons.fab
        : withoutAutopilot(this.options.buttons.fab),
      this.plotterExt.actionButtonChoices(),
      this.facade.settings.display.fab
    );
  }

  /**
   * The right toolbar buttons in the user's order: the built-in ones, then
   * the buttons of the extensions running now.
   */
  protected rightToolbarButtons(): ToolbarButtonEntry[] {
    const extensions = this.plotterExt.toolbarButtons().map((entry) => ({
      id: extensionButtonId(entry.extension, entry.button.id),
      icon: entry.button.icon || 'extension',
      label: actionButtonLabel(entry.extensionName, entry.button.title)
    }));
    return arrangeToolbar(
      [...RIGHT_TOOLBAR_BUTTONS, ...extensions],
      this.facade.settings.display.rightToolbarOrder
    );
  }

  protected onRightToolbar(id: string): boolean {
    return !this.facade.settings.display.rightToolbarInMenu.includes(id);
  }

  protected setOnRightToolbar(id: string, shown: boolean) {
    const display = this.facade.settings.display;
    const rest = display.rightToolbarInMenu.filter((i) => i !== id);
    display.rightToolbarInMenu = shown ? rest : [...rest, id];
    this.persistModel();
  }

  /**
   * The dragged button is found by its id: an extension can hide a button
   * while the drag is under way, which shifts the index it started from.
   */
  protected moveRightToolbarButton(e: CdkDragDrop<unknown, unknown, string>) {
    const from = this.rightToolbarButtons().findIndex(
      (b) => b.id === e.item.data
    );
    if (from >= 0) {
      this.moveRightToolbarButtonTo(from, e.currentIndex);
    }
  }

  /** Moves a button in the list; the arrows do this where a drag can't. */
  protected moveRightToolbarButtonTo(from: number, to: number) {
    const ids = this.rightToolbarButtons().map((b) => b.id);
    moveItemInArray(ids, from, to);
    const display = this.facade.settings.display;
    display.rightToolbarOrder = mergeToolbarOrder(
      display.rightToolbarOrder,
      ids
    );
    this.persistModel();
  }

  protected resetRightToolbar() {
    this.facade.settings.display.rightToolbarOrder = [];
    this.facade.settings.display.rightToolbarInMenu = [];
    this.persistModel();
  }

  /**
   * Turning the Autopilot Console off closes it and takes it off the Action
   * Button, which goes back to its default rather than showing nothing.
   */
  protected setAutopilotConsole(enabled: boolean) {
    if (!enabled) {
      if (this.facade.settings.display.fab === 'autopilot') {
        this.facade.settings.display.fab = 'wpt';
      }
      this.app.uiCtrl.update((current) => ({
        ...current,
        autopilotConsole: false
      }));
    }
    this.persistModel();
  }

  protected get selfIconPreview(): string {
    const self = this.app.data.vessels.self;
    const iconType = selfVesselIconType(
      this.mapImages,
      this.facade.settings.vessels.iconType,
      self.design.hullType,
      self.type?.id
    );
    return (
      selfVesselOverride(this.mapImages, iconType)?.getSrc() ??
      OwnVesselIcons[iconType].path
    );
  }
  private course = inject(CourseService);

  constructor() {
    this.options = new SettingsOptions();

    effect(() => {
      this.unitsChangedSignal();
      this.formatNumberModel();
    });
  }

  ngOnInit() {
    this.facade.refresh();
    this.facade.settings.selections.aisState.forEach((i: string) => {
      if (this.isAisState(i)) {
        this.aisStateFilter[i] = true;
      }
    });
    this.refreshRadars();
    this.course.getAutoAdvance().then((mode) => {
      this.serverAutoAdvance.set(mode);
      this.serverHasAutoAdvance.set(mode !== undefined);
    });
  }

  /**
   * The server applies the choice to every client at once, so it is sent
   * right away. Only the newest choice is answered on screen: a refused one
   * shows the setting the server holds, read again since another dialog may
   * have changed it meanwhile, or none when that read fails.
   */
  protected async onServerAutoAdvanceChange(mode: AutoAdvance) {
    this.serverAutoAdvance.set(mode);
    const choice = ++this.autoAdvanceChoice;
    if ((await this.course.setAutoAdvance(mode)) !== false) {
      return;
    }
    const held = await this.course.getAutoAdvance();
    if (choice === this.autoAdvanceChoice) {
      this.serverAutoAdvance.set(held);
    }
  }

  protected refreshRadars() {
    this.radarApi
      .listRadars()
      .then((rl) => {
        this.radarList.set(rl);
      })
      .catch(() => {
        this.radarList.set([]);
      });
  }

  // format numbers in model used for form fields
  formatNumberModel() {
    this.formattedNumberModel = {
      rangeCirclesDistance:
        this.facade.settings.units.distance === 'kilometer'
          ? Math.floor(this.facade.settings.vessels.rangeCirclesDistance / 1000)
          : Math.floor(
              Convert.transform(
                this.facade.settings.vessels.rangeCirclesDistance,
                'm',
                'naut-mile'
              ) ?? 0
            )
    };
  }

  /**
   * A unit choice follows the server only when the server publishes a
   * preference for it that the choice offers; otherwise it stays editable.
   */
  unitFromServer(category: ServerUnitCategory): boolean {
    return (
      this.facade.settings.units.useServerPrefs &&
      !!serverUnit(this.app.serverConfig.unitPreferences(), category)
    );
  }

  raiseChange() {
    this.app.alignUnitPrefs(this.app.serverConfig.unitPreferences());
    this.unitsChangedSignal.update((current) => current + 1);
  }

  /**
   * handle dialog close action
   */
  handleClose() {
    if (this.saveOnClose) {
      this.persistModel();
    }
    if (this.arrivalCircleChanged) {
      this.applyArrivalCircle();
    }
    this.dialogRef.close();
  }

  protected resetting = signal(false);

  /** confirm, then replace the user's settings with the server's defaults */
  resetToServerDefaults() {
    this.app
      .showConfirm(
        'Discard your settings and start Freeboard with the defaults set on this server?' +
          // the login check may not have answered yet, so a signed-in
          // user can still show as logged out here
          (this.app.isLoggedIn()
            ? ' This applies on every device you sign in on.'
            : ' If you are signed in, this applies on every device you sign in on.') +
          // a screen's widgets live in its own working copy, which the reset
          // keeps, so say how to clear them
          ' This screen keeps its widgets; choose New blank under Layouts to clear them.',
        'Reset settings',
        'RESET',
        'CANCEL'
      )
      .subscribe(async (result?: { ok: boolean }) => {
        if (!result?.ok) {
          return;
        }
        this.resetting.set(true);
        const reset = await this.app.resetToServerDefaults();
        this.resetting.set(false);
        if (!reset) {
          this.app.showAlert(
            'Reset settings',
            'The server did not clear your saved settings, so they were kept. Try again later.'
          );
        }
      });
  }

  /** apply wakelock state */
  doWakelock(checked: boolean) {
    this.persistModel();
    if (checked) {
      this.wakeLock.disable();
    } else {
      this.wakeLock.enable();
    }
  }

  /** apply S57 Options  */
  doS57(numericAttrib?: NgModel) {
    this.facade.settings.map.s57Options.depthUnit =
      this.facade.settings.units.depth;
    if (numericAttrib) {
      this.parseNumber(numericAttrib);
    } else {
      this.persistModel();
    }
    this.s57.setOptions(this.facade.settings.map.s57Options);
  }

  /** apply RADAR Options  */
  doRadar() {
    this.radarApi.init(this.facade.settings.radars.deviceId).then((id) => {
      if (id) {
        this.persistModel();
      }
    });
  }

  /** handle line style change */
  onLineStyle(
    lineType: 'cog' | 'heading',
    value: { lineStyle: LineStyleDef; config: LineStyleConfig }
  ) {
    const l = this.facade.settings.vessels.selfLines[lineType];
    if (l) {
      l.color = value.config.color;
      l.dash = value.config.dash;
      l.weight = value.config.weight;
      this.app.selfLines.update((current) => {
        const c = Object.assign({}, current);
        c[lineType] = value.lineStyle;
        return c;
      });
      this.persistModel();
    }
  }

  /**
   * Parse the entered vessel centre offset, clamping it to a whole percentage
   * that keeps the vessel on screen. Negative values look behind the vessel.
   */
  parseCenterOffset(e: NgModel) {
    e.reset(typeof e.model === 'number' ? clampCenterOffset(e.model) : 0);
    this.persistModel();
  }

  /**
   * The arrival circle is sent with every course Freeboard starts, so a
   * course already being followed keeps the old one unless it is set there
   * too. That is done once, when the dialog closes: a number input fires
   * `change` on every spinner step.
   */
  protected onArrivalCircleChange(e: NgModel) {
    this.parseNumber(e);
    this.arrivalCircleChanged = true;
  }

  /** Set a changed arrival circle on the course being followed. */
  private applyArrivalCircle() {
    const radius = this.facade.settings.course.arrivalCircle;
    const course = this.course.courseData();
    if (
      course.position &&
      radius !== null &&
      radius > 0 &&
      radius !== course.arrivalCircle
    ) {
      this.course.setArrivalCircle(radius);
    }
  }

  /**
   * Parse entered number value and fall back to default if null.
   * Resultant number value is always positive unless allowNegative = true.
   */
  parseNumber(e: NgModel, allowNegative?: boolean) {
    if (typeof e.model !== 'number') {
      e.reset(this.fallbackToDefault());
      return;
    }
    if (!allowNegative && e.model < 0) {
      e.reset(Math.abs(e.model));
    }
    this.persistModel();
  }

  /**
   * Parse & convert the entered number value to SI units and fall back to default if null.
   * Resultant number value is always positive unless allowNegative = true.
   */
  parseFormattedNumber(e: NgModel, allowNegative?: boolean) {
    if (typeof e.model !== 'number') {
      return;
    }
    if (!allowNegative && e.model < 0) {
      e.reset(Math.abs(e.model));
    }
    this.facade.settings.vessels.rangeCirclesDistance =
      this.facade.settings.units.distance === 'kilometer'
        ? Math.floor(this.formattedNumberModel.rangeCirclesDistance * 1000)
        : Math.floor(
            Convert.nauticalMilesToKm(
              this.formattedNumberModel.rangeCirclesDistance
            ) * 1000
          );
    this.persistModel();
  }

  /**
   * Returns the fallback value for an invalid number entry.
   * @returns default value
   */
  private fallbackToDefault() {
    const dconfig = defaultConfig();
    if (
      typeof this.facade.settings.display.statusBar.referenceSpeed !== 'number'
    ) {
      return dconfig.display.statusBar.referenceSpeed;
    }
    if (
      typeof this.facade.settings.display.statusBar.tapFadeSpeed !== 'number'
    ) {
      return dconfig.display.statusBar.tapFadeSpeed;
    }
    if (typeof this.facade.settings.map.s57Options.shallowDepth !== 'number') {
      return dconfig.map.s57Options.shallowDepth;
    }
    if (typeof this.facade.settings.map.s57Options.safetyDepth !== 'number') {
      return dconfig.map.s57Options.safetyDepth;
    }
    if (typeof this.facade.settings.map.s57Options.deepDepth !== 'number') {
      return dconfig.map.s57Options.deepDepth;
    }
    if (
      typeof this.facade.fixedPosition[0] !== 'number' ||
      typeof this.facade.fixedPosition[1] !== 'number'
    ) {
      return 0;
    }
    if (typeof this.facade.settings.course.arrivalCircle !== 'number') {
      return dconfig.course.arrivalCircle;
    }
  }

  /**
   * Persist Settings after model change
   */
  /** Whether the server can supply the own-vessel trail (Track API v2, or
   * the v1 fallback). */
  protected get serverTrailAvailable(): boolean {
    return serverTrailAvailable(this.app.trackSource());
  }

  /** The trail length slider stops at every hour up to TRAIL_MAX_HOURS, then
   * once more for the whole recorded track. */
  protected readonly trailLengthAllStop = TRAIL_MAX_HOURS + 1;

  protected get trailLengthStop(): number {
    const hours = this.facade.settings.vessels.trailDuration;
    return hours === TRAIL_DURATION_ALL ? this.trailLengthAllStop : hours;
  }

  protected set trailLengthStop(stop: number) {
    this.facade.settings.vessels.trailDuration =
      stop === this.trailLengthAllStop ? TRAIL_DURATION_ALL : stop;
  }

  protected readonly trailLengthStopLabel = (stop: number): string =>
    stop === this.trailLengthAllStop ? 'All' : `${stop}`;

  protected get trailLengthText(): string {
    const hours = this.facade.settings.vessels.trailDuration;
    return hours === TRAIL_DURATION_ALL ? 'All' : `${hours} hrs`;
  }

  persistModel(value?: string) {
    this.facade.applySettings();
    this.facade.emitChangeEvent(value);
  }

  /** Keep the colour through a server settings load that is under way */
  onRingColor() {
    this.app.keepRadarChoice({
      ringColor: this.facade.settings.radars.ringColor
    });
    this.persistModel();
  }

  protected get speedUnitSymbol(): string {
    return Convert.getSymbol(this.facade.settings.units.speed);
  }

  /**
   * Defer persisting Settings until dialog close
   */
  deferPersist(value?: string) {
    this.saveOnClose = true;
    this.facade.emitChangeEvent(value);
  }

  /**
   * Handle Preferred Paths component event
   * @param e
   */
  onPreferredPaths(e: PreferredPathsResult) {
    if (e.save) {
      this.facade.settings.units.preferredPaths = e.value;
      this.persistModel();
    }
  }

  /**
   * Handle AIS state filter change
   */
  onAisStateFilter() {
    this.facade.settings.selections.aisState = Object.entries(
      this.aisStateFilter
    )
      .filter(([, selected]) => selected)
      .map(([state]) => state);
    this.persistModel();
  }

  private isAisState(state: string): state is AisState {
    return Object.hasOwn(this.aisStateFilter, state);
  }

  signOut() {
    this.facade.signOut();
  }

  renderSymbol(unit: TARGET_UNIT) {
    return Convert.getSymbol(unit);
  }
}
