import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Map as OlMap } from 'ol';

import { MIN_PANE_PX, SPLIT_VIEW_STORAGE_KEY } from './split-view';
import {
  PaneCommand,
  SecondaryPointer,
  SplitViewService
} from './split-view.service';

describe('SplitViewService: the active pane', () => {
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('gives the shared buttons to a pane that has just opened, once it has a map', () => {
    const split = new SplitViewService();
    split.toggle();
    expect(split.secondaryActive()).toBe(false);

    split.setSecondaryMap(new OlMap());

    expect(split.secondaryActive()).toBe(true);
  });

  it('gives them to whichever pane was pressed last', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setSecondaryMap(new OlMap());

    split.activate('main');
    expect(split.secondaryActive()).toBe(false);
    split.activate('secondary');
    expect(split.secondaryActive()).toBe(true);
  });

  it('gives them back to the main chart when the split closes', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setSecondaryMap(new OlMap());

    split.toggle();

    expect(split.secondaryActive()).toBe(false);
  });

  it('never gives them to a pane that is not showing', () => {
    const split = new SplitViewService();
    split.activate('secondary');
    expect(split.secondaryActive()).toBe(false);
  });

  it('passes zoom and centre requests on to the pane', () => {
    const split = new SplitViewService();
    const seen: PaneCommand[] = [];
    split.commands$.subscribe((c) => seen.push(c));

    split.zoomBy(-1);
    split.centerOn([23.5, 60.1], 9);
    split.centerOn([23.5, 60.1], 7, true);

    expect(seen).toEqual([
      { kind: 'zoom', step: -1 },
      { kind: 'center', position: [23.5, 60.1], zoom: 9, exactZoom: false },
      { kind: 'center', position: [23.5, 60.1], zoom: 7, exactZoom: true }
    ]);
  });
});

describe('SplitViewService: the pointer over the second pane', () => {
  it('passes it on for the position readout', () => {
    const split = new SplitViewService();
    const seen: SecondaryPointer[] = [];
    split.pointer$.subscribe((pointer) => seen.push(pointer));

    split.forwardPointer([23.5, 60.1], 'touch');

    expect(seen).toEqual([{ lonlat: [23.5, 60.1], pointerType: 'touch' }]);
  });
});

describe('SplitViewService: what the second pane shows', () => {
  const ppi = { extension: 'radar-plugin', panel: 'ppi' };
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('opens the split view with the chosen panel', () => {
    const split = new SplitViewService();
    split.show(ppi);
    expect(split.enabled()).toBe(true);
    expect(split.pane()).toEqual(ppi);
  });

  it('switches an open split view between a panel and a second chart', () => {
    const split = new SplitViewService();
    split.show(ppi);
    split.show(null);
    expect(split.enabled()).toBe(true);
    expect(split.pane()).toBeNull();
  });

  it('remembers the choice for the next time the split view opens', () => {
    const split = new SplitViewService();
    split.show(ppi);
    split.close();
    expect(split.enabled()).toBe(false);

    const reloaded = new SplitViewService();
    expect(reloaded.pane()).toEqual(ppi);
    reloaded.toggle();
    expect(reloaded.pane()).toEqual(ppi);
  });
});

describe('SplitViewService: swapping sides', () => {
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('puts the second pane on the other side and back, and remembers it', () => {
    const split = new SplitViewService();
    expect(split.swapped()).toBe(false);
    split.swapSides();
    expect(split.swapped()).toBe(true);
    expect(new SplitViewService().swapped()).toBe(true);
    split.swapSides();
    expect(split.swapped()).toBe(false);
  });

  it('keeps the sides while the divider is dragged, from the menu too', () => {
    const split = new SplitViewService();
    split.holdDivider(true);
    split.swapSides();
    expect(split.swapped()).toBe(false);
    split.holdDivider(false);
    split.swapSides();
    expect(split.swapped()).toBe(true);
  });
});

describe('SplitViewService: syncing the charts', () => {
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it('syncs the charts and back, and remembers it', () => {
    const split = new SplitViewService();
    expect(split.synced()).toBe(false);
    split.toggleSync();
    expect(split.synced()).toBe(true);
    expect(new SplitViewService().synced()).toBe(true);
    split.toggleSync();
    expect(split.synced()).toBe(false);
  });

  it('gives the shared buttons to the main chart while synced', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setSecondaryMap(new OlMap());
    expect(split.secondaryActive()).toBe(true);

    split.toggleSync();
    expect(split.secondaryActive()).toBe(false);
    split.activate('secondary');
    expect(split.secondaryActive()).toBe(false);

    split.toggleSync();
    expect(split.secondaryActive()).toBe(true);
  });

  it('passes a pan or zoom of the synced second chart on to the main chart', () => {
    const split = new SplitViewService();
    const pans = vi.fn();
    const zooms = vi.fn();
    split.syncedPans$.subscribe(pans);
    split.syncedZooms$.subscribe(zooms);

    split.panSynced();
    split.zoomSynced(-1);

    expect(pans).toHaveBeenCalledTimes(1);
    expect(zooms).toHaveBeenCalledWith(-1);
  });
});

