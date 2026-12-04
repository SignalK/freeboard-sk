import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { FBMapComponent } from './fb-map.component';
import { RouteBufferRegistry } from '../plotterext/route-buffer.registry';
import { Position } from 'src/app/types';

// A tap on a waypoint opens its details straight away, skipping the options
// popover, unless "Single Click for Waypoint Details" is off (#1468). Exercised
// on a bare prototype instance, as in fb-map.popover-missing.spec.ts.

const wpt = (readOnly = false) => [
  'w1',
  { name: 'Boot Key', feature: { properties: { readOnly } } }
];

const bareComponent = (
  singleClick: boolean,
  opts: { readOnly?: boolean; panelOpen?: boolean } = {}
) => {
  const cmp = Object.create(FBMapComponent.prototype);
  cmp.overlay = signal({ show: false });
  cmp.popoverMap = signal(undefined);
  cmp.mapInteract = { draw: { features: null } };
  cmp.clickWorldOffset = 0;
  cmp.routeBuffers = new RouteBufferRegistry();
  cmp.popoverTarget = (): undefined => undefined;
  cmp.skres = { fromCache: () => wpt(opts.readOnly) };
  cmp.infoPanel = { opened: () => !!opts.panelOpen };
  cmp.app = {
    config: { display: { singleClickWaypointDetails: singleClick } }
  };
  cmp.popoverInfo = vi.fn();
  return cmp;
};

const at: Position = [-81.1, 24.7];

describe('FBMapComponent — single click for waypoint details', () => {
  it('opens the details, not the popover', () => {
    const cmp = bareComponent(true);
    cmp.formatPopover('waypoint.w1', at);
    expect(cmp.popoverInfo).toHaveBeenCalledTimes(1);
    expect(cmp.overlay()).toMatchObject({
      show: false,
      id: 'w1',
      type: 'waypoint'
    });
  });

  it('shows the options popover when the setting is off', () => {
    const cmp = bareComponent(false);
    cmp.formatPopover('waypoint.w1', at);
    expect(cmp.popoverInfo).not.toHaveBeenCalled();
    expect(cmp.overlay()).toMatchObject({ show: true, id: 'w1' });
  });

  it('opens the details of a read-only waypoint too', () => {
    const cmp = bareComponent(true, { readOnly: true });
    cmp.formatPopover('waypoint.w1', at);
    expect(cmp.popoverInfo).toHaveBeenCalledTimes(1);
    expect(cmp.overlay()).toMatchObject({ show: false, readOnly: true });
  });

  it('with the setting off, still updates an open info panel', () => {
    const cmp = bareComponent(false, { panelOpen: true });
    cmp.formatPopover('waypoint.w1', at);
    expect(cmp.popoverInfo).toHaveBeenCalledTimes(1);
    expect(cmp.overlay()).toMatchObject({ show: true, id: 'w1' });
  });
});
