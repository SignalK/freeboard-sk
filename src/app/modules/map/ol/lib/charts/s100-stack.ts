/** Where a chart's layers go in the map's layer order. */
export interface ChartZIndex {
  zIndex: number;
  /**
   * An S-101 chart's depth area fills, drawn apart from the rest of the
   * chart where S-102 surfaces or S-104/S-111 forecasts lie between them;
   * unset, one layer draws all.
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
// lowest place of their stack, the rest of the S-101 charts above the
// highest. Each kind keeps its list order within its room.
const BAND = 0.25;

type StackKind = 's-101' | 's-102' | 'forecast';

function stackKind(type?: string): StackKind | undefined {
  const t = type?.toLowerCase();
  if (t === 's-101' || t === 's-102') {
    return t;
  }
  return t === 's-104' || t === 's-111' ? 'forecast' : undefined;
}

/**
 * The places of the map's charts, given in list order (the topmost last),
 * and the charts each pane of the map shows.
 *
 * As IHO S-98 has it, S-102 surfaces lie over the depth area fills of the
 * S-101 charts and under everything else S-101 draws. S-104 water levels and
 * S-111 currents lie over the fills and the surfaces too, which would hide
 * them (S-98 puts currents over gridded bathymetry), and under the land,
 * aids, dangers and text of the S-101 charts, which they would hide.
 *
 * The S-100 charts a pane shows beside one of another kind stack so,
 * wherever the list has them: the depth fills and the surfaces go just below
 * the lowest of them in the list, the rest of the S-101 charts just above
 * the highest shown with an S-101 chart. The forecasts keep their places, as
 * does a chart listed between, which thus lies over the water and under the
 * rest, as an overlay put above an S-101 chart should. Charts that no pane
 * shows together stack apart, and every other chart keeps its place.
 */
export function chartZIndices(
  charts: StackedChart[],
  panes: Set<string>[]
): ChartZIndex[] {
  const kinds = charts.map((c) => stackKind(c.type));
  const own = kinds.map((_, i) => FIRST_CHART_Z_INDEX + i);
  const shown = panes.map((pane) =>
    kinds.flatMap((kind, i) => (kind && pane.has(charts[i].id) ? [i] : []))
  );
  const stacked = new Set(
    shown.filter((s100) => new Set(s100.map((i) => kinds[i])).size > 1).flat()
  );
  if (!stacked.size) {
    return own.map((zIndex) => ({ zIndex }));
  }
  // Charts a pane shows together keep one order: they share a stack.
  const parent = own.map((_, i) => i);
  const root = (i: number): number =>
    parent[i] === i ? i : (parent[i] = root(parent[i]));
  // What the rest of an S-101 chart has to cover: the stacked charts a pane
  // shows with it, not those only the other pane shows.
  const besideS101 = new Set<number>();
  for (const s100 of shown) {
    const members = s100.filter((i) => stacked.has(i));
    members.forEach((i) => (parent[root(i)] = root(members[0])));
    if (members.some((i) => kinds[i] === 's-101')) {
      members.forEach((i) => besideS101.add(i));
    }
  }
  const stacks = new Map<number, number[]>();
  for (const i of [...stacked].sort((a, b) => a - b)) {
    stacks.set(root(i), [...(stacks.get(root(i)) ?? []), i]);
  }

  const places: ChartZIndex[] = own.map((zIndex) => ({ zIndex }));
  const inBand = (base: number, of: number[], i: number) =>
    base + (BAND * (of.indexOf(i) + 1)) / (of.length + 1);
  for (const members of stacks.values()) {
    const s101 = members.filter((i) => kinds[i] === 's-101');
    const s102 = members.filter((i) => kinds[i] === 's-102');
    const low = own[members[0]];
    const high = s101.length
      ? own[Math.max(...members.filter((i) => besideS101.has(i)))]
      : low;
    for (const i of s101) {
      places[i] = {
        zIndex: inBand(high, s101, i),
        depthZIndex: inBand(low - 2 * BAND, s101, i)
      };
    }
    for (const i of s102) {
      places[i] = { zIndex: inBand(low - BAND, s102, i) };
    }
  }
  return places;
}
