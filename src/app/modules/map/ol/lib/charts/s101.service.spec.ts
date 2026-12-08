import { describe, expect, it } from 'vitest';

import {
  cellsInPanes,
  cellsInView,
  otherGroupsShown,
  outlinesInView,
  PaneCells,
  type PaneState,
  portrayCurrent,
  s101Context,
  viewingGroupShown,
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
  const defaults = otherGroupsShown(['SOUNDG', 'DEPCNT', 'WRECKS']);

  it('draws Display Base and Standard whatever the layers', () => {
    expect(viewingGroupShown([13030], otherGroupsShown([]))).toBe(true);
    expect(viewingGroupShown([27010], otherGroupsShown([]))).toBe(true);
  });

  it('draws an Other group only while a layer drawing it is on', () => {
    expect(viewingGroupShown([33010], defaults)).toBe(true);
    expect(viewingGroupShown([34050], defaults)).toBe(true);
    expect(viewingGroupShown([33060], defaults)).toBe(false);
    expect(viewingGroupShown([32250], defaults)).toBe(false);
  });

  it('hides a text with the object it names', () => {
    expect(viewingGroupShown([21, 27010], otherGroupsShown([]))).toBe(true);
    expect(viewingGroupShown([32, 32220], otherGroupsShown([]))).toBe(false);
    expect(viewingGroupShown([32, 32220], otherGroupsShown(['BUISGL']))).toBe(
      true
    );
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
