/** Where a chart's layers go in the map's layer order. */
export interface ChartZIndex {
  zIndex: number;
  /**
   * An S-101 chart's depth area fills, drawn apart from the rest of the
   * chart where S-102 surfaces lie between them; unset, one layer draws all.
   */
  depthZIndex?: number;
}

// The first chart's place: the layers below it are not charts.
const FIRST_CHART_Z_INDEX = 10;
// The room each kind of layer gets beside a chart's place, between it and
// the next: the S-101 depth fills and then the S-102 surfaces below the
// first place, the rest of the S-101 charts above the last. Each kind keeps
// its list order within its room.
const BAND = 0.25;

/**
 * The places of the map's charts, given their types in list order (the
 * topmost last). As IHO S-98 has it, S-102 surfaces lie over the depth area
 * fills of the S-101 charts and under everything else S-101 draws: the fills
 * and the surfaces go below the first S-101 or S-102 chart of the list, the
 * rest of each S-101 chart no lower than the last of them. Without both
 * kinds, every chart keeps its place in the list.
 */
export function chartZIndices(types: (string | undefined)[]): ChartZIndex[] {
  const kinds = types.map((t) => t?.toLowerCase());
  const own = kinds.map((_, i) => FIRST_CHART_Z_INDEX + i);
  const s101 = kinds.flatMap((k, i) => (k === 's-101' ? [i] : []));
  const s102 = kinds.flatMap((k, i) => (k === 's-102' ? [i] : []));
  if (!s101.length || !s102.length) {
    return own.map((zIndex) => ({ zIndex }));
  }
  const stack = [...s101, ...s102];
  const fills = own[Math.min(...stack)] - 2 * BAND;
  const surfaces = own[Math.min(...stack)] - BAND;
  const rest = own[Math.max(...stack)];
  const inBand = (base: number, of: number[], i: number) =>
    base + (BAND * (of.indexOf(i) + 1)) / (of.length + 1);
  return kinds.map((kind, i) => {
    if (kind === 's-101') {
      return {
        zIndex: inBand(rest, s101, i),
        depthZIndex: inBand(fills, s101, i)
      };
    }
    if (kind === 's-102') {
      return { zIndex: inBand(surfaces, s102, i) };
    }
    return { zIndex: own[i] };
  });
}
