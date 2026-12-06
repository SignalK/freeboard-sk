import { describe, expect, it } from 'vitest';

import {
  datasetsInViews,
  depthContours,
  depthPalette,
  depthSettingsKey,
  type DepthSettings,
  type S102DatasetEntry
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
  colorTable: 0,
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

describe('S-102 depth settings', () => {
  it('takes the contours from the S-57 depths', () => {
    expect(depthContours(settings)).toEqual({
      shallow: 2,
      safety: 3,
      deep: 6
    });
  });

  it('draws again only when a setting the drawing uses changes', () => {
    const key = depthSettingsKey(settings);
    expect(depthSettingsKey({ ...settings })).toBe(key);
    expect(depthSettingsKey({ ...settings, safetyDepth: 5 })).not.toBe(key);
    expect(depthSettingsKey({ ...settings, colors: 2 })).not.toBe(key);
    expect(depthSettingsKey({ ...settings, colorTable: 1 })).not.toBe(key);
  });

  it('has no palette until every shade has a colour', () => {
    const colors: Record<string, string> = {
      DEPIT: 'RGBA(1, 2, 3,1)',
      DEPVS: 'RGBA(4, 5, 6,1)',
      DEPMS: 'RGBA(7, 8, 9,1)',
      DEPMD: 'RGBA(10, 11, 12,1)'
    };
    expect(depthPalette((n) => colors[n])).toBeUndefined();
    colors['DEPDW'] = 'RGBA(13, 14, 15,1)';
    expect(depthPalette((n) => colors[n])).toEqual(colors);
  });
});
