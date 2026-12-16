import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  concat,
  EMPTY,
  NEVER,
  of,
  ReplaySubject,
  Subject,
  throwError
} from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import '@vitest/web-worker';
import { Map as OlMap } from 'ol';
import { AppFacade, COURSE_CALC_PATHS } from './app.facade';
import { defaultConfig } from './app.config';
import { WORKING_COPY_STORAGE_KEY } from './modules/layouts/working-copy.store';
import { contentOf } from './modules/layouts/layout-model';
import { LineStyleDash } from './modules/settings/components/linestyle-select.component';
import { SplitViewService } from './modules/map/split-view/split-view.service';
import { SPLIT_VIEW_STORAGE_KEY } from './modules/map/split-view/split-view';
import { APPDATA_CONTEXT, SignalKClient } from 'signalk-client-angular';
import { WorkingCopyStore } from './modules/layouts/working-copy.store';
import { version as PACKAGE_VERSION } from '../../package.json';

describe('AppFacade app version (#458)', () => {
  it('reports the version from package.json, not a hardcoded literal', () => {
    TestBed.configureTestingModule({});
    const app = TestBed.inject(AppFacade);
    // The About box renders app.version; it must track `npm version` bumps.
    expect(app.version).toBe(PACKAGE_VERSION);
  });
});

describe('AppFacade.formatValueForDisplay', () => {
  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
  });

  // A meteo station or AtoN can publish null for a value it lost; the popover
  // and properties sheet must show the missing-value dash, not "nullK".
  it('shows -- for a missing value', () => {
    const missing: Array<number | null | undefined> = [null, undefined];
    for (const value of missing) {
      expect(app.formatValueForDisplay(value, 'K')).toBe('--');
      expect(
        app.formatValueForDisplay(value, 'm', { category: 'length' })
      ).toBe('--');
    }
  });

  it('shows a value in an explicitly requested unit', () => {
    expect(app.formatValueForDisplay(2, 'm', { unit: 'foot' })).toBe('6.6ft');
    expect(
      app.formatValueForDisplay(2, 'm', { unit: 'foot', noSymbol: true })
    ).toBe('6.6');
    expect(app.formatValueForDisplay(2.25, 'm', { unit: 'm' })).toBe('2.3m');
    expect(
      app.formatValueForDisplay(1, 'm/s', { unit: 'kn', precision: 2 })
    ).toBe('1.94kn');
  });

  it('uses the category preset when no path is supplied (speed → kn)', () => {
    expect(app.formatValueForDisplay(1, 'm/s', { precision: 2 })).toBe(
      '1.94kn'
    );
  });

  it('applies a per-path displayUnits override in place of the category preset', () => {
    app.setPathDisplayUnits('environment.wind.speedApparent', {
      category: 'speed',
      targetUnit: 'm/s',
      symbol: 'm/s'
    });
    expect(
      app.formatValueForDisplay(1, 'm/s', {
        path: 'environment.wind.speedApparent',
        precision: 1
      })
    ).toBe('1.0m/s');
  });

  it('omits the symbol when noSymbol is set on a per-path override', () => {
    app.setPathDisplayUnits('navigation.speedOverGround', {
      category: 'speed',
      targetUnit: 'm/s',
      symbol: 'm/s'
    });
    expect(
      app.formatValueForDisplay(1, 'm/s', {
        path: 'navigation.speedOverGround',
        noSymbol: true
      })
    ).toBe('1.0');
  });

  it('derives the symbol from the target unit when the override omits one', () => {
    app.setPathDisplayUnits('environment.wind.speedTrue', {
      category: 'speed',
      targetUnit: 'km/h'
    });
    expect(
      app.formatValueForDisplay(1, 'm/s', {
        path: 'environment.wind.speedTrue',
        precision: 1
      })
    ).toBe('3.6km/h');
  });

  it('falls back to the category preset when the override target unit is unknown', () => {
    app.setPathDisplayUnits('some.path', {
      category: 'speed',
      targetUnit: 'not-a-unit',
      symbol: 'zz'
    });
    const withPath = app.formatValueForDisplay(1, 'm/s', {
      path: 'some.path',
      precision: 2
    });
    expect(withPath).toBe(
      app.formatValueForDisplay(1, 'm/s', { precision: 2 })
    );
  });

  it('uses the category preset for a path that has no override', () => {
    expect(
      app.formatValueForDisplay(1, 'm/s', {
        path: 'navigation.speedThroughWater',
        precision: 2
      })
    ).toBe('1.94kn');
  });

  it('formats a ratio override like the category preset (0-1 → %)', () => {
    app.setPathDisplayUnits('tanks.fuel.0.currentLevel', {
      category: 'percentage',
      targetUnit: 'percent',
      symbol: '%'
    });
    const opts = { path: 'tanks.fuel.0.currentLevel', precision: 1 };
    expect(app.formatValueForDisplay(0.5, 'ratio', opts)).toBe(
      app.formatValueForDisplay(0.5, 'ratio', { precision: 1 })
    );
    expect(app.formatValueForDisplay(0.5, 'ratio', opts)).toBe('50.0%');
  });

  it('shows an out-of-range ratio override raw, matching the preset', () => {
    app.setPathDisplayUnits('tanks.fuel.0.currentLevel', {
      category: 'percentage',
      targetUnit: 'percent',
      symbol: '%'
    });
    expect(
      app.formatValueForDisplay(1.5, 'ratio', {
        path: 'tanks.fuel.0.currentLevel'
      })
    ).toBe(app.formatValueForDisplay(1.5, 'ratio', {}));
  });
});

