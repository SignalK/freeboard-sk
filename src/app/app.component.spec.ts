import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { AppFacade, COURSE_CALC_PATHS } from './app.facade';
import { afterEach, beforeEach, expect, describe, it, vi } from 'vitest';
import '@vitest/web-worker';
import { MatMenuTrigger } from '@angular/material/menu';
import { By, DomSanitizer } from '@angular/platform-browser';
import { MatIconRegistry } from '@angular/material/icon';
import { SymbolService } from './modules/icons/symbols.service';
import { WritableSignal } from '@angular/core';
import { RadarAPIService } from './modules/radar/radar-api.service';
import { FBMapInteractService } from './modules/map/fbmap-interact.service';
import { InfoPanelFacade } from './modules/info-panel/info-panel.facade';
import { RouteBufferRegistry } from './modules/plotterext/route-buffer.registry';
import { Position } from './types';
import { WhatsNewService } from './modules/features/whats-new.service';
import { PlotterExtensionService } from './modules/plotterext/plotterext.service';
import { connectExtension } from 'signalk-plotterext-bus/extension';
import { SignalKClient } from 'signalk-client-angular';
import { config, of, throwError } from 'rxjs';
import { CourseService } from './modules/course/course.service';
import { SKVessel } from './modules/skresources';
import { AutopilotService } from './modules/autopilot';
import { MatTooltip } from '@angular/material/tooltip';
import { NAVDATA_MODE_KEY } from './lib/navdata-panel-mode';
import { SplitViewService } from './modules/map/split-view/split-view.service';
import { SPLIT_VIEW_STORAGE_KEY } from './modules/map/split-view/split-view';

