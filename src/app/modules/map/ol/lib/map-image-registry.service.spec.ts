import { describe, it, expect } from 'vitest';
import { Circle, Icon } from 'ol/style';
import {
  MapImageRegistry,
  WIND_ARROW_SYMBOL,
  OCEAN_CURRENT_ARROW_SYMBOL,
  TIDAL_CURRENT_ARROW_SYMBOL,
  ROUTE_MARKER_START,
  ROUTE_MARKER_WAYPOINT,
  ROUTE_MARKER_END
} from './map-image-registry.service';

/**
 * `getMeteoIcon` picks the wind-barb glyph for a meteo target by reported wind
 * speed (m/s), falling back to the plain windsock below the first bucket or when
 * no speed is reported (#490). The registry has no Angular dependencies, so a
 * plain `new` suffices.
 */
describe('MapImageRegistry.getMeteoIcon (#490)', () => {
  const reg = new MapImageRegistry();

  it('selects the bucketed barb for a reported speed', () => {
    expect(reg.getMeteoIcon(6).getSrc()).toContain('weatherStation-10.svg');
  });

  it('clamps very high speeds to the maximum barb', () => {
    expect(reg.getMeteoIcon(50).getSrc()).toContain('weatherStation-75.svg');
  });

  it('falls back to the windsock for calm and for no reported speed', () => {
    expect(reg.getMeteoIcon(2).getSrc()).toContain('weather_station.png');
    expect(reg.getMeteoIcon(null).getSrc()).toContain('weather_station.png');
  });

  it('uses the shared barb artwork for virtual meteo targets', () => {
    expect(reg.getMeteoIcon(6, true).getSrc()).toContain(
      'weatherStation-10.svg'
    );
  });
});

/**
 * `getWindArrow` supplies the glyph used by the "arrow with speed" wind indicator
 * (#513). It returns the bundled arrow by default and a symbol-provider override
 * when one is registered under `windIndicator-arrow`.
 */
describe('MapImageRegistry.getWindArrow (#513)', () => {
  it('returns the built-in arrow when no provider override exists', () => {
    const reg = new MapImageRegistry();
    expect(reg.getWindArrow().getSrc()).toContain('data:image/svg+xml');
  });

  it('caches and reuses the built-in arrow icon', () => {
    const reg = new MapImageRegistry();
    expect(reg.getWindArrow()).toBe(reg.getWindArrow());
  });

  it('prefers a symbol-provider override registered for the arrow', () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker(WIND_ARROW_SYMBOL, { path: './custom-arrow.svg' });
    const arrow = reg.getWindArrow();
    expect(arrow.getSrc()).toContain('custom-arrow.svg');
    // A provider arrow is a geographic vector — it must rotate with the view.
    expect(arrow.getRotateWithView()).toBe(true);
  });

  it('does not let a non-rotated cache entry poison the rotated arrow', () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker(WIND_ARROW_SYMBOL, { path: './custom-arrow.svg' });
    // Prime the cache with the non-rotated variant first.
    expect(reg.getExternalSymbol(WIND_ARROW_SYMBOL)?.getRotateWithView()).toBe(
      false
    );
    // getWindArrow must still return an icon that rotates with the view.
    expect(reg.getWindArrow().getRotateWithView()).toBe(true);
  });
});

/**
 * The current-overlay flow arrows are provider-overridable symbols (#521): the
 * ocean and tidal overlays each resolve a separate ref so they can be customised
 * independently, falling back to the bundled glyph and rotating with the view.
 */
describe('MapImageRegistry current arrows (#521)', () => {
  it('returns the bundled ocean/tidal arrows that rotate with the view', () => {
    const reg = new MapImageRegistry();
    const ocean = reg.getOceanCurrentArrow();
    const tidal = reg.getTidalCurrentArrow();
    expect(ocean.getSrc()).toContain('data:image/svg+xml');
    expect(tidal.getSrc()).toContain('data:image/svg+xml');
    expect(ocean.getRotateWithView()).toBe(true);
    expect(tidal.getRotateWithView()).toBe(true);
    // Distinct glyphs so the two overlays stay distinguishable.
    expect(ocean.getSrc()).not.toBe(tidal.getSrc());
  });

  it('caches and reuses each bundled arrow', () => {
    const reg = new MapImageRegistry();
    expect(reg.getOceanCurrentArrow()).toBe(reg.getOceanCurrentArrow());
    expect(reg.getTidalCurrentArrow()).toBe(reg.getTidalCurrentArrow());
  });

  it('prefers independent provider overrides for each arrow', () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker(OCEAN_CURRENT_ARROW_SYMBOL, {
      path: './custom-ocean.svg'
    });
    reg.registerSymbolMarker(TIDAL_CURRENT_ARROW_SYMBOL, {
      path: './custom-tidal.svg'
    });
    const ocean = reg.getOceanCurrentArrow();
    const tidal = reg.getTidalCurrentArrow();
    expect(ocean.getSrc()).toContain('custom-ocean.svg');
    expect(tidal.getSrc()).toContain('custom-tidal.svg');
    // Overrides are geographic vectors too — they must rotate with the view.
    expect(ocean.getRotateWithView()).toBe(true);
    expect(tidal.getRotateWithView()).toBe(true);
  });
});

