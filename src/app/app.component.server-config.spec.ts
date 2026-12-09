import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { AppComponent } from './app.component';
import type { Position } from './types/resources/geojson';

// The map is centred once at start, from this browser's config. When the
// server's config replaces it, the view has to move too, or the centre that
// gets saved from then on is one the screen never showed.
describe('AppComponent — map centre after loading the server config', () => {
  const component = (applied: boolean) => {
    const cmp = Object.create(AppComponent.prototype);
    cmp.mapCenter = signal<Position>([-63.5, 44.6]);
    cmp.app = {
      config: { map: { center: [-63.5, 44.6] } },
      loadUserConfigfromServer: async () => {
        if (applied) {
          cmp.app.config = { map: { center: [0, 0] } };
        }
        return applied;
      }
    };
    return cmp as unknown as {
      loadUserConfig: () => Promise<boolean>;
      mapCenter: () => Position;
    };
  };

  it('moves the map to the centre in the server config', async () => {
    const cmp = component(true);
    expect(await cmp.loadUserConfig()).toBe(true);
    expect(cmp.mapCenter()).toEqual([0, 0]);
  });

  it('leaves the map where it is when no server config was applied', async () => {
    const cmp = component(false);
    expect(await cmp.loadUserConfig()).toBe(false);
    expect(cmp.mapCenter()).toEqual([-63.5, 44.6]);
  });
});
