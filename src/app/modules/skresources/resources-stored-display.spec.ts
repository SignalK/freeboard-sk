import { describe, it, expect, vi } from 'vitest';
import { signal } from '@angular/core';
import { SKResourceService } from './resources.service';
import {
  FBChart,
  FBRegion,
  FBRegions
} from 'src/app/types/resources/freeboard';

/**
 * `showStored` / `hideStored` back the plotter-extension `resources.show` /
 * `resources.hide` methods for routes and regions. They change the selection
 * the resource lists change, so a hide survives a refresh even from the
 * default unfiltered ("show all") state, and a show accepts an id the cache
 * has not fetched yet (a resource an extension has just created). Waypoints
 * use their own display flag instead (resources-waypoint-display.spec).
 *
 * Run on a bare prototype with a mock app and stubbed refreshes, as
 * resources-route-hide.spec does — no Angular DI.
 */
const region = (id: string): FBRegion => [id, {}, true] as unknown as FBRegion;

function svc(selection: string[] | null, cache: string[]) {
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const refreshRegions = vi.fn(async () => undefined);
  Object.assign(s as unknown as Record<string, unknown>, {
    app: {
      config: { selections: { regions: selection } },
      saveConfig: (): void => undefined
    },
    regionCacheSignal: signal<FBRegions>(cache.map(region)),
    refreshRegions
  });
  const state = s as unknown as {
    app: { config: { selections: { regions: string[] | null } } };
    regionCacheSignal: () => FBRegions;
  };
  return {
    s,
    refreshRegions,
    selection: () => state.app.config.selections.regions,
    cacheIds: () => state.regionCacheSignal().map((w) => w[0])
  };
}

describe('SKResourceService.showStored', () => {
  it('adds ids, including unfetched ones, to a filtered selection and refreshes', async () => {
    const t = svc(['r1'], ['r1']);
    await t.s.showStored('regions', ['r2', 'new']);
    expect(t.selection()).toEqual(['r1', 'r2', 'new']);
    expect(t.refreshRegions).toHaveBeenCalledOnce();
  });

  it('leaves an unfiltered collection unfiltered', async () => {
    const t = svc(null, ['r1', 'r2']);
    await t.s.showStored('regions', ['r2']);
    expect(t.selection()).toBeNull();
    expect(t.refreshRegions).toHaveBeenCalledOnce();
  });
});

describe('SKResourceService.hideStored', () => {
  it('materialises an unfiltered collection, minus the hidden ids', () => {
    const t = svc(null, ['r1', 'r2', 'r3']);
    t.s.hideStored('regions', ['r2']);
    expect(t.selection()).toEqual(['r1', 'r3']);
    expect(t.cacheIds()).toEqual(['r1', 'r3']);
  });

  it('removes the ids from a filtered selection', () => {
    const t = svc(['r1', 'r2'], ['r1', 'r2']);
    t.s.hideStored('regions', ['r1', 'gone']);
    expect(t.selection()).toEqual(['r2']);
    expect(t.cacheIds()).toEqual(['r2']);
  });

  it('keeps an unfiltered collection unfiltered when none of the ids is shown', () => {
    // Materialising here would freeze the shown set and hide every region
    // created afterwards.
    const t = svc(null, ['r1', 'r2']);
    t.s.hideStored('regions', ['unknown']);
    expect(t.selection()).toBeNull();
    expect(t.cacheIds()).toEqual(['r1', 'r2']);
  });
});

describe('SKResourceService.setAllStoredVisible', () => {
  it('shows every region by unfiltering, and none by clearing', async () => {
    const t = svc(['r1'], ['r1']);
    await t.s.setAllStoredVisible('regions', true);
    expect(t.selection()).toBeNull();
    expect(t.refreshRegions).toHaveBeenCalledOnce();

    await t.s.setAllStoredVisible('regions', false);
    expect(t.selection()).toEqual([]);
    expect(t.cacheIds()).toEqual([]);
  });
});

describe('SKResourceService.setChartsVisibility with an unlisted id', () => {
  // resources.show accepts a chart id the server list does not have yet (a
  // chart just created). It must not count towards "every chart is shown".
  const chart = (id: string, shown: boolean) =>
    [id, {}, shown] as unknown as FBChart;

  function charts(selection: string[] | null) {
    const s = Object.create(SKResourceService.prototype) as SKResourceService;
    Object.assign(s as unknown as Record<string, unknown>, {
      app: {
        config: { selections: { charts: selection } },
        saveConfig: (): void => undefined,
        debug: (): void => undefined
      },
      listChartsFromServer: async () => [
        chart('osm', true),
        chart('A', true),
        chart('B', false)
      ],
      appendOSM: (list: unknown) => list,
      refreshCharts: async () => undefined
    });
    return {
      s,
      selection: () =>
        (
          s as unknown as {
            app: { config: { selections: { charts: string[] | null } } };
          }
        ).app.config.selections.charts
    };
  }

  it('keeps a chart the user hid hidden', async () => {
    const t = charts(['osm', 'A']);
    await t.s.setChartsVisibility(['C'], true);
    expect(t.selection()).toEqual(['osm', 'A', 'C']);
  });

  it('still returns to show-all once every listed chart is shown', async () => {
    const t = charts(['osm', 'A']);
    await t.s.setChartsVisibility(['B'], true);
    expect(t.selection()).toBeNull();
  });
});

describe('SKResourceService.setAllChartsVisible', () => {
  const chart = (id: string, shown: boolean) =>
    [id, {}, shown] as unknown as FBChart;

  function charts(selection: string[] | null, shown: boolean[]) {
    const s = Object.create(SKResourceService.prototype) as SKResourceService;
    const list = ['osm', 'A', 'B'].map((id, i) => chart(id, shown[i]));
    const app = {
      config: { selections: { charts: selection } },
      saveConfig: (): void => undefined,
      debug: (): void => undefined
    };
    const refreshCharts = vi.fn(async () => undefined);
    Object.assign(s as unknown as Record<string, unknown>, {
      app,
      chartsForHostApi: async () => list,
      listChartsFromServer: async () => list,
      appendOSM: (l: unknown) => l,
      refreshCharts
    });
    return { s, refreshCharts, selection: () => app.config.selections.charts };
  }

  it('makes show all a standing choice when every chart is already shown', async () => {
    // A resource group listed every chart: nothing changes, but a chart
    // added later must still be shown.
    const t = charts(['osm', 'A', 'B'], [true, true, true]);
    await t.s.setAllChartsVisible(true);
    expect(t.selection()).toBeNull();
    expect(t.refreshCharts).toHaveBeenCalled();
  });

  it('hides every chart', async () => {
    const t = charts(null, [true, true, false]);
    await t.s.setAllChartsVisible(false);
    expect(t.selection()).toEqual([]);
  });
});
