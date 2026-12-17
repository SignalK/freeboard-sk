import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { of } from 'rxjs';

import { SettingsDialog } from './settings-dialog';
import { SettingsFacade } from '../settings.facade';
import { AppFacade } from 'src/app/app.facade';
import { WakeLockService } from 'src/app/lib/services';
import { S57Service } from '../../map/ol';
import { RadarAPIService } from '../../radar/radar-api.service';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import { MapImageRegistry } from 'src/app/modules/map/ol/lib/map-image-registry.service';
import { VESSEL_SELF_MARKER } from 'src/app/modules/map/ol/lib/vessel/layer-vessel.component';
import { defaultConfig, initData } from 'src/app/app.config';
import {
  NO_TRACK_SOURCE,
  resolveTrailSource,
  TrackSource,
  TRAIL_DURATION_ALL
} from 'src/app/modules/skstream/track-source';
import { SKServerUnitPrefs } from 'src/app/types';
import { SKResourceService } from 'src/app/modules/skresources/resources.service';
import type { WaypointProviderInfo } from 'src/app/modules/skresources/waypoint-area';

/**
 * "Single Click for Note Details" configures how a note responds to a tap, so it
 * belongs in Resources -> NOTES with the rest of the note options rather than in
 * Display (#649). Only its position in the dialog moved — it still persists to
 * `display.singleClickNoteDetails`, so an existing user's choice carries over.
 *
 * Each tab is asserted after selecting it: Material attaches only the active
 * tab's body, so the option is unreachable from any other tab's markup.
 */
const NOTE_DETAILS_LABEL = 'Single Click for Note Details';

/** Checkboxes under `root` carrying the given visible label. */
const checkboxesByLabel = (root: ParentNode, label: string) =>
  Array.from(root.querySelectorAll('mat-checkbox')).filter((b) =>
    (b.textContent ?? '').includes(label)
  );

