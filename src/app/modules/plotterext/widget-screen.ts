// Where the map's widget areas are on screen. Each area has a fixed number of
// columns, so on a screen narrower than about 1540 px neighbouring areas lie
// over each other, and which cells are usable depends on what the other areas
// show. Pure functions; the CSS in widget-overlay.component.ts draws the same
// layout, so keep the two in sync.

import { AreaWidget, Cell } from './widget-placement';
import { AnchorId, MAP_AREAS, WIDGET_CELL_GAP } from './types';

/** The overlay's size and the size of a widget cell on it, in px. */
export interface WidgetScreen {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A cell of an area offered as a drop target, and where it is on screen. */
export interface ScreenCell extends Cell {
  anchor: AnchorId;
  rect: ScreenRect;
}

/**
 * How far two widgets may lie over each other, or one reach past the edge,
 * and still count as clear. A 360 px wide phone fits a corner cell, both
 * center cells and the other corner cell with 15 px of overlap.
 */
const OVERLAP_TOLERANCE_PX = 16;

export function isCenterArea(anchor: AnchorId): boolean {
  return anchor === 'ct' || anchor === 'cb';
}

/**
 * How far a center area shifts, in columns, to center its content as a unit:
 * half a column when its widgets use only one of the two, so a lone 1x1 sits
 * dead-center. Corner areas never shift.
 */
export function centerShift(anchor: AnchorId, widgets: AreaWidget[]): number {
  if (!isCenterArea(anchor)) return 0;
  const { cols } = MAP_AREAS[anchor];
  const used = new Set<number>();
  for (const w of widgets) {
    for (let c = w.col; c < w.col + w.size.cols && c < cols; c++) used.add(c);
  }
  if (used.size !== 1) return 0;
  return used.has(0) ? 0.5 : -0.5;
}

/**
 * Whether a lone center widget's shift hides the place beside it: shifted, that
 * place reaches a corner's first column, while the pair fits between the
 * corners. True on a phone, about 360 to 460 px wide.
 */
export function shiftHidesCenterPlace(screen: WidgetScreen): boolean {
  const { width, cellWidth } = screen;
  const pairWidth = 2 * cellWidth + WIDGET_CELL_GAP;
  const besidePair = (width - pairWidth) / 2;
  const halfColumn = (cellWidth + WIDGET_CELL_GAP) / 2;
  const needed = cellWidth - OVERLAP_TOLERANCE_PX;
  return besidePair >= needed && besidePair - halfColumn < needed;
}

/** Where a widget, or a cell given as a 1x1 one, is on screen. */
export function screenRect(
  anchor: AnchorId,
  widget: AreaWidget,
  shift: number,
  screen: WidgetScreen
): ScreenRect {
  const { cols, rows, gravity, colFill } = MAP_AREAS[anchor];
  const stepX = screen.cellWidth + WIDGET_CELL_GAP;
  const stepY = screen.cellHeight + WIDGET_CELL_GAP;
  const spareX = screen.width - (cols * stepX - WIDGET_CELL_GAP);
  const spareY = screen.height - (rows * stepY - WIDGET_CELL_GAP);
  let areaLeft = colFill === 'right' ? spareX : 0;
  if (isCenterArea(anchor)) areaLeft = spareX / 2 + shift * stepX;
  const areaTop = gravity === 'bottom' ? spareY : 0;
  const left = areaLeft + widget.col * stepX;
  const top = areaTop + widget.row * stepY;
  return {
    left,
    top,
    right: left + widget.size.cols * stepX - WIDGET_CELL_GAP,
    bottom: top + widget.size.rows * stepY - WIDGET_CELL_GAP
  };
}

export function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return (
    Math.min(a.right, b.right) - Math.max(a.left, b.left) >
      OVERLAP_TOLERANCE_PX &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > OVERLAP_TOLERANCE_PX
  );
}

export function isOffScreen(rect: ScreenRect, screen: WidgetScreen): boolean {
  return (
    rect.left < -OVERLAP_TOLERANCE_PX ||
    rect.top < -OVERLAP_TOLERANCE_PX ||
    rect.right > screen.width + OVERLAP_TOLERANCE_PX ||
    rect.bottom > screen.height + OVERLAP_TOLERANCE_PX
  );
}

/**
 * How far a cell is from the screen edge its area builds from, in cells. The
 * center columns count as half a cell out: behind a corner's first column but
 * before its second, so a corner gives up its far columns to the center.
 */
export function edgeDistance(anchor: AnchorId, cell: Cell): number {
  const { cols, rows, gravity, colFill } = MAP_AREAS[anchor];
  const fromRow = gravity === 'bottom' ? rows - 1 - cell.row : cell.row;
  if (isCenterArea(anchor)) return fromRow + 0.5;
  return fromRow + (colFill === 'right' ? cols - 1 - cell.col : cell.col);
}

/**
 * The cells left when, of any that lie over each other, only the one closest
 * to its own area's edge is kept. In the order given.
 */
export function withoutOverlaps(cells: ScreenCell[]): ScreenCell[] {
  const kept = new Set<ScreenCell>();
  const closestFirst = [...cells].sort(
    (a, b) => edgeDistance(a.anchor, a) - edgeDistance(b.anchor, b)
  );
  for (const cell of closestFirst) {
    if (![...kept].some((k) => overlaps(k.rect, cell.rect))) kept.add(cell);
  }
  return cells.filter((cell) => kept.has(cell));
}