describe('AppFacade per-path display units (#304)', () => {
  const windMeta = {
    displayUnits: { category: 'speed', targetUnit: 'm/s', symbol: 'm/s' }
  };

  const mockClient = (getImpl: (url: string) => unknown) => ({
    get: vi.fn(getImpl),
    setAppId: vi.fn(),
    setAppVersion: vi.fn()
  });

  const setup = (getImpl: (url: string) => unknown) => {
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: mockClient(getImpl) }]
    });
    return TestBed.inject(AppFacade);
  };

  it('caches wind display units from the server when server prefs are on', () => {
    const app = setup((url) =>
      of(url.includes('speedApparent') ? {} : windMeta)
    );
    app.config.units.useServerPrefs = true;
    app.config.units.preferredPaths.tws = 'environment.wind.speedTrue';

    app.refreshPathDisplayUnits();

    expect(
      app.getPathDisplayUnits('environment.wind.speedTrue')?.targetUnit
    ).toBe('m/s');
    // Wind speed now displays in m/s while boat speed stays the preset (kn).
    expect(
      app.formatValueForDisplay(1, 'm/s', {
        path: 'environment.wind.speedTrue'
      })
    ).toBe('1.0m/s');
    expect(app.formatValueForDisplay(1, 'm/s', {})).toBe('1.9kn');
  });

  it('clears the cache and does not fetch when server prefs are off', () => {
    const client = mockClient(() => of(windMeta));
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: client }]
    });
    const app = TestBed.inject(AppFacade);
    const getSpy = client.get;
    app.setPathDisplayUnits(
      'environment.wind.speedTrue',
      windMeta.displayUnits
    );
    app.config.units.useServerPrefs = false;

    app.refreshPathDisplayUnits();

    expect(getSpy).not.toHaveBeenCalled();
    expect(
      app.getPathDisplayUnits('environment.wind.speedTrue')
    ).toBeUndefined();
  });

  it('evicts a cached override when the server no longer publishes one', () => {
    const app = setup(() => of({}));
    app.config.units.useServerPrefs = true;
    app.setPathDisplayUnits(
      'environment.wind.speedTrue',
      windMeta.displayUnits
    );

    app.fetchPathDisplayUnits('environment.wind.speedTrue');

    expect(
      app.getPathDisplayUnits('environment.wind.speedTrue')
    ).toBeUndefined();
  });

  it('does not re-add an override if server prefs were turned off mid-fetch', () => {
    const app = setup(() => of(windMeta));
    app.setPathDisplayUnits(
      'environment.wind.speedTrue',
      windMeta.displayUnits
    );
    // Simulate the toggle flipping off before the (synchronous mock) response.
    app.config.units.useServerPrefs = false;

    app.fetchPathDisplayUnits('environment.wind.speedTrue');

    expect(
      app.getPathDisplayUnits('environment.wind.speedTrue')
    ).toBeUndefined();
  });
});

describe('AppFacade nautical-mile short-distance formatting (#474)', () => {
  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
    app.config.units.distance = 'naut-mile';
  });

  // A distance below 0.5 NM (500 m ≈ 0.27 NM) must drop to the length unit and
  // show the real value — the regression floored it to "0m" by displaying the
  // sub-1 nautical-mile number under a metre symbol.
  it('shows sub-0.5 NM distances granularly in the length unit, not a floored 0', () => {
    app.config.units.length = 'm';
    expect(app.formatValueForDisplay(500, 'm')).toBe('500m');
  });

  it('honours a feet length preference for sub-0.5 NM distances', () => {
    app.config.units.length = 'foot';
    expect(app.formatValueForDisplay(500, 'm')).toBe('1640ft');
  });

  // At/above 0.5 NM (2000 m ≈ 1.08 NM) the value stays in nautical miles.
  it('shows distances at or above 0.5 NM in nautical miles', () => {
    app.config.units.length = 'm';
    expect(app.formatValueForDisplay(2000, 'm')).toBe('1.1nmi');
  });
});

describe('AppFacade signed distances (#1542)', () => {
  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
    app.config.units.length = 'm';
  });

  // A cross-track error is negative on one side of the line; its size, not its
  // sign, picks the unit.
  it('picks the unit by size for a negative distance in nautical miles', () => {
    app.config.units.distance = 'naut-mile';
    expect(app.formatValueForDisplay(-2000, 'm')).toBe('-1.1nmi');
    expect(app.formatValueForDisplay(-500, 'm')).toBe('-500m');
  });

  it('picks the unit by size for a negative distance in kilometres', () => {
    app.config.units.distance = 'kilometer';
    expect(app.formatValueForDisplay(-2000, 'm')).toBe('-2.0km');
    expect(app.formatValueForDisplay(-500, 'm')).toBe('-500m');
  });
});

describe('AppFacade.formatValueParts (#1542)', () => {
  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
    app.config.units.distance = 'naut-mile';
    app.config.units.length = 'm';
  });

  it('gives formatValueForDisplay() with the value and its symbol apart', () => {
    const cases: Array<
      [number | null, Parameters<AppFacade['formatValueParts']>[1]]
    > = [
      [2000, 'm'],
      [500, 'm'],
      [0, 'm'],
      [1, 'rad'],
      [0, 'rad'],
      [1, 'm/s'],
      [7200, 's'],
      [null, 'm']
    ];
    for (const [value, unit] of cases) {
      const parts = app.formatValueParts(value, unit);
      expect(`${parts.value}${parts.symbol}`).toBe(
        app.formatValueForDisplay(value, unit)
      );
      expect(parts.value).toBe(
        app.formatValueForDisplay(value, unit, { noSymbol: true })
      );
    }
    expect(app.formatValueParts(2000, 'm')).toEqual({
      value: '1.1',
      symbol: 'nmi'
    });
    expect(app.formatValueParts(null, 'm')).toEqual({
      value: '--',
      symbol: ''
    });
  });

  it('applies a per-path display unit', () => {
    app.setPathDisplayUnits(COURSE_CALC_PATHS.distance, {
      category: 'distance',
      targetUnit: 'mile',
      symbol: 'mi'
    });
    expect(
      app.formatValueParts(1609.344, 'm', { path: COURSE_CALC_PATHS.distance })
    ).toEqual({ value: '1.0', symbol: 'mi' });
  });
});

describe('AppFacade unusable per-path display units', () => {
  afterEach(() => vi.restoreAllMocks());

  it('warns once per path and unit, not on every format', () => {
    TestBed.configureTestingModule({});
    const app = TestBed.inject(AppFacade);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app.setPathDisplayUnits(COURSE_CALC_PATHS.distance, {
      category: 'distance',
      targetUnit: 'furlong',
      symbol: 'fur'
    });
    const path = COURSE_CALC_PATHS.distance;
    app.formatValueForDisplay(2000, 'm', { path });
    app.formatValueForDisplay(2000, 'm', { path });
    expect(warn).toHaveBeenCalledTimes(1);
    // falls back to the category preset
    expect(app.formatValueForDisplay(2000, 'm', { path })).toBe(
      app.formatValueForDisplay(2000, 'm')
    );
  });
});

describe('AppFacade course value display units (#1542)', () => {
  it('fetches the display units of the course values the route bar shows', () => {
    const get = vi.fn(() => of({}));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SignalKClient,
          useValue: { get, setAppId: vi.fn(), setAppVersion: vi.fn() }
        }
      ]
    });
    const app = TestBed.inject(AppFacade);
    app.config.units.useServerPrefs = true;

    app.refreshPathDisplayUnits();

    const urls = get.mock.calls.map((c) => (c as unknown[])[0]);
    for (const path of Object.values(COURSE_CALC_PATHS)) {
      expect(urls).toContain(
        `/signalk/v1/api/vessels/self/${path.split('.').join('/')}/meta`
      );
    }
  });
});

