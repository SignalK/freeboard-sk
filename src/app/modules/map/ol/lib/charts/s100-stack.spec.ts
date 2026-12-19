import { describe, expect, it } from 'vitest';
import { chartZIndices, type ChartZIndex } from './s100-stack';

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

  it('keeps a forecast and a chart listed between in list order', () => {
    const [s101, wms, s104] = zIndices(['S-101', 'wms', 'S-104']);
    expect(wms).toEqual({ zIndex: 11 });
    expect(s104).toEqual({ zIndex: 12 });
    expect(s101.depthZIndex).toBeLessThan(wms.zIndex);
    expect(s104.zIndex).toBeLessThan(s101.zIndex);
  });

  it('lifts a forecast listed below the S-101 water just above it', () => {
    // The chart listed under the S-101 chart stays under all of it.
    const [s111, wms, s101] = zIndices(['S-111', 'wms', 'S-101']);
    expect(wms).toEqual({ zIndex: 11 });
    expect(wms.zIndex).toBeLessThan(s101.depthZIndex ?? 0);
    expect(s101.depthZIndex).toBeLessThan(s111.zIndex);
    expect(s111.zIndex).toBeLessThan(s101.zIndex);
  });

  it('lifts a forecast listed below an S-102 chart just above it', () => {
    const [s111, base, s102, above] = zIndices([
      'S-111',
      'tilejson',
      'S-102',
      'wmts'
    ]);
    expect(base).toEqual({ zIndex: 11 });
    expect(base.zIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s111.zIndex);
    expect(s111.zIndex).toBeLessThan(above.zIndex);
    expect(above).toEqual({ zIndex: 13 });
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

  it('stacks a forecast only with the S-100 charts its pane shows', () => {
    // The second pane alone shows the forecast: the main pane's S-101 and
    // S-102 charts stay in their places, the forecast in its own.
    expect(zIndices(['S-101', 'S-111'], [['c0'], ['c1']])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 }
    ]);
    expect(zIndices(['S-111', 'S-102'], [['c0'], ['c1']])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 }
    ]);
  });

  it('stacks the charts of each pane apart', () => {
    // The main pane shows an S-102 chart and S-111 without S-101; the second
    // pane an S-101 chart and S-104. Neither stack moves the other's charts.
    const [s111, s102, base, s101, s104] = zIndices(
      ['S-111', 'S-102', 'tilejson', 'S-101', 'S-104'],
      [
        ['c0', 'c1', 'c2'],
        ['c3', 'c4']
      ]
    );
    expect(s102.zIndex).toBeLessThan(s111.zIndex);
    expect(s111.zIndex).toBeLessThan(base.zIndex);
    expect(base).toEqual({ zIndex: 12 });
    expect(s101.depthZIndex).toBeLessThan(s104.zIndex);
    expect(s104.zIndex).toBeLessThan(s101.zIndex);
  });

  it('raises the rest of S-101 only over the charts shown with it', () => {
    // A chart the main pane shows over S-101 stays above all of it, though
    // the second pane shows an S-102 chart, or the same forecast beside an
    // S-102 chart, listed higher.
    const [s101, s102, over, other, s111] = zIndices(
      ['S-101', 'S-102', 'tilejson', 'S-102', 'S-111'],
      [
        ['c0', 'c1', 'c2'],
        ['c3', 'c4']
      ]
    );
    expect(s101.zIndex).toBeLessThan(over.zIndex);
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(other.zIndex).toBeLessThan(s111.zIndex);
    const [a, s111b, x, b] = zIndices(
      ['S-101', 'S-111', 'tilejson', 'S-102'],
      [
        ['c0', 'c1', 'c2'],
        ['c1', 'c3']
      ]
    );
    expect(a.zIndex).toBeLessThan(x.zIndex);
    expect(s111b.zIndex).toBeLessThan(a.zIndex);
    expect(b.zIndex).toBeLessThan(s111b.zIndex);
  });

  it('places S-101 and S-102 without forecasts as before', () => {
    expect(zIndices(['S-101', 'S-102'])).toEqual([
      { zIndex: 11.125, depthZIndex: 9.625 },
      { zIndex: 9.875 }
    ]);
    expect(zIndices(['S-102', 'wms', 'S-101', 'S-102'])).toEqual([
      { zIndex: 9.75 + 0.25 / 3 },
      { zIndex: 11 },
      { zIndex: 13.125, depthZIndex: 9.625 },
      { zIndex: 9.75 + 0.5 / 3 }
    ]);
  });

  it('keeps the charts of one kind a pane shows in list order', () => {
    // Only the second pane shows a forecast beside the first S-101 chart.
    const [a, b] = zIndices(
      ['S-101', 'S-101', 'S-111'],
      [
        ['c0', 'c1'],
        ['c0', 'c2']
      ]
    );
    expect(a.zIndex).toBeLessThan(b.zIndex);
    expect(a.depthZIndex).toBeLessThan(b.depthZIndex ?? 0);
    const [, c, d] = zIndices(
      ['S-111', 'S-102', 'S-102'],
      [
        ['c1', 'c2'],
        ['c0', 'c2']
      ]
    );
    expect(c.zIndex).toBeLessThan(d.zIndex);
  });

  it('keeps these split views without forecasts as before', () => {
    // The S-102 chart shown in both panes stacks; the other S-102 chart, shown
    // beside it in one pane only, keeps its place and its order with the
    // raster chart.
    expect(
      zIndices(
        ['S-102', 'tilejson', 'S-101', 'S-102'],
        [
          ['c1', 'c2', 'c3'],
          ['c0', 'c3']
        ]
      )
    ).toEqual([
      { zIndex: 10 },
      { zIndex: 11 },
      { zIndex: 13.125, depthZIndex: 11.625 },
      { zIndex: 11.875 }
    ]);
    expect(
      zIndices(
        ['S-101', 'S-102', 'tilejson', 'S-102'],
        [
          ['c1', 'c2', 'c3'],
          ['c0', 'c1']
        ]
      )
    ).toEqual([
      { zIndex: 11.125, depthZIndex: 9.625 },
      { zIndex: 9.875 },
      { zIndex: 12 },
      { zIndex: 13 }
    ]);
  });

  it('keeps every pane in S-100 order, all places apart', () => {
    // Every list of up to four charts, each on the main pane, the second or
    // both: S-100 order, charts of one kind in list order, other charts in
    // their places. What goes wrong is collected, so one expectation reports
    // it all.
    const kinds = ['S-101', 'S-102', 'S-104', 'S-111', 'wms'];
    const lists = (n: number): string[][] =>
      n === 0 ? [[]] : lists(n - 1).flatMap((l) => kinds.map((k) => [...l, k]));
    const wrong: string[] = [];
    for (let n = 1; n <= 4; n++) {
      for (const types of lists(n)) {
        for (let split = 0; split < 3 ** n; split++) {
          const on = types.map((_, i) => Math.floor(split / 3 ** i) % 3);
          const panes = [0, 1].map((p) =>
            types.flatMap((_, i) => (on[i] === p || on[i] === 2 ? [i] : []))
          );
          const z = zIndices(
            types,
            panes.map((pane) => pane.map((i) => `c${i}`))
          );
          const at = `${types.join(',')} on ${on.join('')}`;
          const all = z.flatMap((c) => [c.zIndex, c.depthZIndex ?? []].flat());
          if (new Set(all).size !== all.length) {
            wrong.push(`${at}: places shared`);
          }
          types.forEach((t, i) => {
            if (t === 'wms' && (z[i].zIndex !== 10 + i || z[i].depthZIndex)) {
              wrong.push(`${at}: chart ${i} moved`);
            }
          });
          for (const pane of panes) {
            const of = (t: string) => pane.filter((i) => types[i] === t);
            const forecasts = [...of('S-104'), ...of('S-111')];
            for (const a of of('S-101')) {
              for (const b of [...of('S-102'), ...forecasts]) {
                const fills = z[a].depthZIndex ?? Infinity;
                if (!(fills < z[b].zIndex && z[b].zIndex < z[a].zIndex)) {
                  wrong.push(`${at}: chart ${b} not between S-101 ${a}`);
                }
              }
            }
            for (const b of of('S-102')) {
              for (const f of forecasts) {
                if (z[b].zIndex >= z[f].zIndex) {
                  wrong.push(`${at}: forecast ${f} under S-102 ${b}`);
                }
              }
            }
            for (const same of [
              of('S-101'),
              of('S-102'),
              [...forecasts].sort((a, b) => a - b)
            ]) {
              same.slice(1).forEach((j, k) => {
                const i = same[k];
                const bottom = (c: ChartZIndex) => c.depthZIndex ?? c.zIndex;
                if (
                  z[i].zIndex >= z[j].zIndex ||
                  bottom(z[i]) >= bottom(z[j])
                ) {
                  wrong.push(`${at}: charts ${i} and ${j} out of order`);
                }
              });
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
