// The widget panel's pages: which ones are shown, the blank page at the end,
// and the grid each page is. Pure functions of the stored panel, so the rules
// are testable apart from the UI.

import {
  CellSize,
  PANEL_DEFAULT_COLUMNS,
  PlacedWidget,
  WidgetArea,
  WidgetPanelPage
} from './types';
import { AreaWidget, Cell, findOrigin, occupancy } from './widget-placement';

/** The stored widget panel (`plotterExtensions.panel`). */
export interface WidgetPanel {
  pages: WidgetPanelPage[];
  widgets: PlacedWidget[];
}

export function blankPage(id: string): WidgetPanelPage {
  return { id, cols: PANEL_DEFAULT_COLUMNS };
}

function holdsWidgets(panel: WidgetPanel, page: WidgetPanelPage): boolean {
  return panel.widgets.some((w) => w.anchor === page.id);
}

/**
 * The pages to show, in order. There is always one blank page at the end, so
 * the user never needs an "Add page" button: the last stored page when it is
 * empty, otherwise `blank`. An empty page anywhere else is not shown.
 */
export function shownPages(
  panel: WidgetPanel,
  blank: WidgetPanelPage
): WidgetPanelPage[] {
  const pages = panel.pages.filter(
    (page, i) => i === panel.pages.length - 1 || holdsWidgets(panel, page)
  );
  const last = pages.at(-1);
  return last && !holdsWidgets(panel, last) ? pages : [...pages, blank];
}

/**
 * Drop stored pages left empty, except the last one, which is the blank page
 * when the user has given it a title or column count. A widget whose page is
 * gone is dropped too.
 */
export function prunePages(panel: WidgetPanel) {
  panel.pages = panel.pages.filter(
    (page, i) =>
      holdsWidgets(panel, page) ||
      (i === panel.pages.length - 1 &&
        (!!page.title || page.cols !== PANEL_DEFAULT_COLUMNS))
  );
  const ids = new Set(panel.pages.map((p) => p.id));
  panel.widgets = panel.widgets.filter((w) => ids.has(w.anchor));
}

/**
 * A page's grid: its columns, and enough rows to fill `fitRows` (what the
 * panel shows without scrolling) or to reach its lowest widget. Never fewer
 * than two, so a widget two rows tall fits a short panel (the page scrolls).
 */
export function pageArea(
  page: WidgetPanelPage,
  label: string,
  widgets: AreaWidget[],
  fitRows: number
): WidgetArea {
  const lowest = Math.max(0, ...widgets.map((w) => w.row + w.size.rows));
  return {
    label,
    cols: page.cols,
    rows: Math.max(2, fitRows, lowest),
    gravity: 'none',
    colFill: 'left'
  };
}

/** Where a widget of `size` goes when the user presses `cell`, if it fits. */
export function originAt(
  area: WidgetArea,
  widgets: AreaWidget[],
  size: CellSize,
  cell: Cell
): Cell | null {
  return findOrigin(area, size, occupancy(area, widgets), cell);
}

/**
 * The column counts a page of `current` columns can change to: every widget
 * on it must still fit. A widget whose size is unknown (its extension is
 * away) keeps the current count, so it still fits when the extension returns.
 */
export function columnsThatFit(
  choices: number[],
  current: number,
  widgets: Array<Cell & { size: CellSize | null }>
): number[] {
  const needed = Math.max(
    0,
    ...widgets.map((w) => (w.size ? w.col + w.size.cols : current))
  );
  return choices.filter((cols) => cols >= needed);
}

/** A cell a widget being moved can be dropped on, and where it then goes. */
export interface MoveTarget extends Cell {
  origin: Cell;
}

/**
 * The cells of a page a widget being moved can be dropped on. Each resolves
 * to an origin the way a press does when adding a widget. `others` are the
 * page's other widgets; `from` is the widget's origin when it is on this page
 * already, and a cell that only fits it there is no move, so it is left out.
 */
export function moveTargets(
  area: WidgetArea,
  others: AreaWidget[],
  size: CellSize,
  from?: Cell
): MoveTarget[] {
  const occupied = occupancy(area, others);
  const targets: MoveTarget[] = [];
  for (let row = 0; row < area.rows; row++) {
    for (let col = 0; col < area.cols; col++) {
      const origin = findOrigin(area, size, occupied, { col, row }, from);
      if (origin) targets.push({ col, row, origin });
    }
  }
  return targets;
}
