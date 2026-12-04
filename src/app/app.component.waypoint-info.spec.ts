import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { AppComponent } from './app.component';

/**
 * Info from the Waypoints list opens a waypoint's details without Move:
 * Move belongs to a waypoint tapped on the map (#1468), even when the last
 * tap was this same waypoint.
 */
const component = (useInfoPanel: boolean) => {
  const cmp = Object.create(AppComponent.prototype);
  cmp.app = { useInfoPanel: () => useInfoPanel };
  cmp.mapInteract = { tapped: signal<string | null>('waypoint.w1') };
  cmp.skres = { showWaypointInfo: vi.fn() };
  cmp.infoPanel = { open: vi.fn() };
  return cmp;
};

describe('AppComponent: waypoint Info from the list', () => {
  for (const useInfoPanel of [true, false]) {
    it(`forgets the last map tap (${useInfoPanel ? 'panel' : 'dialog'})`, () => {
      const cmp = component(useInfoPanel);
      cmp.handleResourceInfo('waypoints', 'w1');
      expect(cmp.mapInteract.tapped()).toBeNull();
      if (useInfoPanel) {
        expect(cmp.infoPanel.open).toHaveBeenCalledWith('waypoints', 'w1');
      } else {
        expect(cmp.skres.showWaypointInfo).toHaveBeenCalledWith('w1');
      }
    });
  }

  it('leaves the tap alone for other resources', () => {
    const cmp = component(true);
    cmp.handleResourceInfo('regions', 'r1');
    expect(cmp.mapInteract.tapped()).toBe('waypoint.w1');
  });
});
