import { describe, expect, it } from 'vitest';
import { Feature } from 'ol';
import { MultiPoint, MultiPolygon, Point, Polygon } from 'ol/geom';
import RenderFeature from 'ol/render/Feature';
import { areaSymbolPoints } from './s57Style';

// OpenLayers draws an image style only on points, so an area's S-52 symbol
// (SY on an area lookup, such as WEDKLP03 on sea grass) needs a point inside
// the area to be drawn at all.
const square = (x: number, y: number) => [
  [
    [x, y],
    [x + 10, y],
    [x + 10, y + 10],
    [x, y + 10],
    [x, y]
  ]
];

const inside = (point: number[], x: number, y: number) =>
  point[0] > x && point[0] < x + 10 && point[1] > y && point[1] < y + 10;

describe('areaSymbolPoints', () => {
  it('puts an area symbol inside a polygon', () => {
    const point = areaSymbolPoints(
      new Feature({ geometry: new Polygon(square(0, 0)) })
    );

    expect(point).toBeInstanceOf(Point);
    expect(point?.getType()).toBe('Point');
    expect(inside((point as Point).getCoordinates(), 0, 0)).toBe(true);
  });

  it('puts one inside each part of a multipolygon', () => {
    const points = areaSymbolPoints(
      new Feature({
        geometry: new MultiPolygon([square(0, 0), square(100, 0)])
      })
    ) as MultiPoint;

    const [a, b] = points.getCoordinates();
    expect(inside(a, 0, 0)).toBe(true);
    expect(inside(b, 100, 0)).toBe(true);
  });

  it('puts one inside each outer ring of a vector tile polygon', () => {
    const flat = [...square(0, 0)[0], ...square(100, 0)[0]].flat();
    const feature = new RenderFeature('Polygon', flat, [10, 20], 2, {}, 1);
    const points = areaSymbolPoints(feature) as MultiPoint;

    const [a, b] = points.getCoordinates();
    expect(inside(a, 0, 0)).toBe(true);
    expect(inside(b, 100, 0)).toBe(true);
  });
});
