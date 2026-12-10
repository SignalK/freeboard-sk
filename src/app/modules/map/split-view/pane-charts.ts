import BaseLayer from 'ol/layer/Base';
import { FBCharts } from 'src/app/types';
import { TWIN_VISIBLE } from '../ol/lib/util';

/**
 * The main chart's charts with those only the second chart shows put in
 * among them, each where `order` (bottom first, as the chart list keeps it)
 * places it. Charts `order` does not know go on top.
 */
export function withSecondaryCharts(
  main: FBCharts,
  secondary: FBCharts,
  order: string[]
): FBCharts {
  const shown = new Set(main.map((c) => c[0]));
  const extra = secondary.filter((c) => !shown.has(c[0]));
  if (!extra.length) {
    return main;
  }
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const all = main.slice();
  extra.forEach((c) => {
    const at = all.findIndex((m) => rank(m[0]) > rank(c[0]));
    all.splice(at < 0 ? all.length : at, 0, c);
  });
  return all;
}

/** Which pane shows which of the charts drawn on the map. */
export interface ChartPlacement {
  /** Every chart drawn, by id. */
  drawn: Set<string>;
  /** The charts the main chart shows. */
  main: Set<string>;
  /** The charts the second chart shows; null while it shows the main chart's. */
  secondary: Set<string> | null;
}

export function chartPlacement(
  drawn: FBCharts,
  main: FBCharts,
  secondary: Set<string> | null
): ChartPlacement {
  return {
    drawn: new Set(drawn.map((c) => c[0])),
    main: new Set(main.map((c) => c[0])),
    secondary
  };
}

/**
 * Shows each chart layer on the panes that show the chart: a chart drawn only
 * for the second chart is hidden on the main chart, and one the second chart
 * does not show is hidden on it (see TWIN_VISIBLE). Layers other than charts
 * are left alone.
 */
export function placeChartLayers(
  layers: BaseLayer[],
  placement: ChartPlacement
) {
  layers.forEach((layer) => {
    const id = layer.get('id');
    if (typeof id !== 'string' || !placement.drawn.has(id)) {
      return;
    }
    layer.setVisible(placement.main.has(id));
    layer.set(
      TWIN_VISIBLE,
      placement.secondary ? placement.secondary.has(id) : undefined
    );
  });
}
