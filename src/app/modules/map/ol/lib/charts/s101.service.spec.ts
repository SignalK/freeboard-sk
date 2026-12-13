import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildInSlices,
  cellsInPanes,
  cellsInView,
  hiddenCellsToDrop,
  outlinesInView,
  PaneCells,
  type PaneState,
  portrayCurrent,
  s101Context,
  s101Palette,
  shownGroups,
  viewingGroupShown,
  isDepthFill,
  type S101CellEntry
} from './s101.service';
import { DefaultOptions } from './s57.service';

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
    const overQuebec = { extent: quebec, scale: 300000 };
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

  it('falls back to the smallest scale cells when the view is zoomed out', () => {
    const view: [number, number, number, number] = [-80, 40, -60, 50];
    expect(cellsInView(cells, view, 300000).map((c) => c.name)).toEqual([
      'approach'
    ]);
  });

  it('draws no cell once the view is far beyond the scale of every cell', () => {
    const view: [number, number, number, number] = [-80, 40, -60, 50];
    expect(cellsInView(cells, view, 5_000_000)).toEqual([]);
  });

  it('outlines the fallback cells beyond the limit, and only there', () => {
    const view: [number, number, number, number] = [-80, 40, -60, 50];
    expect(outlinesInView(cells, view, 5_000_000).map((c) => c.name)).toEqual([
      'approach'
    ]);
    expect(outlinesInView(cells, view, 300000)).toEqual([]);
    expect(outlinesInView(cells, [0, 0, 1, 1], 5_000_000)).toEqual([]);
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

describe('viewingGroupShown', () => {
  const allText = DefaultOptions.s101Text;
  const shown = (
    otherLayers: string[],
    s101Text: string[] = allText,
    s101Layers: string[] = []
  ) => shownGroups({ otherLayers, s101Text, s101Layers });
  const defaults = shown(['SOUNDG', 'DEPCNT', 'WRECKS']);

  it('draws Display Base and Standard whatever the layers', () => {
    expect(viewingGroupShown([13030], shown([], [], []))).toBe(true);
    expect(viewingGroupShown([27010], shown([], [], []))).toBe(true);
  });

  it('draws an Other group only while a layer drawing it is on', () => {
    expect(viewingGroupShown([33010], defaults)).toBe(true);
    expect(viewingGroupShown([34050], defaults)).toBe(true);
    expect(viewingGroupShown([33060], defaults)).toBe(false);
    expect(viewingGroupShown([32250], defaults)).toBe(false);
    expect(viewingGroupShown([34010], defaults)).toBe(false);
    expect(viewingGroupShown([34010], shown(['SBDARE']))).toBe(true);
    expect(viewingGroupShown([32050], shown(['RIVERS']))).toBe(true);
  });

  it('draws the groups only S-101 has only while their setting is on', () => {
    expect(viewingGroupShown([33020, 90031], defaults)).toBe(false);
    expect(viewingGroupShown([90000], defaults)).toBe(false);
    const labels = shown(['DEPCNT'], allText, ['contourLabels']);
    expect(viewingGroupShown([33020, 90031], labels)).toBe(true);
    expect(viewingGroupShown([13010, 90030], labels)).toBe(true);
    expect(viewingGroupShown([90000], labels)).toBe(false);
    expect(
      viewingGroupShown([24020, 90020], shown([], allText, ['infoMarkers']))
    ).toBe(true);
  });

  it('hides a text with the object it names', () => {
    expect(viewingGroupShown([21, 27010], shown([]))).toBe(true);
    expect(viewingGroupShown([32, 32220], shown([]))).toBe(false);
    expect(viewingGroupShown([32, 32220], shown(['BUISGL']))).toBe(true);
  });

  it('draws a text only while its text group is on', () => {
    expect(viewingGroupShown([23, 27070], shown([], ['names']))).toBe(false);
    expect(viewingGroupShown([21, 27010], shown([], ['names']))).toBe(true);
    expect(viewingGroupShown([27070], shown([], []))).toBe(true);
  });
});

describe('isDepthFill', () => {
  it('picks the fills of depth and dredged areas, which S-102 lies over', () => {
    expect(isDepthFill('DepthArea', 'fill')).toBe(true);
    expect(isDepthFill('DredgedArea', 'pattern')).toBe(true);
  });

  it('leaves their edges and every other feature above S-102', () => {
    expect(isDepthFill('DepthArea', 'line')).toBe(false);
    expect(isDepthFill('DepthArea', 'text')).toBe(false);
    expect(isDepthFill('Obstruction', 'fill')).toBe(false);
    expect(isDepthFill('LandArea', 'fill')).toBe(false);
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
    { name: 'ShallowWaterDangers', type: 'Boolean', value: 'true' },
    { name: 'FullLightLines', type: 'Boolean', value: 'false' },
    { name: 'IgnoreScaleMinimum', type: 'Boolean', value: 'false' },
    { name: 'NationalLanguage', type: 'String', value: 'eng' }
  ];

  it("follows Freeboard's S-57 depth and display settings", () => {
    const params = s101Context(defaults, {
      shallowDepth: 2,
      safetyDepth: 3,
      deepDepth: 6,
      colors: 2,
      boundaries: 'Plain',
      graphicsStyle: 'Simplified',
      shallowWaterDangers: false,
      fullLightLines: true,
      ignoreScaleMinimum: true
    });
    expect(Object.fromEntries(params.map((p) => [p.name, p.value]))).toEqual({
      SafetyContour: '3',
      SafetyDepth: '3',
      ShallowContour: '2',
      DeepContour: '6',
      FourShades: 'false',
      PlainBoundaries: 'true',
      SimplifiedSymbols: 'true',
      ShallowWaterDangers: 'false',
      FullLightLines: 'true',
      IgnoreScaleMinimum: 'true',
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

describe('PaneCells', () => {
  const quebec: [number, number, number, number] = [-80, 40, -60, 50];
  const state = (over: Partial<PaneState> = {}): PaneState => ({
    resolution: 100,
    center: [0, 0],
    size: [800, 600],
    rotation: 0,
    ...over
  });

  it('works the selection out again only when the view changes', () => {
    const pane = new PaneCells();
    let asked = 0;
    const view = (scale: number) => () => {
      asked++;
      return { extent: quebec, scale };
    };
    const first = state();
    expect([...pane.get(cells, first, view(300000)).drawn]).toEqual([
      'approach'
    ]);
    pane.get(cells, first, view(300000));
    expect(asked).toBe(1);
    // A rotated view covers another extent at the same centre, resolution and size.
    const rotated = { ...first, rotation: Math.PI / 4 };
    expect([...pane.get(cells, rotated, view(5_000_000)).outlined]).toEqual([
      'approach'
    ]);
    expect(asked).toBe(2);
    pane.get([...cells], rotated, view(5_000_000));
    expect(asked).toBe(3);
  });

  it('asks for a redraw only when the selection changed since the last check', () => {
    const pane = new PaneCells();
    const near = pane.get(cells, state(), () => ({
      extent: quebec,
      scale: 300000
    }));
    expect(pane.changedSinceLastCheck(near)).toBe(true);
    const moved = pane.get(cells, state({ center: [1, 1] }), () => ({
      extent: quebec,
      scale: 300000
    }));
    expect(pane.changedSinceLastCheck(moved)).toBe(false);
    // Another pane may keep the shared source as it was; this one changed.
    const far = pane.get(cells, state({ resolution: 2000 }), () => ({
      extent: quebec,
      scale: 5_000_000
    }));
    expect(pane.changedSinceLastCheck(far)).toBe(true);
    expect(pane.changedSinceLastCheck(far)).toBe(false);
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