describe('AppFacade.calcMapCenter pending rotation (#715)', () => {
  // A viewport one "unit" square about [0, 0]; the exact ground distances do
  // not matter, only that the offset resolves to a direction on the ground.
  const setup = () => {
    TestBed.configureTestingModule({});
    const app = TestBed.inject(AppFacade);
    app.config.map.center = [0, 0];
    app.mapExtent.set([-0.01, -0.01, 0.01, 0.01]);
    app.mapViewTopCenter.set([0, 0.01]);
    app.mapViewRightCenter.set([0.01, 0]);
    // What move-end last reported — the map has not rotated yet as far as the
    // app-level signal is concerned.
    app.mapViewRotation.set(0);
    // Pure "look ahead" offset: map centre half a screen up from the vessel.
    app.config.map.centerOffset = { x: 0, y: 50 };
    // `active` is null until a vessel is selected; follow mode tracks self.
    app.data.vessels.active = app.data.vessels.self;
    app.data.vessels.active.position = [0, 0];
    return app;
  };

  it('resolves a screen-up offset to due north when the view is unrotated', () => {
    const [lon, lat] = setup().calcMapCenter();
    expect(lat).toBeGreaterThan(0);
    expect(Math.abs(lon)).toBeLessThan(1e-6);
  });

  // The regression. rotateMap() sets the map's rotation and centerVessel() runs
  // in the SAME render, but app.mapViewRotation is not refreshed until OL fires
  // move-end. Resolving against the stale signal puts the centre due north while
  // the view renders rotated a quarter turn, so the vessel lands rotated off its
  // screen-fixed spot. Passing the pending rotation must win over the signal.
  it('resolves against the pending rotation, not the stale move-end rotation', () => {
    const app = setup();
    const stale = app.calcMapCenter();
    // Screen-up is world-west once the view is rotated a quarter turn.
    const [lon, lat] = app.calcMapCenter(true, 0, Math.PI / 2);
    expect(lon).toBeLessThan(0);
    expect(Math.abs(lat)).toBeLessThan(1e-6);
    expect([lon, lat]).not.toEqual(stale);
  });

  it('still falls back to the move-end rotation when none is supplied', () => {
    const app = setup();
    app.mapViewRotation.set(Math.PI / 2);
    const [lon, lat] = app.calcMapCenter();
    expect(lon).toBeLessThan(0);
    expect(Math.abs(lat)).toBeLessThan(1e-6);
  });
});

describe('AppFacade auth: the server session cookie, not a stored token (#1388)', () => {
  // jsdom serves the spec from http://localhost:3000: a launch with no url
  // params is the everyday case of Freeboard served by the server it talks
  // to, and a `host` param points it at some other server.
  const SERVED_FROM = {
    hostname: 'localhost',
    protocol: 'http:',
    port: '3000'
  };
  type Launchable = {
    parseLaunchUrl: (loc: typeof SERVED_FROM & { search: string }) => void;
  };
  const launch = (app: AppFacade, search = '') =>
    (app as unknown as Launchable).parseLaunchUrl({ search, ...SERVED_FROM });

  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps no token after signing in to the server that served it', () => {
    app.applyLoginToken('from-login');
    expect(app.getFBToken()).toBeUndefined();
    expect(document.cookie).not.toContain('from-login');
  });

  it('drops a url-supplied token on sign-in, so it cannot outrank the session', () => {
    launch(app, '?token=from-url');
    app.applyLoginToken('from-login');
    expect(app.getFBToken()).toBeUndefined();
  });

  it('holds the token of a sign-in to another server for the session only', () => {
    launch(app, '?host=other.example&port=3000');
    app.applyLoginToken('from-login');
    expect(app.getFBToken()).toBe('from-login');
    expect(document.cookie).not.toContain('from-login');
  });

  it('presents no token to a host named in the url after a local sign-in', () => {
    app.applyLoginToken('issued-by-localhost');
    launch(app, '?host=evil.example');
    expect(app.hostDef.url).toBe('http://evil.example:3000');
    expect(app.getFBToken()).toBeUndefined();
  });

  it('holds a url-supplied token for the session without persisting it', () => {
    launch(app, '?token=from-url');
    expect(app.getFBToken()).toBe('from-url');
    expect(document.cookie).not.toContain('from-url');
  });

  it("reads the signed-in user from the server's login cookie", () => {
    const info = (status: string) =>
      encodeURIComponent(JSON.stringify({ status, user: 'alice' }));
    document.cookie = `skLoginInfo=${info('loggedIn')}`;
    expect(app.signedInUser()).toBe('alice');
    document.cookie = `skLoginInfo=${info('notLoggedIn')}`;
    expect(app.signedInUser()).toBeUndefined();
    document.cookie = 'skLoginInfo=; max-age=0';
    expect(app.signedInUser()).toBeUndefined();
  });

  it('removes the token cookies earlier versions wrote', () => {
    TestBed.resetTestingModule();
    document.cookie = 'sktoken=legacy; SameSite=Strict';
    document.cookie = 'sktokenhost=http://localhost:3000; SameSite=Strict';
    TestBed.configureTestingModule({});
    const started = TestBed.inject(AppFacade);
    expect(document.cookie).not.toContain('sktoken');
    expect(started.getFBToken()).toBeUndefined();
  });

  it('signs out on the server and drops any held token', () => {
    // a server the cookie cannot reach needs the held token on the request
    let heldAtLogout: string | undefined;
    const logout = vi
      .spyOn(TestBed.inject(SignalKClient), 'logout')
      .mockImplementation(() => {
        heldAtLogout = app.getFBToken();
        return of(true);
      });
    launch(app, '?token=from-url');
    app.isLoggedIn.set(true);
    app.signOut();
    expect(logout).toHaveBeenCalledOnce();
    expect(heldAtLogout).toBe('from-url');
    expect(app.getFBToken()).toBeUndefined();
    expect(app.isLoggedIn()).toBe(false);
  });

  it('stays signed in when the server does not take the sign-out', () => {
    const client = TestBed.inject(SignalKClient);
    vi.spyOn(client, 'logout').mockReturnValue(of(false));
    vi.spyOn(client, 'getLoginStatus').mockReturnValue(
      of({ status: 'loggedIn' })
    );
    app.isLoggedIn.set(true);
    app.signOut();
    expect(app.isLoggedIn()).toBe(true);
  });

  it('keeps the login state when neither sign-out nor status get an answer', () => {
    const client = TestBed.inject(SignalKClient);
    vi.spyOn(client, 'logout').mockReturnValue(of(false));
    vi.spyOn(client, 'getLoginStatus').mockReturnValue(
      throwError(() => new Error('offline'))
    );
    app.isLoggedIn.set(true);
    app.signOut();
    expect(app.isLoggedIn()).toBe(true);
  });
});

describe('AppFacade.activePaneFollows', () => {
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('follows the setting of the chart the map buttons act on', () => {
    TestBed.configureTestingModule({});
    const app = TestBed.inject(AppFacade);
    const split = TestBed.inject(SplitViewService);
    app.uiConfig.update((c) => ({ ...c, mapMove: true }));
    expect(app.activePaneFollows()).toBe(true);

    split.toggle();
    split.setSecondaryMap(new OlMap());
    expect(app.activePaneFollows()).toBe(false);

    split.activate('main');
    expect(app.activePaneFollows()).toBe(true);
  });
});

