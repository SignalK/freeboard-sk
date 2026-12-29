import { expect, describe, it } from 'vitest';
import { Feature } from 'ol';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import { S57Style } from './s57Style';
import { S57Service } from './s57.service';

const DEPARE = 42;
const DEPCNT = 43;
const SAFETY_CONTOUR = 'LS(SOLD,2,DEPSC)';
const CONTOUR = 'LS(SOLD,1,DEPCN)';
const APPROXIMATE_SAFETY_CONTOUR = 'LS(DASH,2,DEPSC)';
const APPROXIMATE_CONTOUR = 'LS(DASH,1,DEPCN)';

type Internals = {
  GetCSDEPCNT02: (f: Feature) => string[];
  updateSafeContour: (f: Feature) => number;
};

const line = () =>
  new LineString([
    [0, 0],
    [1, 1]
  ]);

const depthArea = (drval1: number, drval2: number) =>
  new Feature({
    OBJL: DEPARE,
    DRVAL1: drval1,
    DRVAL2: drval2,
    geometry: new Polygon([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0]
      ]
    ])
  });

const edge = (drval1: number, drval2?: number, quapos?: number) =>
  new Feature({
    OBJL: DEPARE,
    DRVAL1: drval1,
    DRVAL2: drval2,
    QUAPOS: quapos,
    geometry: line()
  });

const contour = (valdco: number, quapos?: number) =>
  new Feature({
    OBJL: DEPCNT,
    VALDCO: valdco,
    QUAPOS: quapos,
    geometry: line()
  });

function chart(safetyDepth: number, areas: Array<[number, number]>) {
  const service = { options: { safetyDepth } } as unknown as S57Service;
  const style = new S57Style(service) as unknown as Internals;
  for (const [drval1, drval2] of areas) {
    style.updateSafeContour(depthArea(drval1, drval2));
  }
  return {
    service,
    style,
    draw: (feature: Feature) => style.GetCSDEPCNT02(feature)
  };
}

const BANDS: Array<[number, number]> = [
  [0, 2],
  [2, 5],
  [5, 10],
  [10, 20],
  [20, 30]
];

describe('S-57 safety contour on depth area edges', () => {
  it('draws an edge as the safety contour where it lies between its two depths', () => {
    const { draw } = chart(15, BANDS);
    expect(draw(edge(10, 20))).toEqual([SAFETY_CONTOUR]);
  });

  it('draws the coast edge of a band as the safety contour', () => {
    const { draw } = chart(10, BANDS);
    expect(draw(edge(-5, 10))).toEqual([SAFETY_CONTOUR]);
  });

  it('draws an edge on the deep side of the safety contour as a plain contour', () => {
    const { draw } = chart(10, BANDS);
    expect(draw(edge(10, 20))).toEqual([CONTOUR]);
  });

  it('draws an edge on the shallow side of the safety contour as a plain contour', () => {
    const { draw } = chart(15, BANDS);
    expect(draw(edge(-5, 10))).toEqual([CONTOUR]);
  });

  it('keeps drawing the contour at the next safe depth as the safety contour', () => {
    const { draw } = chart(15, BANDS);
    expect(draw(contour(20))).toEqual([SAFETY_CONTOUR]);
    expect(draw(contour(10))).toEqual([CONTOUR]);
  });

  it('finds the next safe contour again when the safety depth gets deeper', () => {
    const { service, style, draw } = chart(3, BANDS);
    expect(draw(contour(5))).toEqual([SAFETY_CONTOUR]);
    service.options.safetyDepth = 15;
    for (const [drval1, drval2] of BANDS) {
      style.updateSafeContour(depthArea(drval1, drval2));
    }
    expect(draw(contour(20))).toEqual([SAFETY_CONTOUR]);
    expect(draw(contour(5))).toEqual([CONTOUR]);
  });

  it('dashes a contour only where QUAPOS says its position is approximate', () => {
    const { draw } = chart(10, BANDS);
    for (const quapos of [undefined, 1, 10, 11]) {
      expect(draw(edge(-5, 10, quapos))).toEqual([SAFETY_CONTOUR]);
      expect(draw(contour(10, quapos))).toEqual([SAFETY_CONTOUR]);
      expect(draw(contour(20, quapos))).toEqual([CONTOUR]);
    }
    for (const quapos of [2, 3, 4, 9]) {
      expect(draw(edge(-5, 10, quapos))).toEqual([APPROXIMATE_SAFETY_CONTOUR]);
      expect(draw(contour(10, quapos))).toEqual([APPROXIMATE_SAFETY_CONTOUR]);
      expect(draw(contour(20, quapos))).toEqual([APPROXIMATE_CONTOUR]);
    }
  });

  it('draws an edge with a single depth as the safety contour at that depth', () => {
    const { draw } = chart(10, BANDS);
    expect(draw(edge(10))).toEqual([SAFETY_CONTOUR]);
    expect(draw(edge(10, 10))).toEqual([SAFETY_CONTOUR]);
    expect(draw(edge(20))).toEqual([CONTOUR]);
  });

  it('draws an edge whose shallow side is at the safety contour as a plain contour', () => {
    const { draw } = chart(10, BANDS);
    expect(draw(edge(10, 20))).toEqual([CONTOUR]);
  });
});
