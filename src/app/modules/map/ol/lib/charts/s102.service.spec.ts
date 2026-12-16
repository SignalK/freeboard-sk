import { describe, expect, it } from 'vitest';

import { cellsInPanes } from './s101.service';
import {
  datasetsInViews,
  depthSettingsKey,
  type DepthSettings,
  type S102DatasetEntry,
  surfaceIndex
} from './s102.service';

const dataset = (
  name: string,
  bounds: [number, number, number, number]
): S102DatasetEntry => ({ name, bounds, file: `datasets/${name}.h5` });

const settings: DepthSettings = {
  shallowDepth: 2,
  safetyDepth: 3,
  deepDepth: 6,
  colors: 4,
  waterLevelAdjustment: true
};

describe('S-102 datasets', () => {
  const quebec = dataset('quebec', [-71.16, 46.83, -71.14, 46.84]);
  const fiji = dataset('fiji', [178, -18, 179.5, -17]);

  it('takes the datasets reaching into any view', () => {
    const near = [-71.2, 46.8, -71.15, 46.9];
    const far = [10, 50, 11, 51];
    expect(datasetsInViews([quebec, fiji], [far])).toEqual([]);
    expect(datasetsInViews([quebec, fiji], [far, near])).toEqual([quebec]);
  });

  it('finds a dataset in a view across the antimeridian', () => {
    expect(datasetsInViews([fiji], [[-182, -18, -175, -16]])).toEqual([fiji]);
  });
});

describe('S-102 surfaces by display scale', () => {
  // An overview unit and a detail surface, as Open Data Charts makes them.
  const scaled = (
    name: string,
    bounds: [number, number, number, number],
    minimumDisplayScale: number,
    maximumDisplayScale: number
  ): S102DatasetEntry => ({
    ...dataset(name, bounds),
    minimumDisplayScale,
    maximumDisplayScale
  });
  const overview = scaled('overview', [166, -23, 167, -22], 1_500_000, 90000);
  const detail = scaled('detail', [166.4, -22.6, 166.5, -22.5], 90000, 4000);
  const view = (scale: number) => ({
    extent: [166.3, -22.7, 166.6, -22.4] as [number, number, number, number],
    scale
  });
  const names = (list: S102DatasetEntry[]) => list.map((d) => d.name);

  it('takes only the overview zoomed out, and the detail with it zoomed in', () => {
    expect(names(cellsInPanes([overview, detail], [view(300000)]))).toEqual([
      'overview'
    ]);
    expect(names(cellsInPanes([overview, detail], [view(30000)]))).toEqual([
      'overview',
      'detail'
    ]);
  });
});

describe('surfaceIndex', () => {
  // An overview and detail surfaces as Open Data Charts makes them, under the contour.
  const overview = 90000;
  const detail = 4000;

  it('puts a detail surface over the overviews and under the contour', () => {
    expect(surfaceIndex([overview, overview, undefined], detail)).toBe(2);
  });

  it('puts an overview under the detail surfaces', () => {
    expect(surfaceIndex([detail, detail, undefined], overview)).toBe(0);
    expect(surfaceIndex([overview, detail, undefined], overview)).toBe(1);
  });

  it('puts the first surface under the contour', () => {
    expect(surfaceIndex([undefined], detail)).toBe(0);
    expect(surfaceIndex([], detail)).toBe(0);
  });
});

describe('S-102 depth settings', () => {
  it('draws again only when a setting the drawing uses changes', () => {
    const key = depthSettingsKey(settings);
    expect(depthSettingsKey({ ...settings })).toBe(key);
    expect(depthSettingsKey({ ...settings, safetyDepth: 5 })).not.toBe(key);
    expect(depthSettingsKey({ ...settings, colors: 2 })).not.toBe(key);
  });
});
