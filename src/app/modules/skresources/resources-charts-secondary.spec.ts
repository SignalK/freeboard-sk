import { describe, it, expect, vi } from 'vitest';
import { signal } from '@angular/core';
import { SKResourceService } from './resources.service';
import { FBChart, FBCharts } from 'src/app/types';

/**
 * The split view's second chart with charts of its own. Exercised on a bare
 * prototype instance with stand-ins, as the other chart specs do: class field
 * initialisers don't run under `Object.create`, so the signals are supplied.
 */
const chart = (id: string) => [id, { scale: 0 }, true] as unknown as FBChart;
const ids = (charts: FBCharts) => charts.map((c) => c[0]);

function service(own: string[] | null | undefined, main: string[] | null) {
  const svc = Object.create(SKResourceService.prototype) as SKResourceService;
  const setCharts = vi.fn();
  Object.assign(svc as unknown as Record<string, unknown>, {
    app: {
      config: { selections: { charts: main, chartOrder: [] } },
      uiConfig: () => ({ mapConstrainZoom: false }),
      MAP_ZOOM_EXTENT: { min: 2, max: 28 },
      debug: (): void => undefined
    },
    splitView: { secondaryCharts: () => own, setCharts },
    chartCacheSignal: signal<FBCharts>([]),
    secondaryChartList: signal<FBCharts>([]),
    secondaryChartsFetch: 0,
    hiddenChartInstants: new Map(),
    listChartsFromServer: vi.fn(async () => [chart('a'), chart('b')]),
    appendOSM: (l: FBCharts) => l,
    sortByScaleDesc: (l: FBCharts) => l,
    arrangeChartLayers: (l: FBCharts) => l,
    migrateAdoptedOverlays: (): void => undefined
  });
  const list = () =>
    (svc as unknown as { secondaryChartList: () => FBCharts })
      .secondaryChartList;
  return { svc, setCharts, secondaryList: () => list()() };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the split view's second chart's own charts", () => {
  it('are listed again whenever the main chart lists its charts', async () => {
    // The first listing, made as the app starts, can come before the server
    // connection and never return.
    const { svc, secondaryList } = service(['b'], null);

    await svc.refreshCharts();
    await settle();

    expect(ids(secondaryList())).toEqual(['b']);
  });

  it('are every chart when chosen as all', async () => {
    const { svc, secondaryList } = service(null, null);
    await svc.refreshCharts();
    await settle();
    expect(ids(secondaryList())).toEqual(['a', 'b']);
  });

  it("are none while the second chart shows the main chart's", async () => {
    const { svc, secondaryList } = service(undefined, null);
    await svc.refreshCharts();
    await settle();
    expect(secondaryList()).toEqual([]);
  });

  it("start from the main chart's when a chart is first toggled there", async () => {
    const { svc, setCharts } = service(undefined, ['a']);
    await svc.secondaryChartSelected('b');
    expect(setCharts).toHaveBeenCalledWith(['a', 'b']);
  });

  it('start from every chart when the main chart shows all', async () => {
    const { svc, setCharts } = service(undefined, null);
    await svc.secondaryChartSelected('a');
    expect(setCharts).toHaveBeenCalledWith(['b']);
  });

  it("toggle within the second chart's own", async () => {
    const { svc, setCharts } = service(['a', 'b'], ['a']);
    await svc.secondaryChartSelected(['b']);
    expect(setCharts).toHaveBeenCalledWith(['a']);
  });
});
