import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { AppComponent } from './app.component';

/**
 * Info from a list opens a resource's details without Move: Move belongs to
 * a waypoint (#1468) or note (#1479) tapped on the map, even when the last
 * tap was this same resource. Any list: a region's or route's panel lists its
 * notes, which open from there too.
 */
const component = (useInfoPanel: boolean) => {
  const cmp = Object.create(AppComponent.prototype);
  cmp.app = { useInfoPanel: () => useInfoPanel };
  cmp.mapInteract = { tapped: signal<string | null>('waypoint.w1') };
  cmp.skres = {
    showWaypointInfo: vi.fn(),
    noteSelected: vi.fn(),
    editRegionInfo: vi.fn()
  };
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

  for (const useInfoPanel of [true, false]) {
    it(`forgets a tapped note when it opens from the Notes list (${useInfoPanel ? 'panel' : 'dialog'})`, () => {
      const cmp = component(useInfoPanel);
      cmp.mapInteract.tapped.set('note.n1');
      cmp.handleResourceInfo('notes', 'n1');
      expect(cmp.mapInteract.tapped()).toBeNull();
      if (useInfoPanel) {
        expect(cmp.infoPanel.open).toHaveBeenCalledWith('notes', 'n1');
      } else {
        expect(cmp.skres.noteSelected).toHaveBeenCalledWith('n1', false);
      }
    });
  }

  it('forgets the tap for a region opened from its list, whose notes open from its panel', () => {
    const cmp = component(true);
    cmp.mapInteract.tapped.set('note.n1');
    cmp.handleResourceInfo('regions', 'r1');
    expect(cmp.mapInteract.tapped()).toBeNull();
  });
});
