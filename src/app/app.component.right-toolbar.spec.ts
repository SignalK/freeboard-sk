import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { AppComponent } from './app.component';
import { ToolbarItem } from './lib/components/map-toolbar/map-toolbar';

// The user arranges the right toolbar in Settings -> Display: the order of its
// buttons, and which of them stay in its More menu. Built on a bare prototype
// instance: the toolbar reads only the facade and a few signals.
function rightToolbar(
  rightToolbarOrder: string[],
  rightToolbarInMenu: string[],
  audio = 'running'
): ToolbarItem[] {
  const cmp = Object.create(AppComponent.prototype);
  cmp.app = {
    uiConfig: signal({ mapConstrainZoom: false, invertColor: false }),
    uiCtrl: signal({ autopilotConsole: false, radarLayer: false }),
    config: {
      display: {
        autopilotConsole: false,
        fab: 'wpt',
        widgetPanel: false,
        splitView: true,
        rightToolbarOrder,
        rightToolbarInMenu
      },
      experiments: false,
      resources: { video: { enable: false } }
    },
    featureFlags: () => ({ autopilotApi: false, radarApi: false }),
    data: { vessels: { self: { autopilot: {} } } },
    isTopWindow: () => false
  };
  cmp.audioStatus = () => audio;
  cmp.splitView = { enabled: () => false };
  cmp.plotterExt = {
    toolbarButtons: () => [
      {
        extension: 'tides',
        extensionName: 'Tides',
        button: { id: 'open', title: 'Tide table' },
        decoration: {}
      }
    ],
    paneChoices: () => []
  };
  cmp.symbols = { extensionIcon: () => undefined };
  return cmp.rightToolbarItems() as ToolbarItem[];
}

const ids = (items: ToolbarItem[]) => items.map((i) => i.id);

describe('AppComponent: arranging the right toolbar', () => {
  it('keeps the built-in order, extension buttons last, by default', () => {
    expect(ids(rightToolbar([], []))).toEqual([
      'constrainZoom',
      'invertColor',
      'splitView',
      'ext:tides/open'
    ]);
  });

  it('follows the order chosen in Settings', () => {
    expect(
      ids(
        rightToolbar(
          ['ext:tides/open', 'splitView', 'invertColor', 'constrainZoom'],
          []
        )
      )
    ).toEqual(['ext:tides/open', 'splitView', 'invertColor', 'constrainZoom']);
  });

  it('keeps the chosen buttons in the More menu', () => {
    const items = rightToolbar([], ['invertColor', 'ext:tides/open']);
    expect(items.filter((i) => i.inMenu).map((i) => i.id)).toEqual([
      'invertColor',
      'ext:tides/open'
    ]);
  });

  it('keeps the Web Audio warning in place though a saved config names it', () => {
    const items = rightToolbar(
      ['splitView', 'audio', 'constrainZoom'],
      ['audio'],
      'suspended'
    );
    expect(ids(items)[0]).toBe('audio');
    expect(items[0].inMenu).toBeUndefined();
  });

  it('keeps the Web Audio warning where it is', () => {
    const items = rightToolbar(['splitView', 'constrainZoom'], [], 'suspended');
    expect(ids(items)[0]).toBe('audio');
    expect(items[0].inMenu).toBeUndefined();
  });
});
