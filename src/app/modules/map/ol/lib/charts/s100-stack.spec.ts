import { describe, expect, it } from 'vitest';
import { chartZIndices } from './s100-stack';

/** Charts `c0`, `c1`, … of these types, all on one pane unless panes are given. */
const zIndices = (types: (string | undefined)[], panes?: string[][]) => {
  const charts = types.map((type, i) => ({ id: `c${i}`, type }));
  return chartZIndices(
    charts,
    (panes ?? [charts.map((c) => c.id)]).map((p) => new Set(p))
  );
};

describe('chartZIndices', () => {
  it('keeps every chart in its list place without S-100 charts that stack', () => {
    expect(zIndices(['tilejson', 'S-101', 's-57'])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 },
      { zIndex: 12 }
    ]);
    expect(zIndices(['S-102', undefined])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 }
    ]);
    expect(zIndices(['S-111', 'S-104'])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 }
    ]);
  });

  it('puts S-102 between the S-101 depth fills and the rest of S-101', () => {
    const [base, s101, s102] = zIndices(['tilejson', 'S-101', 'S-102']);
    expect(base.zIndex).toBe(10);
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
    expect(base.zIndex).toBeLessThan(s101.depthZIndex ?? 0);
  });

  it('stacks only charts a pane shows beside one of the other kind', () => {
    // The second pane alone shows the S-102 chart: the main pane's S-101
    // chart stays in one layer above the chart below it.
    const [s102, base, s101] = zIndices(
      ['S-102', 'tilejson', 'S-101'],
      [['c1', 'c2'], ['c0']]
    );
    expect(s101).toEqual({ zIndex: 12 });
    expect(base).toEqual({ zIndex: 11 });
    expect(s102).toEqual({ zIndex: 10 });
  });

  it('stacks the charts a second pane shows together', () => {
    const [s102, base, s101] = zIndices(
      ['S-102', 'tilejson', 'S-101'],
      [['c1'], ['c0', 'c2']]
    );
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
    expect(base.zIndex).toBe(11);
  });

  it('keeps a chart listed between the two above the S-101 water', () => {
    // A chart the user put above the S-101 chart (an overlay, say) stays
    // above its depth fills and the S-102 surface, and under its aids.
    const [s101, between, s102] = zIndices(['S-101', 'tilejson', 'S-102']);
    expect(between.zIndex).toBeGreaterThan(s101.depthZIndex ?? Infinity);
    expect(between.zIndex).toBeGreaterThan(s102.zIndex);
    expect(between.zIndex).toBeLessThan(s101.zIndex);
  });

  it('leaves the charts around the S-100 ones where they were', () => {
    const [below, s101, wms, s102, above] = zIndices([
      'tilejson',
      'S-101',
      'wms',
      'S-102',
      'wmts'
    ]);
    expect(below.zIndex).toBeLessThan(s101.depthZIndex ?? 0);
    expect(wms.zIndex).toBe(12);
    expect(s101.zIndex).toBeLessThan(above.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
  });

  it('does so whichever of the two the list has on top', () => {
    const [s102, s101] = zIndices(['s-102', 's-101']);
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
  });

  it('keeps several S-102 charts in their list order, all under each S-101', () => {
    const z = zIndices(['S-102', 'S-101', 'S-102', 'S-101', 'wms']);
    const [a, b, c, d, wms] = z;
    for (const s101 of [b, d]) {
      for (const s102 of [a, c]) {
        expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
        expect(s102.zIndex).toBeLessThan(s101.zIndex);
      }
    }
    expect(a.zIndex).toBeLessThan(c.zIndex);
    expect(b.zIndex).toBeLessThan(d.zIndex);
    expect(b.depthZIndex).toBeLessThan(d.depthZIndex ?? 0);
    expect(d.zIndex).toBeLessThan(wms.zIndex);
  });

  it('puts S-111 between the S-101 depth fills and the rest of S-101', () => {
    // The order the chart list has them in makes no difference.
    for (const types of [
      ['S-101', 'S-111'],
      ['S-111', 'S-101']
    ]) {
      const z = zIndices(types);
      const s101 = z[types.indexOf('S-101')];
      const s111 = z[types.indexOf('S-111')];
      expect(s101.depthZIndex).toBeLessThan(s111.zIndex);
      expect(s111.zIndex).toBeLessThan(s101.zIndex);
    }
  });

  it('puts S-104 and S-111 over S-102 and under the rest of S-101', () => {
    for (const types of [
      ['S-111', 'S-104', 'S-101', 'S-102'],
      ['S-101', 'S-111', 'S-102', 'S-104'],
      ['S-102', 'S-101', 'S-104', 'S-111']
    ]) {
      const z = zIndices(types);
      const [s101, s102, s104, s111] = ['S-101', 'S-102', 'S-104', 'S-111'].map(
        (t) => z[types.indexOf(t)]
      );
      expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
      for (const forecast of [s104, s111]) {
        expect(s102.zIndex).toBeLessThan(forecast.zIndex);
        expect(forecast.zIndex).toBeLessThan(s101.zIndex);
      }
    }
  });

  it('keeps several forecasts in their list order', () => {
    const [s111, s101, s104] = zIndices(['S-111', 'S-101', 'S-104']);
    expect(s111.zIndex).toBeLessThan(s104.zIndex);
    expect(s104.zIndex).toBeLessThan(s101.zIndex);
  });

  it('puts S-111 over an S-102 chart without S-101, which keeps its place', () => {
    const [s111, base, s102, above] = zIndices([
      'S-111',
      'tilejson',
      'S-102',
      'wmts'
    ]);
    expect(base).toEqual({ zIndex: 11 });
    expect(s102).toEqual({ zIndex: 12 });
    expect(s111.zIndex).toBeGreaterThan(s102.zIndex);
    expect(s111.zIndex).toBeLessThan(above.zIndex);
  });

  it('keeps a chart listed between S-101 and S-102 under the forecasts', () => {
    const [s101, between, s102, s111] = zIndices([
      'S-101',
      'tilejson',
      'S-102',
      'S-111'
    ]);
    expect(between.zIndex).toBeGreaterThan(s101.depthZIndex ?? Infinity);
    expect(between.zIndex).toBeGreaterThan(s102.zIndex);
    expect(between.zIndex).toBeLessThan(s111.zIndex);
    expect(s111.zIndex).toBeLessThan(s101.zIndex);
  });

  it('leaves the charts around a forecast stack where they were', () => {
    const [below, s111, s101, above] = zIndices([
      'tilejson',
      'S-111',
      'S-101',
      'wmts'
    ]);
    expect(below.zIndex).toBe(10);
    expect(below.zIndex).toBeLessThan(s101.depthZIndex ?? 0);
    expect(s111.zIndex).toBeLessThan(s101.zIndex);
    expect(s101.zIndex).toBeLessThan(above.zIndex);
    expect(above.zIndex).toBe(13);
  });

  it('stacks a forecast only with the S-101 chart its pane shows', () => {
    // The second pane alone shows the S-111 chart: the main pane's S-101
    // chart stays in one layer, and the forecast in its list place.
    const [s101, s111] = zIndices(['S-101', 'S-111'], [['c0'], ['c1']]);
    expect(s101).toEqual({ zIndex: 10 });
    expect(s111).toEqual({ zIndex: 11 });
  });
});
