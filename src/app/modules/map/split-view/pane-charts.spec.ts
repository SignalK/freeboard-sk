import { describe, expect, it } from 'vitest';
import TileLayer from 'ol/layer/Tile';
import { SKChart } from 'src/app/modules/skresources/resource-classes';
import { FBChart } from 'src/app/types';
import { TWIN_VISIBLE } from '../ol/lib/util';
import {
  chartPlacement,
  placeChartLayers,
  withSecondaryCharts
} from './pane-charts';

const chart = (id: string): FBChart => [id, new SKChart({ name: id }), true];

const layer = (id?: string) => {
  const l = new TileLayer();
  if (id) {
    l.set('id', id);
  }
  return l;
};

describe('placeChartLayers', () => {
  it('shows each chart on the panes that show it', () => {
    const both = layer('both');
    const mainOnly = layer('main-only');
    const secondOnly = layer('second-only');
    placeChartLayers(
      [both, mainOnly, secondOnly],
      chartPlacement(
        [chart('both'), chart('main-only'), chart('second-only')],
        [chart('both'), chart('main-only')],
        new Set(['both', 'second-only'])
      )
    );
    expect([both, mainOnly, secondOnly].map((l) => l.getVisible())).toEqual([
      true,
      true,
      false
    ]);
    expect(
      [both, mainOnly, secondOnly].map((l) => l.get(TWIN_VISIBLE))
    ).toEqual([true, false, true]);
  });

  it("shows the main chart's charts on both while the second chart has none of its own", () => {
    const shown = layer('a');
    shown.setVisible(false);
    shown.set(TWIN_VISIBLE, false);
    placeChartLayers([shown], chartPlacement([chart('a')], [chart('a')], null));
    expect(shown.getVisible()).toBe(true);
    expect(shown.get(TWIN_VISIBLE)).toBeUndefined();
  });

  it('leaves layers that are not charts alone', () => {
    const routes = layer('routes');
    routes.setVisible(false);
    const unnamed = layer();
    unnamed.setVisible(false);
    placeChartLayers(
      [routes, unnamed],
      chartPlacement([chart('a')], [chart('a')], new Set())
    );
    expect(routes.getVisible()).toBe(false);
    expect(unnamed.getVisible()).toBe(false);
    expect(routes.get(TWIN_VISIBLE)).toBeUndefined();
  });
});

describe('withSecondaryCharts', () => {
  const ids = (charts: FBChart[]) => charts.map((c) => c[0]);

  it("puts the second chart's own charts in their place in the chart order", () => {
    const main = [chart('osm'), chart('harbour')];
    const secondary = [chart('satellite'), chart('harbour'), chart('seamap')];
    expect(
      ids(
        withSecondaryCharts(main, secondary, [
          'osm',
          'satellite',
          'harbour',
          'seamap'
        ])
      )
    ).toEqual(['osm', 'satellite', 'harbour', 'seamap']);
  });

  it('puts charts the order does not know on top', () => {
    expect(
      ids(withSecondaryCharts([chart('osm')], [chart('new')], ['osm']))
    ).toEqual(['osm', 'new']);
  });

  it("keeps the main chart's list when the second chart adds nothing", () => {
    const main = [chart('osm')];
    expect(withSecondaryCharts(main, [chart('osm')], ['osm'])).toBe(main);
  });
});