describe('AppFacade.parseHttpErrorResponse', () => {
  let app: AppFacade;
  let showAlert: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
    showAlert = vi.spyOn(app, 'showAlert').mockReturnValue(EMPTY);
  });

  it('keeps the login prompt and server message for a 401', () => {
    app.parseHttpErrorResponse(
      new HttpErrorResponse({ status: 401, error: { message: 'Unauthorised' } })
    );
    expect(showAlert).toHaveBeenCalledWith(
      '401',
      'Signal K server requires authentication to update resources.\nPlease login and try again.\nUnauthorised'
    );
  });

  it('asks an anonymous user to log in on a 403 from a read-only server', () => {
    app.isLoggedIn.set(false);
    app.parseHttpErrorResponse(
      new HttpErrorResponse({ status: 403, error: { message: 'Unauthorised' } })
    );
    expect(showAlert).toHaveBeenCalledWith(
      '403',
      'Signal K server requires authentication to update resources.\nPlease login and try again.\nUnauthorised'
    );
  });

  it('explains missing permissions instead of asking for another login on a 403', () => {
    app.isLoggedIn.set(true);
    app.parseHttpErrorResponse(
      new HttpErrorResponse({ status: 403, error: { message: 'Denied' } })
    );
    expect(showAlert).toHaveBeenCalledWith(
      '403',
      'You do not have permission to make this change.\nUse an account with write access or ask the server administrator for access.\nDenied'
    );
  });

  it('keeps the generic alert and server message for other HTTP errors', () => {
    app.parseHttpErrorResponse(
      new HttpErrorResponse({ status: 500, error: { message: 'Server error' } })
    );
    expect(showAlert).toHaveBeenCalledWith(
      '500',
      'Operation could not be completed!\nServer error'
    );
  });

  it('reports a generic failure for an error that is not an HTTP response', () => {
    app.parseHttpErrorResponse(new Error('boom'));
    expect(showAlert).toHaveBeenCalledWith(
      'Error',
      expect.stringContaining('Operation could not be completed!')
    );
  });
});

describe('AppFacade.formatLineDashArray', () => {
  let app: AppFacade;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    app = TestBed.inject(AppFacade);
  });

  it('turns a dash style into its dash pattern', () => {
    expect(app.formatLineDashArray('alt')).toEqual([8, 4, 2, 4]);
    expect(app.formatLineDashArray('none')).toBeNull();
  });

  it('draws a dash style saved by a later release as a solid line', () => {
    expect(app.formatLineDashArray('later-style' as LineStyleDash)).toBeNull();
  });
});

describe('AppFacade.loadUserConfigfromServer', () => {
  const setup = (serverSettings: object) => {
    const client = {
      get: vi.fn(() => EMPTY),
      setAppId: vi.fn(),
      setAppVersion: vi.fn(),
      isLoggedIn: vi.fn(() => of(true)),
      appDataGet: vi.fn(() => of(serverSettings)),
      appDataSet: vi.fn(() => EMPTY),
      api: { get: vi.fn(() => EMPTY) }
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: client }]
    });
    return { app: TestBed.inject(AppFacade), client };
  };

  it('keeps the local settings when the server holds none', async () => {
    const { app, client } = setup({});
    app.config.ui.mapNorthUp = false;

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.ui.mapNorthUp).toBe(false);
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it('keeps the local settings when the server holds something else', async () => {
    for (const stored of [
      'settings',
      [1, 2],
      null,
      { units: {} },
      { units: {}, map: 'chart' },
      { units: {}, map: {} },
      { units: { speed: 'kn' }, map: { zoomLevel: '5' } },
      { ui: { mapNorthUp: true } }
    ]) {
      TestBed.resetTestingModule();
      const { app } = setup(stored as unknown as object);
      app.config.ui.mapNorthUp = false;

      await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

      expect(app.config.ui.mapNorthUp).toBe(false);
    }
  });

  it('applies the settings the server holds', async () => {
    const saved = defaultConfig();
    saved.ui.mapNorthUp = false;
    const { app } = setup(saved);

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.config.ui.mapNorthUp).toBe(false);
  });
});

describe('AppFacade named layouts working copy (#1346)', () => {
  afterEach(() => localStorage.clear());

  it('keeps a widget change made while the settings load', async () => {
    const answer = new ReplaySubject<object>(1);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SignalKClient,
          useValue: {
            get: vi.fn(() => EMPTY),
            setAppId: vi.fn(),
            setAppVersion: vi.fn(),
            isLoggedIn: vi.fn(() => of(true)),
            appDataGet: vi.fn(() => answer),
            appDataSet: vi.fn(() => EMPTY),
            api: { get: vi.fn(() => EMPTY) }
          }
        }
      ]
    });
    const app = TestBed.inject(AppFacade);
    const widget = (instanceId: string) => ({
      instanceId,
      extension: 'ext',
      widget: 'gauge',
      anchor: 'tr' as const,
      col: 0,
      row: 0
    });
    app.config.plotterExtensions.widgets = [widget('mine')];
    TestBed.inject(WorkingCopyStore).start(app.config, null);

    const loading = app.loadUserConfigfromServer();
    app.config.plotterExtensions.widgets.push(widget('added'));
    app.saveConfig();
    const server = defaultConfig();
    server.plotterExtensions.widgets = [widget('another-screen')];
    answer.next(server);
    await loading;

    expect(
      app.config.plotterExtensions.widgets.map((w) => w.instanceId)
    ).toEqual(['mine', 'added']);
  });
});

