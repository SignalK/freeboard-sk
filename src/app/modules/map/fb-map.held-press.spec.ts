import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Map as OlMap } from 'ol';
import { FeatureLike } from 'ol/Feature';
import { FBMapComponent } from './fb-map.component';
import { claimHeldClick, HeldPress, markHeldPress } from './ol/lib/held-press';
import { startPointerGesture } from './ol/lib/vertex-delete';

type Mode = 'none' | 'measure' | 'bearing' | 'draw';

// A bare prototype instance, as in fb-map.zone-edit-click.spec.ts: the handler
// reads a few services, and a TestBed fixture would import the whole map.
const bareComponent = (mode: Mode) => {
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

const release = (heldPress?: HeldPress) => ({
  features: [] as FeatureLike[],
  lonlat: [5, 52],
  worldOffset: 0,
  heldPress
});

const OPENED_MENU: HeldPress = { openedMenu: true };
const NO_MENU: HeldPress = { openedMenu: false };

/**
 * Lifting a long-press still reaches the chart as a click, tagged as a held
 * press. It is not a tap once the chart menu has opened (#1593), but it stays
 * one wherever it still has work to do.
 */
describe('FBMapComponent.onMapSingleClick for the release of a long-press', () => {
  it('opens nothing over the chart menu the long-press opened', () => {
    // Nothing reads whether the menu is still open: 250 ms on, a tap on its
    // backdrop may have closed it.
    const cmp = bareComponent('none');
    cmp.onMapSingleClick(release(OPENED_MENU));
    expect(cmp.processMapClick).not.toHaveBeenCalled();
    expect(cmp.overlay.update).not.toHaveBeenCalled();
  });

  it('handles it as a tap when no menu opened', () => {
    const cmp = bareComponent('none');
    const e = release(NO_MENU);
    cmp.onMapSingleClick(e);
    expect(cmp.processMapClick).toHaveBeenCalledWith(e);
  });

  it('adds no second measure point: the long-press placed one', () => {
    const cmp = bareComponent('measure');
    cmp.onMapSingleClick(release(NO_MENU));
    expect(cmp.parseClickInMeasureMode).not.toHaveBeenCalled();

    cmp.onMapSingleClick(release());
    expect(cmp.parseClickInMeasureMode).toHaveBeenCalledOnce();
  });

  it('places a bearing and distance point, which a long-press does not', () => {
    const cmp = bareComponent('bearing');
    cmp.onMapSingleClick(release(NO_MENU));
    expect(cmp.mapInteract.placeBearingDistancePoint).toHaveBeenCalledOnce();
  });

  it('records the route point that drawing adds on release', () => {
    const cmp = bareComponent('draw');
    cmp.onMapSingleClick(release(NO_MENU));
    expect(cmp.onDrawClick).toHaveBeenCalledOnce();
  });
});

describe('FBMapComponent.onContextMenu for a long-press', () => {
  const menuComponent = (main: OlMap) => {
    const cmp = Object.create(FBMapComponent.prototype);
    cmp.app = { debug: vi.fn(), data: { map: { atClick: { features: [] } } } };
    cmp.menuZoom = signal(1);
    cmp.mapZoomLevel = signal(1);
    cmp.mouse = signal({ xy: [0, 0], coords: [5, 52] });
    cmp.contextMenuPosition = { x: '0px', y: '0px' };
    cmp.contextMenuContent = () => ({ host: false, ext: [] });
    cmp.contextMenu = { openMenu: vi.fn(), closeMenu: vi.fn() };
    cmp.olMap = { getMap: () => main };
    return cmp;
  };

  const heldGesture = () => {
    const map = new OlMap({});
    startPointerGesture(map);
    markHeldPress(map);
    return map;
  };

  // onContextMenu wires a listener onto the open menu's backdrop.
  let backdrop: HTMLElement;
  beforeEach(() => {
    backdrop = document.createElement('div');
    backdrop.className = 'cdk-overlay-backdrop';
    document.body.appendChild(backdrop);
  });
  afterEach(() => backdrop.remove());

  it('records the menu on the chart that was pressed', () => {
    const main = heldGesture();
    const second = heldGesture();
    const cmp = menuComponent(main);

    cmp.onContextMenu(new MouseEvent('contextmenu'), [5, 52], 1, second);

    expect(claimHeldClick(second, new Event('pointerdown'))).toEqual(
      OPENED_MENU
    );
    expect(claimHeldClick(main, new Event('pointerdown'))).toEqual(NO_MENU);
  });
});
