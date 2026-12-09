import { describe, expect, it } from 'vitest';
import {
  activeZoom,
  chartOffset,
  clampRatio,
  DEFAULT_SPLIT_VIEW,
  fitRatio,
  gateZoom,
  paneFrameKey,
  paneInset,
  panePlace,
  paneStatusBarLift,
  dividerAt,
  parseSplitViewState,
  ratioFromPointer,
  resolvePane,
  SPLIT_RATIO_MAX,
  SPLIT_RATIO_MIN,
  viewFootprint,
  sameCharts
} from './split-view';

describe('clampRatio', () => {
  it('keeps a ratio inside the allowed range', () => {
    expect(clampRatio(0.5)).toBe(0.5);
    expect(clampRatio(0.05)).toBe(SPLIT_RATIO_MIN);
    expect(clampRatio(0.99)).toBe(SPLIT_RATIO_MAX);
  });

  it('falls back to the default for a non-number', () => {
    expect(clampRatio(NaN)).toBe(DEFAULT_SPLIT_VIEW.ratio);
    expect(clampRatio(Infinity)).toBe(DEFAULT_SPLIT_VIEW.ratio);
  });
});

describe('ratioFromPointer', () => {
  const rect = { left: 100, top: 50, width: 1000, height: 600 };

  it('measures across the panel when the panes are side by side', () => {
    expect(ratioFromPointer(rect, 600, 999, false)).toBe(0.5);
  });

  it('measures down the panel when the panes are stacked', () => {
    expect(ratioFromPointer(rect, 999, 290, true)).toBeCloseTo(0.4);
  });

  it('gives no ratio while the panel has no size along the divider axis', () => {
    expect(ratioFromPointer({ ...rect, width: 0 }, 600, 290, false)).toBeNull();
    expect(ratioFromPointer({ ...rect, height: 0 }, 600, 290, true)).toBeNull();
    // only the axis the divider moves along matters
    expect(ratioFromPointer({ ...rect, height: 0 }, 600, 999, false)).toBe(0.5);
  });

  it('never lets either pane collapse', () => {
    expect(ratioFromPointer(rect, 100, 0, false)).toBe(SPLIT_RATIO_MIN);
    expect(ratioFromPointer(rect, 1100, 0, false)).toBe(SPLIT_RATIO_MAX);
  });
});

describe('ratioFromPointer with the sides swapped', () => {
  const rect = { left: 100, top: 50, width: 1000, height: 600 };

  it('measures the main chart from the far edge', () => {
    expect(ratioFromPointer(rect, 500, 0, false, true)).toBeCloseTo(0.6);
    expect(ratioFromPointer(rect, 0, 290, true, true)).toBeCloseTo(0.6);
  });
});

describe('dividerAt', () => {
  it('puts the divider at the main chart share, or across from it when swapped', () => {
    expect(dividerAt(0.6, false)).toBe(0.6);
    expect(dividerAt(0.6, true)).toBeCloseTo(0.4);
  });
});

describe('fitRatio', () => {
  it('keeps a ratio that leaves both panes room', () => {
    expect(fitRatio(0.6, 1200, 340)).toBe(0.6);
  });

  it('moves the divider in so neither pane is too narrow', () => {
    // 844 px landscape phone: 0.7 would leave the second pane 253 px.
    expect(fitRatio(0.7, 844, 340) * 844).toBeCloseTo(844 - 340);
    expect(fitRatio(0.3, 844, 340) * 844).toBeCloseTo(340);
  });

  it('shares a panel too small for two full panes equally', () => {
    expect(fitRatio(0.7, 600, 340)).toBe(0.5);
  });

  it('leaves the ratio alone before the panel has a size', () => {
    expect(fitRatio(0.7, 0, 340)).toBe(0.7);
  });
});

