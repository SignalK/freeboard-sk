/** Settings Service
 * ************************************/
import { Injectable } from '@angular/core';

import { AppFacade } from 'src/app/app.facade';
import { SignalKClient } from 'signalk-client-angular';
import {
  FBAppData,
  IAppConfig,
  MapPanBehavior,
  Position,
  RouteStyle,
  WindIndicator
} from 'src/app/types';
import { OwnVesselIconSetting } from 'src/app/modules/icons/vessels';
import { Observable, Subject } from 'rxjs';

/** Settings Option Choices */
export class SettingsOptions {
  private symDegree = String.fromCharCode(186);

  availableUnits = {
    distance: new Map([
      ['kilometer', 'Kilometres'],
      ['naut-mile', 'Nautical Miles']
    ]),
    depth: new Map([
      ['m', 'metres'],
      ['foot', 'feet'],
      ['fathom', 'fathom']
    ]),
    length: new Map([
      ['m', 'metres'],
      ['foot', 'feet']
    ]),
    speed: new Map([
      ['kn', 'knots'],
      ['m/s', 'm/sec'],
      ['km/h', 'km/h'],
      ['mph', 'mph']
    ]),
    temperature: new Map([
      ['C', 'Celsius'],
      ['F', 'Fahrenheit']
    ])
  };

  preferredValues = {
    heading: [
      ['navigation.headingTrue', 'True'],
      ['navigation.headingMagnetic', 'Magnetic']
    ],
    wind: new Map([
      [false, 'Wind True'],
      [true, 'Wind Apparent']
    ]),
    coords: [
      ['XY', '-128.12345'],
      ['SHDd', `W-128.12345${this.symDegree}`],
      ['DMdH', `128${this.symDegree} 15.34567' W`],
      ['HDd', `W 128.12345${this.symDegree}`],
      ['HDMS', `W 128${this.symDegree}15'46"123`],
      ['DHMS', `128W15'46"123`]
    ]
  };

  buttons = {
    fab: new Map([
      ['wpt', 'Waypoint at vessel'],
      ['pob', 'Person Overboard'],
      ['autopilot', 'Autopilot Console'],
      ['radar', 'Radar Overlay']
    ])
  };

  map = {
    panBehavior: new Map<MapPanBehavior, string>([
      ['offset', 'Set Follow Offset'],
      ['exit', 'Exit Follow Mode'],
      ['none', 'Do nothing']
    ]),
    refollowDelay: new Map<number, string>([
      [0, 'Never'],
      [5, '5 secs'],
      [10, '10 secs'],
      [15, '15 secs'],
      [20, '20 secs'],
      [30, '30 secs'],
      [60, '60 secs']
    ]),
    s57: {
      graphicsStyle: new Map([
        ['Simplified', 'Simplified'],
        ['Paper', 'Paper chart']
      ]),
      boundaries: new Map([
        ['Symbolized', 'Symbolized'],
        ['Plain', 'Plain']
      ]),
      colors: [2, 4],
      shallowDepth: 2,
      safetyDepth: 3,
      deepDepth: 6,
      colorTables: new Map([
        [0, 'Day Bright'],
        [1, 'Day Black Background'],
        [2, 'Day White Background']
        /*[3, 'Dusk'],
        [4, 'Night']*/
      ]),
      s101Palettes: new Map([
        ['auto', 'Automatic (Dusk in night mode)'],
        ['Day', 'Day'],
        ['Dusk', 'Dusk'],
        ['Night', 'Night']
      ]),
      otherLayers: new Map([
        ['SOUNDG', 'Depth Soundings'],
        ['DEPCNT', 'Depth Contours'],
        ['OBSTRN', 'Obstructions'],
        ['UWTROC', 'Underwater Rocks'],
        ['WRECKS', 'Wrecks'],
        ['CBLSUB', 'Submarine Cable'],
        ['PIPSOL', 'Submarine Pipelines'],
        ['BERTHS', 'Berths'],
        ['MORFAC', 'Mooring Facilities'],
        ['LNDMRK', 'Landmarks'],
        ['DISMAR', 'Distance Marks'],
        ['CURENT', 'Currents'],
        ['MAGVAR', 'Magnetic Variation'],
        ['RIVERS', 'Rivers'],
        ['LAKARE', 'Lakes'],
        ['BUISGL', 'Buildings'],
        ['LNDELV', 'Land Elevation'],
        ['WEDKLP', 'Seagrass and Weed'],
        ['SBDARE', 'Nature of Seabed'],
        ['VEGATN', 'Vegetation'],
        ['PRDARE', 'Production Areas'],
        ['HRBFAC', 'Harbour Facilities'],
        ['SMCFAC', 'Small Craft Facilities']
      ]),
      s101Layers: new Map([
        ['contourLabels', 'Depth Contour Labels'],
        ['shallowPattern', 'Shallow Water Pattern'],
        ['dataQuality', 'Data Quality'],
        ['infoMarkers', 'Information Markers']
      ]),
      s101Text: new Map([
        ['important', 'Important Text'],
        ['names', 'Names and Numbers'],
        ['lights', 'Light Descriptions'],
        ['supplementary', 'Supplementary Information'],
        ['seabed', 'Nature of Seabed'],
        ['geographic', 'Geographic Names'],
        ['magvar', 'Magnetic Variation and Swept Depth'],
        ['heights', 'Heights'],
        ['berths', 'Berth Numbers'],
        ['currents', 'Current Speeds'],
        ['otherNames', 'Other Names']
      ])
    }
  };

