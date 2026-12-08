import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildInSlices,
  cellsInPanes,
  cellsInView,
  hiddenCellsToDrop,
  portrayCurrent,
  s101Context,
  s101Palette,
  type S101CellEntry
} from './s101.service';

const cell = (
  name: string,
  bounds: [number, number, number, number],
  minimumDisplayScale?: number
): S101CellEntry => ({ name, bounds, minimumDisplayScale, files: [] });

const approach = cell('approach', [-72, 46, -71, 47], 90000);
const port = cell('port', [-71.2, 46.8, -71.1, 46.9], 22000);
const away = cell('away', [10, 50, 11, 51], 22000);
const cells = [approach, port, away];

describe('cellsInPanes', () => {
  it('draws the cells either pane shows, each once, in either pane order', () => {
    const quebec: [number, number, number, number] = [-80, 40, -60, 50];
    const germany: [number, number, number, number] = [10.2, 50.2, 10.4, 50.4];
    const names = (panes: { extent: typeof quebec; scale: number }[]) =>
      cellsInPanes(cells, panes).map((c) => c.name);
    const overQuebec = { extent: quebec, scale: 5_000_000 };
    const overGermany = { extent: germany, scale: 20000 };
    expect(names([overQuebec])).toEqual(['approach']);
    expect(names([overGermany])).toEqual(['away']);
    expect(names([overQuebec, overGermany])).toEqual(['approach', 'away']);
    expect(names([overGermany, overQuebec])).toEqual(['approach', 'away']);
    expect(names([overQuebec, overQuebec])).toEqual(['approach']);
    expect(names([])).toEqual([]);
  });
});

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

  it('finds a cell in the world copy a view across the antimeridian shows', () => {
    const dateLine = cell('dateline', [-179.5, -17, -178.5, -16], 90000);
    const view: [number, number, number, number] = [175, -18, 184, -15];
    expect(cellsInView([dateLine], view, 50000).map((c) => c.name)).toEqual([
      'dateline'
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

describe('buildInSlices', () => {
  afterEach(() => vi.restoreAllMocks());

  const instructions = new Map([
    ['1', 'a'],
    ['2', 'b'],
    ['3', 'c']
  ]);
  const build = (one: Map<string, string>) =>
    [...one].map(([id, src]) => id + src);

  it('builds every feature, one at a time, in order', async () => {
    const calls: number[] = [];
    const features = await buildInSlices(instructions, (one) => {
      calls.push(one.size);
      return build(one);
    });
    expect(features).toEqual(['1a', '2b', '3c']);
    expect(calls).toEqual([1, 1, 1]);
  });

  it('lets the page go on once a slice has taken its time', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 5));
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    vi.stubGlobal('scheduler', undefined);
    await buildInSlices(instructions, build);
    vi.unstubAllGlobals();
    expect(timeout).toHaveBeenCalled();
  });
});

describe('hiddenCellsToDrop', () => {
  it('keeps the shown cells and the most recently hidden ones', () => {
    const cells = [
      { name: 'shown', shown: true, hiddenOrder: 1 },
      { name: 'old', shown: false, hiddenOrder: 2 },
      { name: 'recent', shown: false, hiddenOrder: 5 },
      { name: 'middle', shown: false, hiddenOrder: 3 }
    ];
    expect(hiddenCellsToDrop(cells, 2)).toEqual(['old']);
    expect(hiddenCellsToDrop(cells, 0)).toEqual(['recent', 'middle', 'old']);
    expect(hiddenCellsToDrop(cells, 4)).toEqual([]);
  });
});

describe('portrayCurrent', () => {
  it('portrays again when the settings change while a portrayal runs', async () => {
    let safety = '3';
    const context = () => [
      { name: 'SafetyContour', type: 'Real', value: safety }
    ];
    const seen: string[] = [];
    let releaseFirst = () => {};
    const portray = (params: { value: string }[]) => {
      seen.push(params[0].value);
      if (seen.length === 1) {
        return new Promise<string>((resolve) => {
          releaseFirst = () => resolve(`drawn at ${params[0].value}`);
        });
      }
      return Promise.resolve(`drawn at ${params[0].value}`);
    };

    const done = portrayCurrent(context, portray);
    safety = '6';
    releaseFirst();
    const { result, key } = await done;

    expect(seen).toEqual(['3', '6']);
    expect(result).toBe('drawn at 6');
    expect(key).toContain('"6"');
  });
});

describe('s101Palette', () => {
  const palettes = { Day: {}, Dusk: {}, Night: {} };

  it('follows night mode when set to automatic', () => {
    expect(s101Palette('auto', false, palettes)).toBe('Day');
    expect(s101Palette('auto', true, palettes)).toBe('Dusk');
    expect(s101Palette(undefined, true, palettes)).toBe('Dusk');
  });

  it('keeps a chosen palette whatever the night mode', () => {
    expect(s101Palette('Dusk', false, palettes)).toBe('Dusk');
    expect(s101Palette('Day', true, palettes)).toBe('Day');
  });

  it('draws in Day where the catalogue lacks the palette', () => {
    expect(s101Palette('Dusk', false, { Day: {} })).toBe('Day');
    expect(s101Palette('auto', true, { Day: {} })).toBe('Day');
  });
});
