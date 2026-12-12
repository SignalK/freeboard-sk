import { describe, expect, it } from 'vitest';
import { chartZIndices } from './s100-stack';

describe('chartZIndices', () => {
  it('keeps every chart in its list place without both S-101 and S-102', () => {
    expect(chartZIndices(['tilejson', 'S-101', 's-57'])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 },
      { zIndex: 12 }
    ]);
    expect(chartZIndices(['S-102', undefined])).toEqual([
      { zIndex: 10 },
      { zIndex: 11 }
    ]);
  });

  it('puts S-102 between the S-101 depth fills and the rest of S-101', () => {
    const [base, s101, s102] = chartZIndices(['tilejson', 'S-101', 'S-102']);
    expect(base.zIndex).toBe(10);
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
    expect(base.zIndex).toBeLessThan(s101.depthZIndex ?? 0);
  });

  it('leaves the charts around the S-100 ones where they were', () => {
    const [below, s101, wms, s102, above] = chartZIndices([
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
    const [s102, s101] = chartZIndices(['s-102', 's-101']);
    expect(s101.depthZIndex).toBeLessThan(s102.zIndex);
    expect(s102.zIndex).toBeLessThan(s101.zIndex);
  });

  it('keeps several S-102 charts in their list order, all under each S-101', () => {
    const z = chartZIndices(['S-102', 'S-101', 'S-102', 'S-101', 'wms']);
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
});
