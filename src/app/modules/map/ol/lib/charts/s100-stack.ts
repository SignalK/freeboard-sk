/** Where a chart's layers go in the map's layer order. */
export interface ChartZIndex {
  zIndex: number;
  /**
   * An S-101 chart's depth area fills, drawn apart from the rest of the
   * chart where S-102 surfaces lie between them; unset, one layer draws all.
   */
  depthZIndex?: number;
}

/** A chart on the map: its id and its type. */
export interface StackedChart {
  id: string;
  type?: string;
}

// The first chart's place: the layers below it are not charts.
const FIRST_CHART_Z_INDEX = 10;
// The room each kind of layer gets beside a chart's place, between it and
// the next: the S-101 depth fills and then the S-102 surfaces below the
// first place, the rest of the S-101 charts above the last. Each kind keeps
// its list order within its room.
const BAND = 0.25;

/**
 * The places of the map's charts, given in list order (the topmost last),
 * and the charts each pane of the map shows. As IHO S-98 has it, S-102
 * surfaces lie over the depth area fills of the S-101 charts and under
 * everything else S-101 draws: the fills and the surfaces go just below the
 * first such chart of the list, the rest of the S-101 charts just above the
 * last. Only charts a pane shows beside one of the other kind stack so;
 * every other chart keeps its place in the list. A chart listed between
 * them thus lies over the water of the S-101 charts and the S-102 surfaces
 * and under the rest, as an overlay put above an S-101 chart should.
 */
export function chartZIndices(
  charts: StackedChart[],
  panes: Set<string>[]
): ChartZIndex[] {
  const kinds = charts.map((c) => c.type?.toLowerCase());
  const own = kinds.map((_, i) => FIRST_CHART_Z_INDEX + i);
  const besideOther = (kind: string, other: string) =>
    kinds.flatMap((k, i) =>
      k === kind &&
      panes.some(
        (pane) =>
          pane.has(charts[i].id) &&
          charts.some((c, j) => kinds[j] === other && pane.has(c.id))
      )
        ? [i]
        : []
    );
  const s101 = besideOther('s-101', 's-102');
  const s102 = besideOther('s-102', 's-101');
  if (!s101.length || !s102.length) {
    return own.map((zIndex) => ({ zIndex }));
  }
  const stack = [...s101, ...s102];
  const fills = own[Math.min(...stack)] - 2 * BAND;
  const surfaces = own[Math.min(...stack)] - BAND;
  const rest = own[Math.max(...stack)];
  const inBand = (base: number, of: number[], i: number) =>
    base + (BAND * (of.indexOf(i) + 1)) / (of.length + 1);
  return kinds.map((_, i) => {
    if (s101.includes(i)) {
      return {
        zIndex: inBand(rest, s101, i),
        depthZIndex: inBand(fills, s101, i)
      };
    }
    if (s102.includes(i)) {
      return { zIndex: inBand(surfaces, s102, i) };
    }
    return { zIndex: own[i] };
  });
}
