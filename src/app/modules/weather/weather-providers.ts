import { Position } from 'src/app/types';

/** A weather provider registered with the server's Weather API. */
export interface WeatherProviderInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

/** Weather API path listing the registered providers (server >= 2.16). */
export const WEATHER_PROVIDERS_PATH = '/weather/_providers';

/** The localStorage key the forecast provider chosen on this device is
 * remembered under. Device-only on purpose: a boat's helm and a phone ashore
 * may each want a different regional service. */
export const FORECAST_PROVIDER_KEY = 'fb-weather-forecast-provider';

/** The providers in a `GET /weather/_providers` response, sorted by name.
 * Entries without a usable id are dropped; a missing name falls back to the id. */
export function parseWeatherProviders(res: unknown): WeatherProviderInfo[] {
  if (!res || typeof res !== 'object' || Array.isArray(res)) {
    return [];
  }
  return Object.entries(res as Record<string, unknown>)
    .filter(([id]) => id.length > 0)
    .map(([id, v]) => {
      const entry = (v && typeof v === 'object' ? v : {}) as {
        name?: unknown;
        isDefault?: unknown;
      };
      return {
        id,
        name:
          typeof entry.name === 'string' && entry.name.trim() ? entry.name : id,
        isDefault: entry.isDefault === true
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The provider to show: the one remembered on this device while it is still
 * registered, otherwise the server default, otherwise the first listed. */
export function pickWeatherProvider(
  providers: WeatherProviderInfo[],
  remembered: string | null
): WeatherProviderInfo | null {
  return (
    providers.find((p) => p.id === remembered) ??
    providers.find((p) => p.isDefault) ??
    providers[0] ??
    null
  );
}

/** Forecast request path for a position. The provider is named only when the
 * user has a choice to make, so a single-provider server gets the same request
 * as before. */
export function forecastPointPath(
  pos: Position,
  providerId?: string | null
): string {
  const path = `/weather/forecasts/point?lat=${pos[1]}&lon=${pos[0]}`;
  return providerId
    ? `${path}&provider=${encodeURIComponent(providerId)}`
    : path;
}

/** The forecast provider chosen on this device, if any. */
export function loadForecastProvider(
  key = FORECAST_PROVIDER_KEY
): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

export function saveForecastProvider(id: string, key = FORECAST_PROVIDER_KEY) {
  try {
    localStorage.setItem(key, id);
  } catch {
    // Storage full or blocked: the popup opens on the server default next time.
  }
}
