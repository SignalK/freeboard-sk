import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { AppComponent } from './app.component';
import { ToolbarItem } from './lib/components/map-toolbar/map-toolbar';

// The right toolbar offers the built-in Autopilot Console only while it is
// enabled in Settings -> Display, so a plotter extension can take its place
// (#1390). Built on a bare prototype instance: the toolbar reads only the
// facade and a few signals.
function rightToolbarIds(autopilotConsole: boolean, fab = 'wpt'): string[] {
  const cmp = Object.create(AppComponent.prototype);
  cmp.app = {
    uiConfig: signal({ mapConstrainZoom: false, invertColor: false }),
    uiCtrl: signal({ autopilotConsole: false, radarLayer: false }),
    config: {
      display: {
        autopilotConsole,
        fab,
        widgetPanel: false,
        splitView: false,
        rightToolbarOrder: [],
        rightToolbarInMenu: []
      },
      experiments: false,
      resources: { video: { enable: false } }
    },
    featureFlags: () => ({ autopilotApi: true, radarApi: false }),
    data: {
      vessels: { self: { autopilot: { default: 'ap', enabled: false } } }
    },
    isTopWindow: () => false
  };
  cmp.audioStatus = () => 'running';
  cmp.plotterExt = { toolbarButtons: () => [] };
  return (cmp.rightToolbarItems() as ToolbarItem[]).map((i) => i.id);
}

describe('AppComponent: Autopilot toolbar button (#1390)', () => {
  it('is offered while the Autopilot Console is enabled', () => {
    expect(rightToolbarIds(true)).toContain('autopilot');
  });

  it('is not offered once the Autopilot Console is disabled', () => {
    expect(rightToolbarIds(false)).not.toContain('autopilot');
  });

  it('stays off the toolbar while it is the Action Button', () => {
    expect(rightToolbarIds(true, 'autopilot')).not.toContain('autopilot');
  });
});
