import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef
} from '@angular/material/bottom-sheet';
import { SignalKClient } from 'signalk-client-angular';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { WeatherForecastModal } from './weather-forecast-modal';
import { FORECAST_PROVIDER_KEY } from './weather-providers';

const FORECAST = [
  {
    date: '2026-12-15T20:00:00Z',
    outside: { temperature: 279 },
    wind: { speedTrue: 4, directionTrue: 3.9 }
  }
];

const THREE = {
  'signalk-smhi': { name: 'SMHI', isDefault: false },
  'signalk-dmi': { name: 'DMI', isDefault: true },
  'signalk-viva': { name: 'ViVa', isDefault: false }
};

/** The Forecast popup's provider choice (#1604): which provider it asks, and
 * what it shows about the source. */
describe('WeatherForecastModal provider choice', () => {
  let calls: string[];
  let providersReply: () => Observable<unknown>;
  let forecastReply: (path: string) => Observable<unknown>;

  const forecastCalls = () => calls.filter((c) => c.includes('/forecasts/'));

  async function open() {
    const fixture = TestBed.createComponent(WeatherForecastModal);
    fixture.detectChanges();
    // mat-select labels its initial value in a microtask.
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  async function choose(
    fixture: Awaited<ReturnType<typeof open>>,
    name: string
  ) {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('.mat-mdc-select-trigger')
      ?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const option = Array.from(
      document.querySelectorAll<HTMLElement>('mat-option')
    ).find((o) => o.textContent?.includes(name));
    expect(option).toBeDefined();
    option?.click();
    fixture.detectChanges();
  }

  const rowCount = (fixture: Awaited<ReturnType<typeof open>>) =>
    (fixture.nativeElement as HTMLElement).querySelectorAll(
      '.meteo-row:first-child .meteo-row-value'
    ).length;

  beforeEach(() => {
    calls = [];
    providersReply = () => of(THREE);
    forecastReply = () => of(FORECAST);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SignalKClient,
          useValue: {
            api: {
              get: (_v: number, path: string) => {
                calls.push(path);
                return path.endsWith('/_providers')
                  ? providersReply()
                  : forecastReply(path);
              }
            }
          }
        },
        {
          provide: AppFacade,
          useValue: {
            featureFlags: signal({ weatherApi: true }),
            config: { units: { temperature: 'c', positionFormat: 'XY' } },
            formattedSpeedUnits: 'kn',
            formatValueForDisplay: () => '5.9',
            formatSpeed: () => '7.8'
          }
        },
        { provide: MatBottomSheetRef, useValue: { dismiss: () => undefined } },
        {
          provide: MAT_BOTTOM_SHEET_DATA,
          useValue: {
            title: 'Forecast',
            subTitle: 'Location: Cursor Position',
            position: [12.64195, 56.23725]
          }
        }
      ]
    });
  });

  afterEach(() => {
    localStorage.removeItem(FORECAST_PROVIDER_KEY);
    document
      .querySelectorAll('.cdk-overlay-container')
      .forEach((e) => e.remove());
    TestBed.resetTestingModule();
  });

  it('offers every provider and starts on the server default', async () => {
    const el: HTMLElement = (await open()).nativeElement;
    expect(el.querySelector('mat-select')?.textContent).toContain('DMI');
    expect(forecastCalls()).toEqual([
      '/weather/forecasts/point?lat=56.23725&lon=12.64195&provider=signalk-dmi'
    ]);
  });

  it('marks the server default among the choices', async () => {
    const fixture = await open();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('.mat-mdc-select-trigger')
      ?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const labels = Array.from(document.querySelectorAll('mat-option')).map(
      (o) => o.textContent?.trim()
    );
    expect(labels).toEqual(['DMI (default)', 'SMHI', 'ViVa']);
  });

  it('opens on the provider last chosen on this device', async () => {
    localStorage.setItem(FORECAST_PROVIDER_KEY, 'signalk-viva');
    const el: HTMLElement = (await open()).nativeElement;
    expect(el.querySelector('mat-select')?.textContent).toContain('ViVa');
    expect(forecastCalls()[0]).toContain('&provider=signalk-viva');
  });

  it('re-fetches from the chosen provider and remembers it', async () => {
    const fixture = await open();
    await choose(fixture, 'SMHI');

    expect(forecastCalls().at(-1)).toContain('&provider=signalk-smhi');
    expect(localStorage.getItem(FORECAST_PROVIDER_KEY)).toBe('signalk-smhi');
    expect(rowCount(fixture)).toBe(1);
  });

  it('drops a late reply from the provider switched away from', async () => {
    const slowDmi = new Subject<unknown>();
    forecastReply = (path) =>
      path.includes('signalk-dmi') ? slowDmi : of(FORECAST);
    const fixture = await open();
    await choose(fixture, 'SMHI');

    slowDmi.next([...FORECAST, ...FORECAST, ...FORECAST]);
    fixture.detectChanges();

    expect(rowCount(fixture)).toBe(1);
  });

  it('names a lone provider and asks for the forecast as before', async () => {
    providersReply = () =>
      of({ 'signalk-dmi': { name: 'DMI', isDefault: true } });
    const el: HTMLElement = (await open()).nativeElement;
    expect(el.querySelector('mat-select')).toBeNull();
    expect(el.querySelector('.source')?.textContent).toContain('Source:');
    expect(el.querySelector('.source')?.textContent).toContain('DMI');
    expect(forecastCalls()).toEqual([
      '/weather/forecasts/point?lat=56.23725&lon=12.64195'
    ]);
  });

  it('still shows the forecast when the server cannot list providers', async () => {
    providersReply = () => throwError(() => new Error('404'));
    const el: HTMLElement = (await open()).nativeElement;
    expect(el.querySelector('.source')).toBeNull();
    expect(forecastCalls()).toEqual([
      '/weather/forecasts/point?lat=56.23725&lon=12.64195'
    ]);
    expect(el.querySelectorAll('.meteo-row').length).toBeGreaterThan(0);
  });
});