describe("SplitViewService: the second chart's charts", () => {
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));

  it("shows the main chart's charts until it is given its own", () => {
    const split = new SplitViewService();
    split.toggle();
    expect(split.secondaryCharts()).toBeUndefined();

    split.setCharts(['openseamap']);
    expect(split.secondaryCharts()).toEqual(['openseamap']);
    expect(split.ownCharts()).toBe(true);

    split.setCharts(null);
    expect(split.secondaryCharts()).toBeNull();

    split.sameChartsAsMain();
    expect(split.secondaryCharts()).toBeUndefined();
    expect(split.ownCharts()).toBe(false);
  });

  it('remembers its own charts', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setCharts(['openseamap']);
    split.flush();
    expect(new SplitViewService().secondaryCharts()).toEqual(['openseamap']);
  });

  it('has none while closed or showing an extension panel, and keeps them for later', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setCharts(['openseamap']);

    split.show({ extension: 'radar-plugin', panel: 'ppi' });
    expect(split.secondaryCharts()).toBeUndefined();
    split.show(null);
    expect(split.secondaryCharts()).toEqual(['openseamap']);

    split.close();
    expect(split.secondaryCharts()).toBeUndefined();
    split.toggle();
    expect(split.secondaryCharts()).toEqual(['openseamap']);
  });

  it('has them on the second chart shown when a chosen panel is no longer offered', () => {
    const split = new SplitViewService();
    split.toggle();
    split.setCharts(['openseamap']);
    split.show({ extension: 'radar-plugin', panel: 'ppi' });

    split.setSecondaryMap(new OlMap());

    expect(split.secondaryCharts()).toEqual(['openseamap']);
  });

  it('lets the chart list act on the second chart pressed last, synced or not', () => {
    const split = new SplitViewService();
    split.toggle();
    expect(split.chartListOnSecondary()).toBe(false);
    split.setSecondaryMap(new OlMap());
    expect(split.chartListOnSecondary()).toBe(true);

    split.toggleSync();
    expect(split.chartListOnSecondary()).toBe(true);
    split.activate('main');
    expect(split.chartListOnSecondary()).toBe(false);
    split.activate('secondary');
    expect(split.chartListOnSecondary()).toBe(true);

    split.close();
    split.setSecondaryMap(null);
    expect(split.chartListOnSecondary()).toBe(false);
  });
});

describe('SplitViewService: layout and saving', () => {
  const stored = () =>
    JSON.parse(localStorage.getItem(SPLIT_VIEW_STORAGE_KEY) ?? 'null');
  beforeEach(() => localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY));
  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY);
  });

  it('stacks the panes when the panel is taller than it is wide', () => {
    const split = new SplitViewService();
    split.setPanelSize(1280, 720);
    expect(split.stacked()).toBe(false);
    split.setPanelSize(390, 760);
    expect(split.stacked()).toBe(true);
  });

  it('keeps a pane from collapsing on a small panel', () => {
    const split = new SplitViewService();
    split.setRatio(0.7);
    split.setPanelSize(560, 340);

    expect(split.ratio()).toBe(0.7);
    expect((1 - split.shownRatio()) * 560).toBeCloseTo(MIN_PANE_PX);
  });

  it('tells the divider how far it can go on the panel it has', () => {
    const split = new SplitViewService();
    expect(split.shownRange()).toEqual({ min: 0.3, max: 0.7 });

    // 560 px: each pane keeps its 200 px.
    split.setPanelSize(560, 340);
    expect(split.shownRange().min * 560).toBeCloseTo(MIN_PANE_PX);
    expect((1 - split.shownRange().max) * 560).toBeCloseTo(MIN_PANE_PX);
  });

  it("measures the divider's reach along the height once the panes stack", () => {
    const split = new SplitViewService();
    split.setPanelSize(390, 560);

    expect(split.shownRange().min * 560).toBeCloseTo(MIN_PANE_PX);
    expect((1 - split.shownRange().max) * 560).toBeCloseTo(MIN_PANE_PX);
  });

  it('leaves a phone the divider to drag', () => {
    // A phone held upright, in a browser: about 390 x 664.
    const split = new SplitViewService();
    split.setPanelSize(390, 664);

    split.setRatio(0.3);
    const top = split.shownRatio();
    split.setRatio(0.7);
    const bottom = split.shownRatio();

    expect(bottom - top).toBeGreaterThan(0.35);
  });

  it('saves the divider as soon as it is set', () => {
    const split = new SplitViewService();

    split.setRatio(0.4);

    expect(stored().ratio).toBe(0.4);
  });

  it('writes a view still waiting to be saved when told to', () => {
    vi.useFakeTimers();
    const split = new SplitViewService();
    split.flush();
    expect(stored()).toBeNull();

    split.rememberView(11, [23.5, 60.1]);
    split.flush();

    expect(stored()).toMatchObject({ zoom: 11, center: [23.5, 60.1] });
  });

  it('saves where a pane following the vessel was when it stops following', () => {
    const split = new SplitViewService();
    split.setFollow(true);
    // Fixes move the pane; its centre is kept, not written each time.
    split.rememberView(12, [23.5, 60.1], false);
    split.rememberView(12, [23.6, 60.2], false);
    expect(stored().center).toBeNull();

    split.setFollow(false);
    split.toggle();

    // Opened again, it is where following stopped.
    expect(new SplitViewService().lastView()).toEqual({
      zoom: 12,
      center: [23.6, 60.2]
    });
  });

  it('saves the pane view once its moves settle', () => {
    vi.useFakeTimers();
    const split = new SplitViewService();
    split.rememberView(11, [23.5, 60.1]);
    split.rememberView(12, [23.6, 60.1]);
    expect(stored()).toBeNull();

    vi.advanceTimersByTime(600);

    expect(stored().zoom).toBe(12);
  });
});