describe('AppFacade global default config', () => {
  const STORED_CONFIG_KEY = 'freeboard_config';

  const setup = (
    loggedIn: boolean,
    stored: { user?: object; global?: object }
  ) => {
    const client = {
      get: vi.fn(() => EMPTY),
      setAppId: vi.fn(),
      setAppVersion: vi.fn(),
      isLoggedIn: vi.fn(() => of(loggedIn)),
      appDataGet: vi.fn((_path: string, context: APPDATA_CONTEXT) =>
        of(
          (context === APPDATA_CONTEXT.GLOBAL ? stored.global : stored.user) ??
            {}
        )
      ),
      appDataSet: vi.fn(() => EMPTY),
      api: { get: vi.fn(() => EMPTY) }
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: client }]
    });
    return { app: TestBed.inject(AppFacade), client };
  };

  const globalDefaults = () => {
    const cfg = defaultConfig();
    cfg.selections.charts = ['enc'];
    return cfg;
  };

  beforeEach(() => localStorage.removeItem(STORED_CONFIG_KEY));
  afterEach(() => localStorage.removeItem(STORED_CONFIG_KEY));

  it('gives a first-time visitor the global defaults', async () => {
    const { app, client } = setup(false, { global: globalDefaults() });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.config.selections.charts).toEqual(['enc']);
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it('keeps the settings a visitor stored in this browser', async () => {
    const own = defaultConfig();
    own.selections.charts = ['mine'];
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(own));
    const { app, client } = setup(false, { global: globalDefaults() });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.selections.charts).toEqual(['mine']);
    expect(client.appDataGet).not.toHaveBeenCalled();
  });

  it('keeps the global defaults a visitor started from when they log in', async () => {
    const { app, client } = setup(false, { global: globalDefaults() });
    await app.loadUserConfigfromServer();
    app.config.ui.mapNorthUp = false;
    client.isLoggedIn.mockReturnValue(of(true));

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.ui.mapNorthUp).toBe(false);
    expect(client.appDataGet).toHaveBeenCalledTimes(3);
  });

  it('gives a user without saved settings the global defaults', async () => {
    const { app } = setup(true, { global: globalDefaults() });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.config.selections.charts).toEqual(['enc']);
  });

  it("leaves a user's settings alone when the server cannot read them", async () => {
    const { app, client } = setup(true, { global: globalDefaults() });
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.USER
          ? throwError(() => new Error('offline'))
          : of(globalDefaults())
    );

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.selections.charts).toEqual(
      defaultConfig().selections.charts
    );
    expect(client.appDataGet).toHaveBeenCalledTimes(2);

    vi.useFakeTimers();
    try {
      app.saveConfigDebounced();
      vi.advanceTimersByTime(1000);
    } finally {
      vi.useRealTimers();
    }
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it("prefers the user's saved settings over the global defaults", async () => {
    const user = defaultConfig();
    user.selections.charts = ['mine'];
    const { app, client } = setup(true, {
      user,
      global: globalDefaults()
    });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.config.selections.charts).toEqual(['mine']);
    expect(client.appDataGet).toHaveBeenCalledTimes(2);
  });

  it('stores nothing in this browser before the server was asked', async () => {
    const { app } = setup(false, {});

    app.saveConfig();
    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();

    await app.loadUserConfigfromServer();
    app.saveConfig();
    expect(localStorage.getItem(STORED_CONFIG_KEY)).not.toBeNull();
  });

  it('leaves the built-in defaults out of this browser until the visitor changes something', async () => {
    vi.useFakeTimers();
    try {
      const { app } = setup(false, {});
      TestBed.tick();
      await app.loadUserConfigfromServer();
      vi.advanceTimersByTime(1000);
      expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();

      app.uiConfig.update((ui) => ({ ...ui, mapNorthUp: false }));
      TestBed.tick();
      vi.advanceTimersByTime(1000);
      expect(localStorage.getItem(STORED_CONFIG_KEY)).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores global defaults that arrive after a later load applied user settings', async () => {
    const { app, client } = setup(false, {});
    const globalReply = new Subject<object>();
    const user = defaultConfig();
    user.selections.charts = ['mine'];
    client.appDataGet
      .mockImplementation((_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.GLOBAL ? of({}) : of(user)
      )
      .mockImplementationOnce(() => globalReply);

    const visitorLoad = app.loadUserConfigfromServer();
    await Promise.resolve();
    client.isLoggedIn.mockReturnValue(of(true));
    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);
    globalReply.next(globalDefaults());

    await expect(visitorLoad).resolves.toBe(false);
    expect(app.config.selections.charts).toEqual(['mine']);
  });

  it('keeps the login state of the latest load', async () => {
    const { app, client } = setup(false, {});
    const firstStatus = new Subject<boolean>();
    client.isLoggedIn.mockReturnValueOnce(firstStatus);

    const firstLoad = app.loadUserConfigfromServer();
    client.isLoggedIn.mockReturnValue(of(true));
    await app.loadUserConfigfromServer();
    firstStatus.next(false);

    await expect(firstLoad).resolves.toBe(false);
    expect(app.isLoggedIn()).toBe(true);
  });

  it('saves a change made before the server was asked once it has been', async () => {
    const { app } = setup(false, {});

    app.config.ui.mapNorthUp = false;
    app.saveConfig();
    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();

    await app.loadUserConfigfromServer();
    expect(
      JSON.parse(localStorage.getItem(STORED_CONFIG_KEY) ?? '{}').ui.mapNorthUp
    ).toBe(false);
  });

  it('keeps the built-in defaults when the server holds no global defaults', async () => {
    const { app } = setup(false, {});

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.selections.charts).toEqual(
      defaultConfig().selections.charts
    );
  });

  const demoDefaults = () => {
    const cfg = globalDefaults();
    (cfg.display as Record<string, unknown>).demoMode = true;
    return cfg;
  };

  it('keeps a logged-in user off the account in demo mode', async () => {
    const own = defaultConfig();
    own.selections.charts = ['mine'];
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(own));
    const user = defaultConfig();
    user.selections.charts = ['account'];
    const { app, client } = setup(true, { user, global: demoDefaults() });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);
    expect(app.config.selections.charts).toEqual(['mine']);
    expect(client.appDataGet).toHaveBeenCalledTimes(1);
    expect(client.appDataGet).toHaveBeenCalledWith('/', APPDATA_CONTEXT.GLOBAL);

    app.config.ui.mapNorthUp = false;
    app.saveConfig();
    expect(client.appDataSet).not.toHaveBeenCalled();
    expect(
      JSON.parse(localStorage.getItem(STORED_CONFIG_KEY) ?? '{}').ui.mapNorthUp
    ).toBe(false);
  });

  it('gives a first-time visitor in demo mode the global defaults when they log in', async () => {
    const user = defaultConfig();
    user.selections.charts = ['account'];
    const { app, client } = setup(true, { user, global: demoDefaults() });

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);
    expect(app.config.selections.charts).toEqual(['enc']);
    app.saveConfig();
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it('leaves the account alone when it cannot tell whether it is in demo mode', async () => {
    const { app, client } = setup(true, { user: defaultConfig() });
    client.appDataGet.mockReturnValue(throwError(() => new Error('down')));

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);
    app.saveConfig();
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it('loads the account when the server serves no global defaults', async () => {
    const user = defaultConfig();
    user.selections.charts = ['account'];
    const { app, client } = setup(true, { user });
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.GLOBAL
          ? throwError(() => new HttpErrorResponse({ status: 404 }))
          : of(user)
    );

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);
    expect(app.config.selections.charts).toEqual(['account']);
    app.saveConfig();
    expect(client.appDataSet).toHaveBeenCalled();
  });

  it('still saves to the account outside demo mode', async () => {
    const { app, client } = setup(true, { global: globalDefaults() });
    await app.loadUserConfigfromServer();

    app.config.ui.mapNorthUp = false;
    app.saveConfig();
    expect(client.appDataSet).toHaveBeenCalled();
  });

  describe('when the server session has moved to another user (#1388)', () => {
    const signIn = (user: string) => {
      document.cookie = `skLoginInfo=${encodeURIComponent(
        JSON.stringify({ status: 'loggedIn', user })
      )}`;
    };
    afterEach(() => (document.cookie = 'skLoginInfo=; max-age=0'));

    it("does not store one user's settings in another's account", async () => {
      const { app, client } = setup(true, { global: globalDefaults() });
      await app.loadUserConfigfromServer();
      client.appDataSet.mockClear();
      app.settingsUser = 'alice';
      signIn('bob');

      app.config.ui.mapNorthUp = false;
      app.saveConfig();

      expect(client.appDataSet).not.toHaveBeenCalled();
      // the login poll's signal moves on, so the new user's settings load
      expect(app.skAuthChange()).toContain('bob');
    });

    it('saves while the same user stays signed in', async () => {
      const { app, client } = setup(true, { global: globalDefaults() });
      await app.loadUserConfigfromServer();
      client.appDataSet.mockClear();
      app.settingsUser = 'alice';
      signIn('alice');

      app.config.ui.mapNorthUp = false;
      app.saveConfig();

      expect(client.appDataSet).toHaveBeenCalled();
    });
  });
});