describe('settings dialog — note details option placement', () => {
  let fixture: ComponentFixture<SettingsDialog>;
  let dialog: HTMLElement;
  let settings: ReturnType<typeof defaultConfig>;
  let applied: number;
  let radarApi: boolean;
  let keptRadarChoices: Array<
    Partial<ReturnType<typeof defaultConfig>['radars']>
  >;
  const trackSource = signal<TrackSource | null>(null);
  const unitPreferences = signal<SKServerUnitPrefs | undefined>(undefined);
  const loggedIn = signal(false);
  let confirms: string[];
  const waypointProviders = signal<WaypointProviderInfo[]>([]);
  let refreshed: number;
  const uiCtrl = signal({ radarLayer: false, autopilotConsole: false });

  /** Activate a tab by its visible label and let its body attach. */
  const selectTab = async (label: string) => {
    const tab = Array.from(
      dialog.querySelectorAll<HTMLElement>('.mat-mdc-tab')
    ).find((t) => (t.textContent ?? '').trim() === label);
    expect(tab, `no "${label}" tab`).toBeTruthy();
    tab?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    settings = defaultConfig();
    trackSource.set(null);
    unitPreferences.set(undefined);
    applied = 0;
    radarApi = false;
    keptRadarChoices = [];
    loggedIn.set(false);
    confirms = [];
    waypointProviders.set([]);
    refreshed = 0;
    uiCtrl.set({ radarLayer: false, autopilotConsole: false });

    const facadeStub = {
      settings,
      fixedPosition: [0, 0],
      refresh: (): void => undefined,
      applySettings: () => applied++,
      emitChangeEvent: (): void => undefined
    } as unknown as SettingsFacade;

    const appStub = {
      config: settings,
      trackSource,
      serverTrailWanted: () =>
        resolveTrailSource(settings.vessels.trailSource, trackSource()) ===
        'server',
      data: initData(),
      featureFlags: () => ({ radarApi }),
      uiCtrl,
      serverConfig: { unitPreferences },
      alignUnitPrefs: (): void => undefined,
      keepRadarChoice: (
        choice: Partial<ReturnType<typeof defaultConfig>['radars']>
      ) => keptRadarChoices.push(choice),
      lineDashMap: new Map([['none', 'none']]),
      formatLineDashArray: (): null => null,
      formatValueForDisplay: (value: number) => `${value} m`,
      isLoggedIn: loggedIn,
      showConfirm: (message: string) => {
        confirms.push(message);
        return of(undefined);
      }
    } as unknown as AppFacade;

    TestBed.configureTestingModule({
      imports: [SettingsDialog],
      providers: [
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SettingsFacade, useValue: facadeStub },
        { provide: AppFacade, useValue: appStub },
        { provide: WakeLockService, useValue: { isAvailable: false } },
        {
          provide: S57Service,
          useValue: { setOptions: (): void => undefined }
        },
        {
          provide: RadarAPIService,
          useValue: { listRadars: () => Promise.resolve([]) }
        },
        {
          provide: PlotterExtensionService,
          useValue: {
            actionButtonChoices: () => [],
            toolbarButtons: () => [
              {
                extension: 'tides',
                extensionName: 'Tides',
                button: { id: 'open', title: 'Tide table', icon: 'waves' }
              }
            ]
          }
        },
        {
          provide: SKResourceService,
          useValue: {
            routes: signal([]),
            waypointProviders: waypointProviders,
            refreshWaypoints: () => {
              refreshed++;
              return Promise.resolve();
            }
          }
        },
        { provide: MatDialogRef, useValue: { close: (): void => undefined } }
      ]
    });

    fixture = TestBed.createComponent(SettingsDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    dialog = fixture.nativeElement as HTMLElement;
  });

  it('shows the option in the NOTES group of the Resources tab', async () => {
    await selectTab('Resources');

    const notes = dialog.querySelector('#sectNotes');
    expect(notes).toBeTruthy();
    expect(
      checkboxesByLabel(notes as HTMLElement, NOTE_DETAILS_LABEL)
    ).toHaveLength(1);
  });

  it('no longer shows the option on the Display tab', async () => {
    await selectTab('Display');

    expect(checkboxesByLabel(dialog, NOTE_DETAILS_LABEL)).toHaveLength(0);
  });

  it('still writes through to display.singleClickNoteDetails, and persists', async () => {
    await selectTab('Resources');

    const notes = dialog.querySelector('#sectNotes') as HTMLElement;
    const input = checkboxesByLabel(notes, NOTE_DETAILS_LABEL)[0].querySelector(
      'input'
    ) as HTMLInputElement;

    expect(settings.display.singleClickNoteDetails).toBe(false);
    const before = applied;

    input.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(settings.display.singleClickNoteDetails).toBe(true);
    expect(applied).toBeGreaterThan(before);
  });

  it('offers Single Click for Waypoint Details under Waypoints, on by default', async () => {
    await selectTab('Resources');

    const waypoints = dialog.querySelector('#sectWaypoints') as HTMLElement;
    const boxes = checkboxesByLabel(
      waypoints,
      'Single Click for Waypoint Details'
    );
    expect(boxes).toHaveLength(1);
    const input = boxes[0].querySelector('input') as HTMLInputElement;
    expect(settings.display.singleClickWaypointDetails).toBe(true);
    expect(input.checked).toBe(true);

    const before = applied;
    input.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(settings.display.singleClickWaypointDetails).toBe(false);
    expect(applied).toBeGreaterThan(before);
  });

  describe('autopilot console option (#1390)', () => {
    const LABEL = 'Enable autopilot console';
    const checkbox = () =>
      checkboxesByLabel(dialog, LABEL)[0]?.querySelector(
        'input'
      ) as HTMLInputElement;
    const actionChoices = () =>
      (
        fixture.componentInstance as unknown as {
          fabOptions(): Array<[string, string]>;
        }
      )
        .fabOptions()
        .map(([id]) => id);

    it('is offered on the Display tab, on by default', async () => {
      await selectTab('Display');
      expect(checkbox()).toBeTruthy();
      expect(checkbox().checked).toBe(true);
      expect(actionChoices()).toContain('autopilot');
    });

    it('takes the console off the Action Button and closes it', async () => {
      settings.display.fab = 'autopilot';
      uiCtrl.set({ radarLayer: false, autopilotConsole: true });
      await selectTab('Display');
      const before = applied;

      checkbox().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(settings.display.autopilotConsole).toBe(false);
      expect(settings.display.fab).toBe('wpt');
      expect(uiCtrl().autopilotConsole).toBe(false);
      expect(actionChoices()).not.toContain('autopilot');
      expect(applied).toBeGreaterThan(before);
    });

    it('leaves another Action Button choice as it is', async () => {
      settings.display.fab = 'pob';
      await selectTab('Display');

      checkbox().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(settings.display.fab).toBe('pob');
    });
  });

  describe('right toolbar buttons', () => {
    const rows = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          '#sectRightToolbar .toolbar-arrange-row'
        )
      ).map((r) => (r.textContent ?? '').trim());
    const dialogApi = () =>
      fixture.componentInstance as unknown as {
        moveRightToolbarButton(e: {
          previousIndex: number;
          currentIndex: number;
          item: { data: string };
        }): void;
        resetRightToolbar(): void;
      };

    it('lists the built-in buttons, then the extension buttons', async () => {
      await selectTab('Display');
      const list = rows();
      expect(list[0]).toContain('Widgets');
      expect(list.at(-1)).toContain('Tides: Tide table');
      expect(list.some((r) => r.includes('Web Audio'))).toBe(false);
    });

    it('keeps an un-checked button in the More menu, and persists', async () => {
      await selectTab('Display');
      const before = applied;
      const box = checkboxesByLabel(
        dialog.querySelector('#sectRightToolbar') as HTMLElement,
        'Split view'
      )[0]?.querySelector('input') as HTMLInputElement;
      expect(box.checked).toBe(true);

      box.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(settings.display.rightToolbarInMenu).toEqual(['splitView']);
      expect(applied).toBeGreaterThan(before);

      box.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(settings.display.rightToolbarInMenu).toEqual([]);
    });

    it('moves a button with the arrows, and not past either end', async () => {
      await selectTab('Display');
      const arrow = (label: string) =>
        dialog.querySelector<HTMLButtonElement>(
          `#sectRightToolbar button[aria-label="${label}"]`
        );
      expect(arrow('Move Widgets up')?.disabled).toBe(true);
      expect(arrow('Move Tides: Tide table down')?.disabled).toBe(true);
      const before = applied;

      arrow('Move Widgets down')?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(settings.display.rightToolbarOrder.slice(0, 2)).toEqual([
        'fullscreen',
        'widgets'
      ]);
      expect(rows()[1]).toContain('Widgets');
      expect(applied).toBeGreaterThan(before);
    });

    it('moves the button that was dragged, though the list changed meanwhile', async () => {
      await selectTab('Display');
      // the index the drag started from no longer points at Fullscreen
      dialogApi().moveRightToolbarButton({
        previousIndex: 5,
        currentIndex: 0,
        item: { data: 'fullscreen' }
      });
      fixture.detectChanges();

      expect(settings.display.rightToolbarOrder.slice(0, 2)).toEqual([
        'fullscreen',
        'widgets'
      ]);
    });

    it('keeps the saved place of a button an extension hides for now', async () => {
      settings.display.rightToolbarOrder = [
        'widgets',
        'ext:hidden/x',
        'fullscreen'
      ];
      await selectTab('Display');
      const arrow = dialog.querySelector<HTMLButtonElement>(
        '#sectRightToolbar button[aria-label="Move Fullscreen up"]'
      );

      arrow?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      const order = settings.display.rightToolbarOrder;
      expect(order.slice(0, 2)).toEqual(['fullscreen', 'widgets']);
      expect(order.indexOf('ext:hidden/x')).toBe(2);
    });

    it('saves the order a drag leaves, and resets it', async () => {
      await selectTab('Display');
      const last = rows().length - 1;

      dialogApi().moveRightToolbarButton({
        previousIndex: last,
        currentIndex: 0,
        item: { data: 'ext:tides/open' }
      });
      fixture.detectChanges();

      expect(settings.display.rightToolbarOrder[0]).toBe('ext:tides/open');
      expect(rows()[0]).toContain('Tides: Tide table');

      dialogApi().resetRightToolbar();
      fixture.detectChanges();
      expect(settings.display.rightToolbarOrder).toEqual([]);
      expect(rows()[0]).toContain('Widgets');
    });
  });

  describe('waypoint providers (#1439)', () => {
    const providerRows = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          '#sectWaypoints .waypoint-provider'
        )
      );

    it('shows each provider and how it is loaded', async () => {
      waypointProviders.set([
        { id: 'resources-provider', detected: 'full', mode: 'full', count: 6 },
        { id: 'big-source', detected: 'area', mode: 'area' },
        { id: 'down', mode: 'full', failed: true },
        // Overridden: loaded in full, though the check found it large.
        { id: 'pinned-full', detected: 'area', mode: 'full', count: 1 },
        // Never checked: set to load in full from the start.
        { id: 'unchecked', mode: 'full', count: 2 }
      ]);
      await selectTab('Resources');

      const rows = providerRows().map((r) => r.textContent ?? '');
      expect(rows).toHaveLength(5);
      expect(rows[2]).toContain('Could not be loaded');
      expect(rows[3]).toContain(
        'Waypoint list is large: fully loaded 1 waypoint'
      );
      expect(rows[3]).not.toContain('waypoints');
      expect(rows[4]).toContain('Fully loaded 2 waypoints');
      expect(rows[4]).not.toContain('Waypoint list is');
      expect(rows[0]).toContain('resources-provider');
      expect(rows[0]).toContain(
        'Waypoint list is small: fully loaded 6 waypoints'
      );
      expect(rows[1]).toContain('big-source');
      expect(rows[1]).toContain('Waypoint list is large: loading by area');
    });

    it('saves an override, loads again, and clears it on automatic', async () => {
      waypointProviders.set([
        { id: 'big-source', detected: 'area', mode: 'area' }
      ]);
      await selectTab('Resources');
      const set = (value: string) =>
        (
          fixture.componentInstance as unknown as {
            setWaypointLoadOverride(id: string, value: string): void;
          }
        ).setWaypointLoadOverride('big-source', value);
      const before = applied;

      set('full');
      expect(settings.resources.waypoints.providers).toEqual({
        'big-source': 'full'
      });
      expect(applied).toBeGreaterThan(before);
      expect(refreshed).toBe(1);

      set('auto');
      expect(settings.resources.waypoints.providers).toEqual({});
      expect(refreshed).toBe(2);
    });
  });

  describe('reset to server defaults', () => {
    const reset = () =>
      (
        fixture.componentInstance as unknown as {
          resetToServerDefaults(): void;
        }
      ).resetToServerDefaults();

    it('tells a signed-in user that the reset reaches every device', () => {
      loggedIn.set(true);
      reset();
      expect(confirms[0]).toContain(
        'This applies on every device you sign in on.'
      );
    });

    it('warns about other devices while the login state is not known', () => {
      reset();
      expect(confirms[0]).toContain(
        'If you are signed in, this applies on every device you sign in on.'
      );
    });

    it("says that the reset keeps this screen's widgets", () => {
      reset();
      expect(confirms[0]).toContain(
        'This screen keeps its widgets; choose New blank under Layouts to clear them.'
      );
    });
  });

  describe('unit choices', () => {
    /** The unit pickers grouped under "Use Server Unit Preferences". */
    const unitSelects = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>('#sectUnits fieldset mat-select')
      );
    const disabled = (el: HTMLElement) =>
      el.getAttribute('aria-disabled') === 'true';

    const showUnits = async (prefs: SKServerUnitPrefs | undefined) => {
      unitPreferences.set(prefs);
      await selectTab('Units');
      // NgModel applies [disabled] a tick after the binding changes
      await fixture.whenStable();
      fixture.detectChanges();
      expect(unitSelects()).toHaveLength(5);
    };

    /** A server preset publishing the given target unit for each category. */
    const preset = (targets: Record<string, string>): SKServerUnitPrefs => ({
      name: 'preset',
      categories: Object.fromEntries(
        Object.entries(targets).map(([category, targetUnit]) => [
          category,
          { baseUnit: '', targetUnit, displayFormat: '0.0', symbol: '' }
        ])
      )
    });
    const nautical = preset({
      distance: 'naut-mile',
      depth: 'm',
      length: 'm',
      temperature: 'C',
      speed: 'kn'
    });

    it('follow the server when it publishes unit preferences', async () => {
      settings.units.useServerPrefs = true;
      await showUnits(nautical);
      expect(unitSelects().every(disabled)).toBe(true);
    });

    it('follow a server depth in fathoms', async () => {
      settings.units.useServerPrefs = true;
      await showUnits(
        preset({
          distance: 'naut-mile',
          depth: 'fathom',
          length: 'm',
          temperature: 'C',
          speed: 'kn'
        })
      );
      expect(unitSelects().every(disabled)).toBe(true);
    });

    it('keep a choice editable when the server unit is not offered', async () => {
      settings.units.useServerPrefs = true;
      // Imperial (US): statute miles are not a distance choice
      await showUnits(
        preset({
          distance: 'mile',
          depth: 'foot',
          length: 'foot',
          temperature: 'F',
          speed: 'mph'
        })
      );
      // pickers in template order: distance, depth, length, temperature, speed
      expect(unitSelects().map(disabled)).toEqual([
        false,
        true,
        true,
        true,
        true
      ]);
    });

    it('stay editable when the server publishes none', async () => {
      settings.units.useServerPrefs = true;
      await showUnits(undefined);
      expect(unitSelects().some(disabled)).toBe(false);
    });

    it('stay editable once server preferences are turned off', async () => {
      settings.units.useServerPrefs = false;
      await showUnits(nautical);
      expect(unitSelects().some(disabled)).toBe(false);
    });
  });

  describe('vessel track source (#820)', () => {
    const hints = () =>
      Array.from(dialog.querySelectorAll('mat-hint')).map((h) =>
        (h.textContent ?? '').trim()
      );

    it('says a Track API provider is needed when the server has none', async () => {
      trackSource.set(NO_TRACK_SOURCE);
      await selectTab('Vessels');

      expect(hints()).toContain('Server requires a Track API (v2) provider');
    });

    it('shows what Auto resolved to when the server supplies a trail', async () => {
      trackSource.set({
        api: 'v2',
        serverHasTracksApi: true,
        provider: 'tracks',
        v1SelfTrack: false,
        v1AisTracks: false
      });
      await selectTab('Vessels');

      expect(hints()).toContain('Using: Server');
      expect(hints()).not.toContain(
        'Server requires a Track API (v2) provider'
      );
    });
  });

  describe('own vessel trail length', () => {
    const lengthLabel = () =>
      /Length \(([^)]*)\)/.exec(dialog.textContent ?? '')?.[1];

    /** The thumb of the slider labelled "Length (…)". */
    const lengthThumb = () =>
      Array.from(dialog.querySelectorAll('mat-slider'))
        .find((s) => (s.parentElement?.textContent ?? '').includes('Length ('))
        ?.querySelector<HTMLInputElement>('input');

    const slideTo = async (stop: number) => {
      const thumb = lengthThumb() as HTMLInputElement;
      thumb.value = String(stop);
      thumb.dispatchEvent(new Event('input'));
      thumb.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    beforeEach(() => {
      trackSource.set({
        api: 'v2',
        serverHasTracksApi: true,
        provider: 'tracks',
        v1SelfTrack: false,
        v1AisTracks: false
      });
    });

    it('reads All for the whole recorded trail', async () => {
      settings.vessels.trailDuration = TRAIL_DURATION_ALL;
      await selectTab('Vessels');
      expect(lengthLabel()).toBe('All');
    });

    it('reads a fixed length in hours', async () => {
      settings.vessels.trailDuration = 24;
      await selectTab('Vessels');
      expect(lengthLabel()).toBe('24 hrs');
    });

    it('offers All as the stop after the longest length', async () => {
      settings.vessels.trailDuration = 24;
      await selectTab('Vessels');
      expect(lengthThumb()?.max).toBe('97');

      await slideTo(97);
      expect(settings.vessels.trailDuration).toBe(TRAIL_DURATION_ALL);
      expect(lengthLabel()).toBe('All');

      await slideTo(96);
      expect(settings.vessels.trailDuration).toBe(96);
      expect(lengthLabel()).toBe('96 hrs');
    });
  });

  describe('radar range circle colour', () => {
    const colorInput = () =>
      dialog.querySelector<HTMLInputElement>('input[type="color"]');

    it('can be chosen only while the range circles are drawn', async () => {
      radarApi = true;
      settings.radars.rings = false;
      fixture.detectChanges();
      await selectTab('Radar');
      expect(colorInput()?.disabled).toBe(true);

      settings.radars.rings = true;
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(colorInput()?.disabled).toBe(false);
    });

    it('keeps the chosen colour through a settings load, and persists', () => {
      settings.radars.ringColor = '#ff0000';
      const before = applied;

      fixture.componentInstance.onRingColor();

      expect(keptRadarChoices).toEqual([{ ringColor: '#ff0000' }]);
      expect(applied).toBeGreaterThan(before);
    });
  });

  describe('AIS state filter', () => {
    it('keeps only the known AIS states from the stored selection', () => {
      settings.selections.aisState = ['moored', 'toString'];
      fixture.componentInstance.ngOnInit();
      fixture.componentInstance.onAisStateFilter();
      expect(settings.selections.aisState).toEqual(['moored']);
    });
  });

  describe('own vessel icon with a symbol override (#1202)', () => {
    /** The icon drawn beside each size choice. */
    const previews = () =>
      Array.from(
        dialog.querySelectorAll<HTMLImageElement>('mat-radio-button img')
      ).map((i) => i.getAttribute('src'));

    beforeEach(() => {
      TestBed.inject(MapImageRegistry).registerSymbolMarker(
        VESSEL_SELF_MARKER,
        { path: '/plugin/self.svg' }
      );
    });

    it('previews the override for the default vessel symbol', async () => {
      settings.vessels.iconType = 'classic';
      await selectTab('Vessels');

      expect(previews().length).toBeGreaterThan(0);
      expect(previews().every((p) => p === '/plugin/self.svg')).toBe(true);
    });

    it('previews the chosen built-in for any other icon type', async () => {
      settings.vessels.iconType = 'powerboat';
      await selectTab('Vessels');

      expect(previews().length).toBeGreaterThan(0);
      expect(previews().every((p) => p?.includes('self_powerboat.svg'))).toBe(
        true
      );
    });

    it('previews the override when following the hull type', async () => {
      settings.vessels.iconType = 'hullType';
      TestBed.inject(AppFacade).data.vessels.self.design.hullType = 'trimaran';
      await selectTab('Vessels');

      expect(previews().length).toBeGreaterThan(0);
      expect(previews().every((p) => p === '/plugin/self.svg')).toBe(true);
    });
  });

  describe('own vessel icon from the hull type', () => {
    const previews = () =>
      Array.from(
        dialog.querySelectorAll<HTMLImageElement>('mat-radio-button img')
      ).map((i) => i.getAttribute('src'));

    it('previews the icon for the hull type the server reports', async () => {
      settings.vessels.iconType = 'hullType';
      TestBed.inject(AppFacade).data.vessels.self.design.hullType = 'trimaran';
      await selectTab('Vessels');

      expect(previews().length).toBeGreaterThan(0);
      expect(previews().every((p) => p?.includes('self_trimaran.svg'))).toBe(
        true
      );
    });

    it('previews the default symbol while no hull type is set', async () => {
      settings.vessels.iconType = 'hullType';
      await selectTab('Vessels');

      expect(previews().length).toBeGreaterThan(0);
      expect(previews().every((p) => p?.includes('self.png'))).toBe(true);
    });
  });

  describe('other vessels tracks (#821)', () => {
    const text = () => dialog.textContent ?? '';

    it('names the all-targets option "Show all tracks"', async () => {
      await selectTab('Vessels');
      expect(text()).toContain('Show all tracks');
    });

    it('offers the picked vessel track length only while all tracks are off', async () => {
      settings.vessels.aisShowTrack = false;
      await selectTab('Vessels');
      expect(text()).toContain('Picked vessel track length (12 hrs)');

      const showAll = Array.from(
        dialog.querySelectorAll<HTMLElement>('mat-checkbox')
      ).find((c) => (c.textContent ?? '').includes('Show all tracks'));
      showAll?.querySelector<HTMLInputElement>('input')?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(settings.vessels.aisShowTrack).toBe(true);
      expect(text()).not.toContain('Picked vessel track length');
    });
  });
});
