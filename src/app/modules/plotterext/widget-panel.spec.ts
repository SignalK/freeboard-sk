import { describe, expect, it } from 'vitest';
import { PlacedWidget, WidgetPanelPage } from './types';
import {
  WidgetPanel,
  blankPage,
  columnsThatFit,
  moveTargets,
  originAt,
  pageArea,
  prunePages,
  shownPages
} from './widget-panel';

const page = (id: string, extra: Partial<WidgetPanelPage> = {}) => ({
  id,
  cols: 3,
  ...extra
});

const widgetOn = (pageId: string, col = 0, row = 0): PlacedWidget => ({
  instanceId: `${pageId}-${col}-${row}`,
  extension: 'ext',
  widget: 'gauge',
  anchor: pageId,
  col,
  row
});

const ONE = { cols: 1, rows: 1 };
const WIDE = { cols: 2, rows: 1 };

describe('widget panel pages', () => {
  const blank = blankPage('blank');

  describe('shown pages', () => {
    it('is just the blank page when nothing is stored', () => {
      expect(shownPages({ pages: [], widgets: [] }, blank)).toEqual([blank]);
    });

    it('adds a blank page after the last page that holds widgets', () => {
      const panel: WidgetPanel = {
        pages: [page('a'), page('b')],
        widgets: [widgetOn('a'), widgetOn('b')]
      };
      expect(shownPages(panel, blank).map((p) => p.id)).toEqual([
        'a',
        'b',
        'blank'
      ]);
    });

    it('uses an empty last page, with its own settings, as the blank page', () => {
      const panel: WidgetPanel = {
        pages: [page('a'), page('b', { title: 'Tanks' })],
        widgets: [widgetOn('a')]
      };
      expect(shownPages(panel, blank).map((p) => p.id)).toEqual(['a', 'b']);
    });

    it('leaves out an empty page in the middle', () => {
      const panel: WidgetPanel = {
        pages: [page('a'), page('b'), page('c')],
        widgets: [widgetOn('a'), widgetOn('c')]
      };
      expect(shownPages(panel, blank).map((p) => p.id)).toEqual([
        'a',
        'c',
        'blank'
      ]);
    });
  });

  describe('pruning', () => {
    it('drops an empty page in the middle', () => {
      const panel: WidgetPanel = {
        pages: [page('a'), page('b'), page('c')],
        widgets: [widgetOn('a'), widgetOn('c')]
      };
      prunePages(panel);
      expect(panel.pages.map((p) => p.id)).toEqual(['a', 'c']);
    });

    it('keeps an empty last page only while it has settings of its own', () => {
      const titled: WidgetPanel = {
        pages: [page('a'), page('b', { title: 'Tanks' })],
        widgets: [widgetOn('a')]
      };
      prunePages(titled);
      expect(titled.pages.map((p) => p.id)).toEqual(['a', 'b']);

      const plain: WidgetPanel = {
        pages: [page('a'), page('b')],
        widgets: [widgetOn('a')]
      };
      prunePages(plain);
      expect(plain.pages.map((p) => p.id)).toEqual(['a']);
    });

    it('drops a widget whose page is not stored', () => {
      const panel: WidgetPanel = {
        pages: [page('a')],
        widgets: [widgetOn('a'), widgetOn('gone')]
      };
      prunePages(panel);
      expect(panel.widgets.map((w) => w.anchor)).toEqual(['a']);
    });
  });

  describe('page grid', () => {
    it('has the rows that fit, or reaches its lowest widget', () => {
      const p = page('a');
      expect(pageArea(p, 'A', [], 4).rows).toBe(4);
      expect(
        pageArea(p, 'A', [{ col: 0, row: 5, size: { cols: 1, rows: 2 } }], 4)
          .rows
      ).toBe(7);
      // two at least, so a widget two rows tall fits a short panel
      expect(pageArea(p, 'A', [], 0).rows).toBe(2);
      expect(pageArea(p, 'A', [], 1).rows).toBe(2);
    });

    it('places a widget at the pressed cell, anywhere on the page', () => {
      const area = pageArea(page('a'), 'A', [], 4);
      expect(originAt(area, [], ONE, { col: 2, row: 3 })).toEqual({
        col: 2,
        row: 3
      });
    });

    it('finds no place where the widget would overlap another', () => {
      const widgets = [{ col: 1, row: 0, size: ONE }];
      const area = pageArea(page('a'), 'A', widgets, 2);
      expect(originAt(area, widgets, WIDE, { col: 2, row: 0 })).toBeNull();
      expect(originAt(area, widgets, WIDE, { col: 0, row: 0 })).toBeNull();
      expect(originAt(area, widgets, WIDE, { col: 0, row: 1 })).toEqual({
        col: 0,
        row: 1
      });
    });
  });

  describe('move targets', () => {
    const cells = (targets: { col: number; row: number }[]) =>
      targets.map(({ col, row }) => `${col},${row}`);

    it('offers every free cell of another page', () => {
      const area = pageArea(page('a'), 'A', [], 2);
      const others = [{ col: 1, row: 0, size: ONE }];
      expect(cells(moveTargets(area, others, ONE))).toEqual([
        '0,0',
        '2,0',
        '0,1',
        '1,1',
        '2,1'
      ]);
    });

    it('leaves out where the widget already is', () => {
      const area = pageArea(page('a'), 'A', [], 2);
      const targets = moveTargets(area, [], ONE, { col: 0, row: 0 });
      expect(cells(targets)).not.toContain('0,0');
      expect(targets).toHaveLength(5);
    });

    it('lets a wide widget shift over its own cells', () => {
      const area = pageArea(page('a'), 'A', [], 1);
      const targets = moveTargets(area, [], WIDE, { col: 0, row: 0 });
      // moving one column right covers a cell it holds now
      expect(targets.find((t) => t.col === 1 && t.row === 0)?.origin).toEqual({
        col: 1,
        row: 0
      });
      // on its own row the only move is that one; the row below is free
      expect(
        targets.filter((t) => t.row === 0).every((t) => t.origin.col === 1)
      ).toBe(true);
    });

    it('drops a pressed cell onto an origin the widget fits at', () => {
      const area = pageArea(page('a'), 'A', [], 1);
      const target = moveTargets(area, [], WIDE).find(
        (t) => t.col === 2 && t.row === 0
      );
      expect(target?.origin).toEqual({ col: 1, row: 0 });
    });

    it('offers nothing on a page too narrow for the widget', () => {
      const area = pageArea(page('a', { cols: 2 }), 'A', [], 2);
      expect(moveTargets(area, [], { cols: 3, rows: 1 })).toEqual([]);
    });
  });

  describe('column choices', () => {
    it('offers only the column counts every widget still fits', () => {
      expect(columnsThatFit([2, 3, 4], 3, [])).toEqual([2, 3, 4]);
      expect(
        columnsThatFit([2, 3, 4], 3, [{ col: 1, row: 0, size: WIDE }])
      ).toEqual([3, 4]);
    });

    it('keeps the current count for a widget of unknown size', () => {
      // its extension is away: it may be wider than one column
      expect(
        columnsThatFit([2, 3, 4], 3, [{ col: 1, row: 0, size: null }])
      ).toEqual([3, 4]);
    });
  });
});