describe('AppFacade radar overlay (#1200)', () => {
  const STORED_CONFIG_KEY = 'freeboard_config';

  let client: {
    isLoggedIn: ReturnType<typeof vi.fn>;
    appDataGet: ReturnType<typeof vi.fn>;
    appDataSet: ReturnType<typeof vi.fn>;
  };

  const setup = (user?: object) => {
    client = {
      isLoggedIn: vi.fn(() => of(user !== undefined)),
      // a fresh copy per read, as from the server
      appDataGet: vi.fn(() => of(structuredClone(user ?? {}))),
      appDataSet: vi.fn(() => EMPTY)
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SignalKClient,
          useValue: {
            ...client,
            get: vi.fn(() => EMPTY),
            setAppId: vi.fn(),
            setAppVersion: vi.fn(),
            api: { get: vi.fn(() => EMPTY) }
          }
        }
      ]
    });
    return TestBed.inject(AppFacade);
  };

  const answerUserReads = (answer: Subject<object>) =>
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.USER ? answer : of({})
    );

  const storedOverlay = () =>
    JSON.parse(localStorage.getItem(STORED_CONFIG_KEY) ?? '{}').radars?.overlay;

  beforeEach(() => localStorage.removeItem(STORED_CONFIG_KEY));
  afterEach(() => localStorage.removeItem(STORED_CONFIG_KEY));

  it('starts with the radar overlay off', () => {
    expect(setup().uiCtrl().radarLayer).toBe(false);
  });

  it('shows the radar overlay again after a reload when it was left on', () => {
    const saved = defaultConfig();
    saved.radars.overlay = true;
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(saved));

    expect(setup().uiCtrl().radarLayer).toBe(true);
  });

  it("shows the radar overlay when the user's settings on the server have it on", async () => {
    const user = defaultConfig();
    user.radars.overlay = true;
    const app = setup(user);
    expect(app.uiCtrl().radarLayer).toBe(false);

    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.uiCtrl().radarLayer).toBe(true);
  });

  it('keeps the overlay choice made while the server settings load', async () => {
    const user = defaultConfig();
    user.radars.overlay = true;
    const app = setup(user);

    app.showRadarOverlay(false);
    app.showRadarOverlay(true);
    app.showRadarOverlay(false);
    await expect(app.loadUserConfigfromServer()).resolves.toBe(true);

    expect(app.uiCtrl().radarLayer).toBe(false);
    expect(storedOverlay()).toBe(false);
  });

  it('keeps the overlay choice made while a later login loads the settings', async () => {
    const user = defaultConfig();
    const app = setup(user);
    await app.loadUserConfigfromServer();
    const answer = new Subject<object>();
    answerUserReads(answer);

    const login = app.loadUserConfigfromServer();
    await vi.waitFor(() => expect(client.appDataGet).toHaveBeenCalledTimes(4));
    app.showRadarOverlay(true);
    answer.next(defaultConfig());
    answer.complete();
    await expect(login).resolves.toBe(true);

    expect(app.uiCtrl().radarLayer).toBe(true);
    expect(storedOverlay()).toBe(true);
  });

  it("saves nothing to the server while a login loads the user's settings", async () => {
    const app = setup();
    await app.loadUserConfigfromServer();
    const answer = new Subject<object>();
    client.isLoggedIn.mockReturnValue(of(true));
    answerUserReads(answer);
    client.appDataSet.mockClear();

    const login = app.loadUserConfigfromServer();
    await vi.waitFor(() => expect(client.appDataGet).toHaveBeenCalledTimes(3));
    app.showRadarOverlay(true);
    expect(client.appDataSet).not.toHaveBeenCalled();

    const user = defaultConfig();
    user.units.speed = 'm/s';
    answer.next(user);
    answer.complete();
    await login;

    expect(client.appDataSet).toHaveBeenCalledTimes(1);
    const saved = client.appDataSet.mock.lastCall?.[1];
    expect(saved.units.speed).toBe('m/s');
    expect(saved.radars.overlay).toBe(true);
  });

  it('holds a queued server save while a login loads the settings', async () => {
    const app = setup(defaultConfig());
    await app.loadUserConfigfromServer();
    const first = new Subject<object>();
    client.appDataSet.mockClear();
    client.appDataSet.mockReturnValueOnce(first);
    app.showRadarOverlay(true);
    app.showRadarOverlay(false);

    const answer = new Subject<object>();
    answerUserReads(answer);
    const login = app.loadUserConfigfromServer();
    await vi.waitFor(() => expect(client.appDataGet).toHaveBeenCalledTimes(4));
    first.next({});
    first.complete();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    const user = defaultConfig();
    user.units.speed = 'm/s';
    answer.next(user);
    answer.complete();
    await login;

    expect(client.appDataSet).toHaveBeenCalledTimes(2);
    expect(client.appDataSet.mock.lastCall?.[1].units.speed).toBe('m/s');
  });

  it('keeps the radar picked while the server settings load', async () => {
    const user = defaultConfig();
    user.radars.deviceId = 'radar-A';
    const app = setup(user);

    app.keepRadarChoice({ deviceId: 'radar-B' });
    await app.loadUserConfigfromServer();

    expect(app.config.radars.deviceId).toBe('radar-B');
  });

  it('lets the settings name the radar once they have loaded', async () => {
    const user = defaultConfig();
    user.radars.deviceId = 'radar-A';
    const app = setup(user);
    app.keepRadarChoice({ deviceId: 'radar-B' });
    await app.loadUserConfigfromServer();

    app.keepRadarChoice({ deviceId: 'radar-C' });
    await app.loadUserConfigfromServer();

    expect(app.config.radars.deviceId).toBe('radar-A');
  });

  it('sends one save to the server at a time, the latest settings last', async () => {
    const app = setup(defaultConfig());
    await app.loadUserConfigfromServer();
    const first = new Subject<object>();
    client.appDataSet.mockClear();
    client.appDataSet.mockReturnValueOnce(first);

    app.showRadarOverlay(true);
    app.showRadarOverlay(false);
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    first.next({});
    first.complete();
    expect(client.appDataSet).toHaveBeenCalledTimes(2);
  });

  it('saves showing and hiding the radar overlay', async () => {
    const app = setup();
    await app.loadUserConfigfromServer();

    app.showRadarOverlay(true);
    expect(app.uiCtrl().radarLayer).toBe(true);
    expect(storedOverlay()).toBe(true);

    app.showRadarOverlay(false);
    expect(app.uiCtrl().radarLayer).toBe(false);
    expect(storedOverlay()).toBe(false);
  });
});

