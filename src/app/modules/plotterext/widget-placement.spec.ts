import { describe, expect, it } from 'vitest';
import { MAP_AREAS, WidgetArea } from './types';
import {
  AreaWidget,
  findOrigin,
  isValidOrigin,
  occupancy,
  originOrder
} from './widget-placement';

const ONE = { cols: 1, rows: 1 };
const WIDE = { cols: 2, rows: 1 };
const TALL = { cols: 1, rows: 2 };

const free: WidgetArea = {
  label: 'Page',
  cols: 3,
  rows: 4,
  gravity: 'none',
  colFill: 'left'
};

const at = (col: number, row: number, size = ONE): AreaWidget => ({
  col,
  row,
  size
});

describe('widget placement', () => {
  describe('occupancy', () => {
    it('marks the cells each widget covers', () => {
      const occupied = occupancy(MAP_AREAS.bl, [at(1, 1, WIDE)]);
      expect(occupied).toEqual([
        [false, false, false, false],
        [false, true, true, false]
      ]);
    });

    it('clips a widget that reaches past the edge of the area', () => {
      const occupied = occupancy(MAP_AREAS.ct, [
        at(1, 1, { cols: 2, rows: 2 })
      ]);
      expect(occupied).toEqual([
        [false, false],
        [false, true]
      ]);
    });
  });

  describe('origin order', () => {
    it('starts in the screen corner of each map anchor', () => {
      expect(originOrder(MAP_AREAS.br)[0]).toEqual({ col: 3, row: 1 });
      expect(originOrder(MAP_AREAS.bl)[0]).toEqual({ col: 0, row: 1 });
      expect(originOrder(MAP_AREAS.tr)[0]).toEqual({ col: 3, row: 0 });
      expect(originOrder(MAP_AREAS.ct)[0]).toEqual({ col: 0, row: 0 });
    });

    it('fills a gravity-free area from the top, row by row', () => {
      expect(originOrder(free).slice(0, 4)).toEqual([
        { col: 0, row: 0 },
        { col: 1, row: 0 },
        { col: 2, row: 0 },
        { col: 0, row: 1 }
      ]);
    });
  });

  describe('valid origins', () => {
    it('keeps a one-row widget from floating above an empty gravity row', () => {
      const empty = occupancy(MAP_AREAS.br, []);
      expect(isValidOrigin(MAP_AREAS.br, ONE, { col: 0, row: 0 }, empty)).toBe(
        false
      );
      const supported = occupancy(MAP_AREAS.br, [at(0, 1)]);
      expect(
        isValidOrigin(MAP_AREAS.br, ONE, { col: 0, row: 0 }, supported)
      ).toBe(true);
    });

    it('keeps any widget from floating on an area more than two rows tall', () => {
      const tall: WidgetArea = { ...free, cols: 1, rows: 3, gravity: 'bottom' };
      const bottomOnly = occupancy(tall, [at(0, 2)]);
      expect(isValidOrigin(tall, ONE, { col: 0, row: 0 }, bottomOnly)).toBe(
        false
      );
      expect(isValidOrigin(tall, ONE, { col: 0, row: 1 }, bottomOnly)).toBe(
        true
      );
      const empty = occupancy(tall, []);
      expect(isValidOrigin(tall, TALL, { col: 0, row: 0 }, empty)).toBe(false);
      expect(isValidOrigin(tall, TALL, { col: 0, row: 1 }, empty)).toBe(true);
    });

    it('lets a one-row widget go on any free cell of a gravity-free area', () => {
      const empty = occupancy(free, []);
      expect(isValidOrigin(free, ONE, { col: 2, row: 3 }, empty)).toBe(true);
      expect(isValidOrigin(free, WIDE, { col: 1, row: 2 }, empty)).toBe(true);
    });

    it('refuses a widget over a taken cell or past the edge', () => {
      const occupied = occupancy(free, [at(1, 1)]);
      expect(isValidOrigin(free, WIDE, { col: 0, row: 1 }, occupied)).toBe(
        false
      );
      expect(isValidOrigin(free, WIDE, { col: 2, row: 0 }, occupied)).toBe(
        false
      );
      expect(isValidOrigin(free, TALL, { col: 0, row: 3 }, occupied)).toBe(
        false
      );
    });
  });

  describe('finding an origin', () => {
    it('picks the placement that covers the pressed cell', () => {
      const occupied = occupancy(MAP_AREAS.br, []);
      // Bottom right fills from the right, so a 2x1 pressed at column 1 sits
      // at columns 1-2 rather than 0-1.
      expect(
        findOrigin(MAP_AREAS.br, WIDE, occupied, { col: 1, row: 1 })
      ).toEqual({ col: 1, row: 1 });
    });

    it('finds no origin where the pressed cell cannot be covered', () => {
      const occupied = occupancy(MAP_AREAS.br, []);
      expect(
        findOrigin(MAP_AREAS.br, ONE, occupied, { col: 2, row: 0 })
      ).toBeNull();
    });

    it('places at the pressed cell on a gravity-free area', () => {
      const occupied = occupancy(free, []);
      expect(findOrigin(free, ONE, occupied, { col: 2, row: 3 })).toEqual({
        col: 2,
        row: 3
      });
    });

    it('skips the origin it is told to leave out', () => {
      const occupied = occupancy(free, []);
      expect(
        findOrigin(free, ONE, occupied, undefined, { col: 0, row: 0 })
      ).toEqual({ col: 1, row: 0 });
    });
  });
});
