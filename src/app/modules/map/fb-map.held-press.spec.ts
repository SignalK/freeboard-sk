import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { FeatureLike } from 'ol/Feature';
import { FBMapComponent } from './fb-map.component';

type Mode = 'none' | 'measure' | 'bearing' | 'draw';

// A bare prototype instance, as in fb-map.zone-edit-click.spec.ts: the handler
// reads a few services, and a TestBed fixture would import the whole map.
const bareComponent = (mode: Mode, menuOpen: boolean) => {
  const cmp = Object.create(FBMapComponent.prototype);
  cmp.app = {
    data: { map: {} },
    config: { map: { popoverMulti: false } }
  };
  cmp.mapInteract = {
    pick: (): null => null,
    isMeasuring: () => mode === 'measure' || mode === 'bearing',
    measureGeometryType: mode === 'bearing' ? 'BearingDistance' : 'LineString',
    placeBearingDistancePoint: vi.fn(),
    isDrawing: () => mode === 'draw',
    draw: { resourceType: 'route' },
    isModifying: () => false
  };
  cmp.zoneEdit = { edit: (): undefined => undefined };
  cmp.contextMenu = { menuOpen };
  cmp.overlay = { update: vi.fn() };
  cmp.popoverMap = signal(undefined);
  cmp.pinMap = signal(undefined);
  cmp.bearingMap = signal(undefined);
  cmp.processMapClick = vi.fn();
  cmp.pinCursorAtTap = vi.fn();
  cmp.parseClickInMeasureMode = vi.fn();
  cmp.onDrawClick = vi.fn();
  return cmp;
};

const release = (heldPress: boolean) => ({
  features: [] as FeatureLike[],
  lonlat: [5, 52],
  worldOffset: 0,
  heldPress
});

/**
 * Lifting a long-press still reaches the chart as a click, tagged as a held
 * press. It is not a tap once the chart menu has opened (#1593), but it stays
 * one wherever it still has work to do.
 */
describe('FBMapComponent.onMapSingleClick for the release of a long-press', () => {
  it('opens nothing over the chart menu the long-press opened', () => {
    const cmp = bareComponent('none', true);
    cmp.onMapSingleClick(release(true));
    expect(cmp.processMapClick).not.toHaveBeenCalled();
    expect(cmp.overlay.update).not.toHaveBeenCalled();
  });

  it('handles it as a tap when no menu opened', () => {
    const cmp = bareComponent('none', false);
    const e = release(true);
    cmp.onMapSingleClick(e);
    expect(cmp.processMapClick).toHaveBeenCalledWith(e);
  });

  it('adds no second measure point: the long-press placed one', () => {
    const cmp = bareComponent('measure', false);
    cmp.onMapSingleClick(release(true));
    expect(cmp.parseClickInMeasureMode).not.toHaveBeenCalled();

    cmp.onMapSingleClick(release(false));
    expect(cmp.parseClickInMeasureMode).toHaveBeenCalledOnce();
  });

  it('places a bearing and distance point, which a long-press does not', () => {
    const cmp = bareComponent('bearing', false);
    cmp.onMapSingleClick(release(true));
    expect(cmp.mapInteract.placeBearingDistancePoint).toHaveBeenCalledOnce();
  });

  it('records the route point that drawing adds on release', () => {
    const cmp = bareComponent('draw', false);
    cmp.onMapSingleClick(release(true));
    expect(cmp.onDrawClick).toHaveBeenCalledOnce();
  });
});
