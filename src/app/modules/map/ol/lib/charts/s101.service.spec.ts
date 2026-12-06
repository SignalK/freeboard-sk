import { describe, expect, it } from 'vitest';

import { cellsInView, s101Context, type S101CellEntry } from './s101.service';

const cell = (
  name: string,
  bounds: [number, number, number, number],
  minimumDisplayScale?: number
): S101CellEntry => ({ name, bounds, minimumDisplayScale, files: [] });

const approach = cell('approach', [-72, 46, -71, 47], 90000);
const port = cell('port', [-71.2, 46.8, -71.1, 46.9], 22000);
const away = cell('away', [10, 50, 11, 51], 22000);
const cells = [approach, port, away];

describe('cellsInView', () => {
  it('draws the cells reaching into the view that suit its scale', () => {
    const view: [number, number, number, number] = [
      -71.18, 46.82, -71.16, 46.84
    ];
    expect(cellsInView(cells, view, 20000).map((c) => c.name)).toEqual([
      'approach',
      'port'
    ]);
    expect(cellsInView(cells, view, 50000).map((c) => c.name)).toEqual([
      'approach'
    ]);
  });

  it('falls back to the smallest scale cells when the view is zoomed far out', () => {
    const view: [number, number, number, number] = [-80, 40, -60, 50];
    expect(cellsInView(cells, view, 5_000_000).map((c) => c.name)).toEqual([
      'approach'
    ]);
  });

  it('draws nothing where no cell reaches', () => {
    expect(cellsInView(cells, [100, 0, 101, 1], 20000)).toEqual([]);
  });
});

describe('s101Context', () => {
  const defaults = [
    { name: 'SafetyContour', type: 'Real', value: '30.0' },
    { name: 'SafetyDepth', type: 'Real', value: '30.0' },
    { name: 'ShallowContour', type: 'Real', value: '2.0' },
    { name: 'DeepContour', type: 'Real', value: '30.0' },
    { name: 'FourShades', type: 'Boolean', value: 'true' },
    { name: 'PlainBoundaries', type: 'Boolean', value: 'false' },
    { name: 'SimplifiedSymbols', type: 'Boolean', value: 'false' },
    { name: 'NationalLanguage', type: 'String', value: 'eng' }
  ];

  it("follows Freeboard's S-57 depth and display settings", () => {
    const params = s101Context(defaults, {
      shallowDepth: 2,
      safetyDepth: 3,
      deepDepth: 6,
      colors: 2,
      boundaries: 'Plain',
      graphicsStyle: 'Simplified'
    });
    expect(Object.fromEntries(params.map((p) => [p.name, p.value]))).toEqual({
      SafetyContour: '3',
      SafetyDepth: '3',
      ShallowContour: '2',
      DeepContour: '6',
      FourShades: 'false',
      PlainBoundaries: 'true',
      SimplifiedSymbols: 'true',
      NationalLanguage: 'eng'
    });
    expect(defaults[0].value).toBe('30.0');
  });
});