describe('AppFacade.resetToServerDefaults', () => {
  const STORED_CONFIG_KEY = 'freeboard_config';

  const setup = (loggedIn: boolean) => {
    const client = {
      get: vi.fn(() => EMPTY),
      setAppId: vi.fn(),
      setAppVersion: vi.fn(),
      // the client's own status stream never completes
      isLoggedIn: vi.fn(() => concat(of(loggedIn), NEVER)),
      getLoginStatus: vi.fn(() =>
        of({ status: loggedIn ? 'loggedIn' : 'notLoggedIn' })
      ),
      // a logged-in user has settings stored on the server; the start-up
      // load finds none, so it does not save them back
      appDataGet: vi.fn((_path: string, context: APPDATA_CONTEXT) =>
        of<object>(
          loggedIn && context === APPDATA_CONTEXT.USER && app?.configReady
            ? defaultConfig()
            : {}
        )
      ),
      appDataSet: vi.fn(() => of({})),
      api: { get: vi.fn(() => EMPTY) }
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: client }]
    });
    const app: AppFacade = TestBed.inject(AppFacade);
    const restart = vi.spyOn(app, 'restartApp').mockResolvedValue();
    return { app, client, restart };
  };

  beforeEach(() =>
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(defaultConfig()))
  );
  afterEach(() => {
    localStorage.removeItem(STORED_CONFIG_KEY);
    localStorage.removeItem(WORKING_COPY_STORAGE_KEY);
  });

  it("drops this browser's settings and restarts", async () => {
    const { app, client, restart } = setup(false);
    await app.loadUserConfigfromServer();

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();
    expect(client.appDataSet).not.toHaveBeenCalled();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("clears a logged-in user's settings on the server", async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(client.appDataSet).toHaveBeenCalledWith('/', {});
    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('resets a user with no settings on the server without clearing them', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    // a read-only user, who may read the settings but not clear them
    client.appDataGet.mockReturnValue(of({}));
    client.appDataSet.mockReturnValue(throwError(() => ({ status: 403 })));

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(client.appDataGet).toHaveBeenLastCalledWith(
      '/',
      APPDATA_CONTEXT.USER
    );
    expect(client.appDataSet).not.toHaveBeenCalledWith('/', {});
    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('reads the settings once a refused save under way has landed', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    // a read-only user, whose save the server refuses
    client.appDataGet.mockReturnValue(of({}));
    const save = new Subject<object>();
    client.appDataSet.mockReturnValueOnce(save);
    app.saveConfig();

    const reset = app.resetToServerDefaults();
    // let the reset reach the save under way
    await new Promise((resolve) => setTimeout(resolve));
    save.error({ status: 403 });

    await expect(reset).resolves.toBe(true);
    expect(client.appDataSet).not.toHaveBeenCalledWith('/', {});
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('clears the settings when it cannot read whether there are any', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.USER
          ? throwError(() => new Error('offline'))
          : of({})
    );

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(client.appDataSet).toHaveBeenCalledWith('/', {});
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("resets only this browser in demo mode, leaving the shared account's settings", async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        of(
          context === APPDATA_CONTEXT.GLOBAL
            ? { display: { demoMode: true } }
            : defaultConfig()
        )
    );

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(client.appDataSet).not.toHaveBeenCalledWith('/', {});
    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('keeps every setting when it cannot tell whether it is in demo mode', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        context === APPDATA_CONTEXT.GLOBAL
          ? throwError(() => new Error('offline'))
          : of(defaultConfig())
    );

    await expect(app.resetToServerDefaults()).resolves.toBe(false);

    expect(client.appDataSet).not.toHaveBeenCalledWith('/', {});
    expect(localStorage.getItem(STORED_CONFIG_KEY)).not.toBeNull();
    expect(restart).not.toHaveBeenCalled();
  });

  it('keeps every setting when the server does not clear the user ones', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    client.appDataSet.mockReturnValue(throwError(() => new Error('offline')));

    await expect(app.resetToServerDefaults()).resolves.toBe(false);

    expect(localStorage.getItem(STORED_CONFIG_KEY)).not.toBeNull();
    expect(restart).not.toHaveBeenCalled();
  });

  it('sends the clear only after the save under way has landed', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    const save = new Subject<object>();
    client.appDataSet.mockReturnValueOnce(save);
    app.saveConfig();

    const reset = app.resetToServerDefaults();
    await Promise.resolve();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    save.complete();
    await expect(reset).resolves.toBe(true);
    expect(client.appDataSet).toHaveBeenLastCalledWith('/', {});
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('saves again only once a clear past the time limit has settled', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();
    const clear = new Subject<object>();
    client.appDataSet.mockReturnValueOnce(clear);

    vi.useFakeTimers();
    try {
      const reset = app.resetToServerDefaults();
      await vi.advanceTimersByTimeAsync(10000);
      await expect(reset).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    clear.next({});
    clear.complete();

    expect(client.appDataSet).toHaveBeenCalledTimes(2);
    expect(client.appDataSet).toHaveBeenLastCalledWith('/', app.config);
    expect(restart).not.toHaveBeenCalled();
  });

  it('never sends a clear that waited past the time limit', async () => {
    const { app, client } = setup(true);
    await app.loadUserConfigfromServer();
    const save = new Subject<object>();
    client.appDataSet.mockReturnValueOnce(save);
    app.saveConfig();

    vi.useFakeTimers();
    try {
      const reset = app.resetToServerDefaults();
      await vi.advanceTimersByTimeAsync(10000);
      await expect(reset).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
    save.complete();
    await Promise.resolve();

    expect(client.appDataSet).not.toHaveBeenCalledWith('/', {});
  });

  it('asks the server whether the user is logged in', async () => {
    const { app, client, restart } = setup(true);
    client.appDataGet.mockReturnValue(of(defaultConfig()));
    expect(app.isLoggedIn()).toBe(false);

    await expect(app.resetToServerDefaults()).resolves.toBe(true);

    expect(client.appDataSet).toHaveBeenCalledWith('/', {});
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('keeps every setting when the login check fails', async () => {
    const { app, client, restart } = setup(false);
    client.getLoginStatus.mockReturnValue(
      throwError(() => new Error('offline'))
    );

    await expect(app.resetToServerDefaults()).resolves.toBe(false);

    expect(localStorage.getItem(STORED_CONFIG_KEY)).not.toBeNull();
    expect(restart).not.toHaveBeenCalled();
  });

  it('keeps the save a failed reset held back', async () => {
    const { app, client } = setup(true);
    await app.loadUserConfigfromServer();
    client.appDataSet.mockReturnValueOnce(
      throwError(() => new Error('offline'))
    );
    app.saveConfigDebounced();

    await expect(app.resetToServerDefaults()).resolves.toBe(false);

    expect(client.appDataSet).toHaveBeenCalledTimes(2);
    expect(client.appDataSet).toHaveBeenLastCalledWith('/', app.config);
  });

  it('runs one reset at a time', async () => {
    const { app, client, restart } = setup(true);
    await app.loadUserConfigfromServer();

    const first = app.resetToServerDefaults();
    const second = app.resetToServerDefaults();

    expect(second).toBe(first);
    await first;
    expect(client.appDataSet).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('keeps the browser settings when a failed reset still cleared the server', async () => {
    const own = defaultConfig();
    own.selections.charts = ['mine'];
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(own));
    const { app, client } = setup(true);
    const global = defaultConfig();
    global.selections.charts = ['enc'];
    client.appDataGet.mockImplementation(
      (_path: string, context: APPDATA_CONTEXT) =>
        of(context === APPDATA_CONTEXT.GLOBAL ? global : {})
    );

    await expect(app.loadUserConfigfromServer()).resolves.toBe(false);

    expect(app.config.selections.charts).toEqual(['mine']);
  });

  it('saves nothing while the reset restarts Freeboard', async () => {
    const { app, client } = setup(false);
    await app.loadUserConfigfromServer();

    await app.resetToServerDefaults();
    app.saveConfig();

    expect(localStorage.getItem(STORED_CONFIG_KEY)).toBeNull();
    expect(client.appDataSet).not.toHaveBeenCalled();
  });

  it("keeps this screen's widget layout", async () => {
    const workingCopy = JSON.stringify({
      content: contentOf(defaultConfig()),
      link: null
    });
    localStorage.setItem(WORKING_COPY_STORAGE_KEY, workingCopy);
    const { app } = setup(false);
    await app.loadUserConfigfromServer();

    await app.resetToServerDefaults();
    app.saveConfig();

    expect(localStorage.getItem(WORKING_COPY_STORAGE_KEY)).toBe(workingCopy);
  });
});

describe('AppFacade.restartApp (#1584)', () => {
  const STORED_CONFIG_KEY = 'freeboard_config';
  /** every promise hop the reload could take, so a wait that ends early shows */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  /** A logged-in user, whose server saves answer only when told to */
  const setup = async () => {
    const saves: Array<Subject<object>> = [];
    const client = {
      get: vi.fn(() => EMPTY),
      setAppId: vi.fn(),
      setAppVersion: vi.fn(),
      isLoggedIn: vi.fn(() => concat(of(true), NEVER)),
      getLoginStatus: vi.fn(() => of({ status: 'loggedIn' })),
      appDataGet: vi.fn(() => of({})),
      appDataSet: vi.fn(() => {
        const save = new Subject<object>();
        saves.push(save);
        return save;
      }),
      api: { get: vi.fn(() => EMPTY) }
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SignalKClient, useValue: client }]
    });
    const app: AppFacade = TestBed.inject(AppFacade);
    await app.loadUserConfigfromServer();
    const reload = vi.spyOn(app, 'reloadPage').mockImplementation(() => {});
    const answer = (n: number) => {
      saves[n].next({});
      saves[n].complete();
    };
    return { app, client, reload, answer };
  };

  beforeEach(() =>
    localStorage.setItem(STORED_CONFIG_KEY, JSON.stringify(defaultConfig()))
  );
  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem(STORED_CONFIG_KEY);
    localStorage.removeItem(WORKING_COPY_STORAGE_KEY);
  });

  it('waits for the server save in flight before it reloads', async () => {
    const { app, client, reload, answer } = await setup();
    app.saveConfig();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    const restarted = app.restartApp();
    await settle();
    expect(reload).not.toHaveBeenCalled();

    answer(0);
    await restarted;
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('sends a queued save, and waits for it, before it reloads', async () => {
    const { app, client, reload, answer } = await setup();
    app.saveConfig();
    app.config.selections.charts = ['shown-just-now'];
    app.saveConfig();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);

    const restarted = app.restartApp();
    answer(0);
    expect(client.appDataSet).toHaveBeenCalledTimes(2);
    expect(client.appDataSet).toHaveBeenLastCalledWith(
      '/',
      expect.objectContaining({
        selections: expect.objectContaining({ charts: ['shown-just-now'] })
      })
    );
    await settle();
    expect(reload).not.toHaveBeenCalled();

    answer(1);
    await restarted;
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('runs a debounced save now rather than dropping it', async () => {
    const { app, client, reload, answer } = await setup();
    vi.useFakeTimers();
    app.saveConfigDebounced();

    const restarted = app.restartApp();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);
    answer(0);
    await restarted;
    expect(reload).toHaveBeenCalledTimes(1);

    // the debounced save is not sent a second time
    vi.runAllTimers();
    expect(client.appDataSet).toHaveBeenCalledTimes(1);
  });

  it('flushes a debounced save started while it waits', async () => {
    const { app, client, reload, answer } = await setup();
    vi.useFakeTimers();
    app.saveConfig();

    const restarted = app.restartApp();
    // a map move that lands while the first save is out
    app.config.selections.charts = ['moved-just-now'];
    app.saveConfigDebounced();
    answer(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.appDataSet).toHaveBeenCalledTimes(2);
    expect(client.appDataSet).toHaveBeenLastCalledWith(
      '/',
      expect.objectContaining({
        selections: expect.objectContaining({ charts: ['moved-just-now'] })
      })
    );
    expect(reload).not.toHaveBeenCalled();

    answer(1);
    await restarted;
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still reloads when the save before it fails', async () => {
    const { app, reload } = await setup();
    vi.spyOn(app, 'saveConfig').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    app.saveConfigDebounced();

    await expect(app.restartApp()).rejects.toThrow('QuotaExceededError');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads after the time limit when the server does not answer', async () => {
    const { app, reload } = await setup();
    vi.useFakeTimers();
    app.saveConfig();

    const restarted = app.restartApp();
    await vi.advanceTimersByTimeAsync(9999);
    expect(reload).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await restarted;
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads at once when nothing is waiting to be saved', async () => {
    const { app, client, reload } = await setup();

    await app.restartApp();

    expect(client.appDataSet).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
