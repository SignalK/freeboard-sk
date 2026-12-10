import { describe, it, expect, vi } from 'vitest';
import { signal } from '@angular/core';
import { SKResourceService } from './resources.service';
import { FBChart, FBCharts } from 'src/app/types';
import { SKChart } from './resource-classes';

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

  it('keep both of two toggles made while the charts are listed', async () => {
    const { svc } = service(undefined, null);
    const own = signal<string[] | null | undefined>(undefined);
    Object.assign(svc as unknown as Record<string, unknown>, {
      splitView: {
        secondaryCharts: own,
        setCharts: (chosen: string[] | null) => own.set(chosen)
      }
    });

    await Promise.all([
      svc.secondaryChartSelected('a'),
      svc.secondaryChartSelected('b')
    ]);

    expect(own()).toEqual([]);
  });

  it("toggle within the second chart's own", async () => {
    const { svc, setCharts } = service(['a', 'b'], ['a']);
    await svc.secondaryChartSelected(['b']);
    expect(setCharts).toHaveBeenCalledWith(['a']);
  });
});

describe('a chart only the second chart shows', () => {
  const T0 = '2026-09-18T12:00:00.000Z';
  const T1 = '2026-09-18T12:05:00.000Z';
  const radar = (): FBChart => [
    'radar',
    new SKChart({
      name: 'Radar',
      url: 'http://r/{z}/{x}/{y}.png',
      time: {
        url: 'http://r/{z}/{x}/{y}.png?t={time}',
        current: true,
        from: T0,
        to: T1,
        step: 300000
      }
    }),
    false
  ];

  const withRadarOnTheRight = () => {
    const s = service(['radar'], ['a']);
    const internals = s.svc as unknown as {
      chartCacheSignal: { set: (c: FBCharts) => void };
      secondaryChartList: { set: (c: FBCharts) => void };
      listChartsFromServer: () => Promise<FBCharts>;
    };
    internals.chartCacheSignal.set([chart('a')]);
    internals.secondaryChartList.set([radar()]);
    internals.listChartsFromServer = async () => [chart('a'), radar()];
    const shown = () => s.secondaryList().find((c) => c[0] === 'radar')?.[1];
    return { ...s, shown };
  };

  it('takes opacity, image adjustment and minimum zoom on the second chart', () => {
    const { svc, shown } = withRadarOnTheRight();
    svc.chartSetOpacity('radar', 0.4);
    svc.chartSetImageAdjustment('radar', { brightness: 1.2, contrast: 1 });
    svc.chartSetDisplayMinZoom('radar', 9);
    expect(shown()?.defaultOpacity).toBe(0.4);
    expect(shown()?.imageAdjustment).toEqual({ brightness: 1.2, contrast: 1 });
    expect(shown()?.displayMinZoom).toBe(9);
  });

  it('is shown at the instant set, and keeps it when listed again', async () => {
    const { svc, shown } = withRadarOnTheRight();
    svc.chartSetTime('radar', T0);
    expect(shown()?.timeValue).toBe(T0);

    await svc.refreshCharts();
    await settle();
    expect(shown()?.timeValue).toBe(T0);
  });

  // Both charts draw one layer per chart, so it shows one instant on both.
  describe('also on the main chart', () => {
    const at = (time: string, selected = true): FBChart => {
      const c = radar();
      c[1].timeValue = time;
      c[2] = selected;
      return c;
    };
    const internals = (svc: SKResourceService) =>
      svc as unknown as {
        chartCacheSignal: { (): FBCharts; set: (c: FBCharts) => void };
        secondaryChartList: { (): FBCharts; set: (c: FBCharts) => void };
        hiddenChartInstants: Map<string, string>;
        listChartsFromServer: () => Promise<FBCharts>;
        refreshSecondaryCharts: () => Promise<void>;
      };
    const instant = (list: FBCharts) =>
      list.find((c) => c[0] === 'radar')?.[1].timeValue;

    it('takes the instant the main chart shows it at', async () => {
      const { svc } = service(['radar'], ['radar']);
      const s = internals(svc);
      s.chartCacheSignal.set([at(T0)]);
      s.listChartsFromServer = async () => [radar()];

      await s.refreshSecondaryCharts();

      expect(instant(s.secondaryChartList())).toBe(T0);
    });

    it('keeps it when the main chart stops showing it', async () => {
      const { svc } = service(['radar'], ['a']);
      const s = internals(svc);
      s.chartCacheSignal.set([chart('a'), at(T0)]);
      s.secondaryChartList.set([at(T0)]);
      s.listChartsFromServer = async () => [chart('a'), radar()];

      await svc.refreshCharts();
      await settle();

      expect(instant(s.secondaryChartList())).toBe(T0);
      expect(s.hiddenChartInstants.has('radar')).toBe(false);
    });

    it('gives it to the main chart taking it up', async () => {
      const { svc } = service(['radar'], ['a', 'radar']);
      const s = internals(svc);
      s.chartCacheSignal.set([chart('a')]);
      s.secondaryChartList.set([at(T1)]);
      const shown = radar();
      shown[2] = true;
      s.listChartsFromServer = async () => [chart('a'), shown];

      await svc.refreshCharts();

      expect(instant(s.chartCacheSignal())).toBe(T1);
    });

    it('takes the instant it shows there when ticked on the main chart', () => {
      const { svc } = service(['radar'], ['a']);
      const s = internals(svc);
      Object.assign(s, { selectionIsFiltered: () => false });
      s.chartCacheSignal.set([chart('a')]);
      s.secondaryChartList.set([at(T0)]);

      svc.chartAdd([radar()]);

      expect(instant(s.chartCacheSignal())).toBe(T0);
    });

    it('holds it as neither chart shows it any more', async () => {
      const own: { ids: string[] | undefined } = { ids: ['radar'] };
      const { svc } = service(['radar'], ['a', 'radar']);
      const s = internals(svc);
      Object.assign(s, {
        splitView: { secondaryCharts: () => own.ids, setCharts: vi.fn() },
        selectionRemove: vi.fn(),
        selectionIsFiltered: () => false
      });
      s.chartCacheSignal.set([chart('a'), at(T0)]);
      s.secondaryChartList.set([at(T0)]);

      svc.chartRemove(['radar']);
      expect(s.hiddenChartInstants.has('radar')).toBe(false);

      own.ids = undefined;
      await s.refreshSecondaryCharts();
      expect(s.hiddenChartInstants.get('radar')).toBe(T0);

      svc.chartAdd([radar()]);
      expect(instant(s.chartCacheSignal())).toBe(T0);
    });

    it('holds it as the second chart drops it from its own', async () => {
      const own: { ids: string[] | undefined } = { ids: ['radar'] };
      const { svc } = service(['radar'], ['a']);
      const s = internals(svc);
      Object.assign(s, {
        splitView: { secondaryCharts: () => own.ids, setCharts: vi.fn() }
      });
      s.chartCacheSignal.set([chart('a')]);
      s.secondaryChartList.set([at(T0)]);
      s.listChartsFromServer = async () => [chart('a'), radar()];

      own.ids = ['a'];
      await s.refreshSecondaryCharts();

      expect(s.hiddenChartInstants.get('radar')).toBe(T0);
    });
  });
});
