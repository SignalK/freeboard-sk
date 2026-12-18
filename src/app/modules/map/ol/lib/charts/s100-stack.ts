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
 * wherever the list has them, together with the other S-100 charts a pane
 * shows beside one of those: the depth fills and the surfaces go just below
 * the lowest S-101 or S-102 chart of the stack in the list, the rest of the
 * S-101 charts just above the highest chart shown with one of them. A
 * forecast keeps its place, as does a chart listed between, which thus lies
 * over the water and under the rest, as an overlay put above an S-101 chart
 * should; a forecast listed below the water goes just above it, so the water
 * stays over the charts the list has under it. Charts that no pane shows
 * together stack apart, and every other chart keeps its place.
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
  // A pane keeps its S-100 charts in list order, so the others it shows beside
  // a stacked one stack with it.
  for (let grown = true; grown;) {
    grown = false;
    for (const s100 of shown) {
      if (
        s100.some((i) => stacked.has(i)) &&
        s100.some((i) => !stacked.has(i))
      ) {
        s100.forEach((i) => stacked.add(i));
        grown = true;
      }
    }
  }
  // Charts a pane shows together share a stack.
  const parent = own.map((_, i) => i);
  const root = (i: number): number =>
    parent[i] === i ? i : (parent[i] = root(parent[i]));
  // What the rest of the S-101 charts of a stack has to cover: the charts a
  // pane shows with one of them, not those only another pane shows.
  const besideS101 = new Set<number>();
  for (const s100 of shown.filter((s) => s.some((i) => stacked.has(i)))) {
    s100.forEach((i) => (parent[root(i)] = root(s100[0])));
    if (s100.some((i) => kinds[i] === 's-101')) {
      s100.forEach((i) => besideS101.add(i));
    }
  }
  const stacks = new Map<number, number[]>();
  for (const i of [...stacked].sort((a, b) => a - b)) {
    stacks.set(root(i), [...(stacks.get(root(i)) ?? []), i]);
  }

  const places: ChartZIndex[] = own.map((zIndex) => ({ zIndex }));
  const inBand = (base: number, width: number, of: number[], i: number) =>
    base + (width * (of.indexOf(i) + 1)) / (of.length + 1);
  for (const members of stacks.values()) {
    const s101 = members.filter((i) => kinds[i] === 's-101');
    const s102 = members.filter((i) => kinds[i] === 's-102');
    // Every stack holds an S-101 or S-102 chart: a pane showing forecasts
    // alone stacks nothing.
    const low = own[Math.min(...s101, ...s102)];
    const lifted = members.filter(
      (i) => kinds[i] === 'forecast' && own[i] < low
    );
    const high = s101.length
      ? own[Math.max(...members.filter((i) => besideS101.has(i)))]
      : low;
    for (const i of s101) {
      places[i] = {
        zIndex: inBand(high, BAND, s101, i),
        depthZIndex: inBand(low - 2 * BAND, BAND, s101, i)
      };
    }
    // The surfaces make room for the forecasts lifted over them.
    const surfaces = lifted.length ? BAND / 2 : BAND;
    for (const i of s102) {
      places[i] = { zIndex: inBand(low - BAND, surfaces, s102, i) };
    }
    for (const i of lifted) {
      places[i] = { zIndex: inBand(low - BAND / 2, BAND / 2, lifted, i) };
    }
  }
  return places;
}