  trailIntervals = {
    highResolution: new Map([
      ['1s', '1 sec'],
      ['5s', '5 secs'],
      ['10s', '10 secs'],
      ['30s', '30 secs'],
      ['1m', '1 min']
    ]),
    mediumResolution: new Map([
      ['10s', '10 secs'],
      ['30s', '30 secs'],
      ['1m', '1 min'],
      ['2m', '2 mins'],
      ['5m', '5 mins'],
      ['10m', '10 mins'],
      ['15m', '15 mins'],
      ['30m', '30 mins']
    ])
  };

  alarm = {
    smoothing: new Map([
      [5000, '5 secs'],
      [10000, '10 secs'],
      [20000, '20 secs'],
      [30000, '30 secs']
    ])
  };

  darkMode = new Map([
    [0, 'Use OS setting'],
    [1, 'Use Signal K Mode'],
    [-1, 'On']
  ]);

  panelOpacity = new Map<number | null, string>([
    [null, 'Default'],
    [1, 'Opaque'],
    [0.85, '85 %'],
    [0.7, '70 %']
  ]);

  windIndicator = new Map<WindIndicator, string>([
    ['barb', 'Wind barb'],
    ['arrow', 'Arrow']
  ]);

  vessel = {
    selfIconScale: new Map([
      [0.75, 'S'],
      [0.9, 'M'],
      [1.15, 'L'],
      [1.4, 'XL']
    ]),
    selfIconType: new Map<OwnVesselIconSetting, string>([
      ['hullType', 'From vessel hull type'],
      ['classic', 'Default vessel symbol'],
      ['monohull', 'Sailing Monohull'],
      ['catamaran', 'Catamaran'],
      ['trimaran', 'Trimaran'],
      ['powerboat', 'Powerboat']
    ]),
    headingLine: new Map([
      [-1, 'Default'],
      [1, '1 nmi (2km)'],
      [2, '2 nmi (4km)'],
      [5, '5 nmi (10km)'],
      [10, '10 nmi (20km)'],
      [15, '15 nmi (30km)'],
      [20, '20 nmi (40km)'],
      [50, '50 nmi (90km)'],
      [100, '100 nmi (180km)']
    ]),
    cogLine: new Map([
      [0, 'None'],
      [5, '5 min'],
      [10, '10 min'],
      [30, '30 min'],
      [60, '60 min'],
      [2 * 60, '2 hrs'],
      [24 * 60, '24 hrs']
    ]),
    aisTimeouts: new Map([
      [60000, '1 min'],
      [120000, '2 min'],
      [180000, '3 min'],
      [360000, '6 min'],
      [540000, '9 min'],
      [15 * 60000, '15 min'],
      [30 * 60000, '30 min'],
      [60 * 60000, '1 hr'],
      [24 * 60 * 60000, '24 hrs']
    ]),
    aisMaxRadius: new Map([
      [0, 'None'],
      [10000, '5 nmi (10km)'],
      [20000, '10 nmi (20km)'],
      [30000, '15 nmi (30km)'],
      [40000, '20 nmi (40km)'],
      [50000, '25 nmi (50km)'],
      [75000, '40 nmi (75km)'],
      [100000, '55 nmi (100km)']
    ]),
    aisCogLine: new Map([
      [0, 'Off'],
      [10, '10 min'],
      [30, '30 min'],
      [60, '60 min']
    ])
  };