/** The type of the item the info panel shows. */
function shownType(infoPanel: InfoPanelFacade) {
  return infoPanel.item()?.type;
}

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('keeps the login state when the login status cannot be fetched', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = TestBed.inject(AppFacade);
    app.isLoggedIn.set(true);
    vi.spyOn(TestBed.inject(SignalKClient), 'getLoginStatus').mockReturnValue(
      throwError(() => new Error('unreachable'))
    );
    const unhandled = vi.fn();
    const previous = config.onUnhandledError;
    config.onUnhandledError = unhandled;
    try {
      (
        fixture.componentInstance as unknown as {
          handleSKAuthChange(): void;
        }
      ).handleSKAuthChange();
      // rxjs reports an unhandled error on a later task
      await new Promise((resolve) => setTimeout(resolve));
    } finally {
      config.onUnhandledError = previous;
    }
    expect(unhandled).not.toHaveBeenCalled();
    expect(app.isLoggedIn()).toBe(true);
  });

  for (const [status, loggedIn] of [
    ['loggedIn', true],
    ['notLoggedIn', false]
  ] as const) {
    it(`takes the login state from the server's login status (${status})`, () => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.isLoggedIn.set(!loggedIn);
      const signalk = TestBed.inject(SignalKClient);
      vi.spyOn(signalk, 'getLoginStatus').mockReturnValue(
        of({ status, authenticationRequired: true })
      );
      const get = vi.spyOn(signalk, 'get');
      (
        fixture.componentInstance as unknown as {
          handleSKAuthChange(): void;
        }
      ).handleSKAuthChange();
      expect(app.isLoggedIn()).toBe(loggedIn);
      expect(get).not.toHaveBeenCalled();
    });
  }

  describe('when another app signs the server in as someone else', () => {
    type AuthChange = { handleSKAuthChange(): void };
    const setup = (settingsUser: string | undefined | null, now?: string) => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      vi.spyOn(TestBed.inject(SignalKClient), 'getLoginStatus').mockReturnValue(
        of({ status: now ? 'loggedIn' : 'notLoggedIn' })
      );
      vi.spyOn(app, 'signedInUser').mockReturnValue(now);
      const load = vi
        .spyOn(app, 'loadUserConfigfromServer')
        .mockResolvedValue(false);
      app.settingsUser = settingsUser;
      (fixture.componentInstance as unknown as AuthChange).handleSKAuthChange();
      return { load, app };
    };

    it("loads that user's settings, so a save can't store these in their account", () => {
      const { load, app } = setup('alice', 'bob');
      expect(load).toHaveBeenCalledOnce();
      expect(app.settingsUser).toBe('bob');
    });

    it('loads the settings of a user signed in elsewhere after a sign-out', () => {
      expect(setup(undefined, 'bob').load).toHaveBeenCalledOnce();
    });

    it('loads nothing while the same user stays signed in', () => {
      expect(setup('alice', 'alice').load).not.toHaveBeenCalled();
    });

    it('loads nothing on a sign-out', () => {
      expect(setup('alice', undefined).load).not.toHaveBeenCalled();
    });

    it('leaves the first load to the connection', () => {
      expect(setup(null, 'alice').load).not.toHaveBeenCalled();
    });
  });

  for (const [authenticationRequired, hidden] of [
    [false, true],
    [true, false]
  ] as const) {
    it(`${hidden ? 'hides' : 'shows'} the menu's login badge for a logged-out user when login is${authenticationRequired ? '' : ' not'} required`, () => {
      const fixture = TestBed.createComponent(AppComponent);
      const signalk = TestBed.inject(SignalKClient);
      vi.spyOn(signalk, 'getLoginStatus').mockReturnValue(
        of({ status: 'notLoggedIn', authenticationRequired })
      );
      (
        fixture.componentInstance as unknown as {
          handleSKAuthChange(): void;
        }
      ).handleSKAuthChange();
      fixture.detectChanges();

      const menuButton = fixture.debugElement
        .queryAll(By.directive(MatMenuTrigger))
        .find((de) => de.nativeElement.getAttribute('mattooltip') === 'Menu');
      expect(TestBed.inject(AppFacade).isLoggedIn()).toBe(false);
      expect(
        menuButton?.nativeElement.classList.contains('mat-badge-hidden')
      ).toBe(hidden);
    });
  }

  it('ignores text or a link dropped on the map', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const map = fixture.componentInstance as unknown as {
      mapDrop(e: DragEvent): void;
      processGPX(file: { name: string; data: string }): void;
    };
    const processGPX = vi.spyOn(map, 'processGPX');
    const drop = {
      preventDefault: (): void => undefined,
      dataTransfer: { files: [] }
    } as unknown as DragEvent;
    expect(() => map.mapDrop(drop)).not.toThrow();
    expect(processGPX).not.toHaveBeenCalled();
  });

  it('opens the feature browser from the main menu\'s "What\'s New" item', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const menuButton = fixture.debugElement
      .queryAll(By.directive(MatMenuTrigger))
      .find((de) => de.nativeElement.getAttribute('mattooltip') === 'Menu');
    expect(menuButton).toBeDefined();

    menuButton?.injector.get(MatMenuTrigger).openMenu();
    fixture.detectChanges();

    const item = Array.from(
      document.querySelectorAll<HTMLElement>('.mat-mdc-menu-item')
    ).find((el) => el.textContent?.includes("What's New"));
    expect(item).toBeDefined();

    const openFeatureBrowser = vi
      .spyOn(
        fixture.componentInstance as unknown as {
          openFeatureBrowser: () => Promise<void>;
        },
        'openFeatureBrowser'
      )
      .mockResolvedValue(undefined);
    item?.click();
    expect(openFeatureBrowser).toHaveBeenCalled();
  });

  describe('when the left toolbar runs out of room', () => {
    // jsdom does no layout: report every toolbar as tall enough for 4 buttons.
    class FourSlotResizeObserver {
      constructor(private callback: ResizeObserverCallback) {}
      observe() {
        this.callback(
          [{ contentRect: { height: 4 * 58 } } as ResizeObserverEntry],
          this as unknown as ResizeObserver
        );
      }
      unobserve() {}
      disconnect() {}
    }

    beforeEach(() => vi.stubGlobal('ResizeObserver', FourSlotResizeObserver));
    afterEach(() => vi.unstubAllGlobals());

    it('puts the buttons that do not fit at the top of the More menu, in order', () => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.uiConfig.update((c) =>
        Object.assign({}, c, { toolbarButtons: true })
      );
      fixture.detectChanges();
      fixture.detectChanges();

      const triggers = fixture.debugElement
        .queryAll(By.css('fb-map-toolbar.left button'))
        .map((de) => de.nativeElement as HTMLButtonElement);
      // Alarms, Layers, More holding Draw, North up and Follow, then MOB
      expect(
        triggers.map((b) => b.querySelector('mat-icon')?.textContent?.trim())
      ).toEqual(['', 'layers', 'more_horiz', '']);

      const more = fixture.debugElement
        .queryAll(By.directive(MatMenuTrigger))
        .find(
          (de) =>
            de.nativeElement.querySelector('mat-icon')?.textContent?.trim() ===
            'more_horiz'
        );
      more?.injector.get(MatMenuTrigger).openMenu();
      fixture.detectChanges();

      const labels = Array.from(
        document.querySelectorAll<HTMLElement>('.mat-mdc-menu-item-text > span')
      ).map((el) => el.textContent?.trim());
      expect(labels.slice(0, 3)).toEqual([
        'Draw / Measure / Select',
        'Show Heading Up',
        'Center & Follow Vessel'
      ]);
      // ...followed by More's own items
      expect(labels).toContain('Settings');
    });

    it("lists What's New once when its button is hidden in More", () => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.uiConfig.update((c) =>
        Object.assign({}, c, { toolbarButtons: true })
      );
      fixture.detectChanges();
      (
        TestBed.inject(WhatsNewService) as unknown as {
          _hasUnseen: WritableSignal<boolean>;
        }
      )._hasUnseen.set(true);
      fixture.detectChanges();

      fixture.debugElement
        .queryAll(By.directive(MatMenuTrigger))
        .find(
          (de) =>
            de.nativeElement.querySelector('mat-icon')?.textContent?.trim() ===
            'more_horiz'
        )
        ?.injector.get(MatMenuTrigger)
        .openMenu();
      fixture.detectChanges();

      const labels = Array.from(
        document.querySelectorAll<HTMLElement>('.mat-mdc-menu-item-text > span')
      ).map((el) => el.textContent?.trim());
      expect(labels.filter((l) => l === "What's New")).toHaveLength(1);
      expect(labels.indexOf("What's New")).toBeLessThan(
        labels.indexOf('Settings')
      );
    });
  });

  describe('starting a route that is not displayed on the map', () => {
    type Internals = {
      activateRoute: (id: string) => Promise<void>;
      app: {
        data: { vessels: { self: { position: number[]; heading: number } } };
        parseHttpErrorResponse: (err: unknown) => void;
      };
      skres: {
        fromCache: (collection: string, id: string) => unknown;
        fromServer: (collection: string, id: string) => Promise<unknown>;
      };
      course: { activateRoute: (id: string, pointIndex?: number) => void };
    };

    const setup = () => {
      const c = TestBed.createComponent(AppComponent)
        .componentInstance as unknown as Internals;
      // Heading north from just south of the route.
      c.app.data.vessels.self.position = [24.95, 60.15];
      c.app.data.vessels.self.heading = 0;
      vi.spyOn(c.skres, 'fromCache').mockReturnValue(undefined);
      const activate = vi
        .spyOn(c.course, 'activateRoute')
        .mockImplementation(() => undefined);
      return { c, activate };
    };

    it('starts it at the closest point ahead, read from the server', async () => {
      const { c, activate } = setup();
      const fromServer = vi.spyOn(c.skres, 'fromServer').mockResolvedValue({
        feature: {
          geometry: {
            coordinates: [
              [24.95, 60.18],
              [24.95, 60.16],
              [24.96, 60.2]
            ]
          }
        }
      });

      await c.activateRoute('hidden');

      expect(fromServer).toHaveBeenCalledWith('routes', 'hidden');
      expect(activate).toHaveBeenCalledWith('hidden', 1);
    });

    it('reports a failed fetch and starts nothing', async () => {
      const { c, activate } = setup();
      const failure = new Error('not found');
      vi.spyOn(c.skres, 'fromServer').mockRejectedValue(failure);
      const reported = vi
        .spyOn(c.app, 'parseHttpErrorResponse')
        .mockImplementation(() => undefined);

      await c.activateRoute('gone');

      expect(reported).toHaveBeenCalledWith(failure);
      expect(activate).not.toHaveBeenCalled();
    });
  });
  describe('SAVE in the route panel', () => {
    type Internals = {
      onRouteInfoEdit: (id: string) => void;
      saveRouteBuffer: (id: string) => Promise<void>;
      routeBuffers: RouteBufferRegistry;
      skres: { editRouteInfo: (id: string) => void };
    };

    it("saves a saved drawing's edits when the panel shows its stored route", () => {
      const c = TestBed.createComponent(AppComponent)
        .componentInstance as unknown as Internals;
      const save = vi.spyOn(c, 'saveRouteBuffer').mockResolvedValue(undefined);
      const details = vi
        .spyOn(c.skres, 'editRouteInfo')
        .mockImplementation(() => undefined);
      const points = [
        { position: [24.95, 60.15] as Position, name: 'One' },
        { position: [24.95, 60.17] as Position, name: 'Two' }
      ];
      // the drawing keeps its own id as the key of its buffer once saved
      const { routeId } = c.routeBuffers.create({ points });
      c.routeBuffers.markSaved(routeId, 'rte-1');
      c.routeBuffers.replace(routeId, points);

      c.onRouteInfoEdit('rte-1');

      expect(save).toHaveBeenCalledWith(routeId);
      expect(details).not.toHaveBeenCalled();
    });
  });

  it('closes the autopilot console with the Autopilot button that opened it', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = TestBed.inject(AppFacade);
    app.uiConfig.update((c) => Object.assign({}, c, { toolbarButtons: true }));
    app.featureFlags.update((f) =>
      Object.assign({}, f, { autopilotApi: true })
    );
    app.data.vessels.self.autopilot.default = 'mock-pilot';
    app.config.display.fab = 'wpt';
    fixture.detectChanges();

    const consoleShown = () =>
      fixture.debugElement.query(By.css('autopilot-console')) !== null;
    const press = () => {
      fixture.debugElement
        .query(By.css('button[data-toolbar-item="autopilot"]'))
        .nativeElement.click();
      fixture.detectChanges();
    };

    press();
    expect(consoleShown()).toBe(true);
    press();
    expect(consoleShown()).toBe(false);
    press();
    expect(consoleShown()).toBe(true);
  });

  // #1389: the course panel's autopilot button engages and disengages.
  describe('the course panel autopilot button', () => {
    afterEach(() => localStorage.removeItem(NAVDATA_MODE_KEY));
    // Simple view keeps this button too, so it must behave the same there.
    describe.each(['full', 'simple'] as const)('in %s view', (mode) => {
      const setup = (engaged: boolean) => {
        if (mode === 'simple') {
          localStorage.setItem(NAVDATA_MODE_KEY, 'simple');
        }
        const fixture = TestBed.createComponent(AppComponent);
        const app = TestBed.inject(AppFacade);
        app.featureFlags.update((f) =>
          Object.assign({}, f, { autopilotApi: true })
        );
        app.data.vessels.self.autopilot.default = 'mock-pilot';
        app.data.activeRoute = 'route-1';
        (
          fixture.componentInstance as unknown as {
            navDataPanel: WritableSignal<{
              show: boolean;
              nextPointCtrl: boolean;
              apEngaged: boolean;
              apModeText: string;
            }>;
          }
        ).navDataPanel.set({
          show: true,
          nextPointCtrl: false,
          apEngaged: engaged,
          apModeText: ''
        });
        fixture.detectChanges();
        const toggle = vi
          .spyOn(TestBed.inject(AutopilotService), 'toggleEngaged')
          .mockResolvedValue();
        const button = fixture.debugElement.query(
          By.css(
            mode === 'simple'
              ? '.navdataSimpleButtons button.course-autopilot'
              : 'button.course-autopilot'
          )
        );
        return { button, toggle };
      };

      it('engages a disengaged pilot and looks off', () => {
        const { button, toggle } = setup(false);
        const el = button.nativeElement as HTMLButtonElement;
        expect(el.classList).not.toContain('button-primary');
        expect(el.getAttribute('aria-pressed')).toBe('false');
        // In simple its name holds the word shown beside it.
        expect(el.getAttribute('aria-label')).toBe(
          mode === 'simple' ? 'Engage autopilot' : 'Autopilot'
        );
        expect(button.injector.get(MatTooltip).message).toBe(
          'Engage Autopilot'
        );
        el.click();
        expect(toggle).toHaveBeenCalledWith(false);
      });

      it('disengages an engaged pilot and shows it is on', () => {
        const { button, toggle } = setup(true);
        const el = button.nativeElement as HTMLButtonElement;
        expect(el.classList).toContain('button-primary');
        expect(el.getAttribute('aria-pressed')).toBe('true');
        expect(button.injector.get(MatTooltip).message).toBe(
          'Disengage Autopilot'
        );
        el.click();
        expect(toggle).toHaveBeenCalledWith(true);
      });
    });
  });

  describe('the route stepper', () => {
    it('heads straight from the vessel for the point it steps to', () => {
      const c = TestBed.createComponent(AppComponent)
        .componentInstance as unknown as {
        routeNextPoint: (pointIndex: number) => void;
        course: {
          rejoinRouteAt: (pointIndex: number) => Promise<boolean>;
          coursePointIndex: (pointIndex: number) => void;
        };
      };
      const rejoin = vi
        .spyOn(c.course, 'rejoinRouteAt')
        .mockResolvedValue(true);
      const alongLeg = vi
        .spyOn(c.course, 'coursePointIndex')
        .mockImplementation(() => undefined);

      c.routeNextPoint(2);

      expect(rejoin).toHaveBeenCalledWith(2);
      expect(alongLeg).not.toHaveBeenCalled();
    });
  });

  describe('the Radar buttons', () => {
    const setup = (fab: 'wpt' | 'radar') => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      const radarApi = TestBed.inject(RadarAPIService);
      app.uiConfig.update((c) =>
        Object.assign({}, c, { toolbarButtons: true })
      );
      app.featureFlags.update((f) => Object.assign({}, f, { radarApi: true }));
      app.config.display.fab = fab;
      app.data.vessels.showSelf = true;
      const radar = radarApi as unknown as {
        _selectedRadar: WritableSignal<string>;
        _radar: WritableSignal<unknown>;
      };
      radar._selectedRadar.set('radar-1');
      radar._radar.set({
        device: { id: 'radar-1', name: 'Radar' },
        capabilities: { controls: {} },
        controls: new Map()
      });
      vi.spyOn(radarApi, 'hasWebGL', 'get').mockReturnValue(true);
      // The overlay itself needs WebGL, which the test browser lacks; what
      // matters here is whether it is switched on or off.
      const overlay = fixture.componentInstance as unknown as {
        connectRadar: () => void;
        disconnectRadar: () => void;
      };
      const connect = vi
        .spyOn(overlay, 'connectRadar')
        .mockImplementation(() => undefined);
      const disconnect = vi
        .spyOn(overlay, 'disconnectRadar')
        .mockImplementation(() => undefined);
      fixture.detectChanges();
      return {
        fixture,
        infoPanel: TestBed.inject(InfoPanelFacade),
        connect,
        disconnect
      };
    };

    it.each([
      ['button panel', 'wpt', 'button[data-toolbar-item="radar"]'],
      ['floating action', 'radar', 'radar-button button']
    ] as const)(
      'closes the radar panel with the %s button that opened it',
      (_, fab, selector) => {
        const { fixture, infoPanel, connect, disconnect } = setup(fab);
        const panelShown = () => shownType(infoPanel) === 'radars';
        const press = () => {
          fixture.debugElement.query(By.css(selector)).nativeElement.click();
          fixture.detectChanges();
        };

        press();
        expect(panelShown()).toBe(true);
        expect(connect).toHaveBeenCalledTimes(1);

        press();
        expect(panelShown()).toBe(false);

        press();
        expect(panelShown()).toBe(true);
        expect(disconnect).not.toHaveBeenCalled();
      }
    );

    it('hides the radar from the Radar Overlay menu item while it shows', () => {
      const { fixture, infoPanel, connect, disconnect } = setup('wpt');
      const app = TestBed.inject(AppFacade);
      const menu = fixture.componentInstance as unknown as {
        toggleRadarOverlay: () => void;
      };
      const showOverlay = (radarLayer: boolean) =>
        app.uiCtrl.update((c) => Object.assign({}, c, { radarLayer }));

      showOverlay(true);
      menu.toggleRadarOverlay();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(shownType(infoPanel)).not.toBe('radars');

      showOverlay(false);
      menu.toggleRadarOverlay();
      expect(connect).toHaveBeenCalledTimes(1);
      expect(shownType(infoPanel)).toBe('radars');
    });
  });

  describe('the Person Overboard buttons', () => {
    const setup = (fab: 'wpt' | 'pob') => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.uiConfig.update((c) =>
        Object.assign({}, c, { toolbarButtons: true })
      );
      app.config.display.fab = fab;
      fixture.detectChanges();
      return { fixture, app };
    };
    const toolbarMob = (fixture: ComponentFixture<AppComponent>) =>
      fixture.debugElement.query(By.css('button[data-toolbar-item="mob"]'));
    const actionMob = (fixture: ComponentFixture<AppComponent>) =>
      fixture.debugElement.query(By.css('pob-button'));

    it('keeps the toolbar button when the action button is something else', () => {
      const { fixture } = setup('wpt');
      expect(toolbarMob(fixture)).not.toBeNull();
      expect(actionMob(fixture)).toBeNull();
    });

    it('shows only the action button when the action button is POB', () => {
      const { fixture } = setup('pob');
      expect(toolbarMob(fixture)).toBeNull();
      expect(actionMob(fixture)).not.toBeNull();
    });

    it('follows a change of the action button setting', () => {
      const { fixture, app } = setup('wpt');
      app.config.display.fab = 'pob';
      fixture.detectChanges();
      expect(toolbarMob(fixture)).toBeNull();

      app.config.display.fab = 'wpt';
      fixture.detectChanges();
      expect(toolbarMob(fixture)).not.toBeNull();
    });

    it('keeps the toolbar button while drawing hides the action button', () => {
      const { fixture } = setup('pob');
      TestBed.inject(FBMapInteractService).isMeasuring.set(true);
      fixture.detectChanges();
      expect(actionMob(fixture)).toBeNull();
      expect(toolbarMob(fixture)).not.toBeNull();
    });
  });

  // #1391: the course panel's Stop Navigating button asks first.
  describe('the course panel Stop Navigating button', () => {
    afterEach(() => localStorage.removeItem(NAVDATA_MODE_KEY));
    // Simple view keeps this button too, so it must behave the same there.
    describe.each(['full', 'simple'] as const)('in %s view', (mode) => {
      const press = (answer: { ok: boolean } | null) => {
        if (mode === 'simple') {
          localStorage.setItem(NAVDATA_MODE_KEY, 'simple');
        }
        const fixture = TestBed.createComponent(AppComponent);
        const app = TestBed.inject(AppFacade);
        app.data.activeRoute = 'route-1';
        (
          fixture.componentInstance as unknown as {
            navDataPanel: WritableSignal<{
              show: boolean;
              nextPointCtrl: boolean;
              apEngaged: boolean;
              apModeText: string;
            }>;
          }
        ).navDataPanel.set({
          show: true,
          nextPointCtrl: false,
          apEngaged: false,
          apModeText: ''
        });
        fixture.detectChanges();
        const confirm = vi
          .spyOn(app, 'showConfirm')
          .mockReturnValue(of(answer));
        const clear = vi
          .spyOn(TestBed.inject(CourseService), 'clearCourse')
          .mockImplementation(() => undefined);
        const button = fixture.debugElement.query(
          By.css(
            mode === 'simple'
              ? '.navdataSimpleButtons button.course-stop'
              : 'button.course-stop'
          )
        ).nativeElement as HTMLButtonElement;
        button.click();
        return { confirm, clear, button };
      };

      it('stops navigating once the user confirms', () => {
        const { confirm, clear, button } = press({ ok: true });
        expect(button.getAttribute('aria-label')).toBe('Stop Navigating');
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(clear).toHaveBeenCalledTimes(1);
      });

      it('keeps navigating when the user cancels', () => {
        const { confirm, clear } = press(null);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(clear).not.toHaveBeenCalled();
      });
    });
  });

  // The route bar's height above the widgets under it follows its width, so
  // its cells must not come and go as VMG crosses zero (#1350).
  describe('the route bar as VMG crosses zero', () => {
    const setup = () => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.data.activeRoute = 'route-1';
      (
        fixture.componentInstance as unknown as {
          navDataPanel: WritableSignal<{
            show: boolean;
            nextPointCtrl: boolean;
            apEngaged: boolean;
            apModeText: string;
          }>;
        }
      ).navDataPanel.set({
        show: true,
        nextPointCtrl: false,
        apEngaged: false,
        apModeText: ''
      });
      return fixture;
    };
    // course calcValues as the course provider sends them; no Course API
    // update, which would clear the active route
    const calcs = (vmg: number) => {
      const closing = vmg > 0;
      const courseCalcs: SKVessel['courseCalcs'] = {
        crossTrackError: 25,
        bearingTrue: 1,
        velocityMadeGood: vmg,
        distance: 5000,
        'route.distance': 12000,
        timeToGo: closing ? 3600 : null,
        estimatedTimeOfArrival: closing ? '2026-11-22T18:16:00Z' : null,
        'route.timeToGo': closing ? 9000 : null,
        'route.estimatedTimeOfArrival': closing ? '2026-11-22T19:46:00Z' : null
      };
      return { courseCalcs } as SKVessel;
    };
    const cells = (fixture: ComponentFixture<AppComponent>) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          '.navdataPanel .dial-text'
        ),
        (cell) => ({
          title: cell
            .querySelector('.dial-text-title')!
            .textContent!.replace(/\s+/g, ' ')
            .trim(),
          // the text shown, without the room a TTG cell keeps for its last value
          value: Array.from(cell.querySelector('.dial-text-value')!.childNodes)
            .filter(
              (n) =>
                !(n instanceof HTMLElement) ||
                !n.classList.contains('dial-text-reserve')
            )
            .map((n) => n.textContent)
            .join('')
            .trim()
        })
      );
    const titles = (fixture: ComponentFixture<AppComponent>) =>
      cells(fixture).map((c) => c.title);
    const valueOf = (fixture: ComponentFixture<AppComponent>, title: string) =>
      cells(fixture)
        .filter((c) => c.title === title)
        .map((c) => c.value);

    it('keeps the TTG and ETA cells, showing -- while VMG is not positive', () => {
      const fixture = setup();
      const course = TestBed.inject(CourseService);

      course.parseSelf(calcs(2.5));
      fixture.detectChanges();
      const closing = titles(fixture);
      expect(closing).toContain('VMG');
      expect(closing).toContain('TTG (RT)');
      expect(closing).toContain('ETA (RT)');
      expect(valueOf(fixture, 'TTG')).not.toEqual(['--']);

      for (const vmg of [0, -0.5]) {
        course.parseSelf(calcs(vmg));
        fixture.detectChanges();
        expect(titles(fixture)).toEqual(closing);
        expect(valueOf(fixture, 'TTG')).toEqual(['--']);
        expect(valueOf(fixture, 'TTG (RT)')).toEqual(['--']);
        expect(valueOf(fixture, 'ETA')).toEqual(['--']);
        expect(valueOf(fixture, 'ETA (RT)')).toEqual(['--']);
      }

      course.parseSelf(calcs(2.5));
      fixture.detectChanges();
      expect(titles(fixture)).toEqual(closing);
      expect(valueOf(fixture, 'TTG')).not.toEqual(['--']);
    });

    // jsdom does no layout, so the bar is given a width of 100 px per cell
    // and a 200 px high widget sits under the right end of the full bar.
    it('keeps its height above a widget under its right end', () => {
      const observers: { notify: () => void; targets: Element[] }[] = [];
      const Original = globalThis.ResizeObserver;
      globalThis.ResizeObserver = class {
        private entry: { notify: () => void; targets: Element[] };
        constructor(cb: () => void) {
          this.entry = { notify: cb, targets: [] };
          observers.push(this.entry);
        }
        observe(target: Element) {
          this.entry.targets.push(target);
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      const stack = document.createElement('div');
      stack.className = 'pe-br';
      const widget = document.createElement('div');
      widget.className = 'pe-cell';
      widget.getBoundingClientRect = () => new DOMRect(800, 400, 124, 200);
      stack.appendChild(widget);
      document.body.appendChild(stack);
      try {
        const fixture = setup();
        const course = TestBed.inject(CourseService);
        fixture.detectChanges();
        // runs the clearance directive's afterNextRender, which observes the bar
        TestBed.tick();
        const panel = (fixture.nativeElement as HTMLElement).querySelector(
          '.navdataPanel'
        ) as HTMLElement;
        const area = document.createElement('div');
        area.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
        Object.defineProperty(panel, 'offsetParent', { get: () => area });
        panel.getBoundingClientRect = () =>
          new DOMRect(
            0,
            470,
            panel.querySelectorAll('.dial-text').length * 100,
            100
          );
        const clearance = () => {
          fixture.detectChanges();
          observers
            .filter((o) => o.targets.includes(panel))
            .forEach((o) => o.notify());
          return (
            fixture.componentInstance as unknown as {
              navDataBottom: () => number | null;
            }
          ).navDataBottom();
        };

        course.parseSelf(calcs(2.5));
        const closing = clearance();
        expect(closing).toBeGreaterThanOrEqual(200);

        for (const vmg of [0, -0.5, 2.5]) {
          course.parseSelf(calcs(vmg));
          expect(clearance()).toBe(closing);
        }
      } finally {
        stack.remove();
        globalThis.ResizeObserver = Original;
      }
    });
  });

  // BRG, XTE and DTG follow the unit preferences, and show a value of 0 (#1542).
  describe('the route bar course values', () => {
    const setup = (courseCalcs: SKVessel['courseCalcs']) => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.config.units.distance = 'naut-mile';
      app.config.units.length = 'm';
      app.data.activeRoute = 'route-1';
      (
        fixture.componentInstance as unknown as {
          navDataPanel: WritableSignal<{
            show: boolean;
            nextPointCtrl: boolean;
            apEngaged: boolean;
            apModeText: string;
          }>;
        }
      ).navDataPanel.set({
        show: true,
        nextPointCtrl: false,
        apEngaged: false,
        apModeText: ''
      });
      TestBed.inject(CourseService).parseSelf({ courseCalcs } as SKVessel);
      fixture.detectChanges();
      return fixture;
    };
    /** Each value cell's title, mapped to the value and units it shows. */
    const shown = (fixture: ComponentFixture<AppComponent>) =>
      Object.fromEntries(
        Array.from(
          (fixture.nativeElement as HTMLElement).querySelectorAll(
            '.navdataPanel ap-dial-text .dial-text'
          ),
          (cell) => [
            cell
              .querySelector('.dial-text-title')!
              .textContent!.replace(/\s+/g, ' ')
              .trim(),
            `${cell.querySelector('.dial-text-value')!.textContent!.trim()} ${cell
              .querySelector('.dial-text-units')!
              .textContent!.trim()}`
          ]
        )
      );

    it('shows a bearing, cross-track error and distance of 0', () => {
      const fixture = setup({
        crossTrackError: 0,
        bearingTrue: 0,
        distance: 0,
        'route.distance': 0
      });
      expect(shown(fixture)).toMatchObject({
        BRG: `0.0 ${String.fromCharCode(186)} (T)`,
        XTE: '0 m',
        DTG: '0 m',
        'DTG (RT)': '0 m'
      });
    });

    it('hides a value the course provider does not send', () => {
      const fixture = setup({ distance: 5000 });
      expect(Object.keys(shown(fixture))).not.toContain('BRG');
      expect(Object.keys(shown(fixture))).not.toContain('XTE');
      expect(Object.keys(shown(fixture))).not.toContain('DTG (RT)');
      expect(Object.keys(shown(fixture))).toContain('DTG');
    });

    it('formats the values in the preferred units, matching their symbol', () => {
      const fixture = setup({
        crossTrackError: -2000,
        bearingTrue: Math.PI / 2,
        distance: 300,
        'route.distance': 12000
      });
      expect(shown(fixture)).toMatchObject({
        BRG: `90.0 ${String.fromCharCode(186)} (T)`,
        XTE: '-1.080 nmi',
        DTG: '300 m',
        'DTG (RT)': '6.5 nmi'
      });
    });

    it('shows the cross-track error to three decimals in miles, in whole feet', () => {
      const app = TestBed.inject(AppFacade);
      app.setPathDisplayUnits(COURSE_CALC_PATHS.crossTrackError, {
        category: 'distance',
        targetUnit: 'mile',
        symbol: 'mi'
      });
      expect(shown(setup({ crossTrackError: -150 }))['XTE']).toBe('-0.093 mi');
      app.setPathDisplayUnits(COURSE_CALC_PATHS.crossTrackError, {
        category: 'distance',
        targetUnit: 'foot',
        symbol: 'ft'
      });
      expect(shown(setup({ crossTrackError: -150 }))['XTE']).toBe('-492 ft');
      expect(shown(setup({ crossTrackError: 2 }))['XTE']).toBe('7 ft');
    });

    // With no override, a short XTE is in the length unit, whole like any
    // short distance the funnel shows.
    it('shows a short cross-track error in whole metres with no override', () => {
      expect(shown(setup({ crossTrackError: 12.34 }))['XTE']).toBe('12 m');
    });

    // An override the funnel cannot convert falls back to the distance
    // setting, and so does the precision.
    it('takes the XTE precision from the unit shown when an override is unusable', () => {
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      TestBed.inject(AppFacade).setPathDisplayUnits(
        COURSE_CALC_PATHS.crossTrackError,
        { category: 'distance', targetUnit: 'furlong', symbol: 'fur' }
      );
      expect(shown(setup({ crossTrackError: -2000 }))['XTE']).toBe(
        '-1.080 nmi'
      );
      warn.mockRestore();
    });

    // route.distance has no metadata of its own, so both DTGs take the
    // display unit of navigation.course.calcValues.distance.
    it("follows a course value's per-path display unit", () => {
      const app = TestBed.inject(AppFacade);
      app.setPathDisplayUnits(COURSE_CALC_PATHS.distance, {
        category: 'distance',
        targetUnit: 'kilometer',
        symbol: 'km'
      });
      const fixture = setup({
        crossTrackError: 2000,
        distance: 5000,
        'route.distance': 12000
      });
      expect(shown(fixture)).toMatchObject({
        XTE: '1.080 nmi',
        DTG: '5.0 km',
        'DTG (RT)': '12.0 km'
      });
    });
  });

  // Full, simple or hidden: full until the user picks, on this device.
  describe('the route bar modes', () => {
    afterEach(() => {
      localStorage.removeItem(NAVDATA_MODE_KEY);
    });
    const setup = () => {
      const fixture = TestBed.createComponent(AppComponent);
      const app = TestBed.inject(AppFacade);
      app.data.activeRoute = 'route-1';
      (
        fixture.componentInstance as unknown as {
          navDataPanel: WritableSignal<{
            show: boolean;
            nextPointCtrl: boolean;
            apModeColor: string;
            apModeText: string;
          }>;
        }
      ).navDataPanel.set({
        show: true,
        nextPointCtrl: true,
        apModeColor: '',
        apModeText: ''
      });
      TestBed.inject(CourseService).parseSelf({
        courseCalcs: {
          crossTrackError: 25,
          bearingTrue: 1,
          velocityMadeGood: 2.5,
          distance: 5000,
          'route.distance': 12000,
          timeToGo: 3600,
          estimatedTimeOfArrival: '2026-11-22T18:16:00Z',
          'route.timeToGo': 9000,
          'route.estimatedTimeOfArrival': '2026-11-22T19:46:00Z'
        }
      } as SKVessel);
      fixture.detectChanges();
      return fixture;
    };
    const el = (fixture: ComponentFixture<AppComponent>) =>
      fixture.nativeElement as HTMLElement;
    const titles = (fixture: ComponentFixture<AppComponent>) =>
      Array.from(
        el(fixture).querySelectorAll('.navdataPanel .dial-text-title'),
        (t) => t.textContent!.replace(/\s+/g, ' ').trim()
      );
    const modeButton = (fixture: ComponentFixture<AppComponent>) =>
      el(fixture).querySelector(
        '.navdataPanel .navdataSide button'
      ) as HTMLButtonElement;
    const has = (fixture: ComponentFixture<AppComponent>, sel: string) =>
      el(fixture).querySelector(`.navdataPanel ${sel}`) !== null;
    // The menu opens in the CDK overlay, outside the component.
    const menuItems = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          '.cdk-overlay-container [role="menuitemradio"]'
        )
      );
    // Clicking the trigger of an open menu closes it, so open only if shut.
    const openMenu = (fixture: ComponentFixture<AppComponent>) => {
      if (modeButton(fixture).getAttribute('aria-expanded') !== 'true') {
        modeButton(fixture).click();
        fixture.detectChanges();
      }
      return menuItems().map((b) => ({
        label: b.querySelector('span')!.textContent!.trim(),
        checked: b.getAttribute('aria-checked') === 'true'
      }));
    };
    const choose = (fixture: ComponentFixture<AppComponent>, label: string) => {
      openMenu(fixture);
      const item = menuItems().find((b) => b.textContent!.includes(label));
      expect(item, `menu item "${label}"`).toBeDefined();
      item!.click();
      fixture.detectChanges();
    };
    it('opens in full, with everything, on any screen', () => {
      const fixture = setup();
      expect(titles(fixture)).toContain('VMG');
      expect(titles(fixture)).toContain('XTE');
      expect(titles(fixture)).toContain('ETA (RT)');
      expect(has(fixture, 'route-nextpoint')).toBe(true);
      expect(has(fixture, '[mattooltip="Restart XTE"]')).toBe(true);
    });

    it('in simple: the values steered by, the autopilot toggle and Stop', () => {
      const fixture = setup();
      choose(fixture, 'Simple view');
      expect(titles(fixture)).toEqual(['BRG', 'XTE', 'DTG']);
      expect(has(fixture, 'button.course-autopilot')).toBe(true);
      expect(has(fixture, 'button.course-stop')).toBe(true);
      expect(has(fixture, 'route-nextpoint')).toBe(false);
      expect(has(fixture, '[mattooltip="Course Settings"]')).toBe(false);
      expect(has(fixture, '[mattooltip="Restart XTE"]')).toBe(false);
      expect(has(fixture, '[mattooltip="Reverse route direction"]')).toBe(
        false
      );
    });

    // Simple view is mostly used on phones, which show no tooltips.
    it('labels the buttons in simple, the autopilot by what a tap will do', () => {
      const fixture = setup();
      const labels = () =>
        Array.from(
          el(fixture).querySelectorAll('.navdataPanel .navdataButtonLabel'),
          (l) => l.textContent!.trim()
        );
      expect(labels()).toEqual([]);

      choose(fixture, 'Simple view');
      expect(labels()).toEqual(['Engage', 'Stop']);

      (
        fixture.componentInstance as unknown as {
          navDataPanel: WritableSignal<{ apEngaged?: boolean }>;
        }
      ).navDataPanel.update((p) => ({ ...p, apEngaged: true }));
      fixture.detectChanges();
      expect(labels()).toEqual(['Disengage', 'Stop']);
    });

    // On a phone the word is what gets tapped.
    it('presses a button in simple when its label is tapped', () => {
      const app = TestBed.inject(AppFacade);
      app.featureFlags.update((f) => ({ ...f, autopilotApi: true }));
      app.data.vessels.self.autopilot.default = 'mock-pilot';
      const fixture = setup();
      choose(fixture, 'Simple view');
      const toggle = vi
        .spyOn(TestBed.inject(AutopilotService), 'toggleEngaged')
        .mockResolvedValue();
      const confirm = vi.spyOn(app, 'showConfirm').mockReturnValue(of(null));
      const label = (text: string) =>
        Array.from(
          el(fixture).querySelectorAll<HTMLElement>(
            '.navdataSimpleButtons .navdataButtonLabel'
          )
        ).find((l) => l.textContent!.trim() === text)!;

      label('Engage').click();
      expect(toggle).toHaveBeenCalledTimes(1);
      label('Stop').click();
      expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('disables the autopilot toggle in simple without an Autopilot API', () => {
      const fixture = setup();
      choose(fixture, 'Simple view');
      const toggle = el(fixture).querySelector(
        '.navdataSimpleButtons button.course-autopilot'
      ) as HTMLButtonElement;
      expect(toggle.disabled).toBe(true);
    });

    it('offers every mode from its menu, with the current one checked', () => {
      const fixture = setup();
      expect(openMenu(fixture)).toEqual([
        { label: 'Full view', checked: true },
        { label: 'Simple view', checked: false },
        { label: 'Hide panel', checked: false }
      ]);
    });

    // #1533: simple used to offer only Hide, so the controls in full were a
    // hide-and-restore away.
    it('goes straight back to full from simple', () => {
      const fixture = setup();
      const full = titles(fixture);
      choose(fixture, 'Simple view');
      expect(openMenu(fixture)).toEqual([
        { label: 'Full view', checked: false },
        { label: 'Simple view', checked: true },
        { label: 'Hide panel', checked: false }
      ]);
      choose(fixture, 'Full view');
      expect(titles(fixture)).toEqual(full);
      expect(has(fixture, 'route-nextpoint')).toBe(true);
    });

    it('hides, and comes back in full from the left toolbar', () => {
      const fixture = setup();
      const full = titles(fixture);
      choose(fixture, 'Simple view');
      choose(fixture, 'Hide panel');
      expect(el(fixture).querySelector('.navdataPanel')).toBeNull();
      const showButton = () =>
        el(fixture).querySelector(
          'fb-map-toolbar [data-toolbar-item="routePanel"]'
        ) as HTMLButtonElement | null;
      expect(showButton()).not.toBeNull();

      showButton()!.click();
      fixture.detectChanges();
      expect(titles(fixture)).toEqual(full);
      expect(showButton()).toBeNull();
    });

    it('steps aside while a map widget is picked to edit', () => {
      const fixture = setup();
      const plotterExt = TestBed.inject(PlotterExtensionService);
      plotterExt.pickingMapWidget.set(true);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.navdataPanel')).toBeNull();
      plotterExt.pickingMapWidget.set(false);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.navdataPanel')).not.toBeNull();
    });

    it('puts the way back to a hidden panel under Person Overboard', () => {
      const fixture = setup();
      choose(fixture, 'Hide panel');
      const ids = Array.from(
        el(fixture).querySelectorAll(
          'fb-map-toolbar[side="left"] [data-toolbar-item]'
        ),
        (b) => b.getAttribute('data-toolbar-item')
      );
      expect(ids.slice(-2)).toEqual(['mob', 'routePanel']);
    });

    it('never offers Hide in kiosk mode, where there is no toolbar to bring it back', () => {
      TestBed.inject(AppFacade).kioskMode.set(true);
      const fixture = setup();
      expect(openMenu(fixture).map((i) => i.label)).toEqual([
        'Full view',
        'Simple view'
      ]);
    });

    it('never offers Hide with the toolbars off, where its way back is not shown', () => {
      const fixture = setup();
      TestBed.inject(AppFacade).uiConfig.update((c) => ({
        ...c,
        toolbarButtons: false
      }));
      fixture.detectChanges();
      expect(openMenu(fixture).map((i) => i.label)).toEqual([
        'Full view',
        'Simple view'
      ]);
    });

    it('shows a bar hidden earlier when the toolbars are turned off', () => {
      const fixture = setup();
      choose(fixture, 'Hide panel');
      expect(el(fixture).querySelector('.navdataPanel')).toBeNull();
      TestBed.inject(AppFacade).uiConfig.update((c) => ({
        ...c,
        toolbarButtons: false
      }));
      fixture.detectChanges();
      expect(el(fixture).querySelector('.navdataPanel')).not.toBeNull();
    });

    it('does not remember a choice made in kiosk mode', () => {
      TestBed.inject(AppFacade).kioskMode.set(true);
      const fixture = setup();
      choose(fixture, 'Simple view');
      expect(titles(fixture)).toEqual(['BRG', 'XTE', 'DTG']);
      expect(localStorage.getItem(NAVDATA_MODE_KEY)).toBeNull();
    });

    it('shows a bar hidden earlier when kiosk mode is on', () => {
      localStorage.setItem(NAVDATA_MODE_KEY, 'hidden');
      TestBed.inject(AppFacade).kioskMode.set(true);
      const fixture = setup();
      expect(el(fixture).querySelector('.navdataPanel')).not.toBeNull();
    });

    it('has a move handle under the mode button', () => {
      const fixture = setup();
      const side = el(fixture).querySelector('.navdataPanel .navdataSide')!;
      expect(side.children[0].tagName).toBe('BUTTON');
      expect(side.children[1].hasAttribute('data-fb-move-handle')).toBe(true);
    });

    it('opens next time in the mode picked on this device', () => {
      choose(setup(), 'Simple view');
      expect(localStorage.getItem(NAVDATA_MODE_KEY)).toBe('simple');
      const reopened = setup();
      expect(titles(reopened)).toEqual(['BRG', 'XTE', 'DTG']);
      expect(has(reopened, 'route-nextpoint')).toBe(false);
    });
  });

  it('hides the nav data panel while a widget is moved, and shows it again after', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const plotterExt = TestBed.inject(PlotterExtensionService);
    plotterExt.manifests.set({
      ext: {
        name: 'Ext',
        apiVersion: '1',
        widgets: [
          { id: 'w', title: 'W', type: 'iframe', url: 'w.html', size: '1x1' }
        ]
      }
    });
    plotterExt.activeWidgets.set([
      {
        instanceId: 'i1',
        extension: 'ext',
        widget: 'w',
        anchor: 'br',
        col: 3,
        row: 1
      }
    ]);
    fixture.detectChanges();
    const panel = () => fixture.nativeElement.querySelector('.navdataPanel');
    expect(panel()).not.toBeNull();

    plotterExt.startMove('i1');
    fixture.detectChanges();
    expect(panel()).toBeNull();

    plotterExt.cancelMove();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
  });

  it("draws an extension button's own art once the symbols load", async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = TestBed.inject(AppFacade);
    const plotterExt = TestBed.inject(PlotterExtensionService);
    app.uiConfig.update((c) => Object.assign({}, c, { toolbarButtons: true }));
    plotterExt.manifests.set({
      rec: {
        name: 'Recorder',
        apiVersion: '1',
        buttons: [
          {
            id: 'a',
            title: 'a',
            slot: 'mapToolbar',
            icon: 'explore',
            symbol: 'rec:art',
            action: { type: 'publish', topic: 'rec.a' }
          }
        ]
      }
    });
    fixture.detectChanges();
    const icon = () =>
      fixture.debugElement.query(
        By.css('fb-map-toolbar.right [data-toolbar-item="ext:rec/a"] mat-icon')
      ).nativeElement as HTMLElement;
    expect(icon().textContent?.trim()).toBe('explore');

    vi.spyOn(TestBed.inject(SignalKClient).api, 'get').mockReturnValue(
      of({
        art: {
          uuid: 'art',
          name: 'Art',
          url: '/rec/art.svg',
          mediaType: 'image/svg+xml',
          alias: ['rec:art']
        }
      })
    );
    await TestBed.inject(SymbolService).load();
    // drawn from a literal, so the test does not fetch the provider's URL
    TestBed.inject(MatIconRegistry).addSvgIconLiteralInNamespace(
      'rec',
      'art',
      TestBed.inject(DomSanitizer).bypassSecurityTrustHtml(
        '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>'
      )
    );
    fixture.detectChanges();
    expect(icon().getAttribute('data-mat-icon-namespace')).toBe('rec');
    expect(icon().getAttribute('data-mat-icon-name')).toBe('art');
    expect(icon().textContent?.trim()).toBe('');
  });

  it('removes a button an extension hides from the right toolbar, and puts it back in its place', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = TestBed.inject(AppFacade);
    const plotterExt = TestBed.inject(PlotterExtensionService);
    app.uiConfig.update((c) => Object.assign({}, c, { toolbarButtons: true }));
    const button = (id: string, visible?: boolean) => ({
      id,
      title: id,
      slot: 'mapToolbar',
      icon: 'extension',
      ...(visible === undefined ? {} : { visible }),
      action: { type: 'publish', topic: `rec.${id}` }
    });
    plotterExt.manifests.set({
      rec: {
        name: 'Recorder',
        apiVersion: '1',
        buttons: [button('a'), button('b'), button('c', false)]
      }
    });
    fixture.detectChanges();
    const extButtons = () =>
      fixture.debugElement
        .queryAll(By.css('fb-map-toolbar.right [data-toolbar-item^="ext:"]'))
        .map((de) => de.nativeElement.getAttribute('data-toolbar-item'));
    expect(extButtons()).toEqual(['ext:rec/a', 'ext:rec/b']);

    // the extension's runtime, over a jsdom iframe as in the plotterext specs
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const win = iframe.contentWindow as Window;
    const detach = plotterExt.attachBackground(iframe, {
      extension: 'rec',
      runtime: { id: 'rt', title: 'rt', type: 'iframe', url: '/rec/rt.html' }
    });
    const client = await connectExtension({
      port: {
        post: (data) =>
          window.dispatchEvent(
            new MessageEvent('message', {
              data,
              origin: window.location.origin,
              source: win
            })
          ),
        listen: (handler) => {
          const fn = (ev: MessageEvent) => handler(ev.data);
          win.addEventListener('message', fn);
          return () => win.removeEventListener('message', fn);
        }
      },
      timeoutMs: 2000,
      onError: () => {}
    });
    try {
      await client.call('buttons.setVisibility', {
        ids: ['a'],
        visible: false
      });
      await client.call('buttons.setVisibility', { ids: ['c'], visible: true });
      fixture.detectChanges();
      expect(extButtons()).toEqual(['ext:rec/b', 'ext:rec/c']);

      await client.call('buttons.setVisibility', { ids: ['a'], visible: true });
      fixture.detectChanges();
      expect(extButtons()).toEqual(['ext:rec/a', 'ext:rec/b', 'ext:rec/c']);
    } finally {
      client.close();
      detach();
      iframe.remove();
    }
  });
  describe('the active pane frame', () => {
    afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

    // The split open with the main chart active, as a tap there leaves it.
    const open = () => {
      TestBed.inject(AppFacade).config.display.splitView = true;
      const split = TestBed.inject(SplitViewService);
      split.toggle();
      split.activate('main');
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();
      return fixture;
    };

    const mainFramed = (fixture: ComponentFixture<AppComponent>) =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('#fb-main-chart')!
        .classList.contains('active-pane');

    it('frames the main chart while the map buttons act on it', () => {
      expect(mainFramed(open())).toBe(true);
    });

    it('frames nothing in kiosk mode, which has no map buttons', () => {
      TestBed.inject(AppFacade).kioskMode.set(true);
      const fixture = open();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('fb-split-map')
      ).not.toBeNull();
      expect(mainFramed(fixture)).toBe(false);
    });
  });
});