describe('parseSplitViewState', () => {
  it('returns the defaults when nothing is stored', () => {
    expect(parseSplitViewState(null)).toEqual(DEFAULT_SPLIT_VIEW);
  });

  it('returns the defaults for a corrupt entry', () => {
    expect(parseSplitViewState('{not json')).toEqual(DEFAULT_SPLIT_VIEW);
    expect(parseSplitViewState('42')).toEqual(DEFAULT_SPLIT_VIEW);
  });

  it('restores a stored state', () => {
    const stored = {
      enabled: true,
      ratio: 0.45,
      northUp: false,
      follow: true,
      zoom: 9.5,
      center: [22.1, 60.2],
      pane: { extension: 'radar-plugin', panel: 'ppi' },
      swapped: true,
      synced: true,
      ownCharts: true,
      charts: ['openseamap', 'chart-1']
    };
    expect(parseSplitViewState(JSON.stringify(stored))).toEqual(stored);
  });

  it('replaces each malformed field with its default, keeping the rest', () => {
    const state = parseSplitViewState(
      JSON.stringify({
        enabled: 'yes',
        ratio: 2,
        northUp: false,
        zoom: 'far',
        center: [22.1],
        synced: 'on',
        ownCharts: 1,
        charts: 'openseamap'
      })
    );
    expect(state).toEqual({
      ...DEFAULT_SPLIT_VIEW,
      ratio: SPLIT_RATIO_MAX,
      northUp: false
    });
  });

  it('keeps only the ids of a stored chart choice', () => {
    expect(
      parseSplitViewState(JSON.stringify({ charts: ['a', 3, null, 'b'] }))
        .charts
    ).toEqual(['a', 'b']);
  });

  it('shows a second chart for a malformed stored pane', () => {
    for (const pane of ['ppi', { extension: 'radar-plugin' }, { panel: 3 }]) {
      expect(parseSplitViewState(JSON.stringify({ pane })).pane).toBeNull();
    }
  });

  it('rejects a stored centre outside the world', () => {
    expect(
      parseSplitViewState(JSON.stringify({ center: [23.5, 91] })).center
    ).toBeNull();
    expect(
      parseSplitViewState(JSON.stringify({ center: [197, 60] })).center
    ).toBeNull();
  });

  it('drops anything after lon/lat from a stored centre', () => {
    const state = parseSplitViewState(
      JSON.stringify({ center: [22.1, 60.2, 15] })
    );
    expect(state.center).toEqual([22.1, 60.2]);
  });
});

describe('viewFootprint', () => {
  // A map showing [0, 0]..[200, 100] in render space, 2 units per pixel.
  const map = (size: number[] | undefined, rendered = true) => ({
    getSize: () => size,
    getCoordinateFromPixel: (p: number[]) =>
      rendered ? [p[0] * 2, 100 - p[1] * 2] : null
  });

  it('outlines the viewport as a closed ring, corner by corner', () => {
    expect(viewFootprint(map([100, 50]))).toEqual([
      [0, 100],
      [200, 100],
      [200, 0],
      [0, 0],
      [0, 100]
    ]);
  });

  it('is null before the map has a size', () => {
    expect(viewFootprint(map(undefined))).toBeNull();
    expect(viewFootprint(map([0, 50]))).toBeNull();
  });

  it('is null before the map has rendered', () => {
    expect(viewFootprint(map([100, 50], false))).toBeNull();
  });
});

describe('gateZoom', () => {
  it('is the closer in of the two charts', () => {
    expect(gateZoom(10, 13)).toBe(13);
    expect(gateZoom(12, 9)).toBe(12);
  });

  it("is the main chart's with the second pane closed", () => {
    expect(gateZoom(10, null)).toBe(10);
  });
});

describe('activeZoom', () => {
  it("is the second pane's while it is the active one", () => {
    expect(activeZoom(10, 13, true)).toBe(13);
  });

  it("is the main chart's while that is the active one", () => {
    expect(activeZoom(10, 13, false)).toBe(10);
  });

  it("is the main chart's until the pane has reported its zoom", () => {
    expect(activeZoom(10, null, true)).toBe(10);
  });
});

describe('paneStatusBarLift', () => {
  // The room a bottom-centre widget needs; 0 with none on screen.
  const WIDGET = 60;

  it('clears the widgets with the chart not split', () => {
    expect(paneStatusBarLift(WIDGET, false, false, false)).toBe(WIDGET);
    expect(paneStatusBarLift(WIDGET, false, true, false)).toBe(WIDGET);
  });

  it('clears the widgets side by side, whichever pane is active', () => {
    expect(paneStatusBarLift(WIDGET, true, false, false)).toBe(WIDGET);
    expect(paneStatusBarLift(WIDGET, true, false, true)).toBe(WIDGET);
  });

  it('clears the widgets stacked, in the second pane', () => {
    expect(paneStatusBarLift(WIDGET, true, true, true)).toBe(WIDGET);
  });

  it('needs no room stacked, in the main chart above the second pane', () => {
    expect(paneStatusBarLift(WIDGET, true, true, false)).toBe(0);
  });

  it('needs no room with no widget along the bottom', () => {
    expect(paneStatusBarLift(0, true, true, true)).toBe(0);
    expect(paneStatusBarLift(0, false, false, false)).toBe(0);
  });
});