  course = {
    nextPointTrigger: ['perpendicularPassed', 'arrivalCircleEntered'],
    nextPointDelay: new Map([
      [0, 'Immediately'],
      [1000, '1 sec'],
      [2000, '2 secs'],
      [3000, '3 secs'],
      [5000, '5 secs'],
      [10000, '10 secs'],
      [15000, '15 secs'],
      [20000, '20 secs'],
      [30000, '30 secs']
    ])
  };

  resources = {
    routeStyle: new Map<RouteStyle, string>([
      ['flags', 'Flags & pins (default)'],
      ['classic', 'Classic'],
      ['chevrons', 'Chevrons (animated)'],
      ['chevrons-static', 'Chevrons (static)']
    ]),
    noteRadius: [5, 10, 20, 50, 100, 150, 200, 500]
  };

  zoomLevels = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

  rangeCircles = {
    count: [4, 5, 6, 7, 8, 9, 10, 15, 20],
    zoomLevels: [2, 3, 4, 5, 6, 7].concat(this.zoomLevels)
  };
}

@Injectable({ providedIn: 'root' })
export class SettingsFacade {
  data!: FBAppData;

  // The config in use, read on every access: a config loaded from the server
  // replaces the object while the settings dialog may be open.
  get settings(): IAppConfig {
    return this.app.config;
  }

  // The fixed position being edited, kept apart from the config until
  // applySettings(). It follows a config that replaces the one it was taken
  // from, unless the user has edited it since.
  private position: {
    from: IAppConfig | null;
    taken: Position;
    edit: Position;
  } = { from: null, taken: [0, 0], edit: [0, 0] };

  get fixedPosition(): Position {
    const config = this.app.config;
    const p = this.position;
    if (p.from !== config) {
      const edited =
        p.from !== null &&
        (p.edit[0] !== p.taken[0] || p.edit[1] !== p.taken[1]);
      const taken = config.vessels.fixedPosition.slice() as Position;
      this.position = {
        from: config,
        taken,
        edit: edited ? p.edit : (taken.slice() as Position)
      };
    }
    return this.position.edit;
  }

  // Observables
  protected changeEvent: Subject<string[]>;
  public change$: Observable<string[]>;

  constructor(
    private app: AppFacade,
    public signalk: SignalKClient
  ) {
    // ** initialise events
    this.changeEvent = new Subject<string[]>();
    this.change$ = this.changeEvent.asObservable();

    this.data = this.app.data;
  }

  /** Notify of setting attribute change */
  emitChangeEvent(value?: string) {
    const v = value ? [value] : [];
    this.changeEvent.next(v);
  }

  /** Sign out of the Signal K server */
  signOut() {
    this.app.signOut();
  }

  /** Refresh dynamic data from sources */
  refresh() {
    this.position = { from: null, taken: [0, 0], edit: [0, 0] };
    this.app.fetchUnitPrefsFromSKServer();
  }

  /** Apply / persist settings */
  applySettings() {
    this.app.debug('Saving Settings..');
    if (
      typeof this.fixedPosition[0] === 'number' &&
      typeof this.fixedPosition[1] === 'number'
    ) {
      this.settings.vessels.fixedPosition =
        this.fixedPosition.slice() as Position;
      if (this.settings.vessels.fixedLocationMode) {
        this.app.data.vessels.self.position =
          this.fixedPosition.slice() as Position;
      }
    }
    this.app.saveConfig();
  }
}