/**
 * Fishing vessels (AIS type 30) get their own icon and moored marker, so they
 * no longer look like the pleasure craft they share the 30s with (#1236).
 */
describe('MapImageRegistry.getVessel fishing (#1236)', () => {
  const reg = new MapImageRegistry();

  it('draws an underway fishing vessel with the fishing icon', () => {
    expect((reg.getVessel('fishing') as Icon).getSrc()).toContain(
      'ais_fishing.svg'
    );
  });

  it('fills a moored fishing vessel with a colour of its own', () => {
    const fishing = (reg.getVessel('fishing', true) as Circle).getFill();
    const pleasure = (reg.getVessel(30, true) as Circle).getFill();
    expect(fishing?.getColor()).toBe('#FF8C00');
    expect(fishing?.getColor()).not.toBe(pleasure?.getColor());
  });
});

/**
 * `getRouteMarker` supplies the route start, waypoint and end markers for the
 * "Flags" route style: the bundled glyph, unless a symbol provider overrides it.
 */
describe('MapImageRegistry.getRouteMarker', () => {
  it('returns the bundled marker for each route point', () => {
    const reg = new MapImageRegistry();
    expect(reg.getRouteMarker(ROUTE_MARKER_START).getSrc()).toContain(
      'routes/route-start.svg'
    );
    expect(reg.getRouteMarker(ROUTE_MARKER_WAYPOINT).getSrc()).toContain(
      'routes/route-waypoint.svg'
    );
    expect(reg.getRouteMarker(ROUTE_MARKER_END).getSrc()).toContain(
      'routes/route-end.svg'
    );
  });

  it('caches and reuses the bundled marker', () => {
    const reg = new MapImageRegistry();
    expect(reg.getRouteMarker(ROUTE_MARKER_END)).toBe(
      reg.getRouteMarker(ROUTE_MARKER_END)
    );
  });

  it('prefers a symbol-provider override', () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker(ROUTE_MARKER_END, { path: './custom-end.svg' });
    expect(reg.getRouteMarker(ROUTE_MARKER_END).getSrc()).toContain(
      'custom-end.svg'
    );
  });
});

// A template overriding a built-in type other than `waypoint` may allow
// provider symbols, saved in full in skIcon (#1430). The map draws them; a
// bare id keeps the built-in artwork, as before.
describe('MapImageRegistry.getWaypoint for built-in types', () => {
  const registry = () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker('custom:orca', { path: './orca.svg' });
    // An fsk override of the whale artwork registers the bare id too.
    reg.registerSymbolMarker('fsk:whale', { path: './fsk-whale.svg' });
    reg.registerSymbolMarker('whale', { path: './fsk-whale.svg' });
    return reg;
  };

  it('draws a provider symbol a non-waypoint type names in full', () => {
    expect(registry().getWaypoint('whale', 'custom:orca').getSrc()).toContain(
      'orca.svg'
    );
  });

  it("draws the type's artwork when the named symbol is unknown", () => {
    expect(registry().getWaypoint('whale', 'acme:gone').getSrc()).toContain(
      'waypoints/whale.svg'
    );
  });

  it('keeps the built-in artwork for a bare id of a non-waypoint type', () => {
    const reg = registry();
    expect(reg.getWaypoint('whale').getSrc()).toContain('waypoints/whale.svg');
    expect(reg.getWaypoint('whale', 'whale').getSrc()).toContain(
      'waypoints/whale.svg'
    );
  });

  it('still resolves an override of a bare id for the waypoint type', () => {
    expect(registry().getWaypoint('waypoint', 'whale').getSrc()).toContain(
      'fsk-whale.svg'
    );
  });

  it('draws a default: icon with the built-in artwork for any type', () => {
    const reg = registry();
    expect(reg.getWaypoint('pob', 'default:whale').getSrc()).toContain(
      'waypoints/whale.svg'
    );
    expect(reg.getWaypoint('waypoint', 'default:whale').getSrc()).toContain(
      'waypoints/whale.svg'
    );
  });
});

// A provider's icon can be any size, so layers place its label from its size
// rather than at the built-in artwork's fixed offset (#1472).
describe('MapImageRegistry.isProviderSymbol (#1472)', () => {
  it('is true for an icon built from a provider symbol', () => {
    const reg = new MapImageRegistry();
    reg.registerSymbolMarker('custom:chest', { path: './chest.svg' });
    reg.registerSymbolMarker('waypoint', { path: './chest.svg' });
    expect(reg.isProviderSymbol(reg.getSymbol('custom:chest'))).toBe(true);
    expect(reg.isProviderSymbol(reg.getWaypoint('waypoint'))).toBe(true);
    // a style's copy of the icon, as each feature draws it
    expect(reg.isProviderSymbol(reg.getSymbol('custom:chest1').clone())).toBe(
      false
    );
    expect(reg.isProviderSymbol(reg.getSymbol('custom:chest').clone())).toBe(
      true
    );
  });

  it('is false for built-in artwork', () => {
    const reg = new MapImageRegistry();
    expect(reg.isProviderSymbol(reg.getSymbol('anchorage'))).toBe(false);
    expect(reg.isProviderSymbol(reg.getWaypoint('waypoint'))).toBe(false);
    expect(reg.isProviderSymbol(reg.getVessel(70))).toBe(false);
    expect(reg.isProviderSymbol(null)).toBe(false);
  });
});