describe('paneInset', () => {
  it('keeps a page beside the chart clear of the right toolbar', () => {
    expect(paneInset(54, false)).toEqual({ left: 0, right: 54 });
  });

  it('keeps a page below the chart clear of both toolbars', () => {
    expect(paneInset(54, true)).toEqual({ left: 54, right: 54 });
    expect(paneInset(54, true, true)).toEqual({ left: 54, right: 54 });
  });

  it('keeps a page left of the chart clear of the left toolbar', () => {
    expect(paneInset(54, false, true)).toEqual({ left: 54, right: 0 });
  });
});

describe('resolvePane', () => {
  const ppi = {
    extension: 'radar-plugin',
    extensionName: 'Radar',
    panel: { id: 'ppi', title: 'Radar', type: 'iframe' as const, url: '/r' }
  };

  it('finds the chosen panel among those offered', () => {
    expect(
      resolvePane({ extension: 'radar-plugin', panel: 'ppi' }, [ppi])
    ).toBe(ppi);
  });

  it('shows a second chart while the chosen panel is not offered', () => {
    expect(resolvePane({ extension: 'radar-plugin', panel: 'ppi' }, [])).toBe(
      null
    );
    expect(resolvePane({ extension: 'other', panel: 'ppi' }, [ppi])).toBe(null);
    expect(resolvePane(null, [ppi])).toBe(null);
  });
});

describe('paneFrameKey', () => {
  const ppi = {
    extension: 'radar-plugin',
    extensionName: 'Radar',
    panel: { id: 'ppi', title: 'Radar', type: 'iframe' as const, url: '/r' }
  };

  it('keeps the page loaded while panel and page stay the same', () => {
    expect(
      paneFrameKey({
        ...ppi,
        extensionName: 'Radar 2',
        panel: { ...ppi.panel, title: 'PPI' }
      })
    ).toBe(paneFrameKey(ppi));
  });

  it('loads the page again when the manifest names another page', () => {
    expect(
      paneFrameKey({ ...ppi, panel: { ...ppi.panel, url: '/r2' } })
    ).not.toBe(paneFrameKey(ppi));
  });
});

describe('chartOffset', () => {
  it('is nothing while the chart starts the panel', () => {
    expect(chartOffset({ left: 0, top: 0 }, { left: 0, top: 0 })).toEqual({
      left: 0,
      top: 0
    });
  });

  it('measures from the panel to the chart, wherever the panel is', () => {
    expect(
      chartOffset({ left: 40, top: 10 }, { left: 680.4, top: 10 })
    ).toEqual({ left: 640, top: 0 });
    expect(chartOffset({ left: 0, top: 10 }, { left: 0, top: 418.6 })).toEqual({
      left: 0,
      top: 409
    });
  });
});

describe('sameCharts', () => {
  it('compares chart choices by their ids, in order', () => {
    expect(sameCharts(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameCharts(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameCharts(['a'], ['a', 'b'])).toBe(false);
  });

  it("tells every chart and the main chart's charts apart", () => {
    expect(sameCharts(null, null)).toBe(true);
    expect(sameCharts(undefined, undefined)).toBe(true);
    expect(sameCharts(null, undefined)).toBe(false);
    expect(sameCharts(null, [])).toBe(false);
  });
});

describe('panePlace', () => {
  it('puts the main chart left (top) and the second pane right (bottom)', () => {
    expect(panePlace(false, false, false)).toBe('left side');
    expect(panePlace(true, false, false)).toBe('right side');
    expect(panePlace(false, true, false)).toBe('top');
    expect(panePlace(true, true, false)).toBe('bottom');
  });

  it('follows a swap of the sides', () => {
    expect(panePlace(false, false, true)).toBe('right side');
    expect(panePlace(true, false, true)).toBe('left side');
    expect(panePlace(false, true, true)).toBe('bottom');
    expect(panePlace(true, true, true)).toBe('top');
  });
});
