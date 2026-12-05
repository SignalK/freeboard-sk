import { describe, it, expect } from 'vitest';
import { Icon } from 'ol/style';
import { FreeboardWaypointLayerComponent } from './layer-waypoints.component';
import { SKWaypoint } from 'src/app/modules/skresources';
import { LightTheme } from '../themes';

// An icon whose size is given, so it is known without loading the image.
const sized = (size: [number, number], anchor: [number, number], scale = 1) =>
  new Icon({
    src: `icon-${size.join('x')}.svg`,
    size,
    anchor,
    anchorXUnits: 'pixels',
    anchorYUnits: 'pixels',
    scale
  });

const CHEST = sized([48, 48], [24, 48]); // a provider waypoint icon
const BUILTIN = sized([24, 24], [12, 24]); // waypoint.svg

function layer(waypointIcon: Icon, provider: Icon[]) {
  const c = Object.create(
    FreeboardWaypointLayerComponent.prototype
  ) as FreeboardWaypointLayerComponent;
  Object.assign(c, {
    theme: LightTheme,
    mapZoom: 12,
    labelMinZoom: 8,
    mapImages: {
      getWaypoint: () => waypointIcon,
      isProviderSymbol: (i: unknown) => provider.includes(i as Icon)
    }
  });
  return c;
}

const wpt = {
  name: 'Chest',
  type: 'waypoint',
  feature: { properties: {} }
} as unknown as SKWaypoint;

describe('FreeboardWaypointLayerComponent label offset (#1472)', () => {
  it('places the label above a provider icon', () => {
    const s = layer(CHEST, [CHEST]).buildStyle('w1', wpt);
    expect(s.getText()?.getOffsetY()).toBe(-52);
  });

  it('keeps the fixed offset for built-in artwork', () => {
    const s = layer(BUILTIN, []).buildStyle('w1', wpt);
    expect(s.getText()?.getOffsetY()).toBe(-28);
  });
});
