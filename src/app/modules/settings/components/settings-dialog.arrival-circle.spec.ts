import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsDialog } from './settings-dialog';
import { SettingsFacade } from '../settings.facade';
import { AppFacade } from 'src/app/app.facade';
import { WakeLockService } from 'src/app/lib/services';
import { S57Service } from '../../map/ol';
import { RadarAPIService } from '../../radar/radar-api.service';
import { PlotterExtensionService } from 'src/app/modules/plotterext/plotterext.service';
import { CourseService } from 'src/app/modules/course/course.service';
import { SKResourceService } from 'src/app/modules/skresources/resources.service';
import { defaultConfig, initData } from 'src/app/app.config';
import {
  resolveTrailSource,
  TrackSource
} from 'src/app/modules/skstream/track-source';

/**
 * Freeboard sends the arrival circle with every course it starts, so changing
 * it in Settings has to reach a course already being followed as well;
 * otherwise the map keeps drawing the old circle and arrival uses it too. It
 * is sent once, when the dialog closes: the number input fires `change` on
 * every spinner step.
 */
describe('settings dialog — arrival circle', () => {
  let fixture: ComponentFixture<SettingsDialog>;
  let dialog: HTMLElement;
  let settings: ReturnType<typeof defaultConfig>;
  let destination: number[] | null;
  let courseCircle: number;
  let setArrivalCircle: ReturnType<typeof vi.fn>;
  let serverMode: string | undefined;
  let setAutoAdvance: ReturnType<
    typeof vi.fn<(mode: string) => Promise<boolean | undefined>>
  >;
  const trackSource = signal<TrackSource | null>(null);

  const selectTab = async (label: string) => {
    const tab = Array.from(
      dialog.querySelectorAll<HTMLElement>('.mat-mdc-tab')
    ).find((t) => (t.textContent ?? '').trim() === label);
    tab?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  /** Type `value` into the Arrival Circle field and commit it. */
  const enterArrivalCircle = async (value: string) => {
    await selectTab('Course');
    const field = Array.from(
      dialog.querySelectorAll<HTMLElement>('mat-form-field')
    ).find((f) => (f.textContent ?? '').includes('Arrival Circle'));
    const input = field?.querySelector('input') as HTMLInputElement;
    expect(input, 'no Arrival Circle field').toBeTruthy();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  /** Close the dialog with its close button. */
  const closeDialog = () => {
    const close = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => (b.textContent ?? '').trim() === 'close');
    expect(close, 'no close button').toBeTruthy();
    close?.click();
  };

  beforeEach(async () => {
    settings = defaultConfig();
    destination = null;
    courseCircle = 100;
    setArrivalCircle = vi.fn(() => Promise.resolve(true));
    serverMode = undefined;
    setAutoAdvance = vi.fn(() => Promise.resolve(true));

    TestBed.configureTestingModule({
      imports: [SettingsDialog],
      providers: [
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SettingsFacade,
          useValue: {
            settings,
            fixedPosition: [0, 0],
            refresh: (): void => undefined,
            applySettings: (): void => undefined,
            emitChangeEvent: (): void => undefined
          }
        },
        {
          provide: AppFacade,
          useValue: {
            config: settings,
            trackSource,
            serverTrailWanted: () =>
              resolveTrailSource(
                settings.vessels.trailSource,
                trackSource()
              ) === 'server',
            data: initData(),
            featureFlags: () => ({ radarApi: false }),
            isLoggedIn: () => false,
            uiCtrl: () => ({ radarLayer: false }),
            serverConfig: { unitPreferences: () => ({}) },
            alignUnitPrefs: (): void => undefined,
            lineDashMap: new Map([['none', 'none']]),
            formatLineDashArray: (): null => null
          }
        },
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
          useValue: { actionButtonChoices: () => [], toolbarButtons: () => [] }
        },
        {
          provide: SKResourceService,
          useValue: {
            waypointProviders: signal([]),
            refreshWaypoints: () =>
              Promise.resolve({ ok: true, complete: true })
          }
        },
        { provide: MatDialogRef, useValue: { close: (): void => undefined } },
        {
          provide: CourseService,
          useValue: {
            courseData: () => ({
              position: destination,
              arrivalCircle: courseCircle
            }),
            setArrivalCircle,
            getAutoAdvance: () => Promise.resolve(serverMode),
            setAutoAdvance: (mode: string) => setAutoAdvance(mode)
          }
        }
      ]
    });

    await createDialog();
  });

  async function createDialog() {
    fixture = TestBed.createComponent(SettingsDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    dialog = fixture.nativeElement as HTMLElement;
  }

  it('applies a new arrival circle to the course being followed on close', async () => {
    destination = [24.95, 60.16];

    await enterArrivalCircle('50');
    expect(settings.course.arrivalCircle).toBe(50);
    expect(setArrivalCircle).not.toHaveBeenCalled();

    closeDialog();
    expect(setArrivalCircle).toHaveBeenCalledTimes(1);
    expect(setArrivalCircle).toHaveBeenCalledWith(50);
  });

  it('sends one request for several steps of the field', async () => {
    destination = [24.95, 60.16];

    for (const step of ['90', '80', '70', '60', '50']) {
      await enterArrivalCircle(step);
    }
    closeDialog();

    expect(setArrivalCircle).toHaveBeenCalledTimes(1);
    expect(setArrivalCircle).toHaveBeenCalledWith(50);
  });

  it('sends nothing when the value ends where the course already is', async () => {
    destination = [24.95, 60.16];

    await enterArrivalCircle('50');
    await enterArrivalCircle('100');
    closeDialog();

    expect(setArrivalCircle).not.toHaveBeenCalled();
  });

  it('sends nothing when the arrival circle was not changed', async () => {
    destination = [24.95, 60.16];
    courseCircle = 250;

    closeDialog();

    expect(setArrivalCircle).not.toHaveBeenCalled();
  });

  it('only saves the setting when no course is being followed', async () => {
    await enterArrivalCircle('50');
    closeDialog();

    expect(settings.course.arrivalCircle).toBe(50);
    expect(setArrivalCircle).not.toHaveBeenCalled();
  });

  it('applies a negative entry as its size', async () => {
    destination = [24.95, 60.16];

    await enterArrivalCircle('-50');
    closeDialog();

    expect(settings.course.arrivalCircle).toBe(50);
    expect(setArrivalCircle).toHaveBeenCalledWith(50);
  });

  it('does not send an arrival circle of 0', async () => {
    destination = [24.95, 60.16];

    await enterArrivalCircle('0');
    closeDialog();

    expect(setArrivalCircle).not.toHaveBeenCalled();
  });

  /** The server's route advance field on the Course tab, if shown. */
  const serverAdvanceField = async () => {
    await selectTab('Course');
    return Array.from(
      dialog.querySelectorAll<HTMLElement>('mat-form-field')
    ).find((f) => (f.textContent ?? '').includes('Server advances the route'));
  };

  const chooseServerAdvance = async (label: string) => {
    const field = await serverAdvanceField();
    (field?.querySelector('mat-select') as HTMLElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    const option = Array.from(
      document.querySelectorAll<HTMLElement>('mat-option')
    ).find((o) => (o.textContent ?? '').trim() === label);
    expect(option, `no option ${label}`).toBeTruthy();
    option?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('offers no server route advance on a server without it', async () => {
    expect(await serverAdvanceField()).toBeUndefined();
  });

  it("shows and sets the server's route advance", async () => {
    serverMode = 'either';
    fixture.destroy();
    await createDialog();

    const field = await serverAdvanceField();
    expect(field?.textContent).toContain('Arrival circle or perpendicular');

    await chooseServerAdvance('Off');

    expect(setAutoAdvance).toHaveBeenCalledWith('off');
    expect((await serverAdvanceField())?.textContent).toContain('Off');
  });

  it('answers only the newest choice when an earlier one is refused', async () => {
    serverMode = 'either';
    const answers: ((taken: boolean | undefined) => void)[] = [];
    setAutoAdvance = vi.fn(
      () => new Promise<boolean | undefined>((resolve) => answers.push(resolve))
    );
    fixture.destroy();
    await createDialog();
    const cmp = fixture.componentInstance as unknown as {
      onServerAutoAdvanceChange: (mode: string) => Promise<void>;
    };

    // Perpendicular, off and perpendicular again while the first is pending:
    // the first is refused, off is replaced, the last is taken.
    const choices = ['perpendicular', 'off', 'perpendicular'].map((m) =>
      cmp.onServerAutoAdvanceChange(m)
    );
    answers[0](false);
    answers[1](undefined);
    answers[2](true);
    await Promise.all(choices);
    fixture.detectChanges();

    expect((await serverAdvanceField())?.textContent).toContain(
      'Perpendicular passed'
    );
  });

  it('shows the mode the server holds when it refuses a choice', async () => {
    // A dialog closed while its "off" was pending read "either" when this one
    // opened; the server took "off" since.
    serverMode = 'either';
    setAutoAdvance = vi.fn(() => {
      serverMode = 'off';
      return Promise.resolve(false);
    });
    fixture.destroy();
    await createDialog();

    await chooseServerAdvance('Perpendicular passed');
    await vi.waitFor(async () =>
      expect((await serverAdvanceField())?.textContent).toContain('Off')
    );
  });

  it('keeps the selector, showing no mode, when the server cannot be read after a refusal', async () => {
    serverMode = 'either';
    setAutoAdvance = vi.fn(() => {
      serverMode = undefined;
      return Promise.resolve(false);
    });
    fixture.destroy();
    await createDialog();

    await chooseServerAdvance('Perpendicular passed');
    await vi.waitFor(async () =>
      expect((await serverAdvanceField())?.textContent).toContain(
        'could not be read'
      )
    );
    const field = await serverAdvanceField();
    expect(
      field?.querySelector('.mat-mdc-select-value')?.textContent
    ).not.toContain('Perpendicular passed');

    serverMode = 'perpendicular';
    setAutoAdvance = vi.fn(() => Promise.resolve(true));
    await chooseServerAdvance('Perpendicular passed');
    expect(setAutoAdvance).toHaveBeenCalledWith('perpendicular');
  });

  it('shows the previous choice again when the server refuses it', async () => {
    serverMode = 'either';
    setAutoAdvance = vi.fn(() => Promise.resolve(false));
    fixture.destroy();
    await createDialog();

    await chooseServerAdvance('Perpendicular passed');

    expect(setAutoAdvance).toHaveBeenCalledWith('perpendicular');
    expect((await serverAdvanceField())?.textContent).toContain(
      'Arrival circle or perpendicular'
    );
  });
});
