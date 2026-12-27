// Where widgets may go on a widget area: which cells are taken, and the
// origin a new or moved widget lands on. Pure functions of the area and what
// is placed on it, so every area (the map's anchors and any other the host
// offers) follows the same rules.

import { AnchorId, CellSize, WidgetArea } from './types';

export interface Cell {
  col: number;
  row: number;
}

/** A cell of one of the map's anchor areas. */
export interface AreaCell {
  anchor: AnchorId;
  cell: Cell;
}

/** A widget on an area: its origin cell and its size in cells. */
export interface AreaWidget extends Cell {
  size: CellSize;
}

/** occupied[row][col]; a widget reaching past the area's edge is clipped. */
export function occupancy(
  area: WidgetArea,
  widgets: Iterable<AreaWidget>
): boolean[][] {
  const { cols, rows } = area;
  const occupied = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => false)
  );
  for (const w of widgets) {
    for (let r = w.row; r < w.row + w.size.rows && r < rows; r++) {
      for (let c = w.col; c < w.col + w.size.cols && c < cols; c++) {
        occupied[r][c] = true;
      }
    }
  }
  return occupied;
}

export function covers(origin: Cell, size: CellSize, cell: Cell): boolean {
  return (
    cell.col >= origin.col &&
    cell.col < origin.col + size.cols &&
    cell.row >= origin.row &&
    cell.row < origin.row + size.rows
  );
}

/**
 * A placement is valid when every needed cell is free and, on an area with
 * gravity, the widget does not "float": the cells next to it on the gravity
 * side, if it is not against that edge, must be occupied.
 */
export function isValidOrigin(
  area: WidgetArea,
  size: CellSize,
  origin: Cell,
  occupied: boolean[][]
): boolean {
  const { cols, rows } = area;
  if (origin.col + size.cols > cols || origin.row + size.rows > rows) {
    return false;
  }
  for (let r = origin.row; r < origin.row + size.rows; r++) {
    for (let c = origin.col; c < origin.col + size.cols; c++) {
      if (occupied[r][c]) return false;
    }
  }
  if (area.gravity !== 'none') {
    const support =
      area.gravity === 'bottom' ? origin.row + size.rows : origin.row - 1;
    if (support >= 0 && support < rows) {
      for (let c = origin.col; c < origin.col + size.cols; c++) {
        if (!occupied[support][c]) return false;
      }
    }
  }
  return true;
}

/** Candidate origins, most preferred (gravity edge, then fill side) first. */
export function originOrder(area: WidgetArea): Cell[] {
  const rows = Array.from({ length: area.rows }, (_, i) => i);
  if (area.gravity === 'bottom') rows.reverse();
  const cols = Array.from({ length: area.cols }, (_, i) => i);
  if (area.colFill === 'right') cols.reverse();
  const order: Cell[] = [];
  for (const row of rows) {
    for (const col of cols) order.push({ col, row });
  }
  return order;
}

/**
 * Best valid origin for a widget of `size`. With a pressed cell, only
 * placements covering that cell count, so the press disambiguates (stacking
 * on top of a widget vs. filling the rest of the gravity row). `skip` is an
 * origin left out: a moved widget's current one, as moving it there is no
 * move. `occupied` should leave out a moved widget's own cells, so it can
 * overlap where it is now. `accepts` can turn down an origin for a reason the
 * area itself doesn't know, such as another area lying over it.
 */
export function findOrigin(
  area: WidgetArea,
  size: CellSize,
  occupied: boolean[][],
  pressedCell?: Cell,
  skip?: Cell,
  accepts?: (origin: Cell) => boolean
): Cell | null {
  for (const origin of originOrder(area)) {
    if (skip && skip.col === origin.col && skip.row === origin.row) continue;
    if (!isValidOrigin(area, size, origin, occupied)) continue;
    if (pressedCell && !covers(origin, size, pressedCell)) continue;
    if (accepts && !accepts(origin)) continue;
    return origin;
  }
  return null;
}
