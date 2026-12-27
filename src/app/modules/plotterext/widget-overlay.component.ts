// Widget overlay: a full-map-size layer with a 2x2 widget grid at each
// anchor position (top-right, top-center, bottom-center, bottom-left,
// bottom-right — top-left is reserved for Freeboard's own controls).
//
// The overlay itself never intercepts pointer events; only placed widget
// frames do. Adding a widget is a press-and-hold on an EMPTY anchor cell:
// a document-level capture listener watches presses that geometrically fall
// inside an anchor area (map interaction underneath is unaffected — the
// gesture only fires after the pointer stays put for the hold duration).
//
// Moving a widget (started from its long-press dialog) marks the cells it
// can go to; the user taps one, or drags the widget and lets go over one.
//
// Editing a widget (started from the map's context menu) lays a shield over
// every widget, as its iframe takes every press: a tap on one opens its
// dialog even when the widget never opens it itself.

import {
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { PlotterExtensionService } from './plotterext.service';
import { PlotterWidgetFrame } from './widget-frame.component';
import { ANCHORS, AnchorId, MAP_AREAS, PlacedWidget, parseSize } from './types';
import { AreaCell } from './widget-placement';
import { centerShift } from './widget-screen';

const HOLD_MS = 1500;
// A finger drifts over a 1.5 s hold, more so on a moving boat; the same
// tolerance as the map's own long-press (map.component.ts) keeps the hold
// alive while a pan still cancels it.
const MOVE_SLOP_PX = 15;

interface CellStyle {
  [key: string]: string;
}

@Component({
  selector: 'fb-plotterext-overlay',
  imports: [PlotterWidgetFrame, MatButtonModule, MatIconModule],
  template: `
    @if (service.filterChips().length) {
      <div class="pe-chips" [class.pe-chips-low]="byAnchor()['ct'].length > 0">
        @for (chip of service.filterChips(); track chip.type + chip.extension) {
          <div class="pe-chip" [class.pe-chip-large]="!chip.compact">
            <mat-icon class="pe-chip-icon">filter_alt</mat-icon>
            <span class="pe-chip-label">{{ chip.label }}</span>
            @if (!chip.compact) {
              <button
                class="pe-chip-clear pe-chip-shrink"
                (click)="compactChip(chip)"
                aria-label="Make filter indicator smaller"
                title="Make smaller"
              >
                <mat-icon>close_fullscreen</mat-icon>
              </button>
            }
            <button
              class="pe-chip-clear"
              (click)="clearChip(chip)"
              aria-label="Clear filter"
              title="Clear filter"
            >
              <mat-icon>close</mat-icon>
            </button>
          </div>
        }
      </div>
    }
    @for (anchor of anchors; track anchor) {
      <div
        class="pe-anchor"
        [class]="'pe-' + anchor"
        [class.pe-anchor-moving]="anchor === service.movingWidget()?.anchor"
        [attr.data-anchor]="anchor"
        [style]="anchorStyle(anchor)"
      >
        @for (placed of byAnchor()[anchor]; track placed.instanceId) {
          @let moving = placed === service.movingWidget();
          <div
            class="pe-cell"
            [class.pe-moving]="moving"
            [style]="cellStyle(placed)"
            [style.transform]="moving ? dragTransform() : null"
          >
            <fb-plotterext-widget [placed]="placed"></fb-plotterext-widget>
            @if (moving) {
              <div
                class="pe-move-shield"
                (pointerdown)="dragStart($event)"
                (pointermove)="dragMove($event)"
                (pointerup)="dragEnd($event)"
                (pointercancel)="pointerCancel($event)"
              ></div>
            } @else if (service.pickingMapWidget()) {
              <div
                class="pe-pick-shield"
                role="button"
                tabindex="0"
                [attr.aria-label]="'Edit ' + widgetTitle(placed)"
                (click)="service.pickMapWidget(placed)"
                (keydown.enter)="service.pickMapWidget(placed)"
                (keydown.space)="
                  $event.preventDefault(); service.pickMapWidget(placed)
                "
              ></div>
            }
          </div>
        }
        @for (
          cell of service.moveTargets()[anchor];
          track cell.col + ',' + cell.row
        ) {
          <div
            class="pe-slot"
            [class.pe-slot-hover]="isHovered(anchor, cell)"
            [style]="slotStyle(cell)"
            role="button"
            tabindex="0"
            [attr.aria-label]="'Move widget here: ' + areas[anchor].label"
            (click)="service.dropMovingWidget(anchor, cell)"
            (keydown.enter)="service.dropMovingWidget(anchor, cell)"
            (keydown.space)="
              $event.preventDefault(); service.dropMovingWidget(anchor, cell)
            "
          ></div>
        }
      </div>
    }
    @if (service.movingWidget()) {
      <div class="pe-move-bar">
        <mat-icon>open_with</mat-icon>
        <span>Drag the widget, or tap where it should go</span>
        <button mat-button (click)="cancelMove()">Cancel</button>
      </div>
    } @else if (service.pickingMapWidget()) {
      <div class="pe-move-bar">
        <mat-icon>edit</mat-icon>
        <span>
          @if (service.shownWidgets().length) {
            Tap the widget to edit
          } @else {
            No widgets on the map
          }
        </span>
        <button mat-button (click)="service.pickingMapWidget.set(false)">
          Cancel
        </button>
      </div>
    }
  `,
  styles: [
    `
      :host {
        position: absolute;
        inset: 0;
        z-index: 2000;
        pointer-events: none;
        /* keep in sync with cellHeightPx()/WIDGET_CELL_GAP in types.ts */
        --pe-cell-w: clamp(96px, 11vw, 150px);
        --pe-cell-h: clamp(84px, 9.5vw, 124px);
        --pe-gap: 6px;
        --pe-margin: 10px;
      }
      .pe-anchor {
        position: absolute;
        display: grid;
        /* grid-template-columns is set per-anchor (see anchorStyle) so corners
           can be wider than the center anchors */
        grid-template-rows: repeat(2, var(--pe-cell-h));
        gap: var(--pe-gap);
        pointer-events: none;
      }
      /* above the areas that lie over it on a narrow screen, so their drop
         targets don't cover the widget the user has to grab */
      .pe-anchor-moving {
        z-index: 1;
      }
      /* corner areas sit flush against the screen sides; vertical offsets
         keep clear of Freeboard's top icon row and bottom status bar */
      .pe-tr {
        /* flush against the screen top; the right-hand toolbar pushes down to
           sit below this widget stack (see toolbarTopOffset) */
        top: 0;
        right: 0;
      }
      .pe-ct {
        top: 0;
        left: 50%;
        transform: translateX(calc(-50% + var(--pe-center-shift, 0px)));
      }
      .pe-cb {
        /* flush against the screen bottom; the Lat/Lon status bar lifts to
           sit above the widget stacks under it (see BottomClearanceDirective) */
        bottom: 0;
        left: 50%;
        transform: translateX(calc(-50% + var(--pe-center-shift, 0px)));
      }
      .pe-bl {
        bottom: 0;
        left: 0;
      }
      .pe-br {
        bottom: 0;
        right: 0;
      }
      .pe-cell {
        position: relative;
        pointer-events: auto;
        overflow: hidden;
        border-radius: 10px;
        box-shadow: 0 1px 5px rgba(0, 0, 0, 0.35);
      }
      /* a widget being moved, and the cells it can be dropped on */
      .pe-moving {
        position: relative;
        z-index: 2;
        outline: 3px solid #29b6f6;
        opacity: 0.85;
      }
      .pe-move-shield {
        position: absolute;
        inset: 0;
        cursor: grab;
        touch-action: none;
      }
      /* over every widget while one is picked to edit */
      .pe-pick-shield {
        position: absolute;
        inset: 0;
        z-index: 1;
        border-radius: 10px;
        border: 2px dashed #29b6f6;
        background: rgba(41, 182, 246, 0.12);
        cursor: pointer;
      }
      .pe-pick-shield:hover,
      .pe-pick-shield:focus-visible {
        background: rgba(41, 182, 246, 0.35);
        outline: none;
      }
      .pe-slot {
        pointer-events: auto;
        border-radius: 10px;
        border: 2px dashed #29b6f6;
        background: rgba(41, 182, 246, 0.15);
        cursor: pointer;
      }
      .pe-slot:focus-visible {
        outline: 3px solid #29b6f6;
      }
      .pe-slot-hover {
        background: rgba(41, 182, 246, 0.45);
      }
      .pe-move-bar {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        align-items: center;
        gap: 8px;
        /* above the area of the widget being moved */
        z-index: 2;
        padding: 4px 4px 4px 12px;
        border-radius: 20px;
        background: rgba(20, 26, 32, 0.85);
        color: #e8edf2;
        pointer-events: auto;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
      }
      .pe-move-bar button {
        color: #29b6f6;
      }
      /* active resource-filter chips */
      /* between the left and right button columns (50px, drawn above this
         overlay), so the chips wrap rather than run under them or off a
         narrow screen; only the chips themselves take presses */
      .pe-chips {
        position: absolute;
        top: 8px;
        left: 56px;
        right: 56px;
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 6px;
        pointer-events: none;
        z-index: 1;
      }
      .pe-chips-low {
        top: calc(2 * var(--pe-cell-h) + var(--pe-gap) + 10px);
      }
      .pe-chip {
        display: flex;
        align-items: center;
        gap: 4px;
        background: rgba(20, 26, 32, 0.85);
        color: #e8edf2;
        border-radius: 16px;
        padding: 3px 6px 3px 10px;
        font-size: 12px;
        box-sizing: border-box;
        min-width: 0;
        max-width: min(320px, 100%);
        pointer-events: auto;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
      }
      .pe-chip-icon {
        flex: none;
        font-size: 16px;
        width: 16px;
        height: 16px;
        color: #29b6f6;
      }
      .pe-chip-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .pe-chip-clear {
        display: flex;
        align-items: center;
        justify-content: center;
        border: none;
        background: rgba(255, 255, 255, 0.15);
        color: #e8edf2;
        border-radius: 50%;
        width: 20px;
        height: 20px;
        padding: 0;
        cursor: pointer;
      }
      .pe-chip-clear mat-icon {
        font-size: 14px;
        width: 14px;
        height: 14px;
      }
      /* a new filter's chip: large, so the filter is not forgotten */
      .pe-chip.pe-chip-large {
        gap: 10px;
        border-radius: 32px;
        padding: 8px 10px 8px 18px;
        font-size: 22px;
        max-width: min(640px, 100%);
        border: 2px solid #29b6f6;
      }
      .pe-chip-large .pe-chip-icon {
        font-size: 30px;
        width: 30px;
        height: 30px;
      }
      .pe-chip-large .pe-chip-clear {
        width: 40px;
        height: 40px;
        flex: none;
      }
      .pe-chip-large .pe-chip-clear mat-icon {
        font-size: 24px;
        width: 24px;
        height: 24px;
      }
    `
  ]
})
export class PlotterExtensionOverlay implements OnInit, OnDestroy {
  anchors = ANCHORS;
  areas = MAP_AREAS;

  byAnchor = computed(() => {
    const result: Record<string, PlacedWidget[]> = {};
    for (const anchor of ANCHORS) result[anchor] = [];
    for (const placed of this.service.shownWidgets()) {
      result[placed.anchor]?.push(placed);
    }
    return result;
  });

  protected service = inject(PlotterExtensionService);
  private zone = inject(NgZone);
  private host = inject(ElementRef<HTMLElement>);

  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private downPoint: { x: number; y: number } | null = null;
  private onPointerDown = (e: PointerEvent) => this.pointerDown(e);
  private onPointerMove = (e: PointerEvent) => this.pointerMove(e);
  private onPointerEnd = () => this.cancelHold();
  private unregisterHitTester: (() => void) | null = null;
  private sizeObserver: ResizeObserver | null = null;

  constructor() {
    // A move can end without this overlay (its widget hidden by a resize), or
    // switch straight to another widget, so a drag still in hand must not
    // carry its offset or its pointer into the next move.
    effect(() => {
      this.service.movingWidget();
      untracked(() => this.dragCancel());
    });
  }

  ngOnInit() {
    // Expose this overlay's screen->cell hit test to the host service so the
    // desktop right-click menu can resolve a point to an anchor cell.
    this.unregisterHitTester = this.service.registerHitTester((x, y) =>
      this.hitTestAll(x, y)
    );
    this.watchSize();
    // Outside Angular: these fire for every map interaction.
    this.zone.runOutsideAngular(() => {
      document.addEventListener('pointerdown', this.onPointerDown, true);
      document.addEventListener('pointermove', this.onPointerMove, true);
      document.addEventListener('pointerup', this.onPointerEnd, true);
      document.addEventListener('pointercancel', this.onPointerEnd, true);
    });
  }

  /** Report the overlay's size: a drawer beside the map makes it narrower. */
  private watchSize() {
    if (typeof ResizeObserver === 'undefined') return;
    const host = this.host.nativeElement as HTMLElement;
    this.sizeObserver = new ResizeObserver(() =>
      this.zone.run(() =>
        this.service.overlaySize.set({
          width: host.clientWidth,
          height: host.clientHeight
        })
      )
    );
    this.sizeObserver.observe(host);
  }

  ngOnDestroy() {
    this.cancelHold();
    this.sizeObserver?.disconnect();
    this.unregisterHitTester?.();
    this.unregisterHitTester = null;
    document.removeEventListener('pointerdown', this.onPointerDown, true);
    document.removeEventListener('pointermove', this.onPointerMove, true);
    document.removeEventListener('pointerup', this.onPointerEnd, true);
    document.removeEventListener('pointercancel', this.onPointerEnd, true);
  }

  /** Column widths, and the shift that centers ct/cb (see centerShift). */
  anchorStyle(anchor: AnchorId): CellStyle {
    const style: CellStyle = {
      'grid-template-columns': `repeat(${MAP_AREAS[anchor].cols}, var(--pe-cell-w))`
    };
    const shift = centerShift(
      anchor,
      this.byAnchor()[anchor].map((placed) => {
        const def = this.service.widgetDef(placed.extension, placed.widget);
        return {
          col: placed.col,
          row: placed.row,
          size: parseSize(def?.size ?? '1x1')
        };
      })
    );
    if (shift) {
      style['--pe-center-shift'] =
        `calc((var(--pe-cell-w) + var(--pe-gap)) * ${shift})`;
    }
    return style;
  }

  cellStyle(placed: PlacedWidget): CellStyle {
    const def = this.service.widgetDef(placed.extension, placed.widget);
    const { cols, rows } = parseSize(def?.size ?? '1x1');
    return {
      'grid-column': `${placed.col + 1} / span ${cols}`,
      'grid-row': `${placed.row + 1} / span ${rows}`
    };
  }

  slotStyle(cell: { col: number; row: number }): CellStyle {
    return {
      'grid-column': `${cell.col + 1}`,
      'grid-row': `${cell.row + 1}`
    };
  }

  widgetTitle(placed: PlacedWidget): string {
    return (
      this.service.widgetDef(placed.extension, placed.widget)?.title ??
      placed.widget
    );
  }

  clearChip(chip: { type: string; extension: string }) {
    this.service.clearResourceFilter(chip.extension, chip.type);
  }

  compactChip(chip: { type: string; extension: string }) {
    this.service.compactFilterChip(chip.extension, chip.type);
  }

  // ---------- dragging a widget being moved ----------

  private drag: {
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;
  private readonly dragOffset = signal<{ x: number; y: number } | null>(null);
  private readonly dragOver = signal<AreaCell | null>(null);

  dragTransform = computed(() => {
    const offset = this.dragOffset();
    return offset ? `translate(${offset.x}px, ${offset.y}px)` : null;
  });

  isHovered(anchor: AnchorId, cell: { col: number; row: number }): boolean {
    const over = this.dragOver();
    return (
      !!over &&
      over.anchor === anchor &&
      over.cell.col === cell.col &&
      over.cell.row === cell.row
    );
  }

  dragStart(e: PointerEvent) {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.drag) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    this.drag = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false
    };
  }

  /** Whether an event is from the pointer that started the drag. */
  private isDragPointer(e: PointerEvent): boolean {
    return !!this.drag && this.drag.pointerId === e.pointerId;
  }

  dragMove(e: PointerEvent) {
    if (!this.drag || !this.isDragPointer(e)) return;
    const x = e.clientX - this.drag.x;
    const y = e.clientY - this.drag.y;
    if (!this.drag.moved && x * x + y * y <= MOVE_SLOP_PX * MOVE_SLOP_PX) {
      return;
    }
    this.drag.moved = true;
    this.dragOffset.set({ x, y });
    this.dragOver.set(this.dropTargetAt(e.clientX, e.clientY));
  }

  /**
   * The drop target under a point: the one a tap there would hit. Targets of
   * two areas can still share a narrow strip, and there the one drawn on top
   * counts: the moving widget's own area, else the last one in the page.
   */
  private dropTargetAt(x: number, y: number): AreaCell | null {
    const targets = this.service.moveTargets();
    const hits = this.hitTestAll(x, y).filter(({ anchor, cell }) =>
      targets[anchor].some((c) => c.col === cell.col && c.row === cell.row)
    );
    const own = this.service.movingWidget()?.anchor;
    return hits.find((h) => h.anchor === own) ?? hits.at(-1) ?? null;
  }

  dragEnd(e: PointerEvent) {
    // a second finger lifting must not end or cancel the drag in hand
    if (!this.isDragPointer(e)) return;
    const drag = this.drag;
    this.dragCancel();
    if (!drag) return;
    if (!drag.moved) {
      // A tap on the widget being moved leaves it where it is.
      this.cancelMove();
      return;
    }
    const target = this.dropTargetAt(e.clientX, e.clientY);
    if (target) this.service.dropMovingWidget(target.anchor, target.cell);
  }

  cancelMove() {
    this.dragCancel();
    this.service.cancelMove();
  }

  pointerCancel(e: PointerEvent) {
    if (this.isDragPointer(e)) this.dragCancel();
  }

  dragCancel() {
    this.drag = null;
    this.dragOffset.set(null);
    this.dragOver.set(null);
  }

  // ---------- press-and-hold to add ----------

  private pointerDown(e: PointerEvent) {
    this.cancelHold();
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.service.movingWidget() || this.service.pickingMapWidget()) return;
    // Ignore presses on dialogs, menus, or other app chrome — only presses
    // that reach the map (or empty overlay space) count. This includes the
    // overlay's own chrome: placed widget cells (.pe-cell) and the filter-chip
    // bar (.pe-chips, which covers the chip body, label and clear button),
    // and extension windows floating over the map (.fb-pe-window, plus the
    // backdrop behind a modal one). A panel the user moves by holding it
    // ([fbMovablePanel]) is app chrome too, as is the side drawer: on a narrow
    // screen the anchor areas reach under it, and the widget panel in it has
    // a press-and-hold of its own.
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.cdk-overlay-container, mat-dialog-container, button, mat-toolbar, .pe-cell, .pe-chips, .fb-pe-window, .fb-pe-window-backdrop, [fbMovablePanel], fb-plotterext-panel-drawer'
      )
    ) {
      return;
    }
    const hits = this.hitTestAll(e.clientX, e.clientY);
    // A cell this screen hides a widget in opens that widget's settings. The
    // anchor areas overlap on a phone, so every area under the press counts.
    let hidden: PlacedWidget | null = null;
    for (const h of hits) {
      hidden ??= this.service.hiddenWidgetAt(h.anchor, h.cell);
    }
    const free = hidden ? null : this.service.addableCell(hits);
    if (!hidden && !free) return;
    this.downPoint = { x: e.clientX, y: e.clientY };
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      this.zone.run(() => {
        if (hidden) this.service.openConfigPanel(hidden);
        else if (free) this.service.openAddWidgetPicker(free.anchor, free.cell);
      });
    }, HOLD_MS);
  }

  private pointerMove(e: PointerEvent) {
    if (!this.holdTimer || !this.downPoint) return;
    const dx = e.clientX - this.downPoint.x;
    const dy = e.clientY - this.downPoint.y;
    if (dx * dx + dy * dy > MOVE_SLOP_PX * MOVE_SLOP_PX) this.cancelHold();
  }

  private cancelHold() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.downPoint = null;
  }

  /** The cell of every anchor area under a point, in page order. */
  private hitTestAll(x: number, y: number): AreaCell[] {
    const hits: AreaCell[] = [];
    const areas = (this.host.nativeElement as HTMLElement).querySelectorAll(
      '.pe-anchor'
    );
    for (const area of Array.from(areas)) {
      const rect = area.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
        continue;
      }
      const anchor = (area as HTMLElement).dataset['anchor'] as AnchorId;
      const { cols, rows } = MAP_AREAS[anchor];
      const col = Math.min(
        cols - 1,
        Math.max(0, Math.floor(((x - rect.left) / rect.width) * cols))
      );
      const row = Math.min(
        rows - 1,
        Math.max(0, Math.floor(((y - rect.top) / rect.height) * rows))
      );
      hits.push({ anchor, cell: { col, row } });
    }
    return hits;
  }
}
