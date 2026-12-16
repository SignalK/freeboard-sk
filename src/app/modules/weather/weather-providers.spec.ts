import { afterEach, describe, expect, it } from 'vitest';
import {
  FORECAST_PROVIDER_KEY,
  forecastPointPath,
  loadForecastProvider,
  parseWeatherProviders,
  pickWeatherProvider,
  saveForecastProvider
} from './weather-providers';

const PROVIDERS = parseWeatherProviders({
  'signalk-smhi': { name: 'SMHI', isDefault: false },
  'signalk-dmi': { name: 'DMI', isDefault: true },
  'signalk-viva': { name: 'ViVa', isDefault: false }
});

describe('parseWeatherProviders', () => {
  it('lists the providers by name, marking the default', () => {
    expect(PROVIDERS).toEqual([
      { id: 'signalk-dmi', name: 'DMI', isDefault: true },
      { id: 'signalk-smhi', name: 'SMHI', isDefault: false },
      { id: 'signalk-viva', name: 'ViVa', isDefault: false }
    ]);
  });

  it('names a provider by its id when the server gives no name', () => {
    expect(parseWeatherProviders({ 'open-meteo': {} })).toEqual([
      { id: 'open-meteo', name: 'open-meteo', isDefault: false }
    ]);
  });

  it('treats anything but a provider map as no providers', () => {
    expect(parseWeatherProviders(null)).toEqual([]);
    expect(parseWeatherProviders('error')).toEqual([]);
    expect(parseWeatherProviders([{ name: 'DMI' }])).toEqual([]);
  });
});

describe('pickWeatherProvider', () => {
  it('uses the provider remembered on this device', () => {
    expect(pickWeatherProvider(PROVIDERS, 'signalk-smhi')?.id).toBe(
      'signalk-smhi'
    );
  });

  it('falls back to the server default when the remembered one is gone', () => {
    expect(pickWeatherProvider(PROVIDERS, 'uninstalled')?.id).toBe(
      'signalk-dmi'
    );
    expect(pickWeatherProvider(PROVIDERS, null)?.id).toBe('signalk-dmi');
  });

  it('uses the first provider when none is marked default', () => {
    const noDefault = PROVIDERS.map((p) => ({ ...p, isDefault: false }));
    expect(pickWeatherProvider(noDefault, null)?.id).toBe('signalk-dmi');
  });

  it('picks nothing when there are no providers', () => {
    expect(pickWeatherProvider([], 'signalk-dmi')).toBeNull();
  });
});

describe('forecastPointPath', () => {
  it('asks the default provider when none is named', () => {
    expect(forecastPointPath([12.6, 56.2])).toBe(
      '/weather/forecasts/point?lat=56.2&lon=12.6'
    );
  });

  it('names the provider, encoded', () => {
    expect(forecastPointPath([12.6, 56.2], '@scope/dmi')).toBe(
      '/weather/forecasts/point?lat=56.2&lon=12.6&provider=%40scope%2Fdmi'
    );
  });
});

describe('forecast provider memory', () => {
  afterEach(() => localStorage.removeItem(FORECAST_PROVIDER_KEY));

  it('remembers the provider chosen on this device', () => {
    expect(loadForecastProvider()).toBeNull();
    saveForecastProvider('signalk-smhi');
    expect(loadForecastProvider()).toBe('signalk-smhi');
  });
});
