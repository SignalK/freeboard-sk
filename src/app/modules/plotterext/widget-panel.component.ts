// The widget panel shown in the side drawer: pages of widget cells, for
// readings wanted now and then rather than on the chart all the time. Only
// the page on screen is loaded; the drawer destroys the panel when it closes.
// A widget is moved the way it is on the map: its settings dialog starts the
// move, then it is dragged or a highlighted cell tapped, on any page.
// The page settings can also pick a widget to move or remove: a widget's
// iframe takes every press, so one that never opens its own settings dialog
// could otherwise be neither moved nor removed.

import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AppFacade } from 'src/app/app.facade';
import { PlotterExtensionService } from './plotterext.service';
import { PlotterWidgetFrame } from './widget-frame.component';
import {
  PANEL_COLUMN_CHOICES,
  PlacedWidget,
  WIDGET_CELL_GAP,
  WidgetCandidate,
  parseSize
} from './types';
import { AreaWidget, Cell, occupancy } from './widget-placement';
import {
  MoveTarget,
  columnsThatFit,
  moveTargets,
  originAt,
  pageArea
} from './widget-panel';

// Height over width of a cell, as on the map (--pe-cell-h / --pe-cell-w in
// the widget overlay), so a widget looks the same in both places.
const CELL_ASPECT = 9.5 / 11;
// Same press-and-hold as the map's widget cells (widget-overlay.component.ts).
const HOLD_MS = 1500;
const MOVE_SLOP_PX = 15;

@Component({
  selector: 'fb-widget-panel',
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
    PlotterWidgetFrame
  ],
  template: `
    <div class="wp-nav">
      <button
        mat-icon-button
        (click)="goTo(index() - 1)"
        [disabled]="index() === 0"
        aria-label="Previous page"
      >
        <mat-icon>chevron_left</mat-icon>
      </button>
      <div class="wp-dots">
        @for (p of pages(); track p.id; let i = $index) {
          <button
            class="wp-dot"
            [class.wp-dot-on]="i === index()"
            (click)="goTo(i)"
            [attr.aria-label]="'Page ' + (i + 1)"
            [attr.aria-current]="i === index() ? 'page' : null"
          ></button>
        }
      </div>
      <button
        mat-icon-button
        (click)="goTo(index() + 1)"
        [disabled]="index() === pages().length - 1"
        aria-label="Next page"
      >
        <mat-icon>chevron_right</mat-icon>
      </button>
    </div>
    <div class="wp-pagebar">
      <span></span>
      <span class="wp-title">{{ pageLabel() }}</span>
      <button
        mat-icon-button
        (click)="settingsOpen.set(!settingsOpen())"
        [attr.aria-expanded]="settingsOpen()"
        aria-label="Page settings"
        matTooltip="Page settings"
      >
        <mat-icon>settings</mat-icon>
      </button>
    </div>
    @if (settingsOpen()) {
      <div class="wp-settings">
        <mat-form-field subscriptSizing="dynamic" class="wp-title-field">
          <mat-label>Title</mat-label>
          <input
            matInput
            [value]="page().title ?? ''"
            [placeholder]="defaultLabel()"
            (change)="setTitle($any($event.target).value)"
          />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic" class="wp-cols-field">
          <mat-label>Columns</mat-label>
          <mat-select
            [value]="page().cols"
            (selectionChange)="setColumns($event.value)"
          >
            @for (cols of columnChoices(); track cols) {
              <mat-option [value]="cols">{{ cols }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <div class="wp-settings wp-pick-actions">
        <button
          mat-stroked-button
          (click)="startPick('move')"
          [disabled]="!pageWidgets().length"
        >
          <mat-icon>open_with</mat-icon> Move widget
        </button>
        <button
          mat-stroked-button
          (click)="startPick('remove')"
          [disabled]="!pageWidgets().length"
        >
          <mat-icon>delete</mat-icon> Remove widget
        </button>
      </div>
    }
    <div class="wp-body" #body>
      <div
        class="wp-grid"
        #grid
        [style.grid-template-columns]="'repeat(' + page().cols + ', 1fr)'"
        [style.grid-auto-rows.px]="cellHeight()"
      >
        @for (placed of pageWidgets(); track placed.instanceId) {
          @let moving =
            placed.instanceId === service.movingPanelWidget()?.instanceId;
          <div
            class="wp-cell"
            [class.wp-moving]="moving"
            [style]="cellStyle(placed)"
            [style.transform]="moving ? dragTransform() : null"
          >
            <fb-plotterext-widget [placed]="placed"></fb-plotterext-widget>
            @if (moving) {
              <div
                class="wp-move-shield"
                (pointerdown)="dragStart($event)"
                (pointermove)="dragMove($event)"
                (pointerup)="dragEnd($event)"
                (pointercancel)="pointerCancel($event)"
              ></div>
            } @else if (pick()) {
              <div
                class="wp-pick-shield"
                role="button"
                tabindex="0"
                [attr.aria-label]="
                  (pick() === 'remove' ? 'Remove ' : 'Move ') +
                  widgetTitle(placed)
                "
                (click)="pickWidget(placed)"
                (keydown.enter)="pickWidget(placed)"
                (keydown.space)="$event.preventDefault(); pickWidget(placed)"
              ></div>
            }
          </div>
        }
        @for (cell of emptyCells(); track cell.col + ',' + cell.row) {
          <div
            class="wp-empty"
            [style.grid-column]="cell.col + 1"
            [style.grid-row]="cell.row + 1"
            role="button"
            tabindex="0"
            aria-label="Add a widget here"
            (pointerdown)="holdStart($event, cell)"
            (pointermove)="holdMove($event)"
            (pointerup)="holdCancel()"
            (pointercancel)="holdCancel()"
            (pointerleave)="holdCancel()"
            (contextmenu)="$event.preventDefault(); addAt(cell)"
            (keydown.enter)="addAt(cell)"
          ></div>
        }
        @for (target of targets(); track target.col + ',' + target.row) {
          <div
            class="wp-slot"
            [class.wp-slot-hover]="target === dragOver()"
            [style.grid-column]="target.col + 1"
            [style.grid-row]="target.row + 1"
            role="button"
            tabindex="0"
            aria-label="Move the widget here"
            (click)="drop(target)"
            (keydown.enter)="drop(target)"
            (keydown.space)="$event.preventDefault(); drop(target)"
          ></div>
        }
      </div>
      @if (!pageWidgets().length && !service.movingPanelWidget()) {
        <div class="wp-hint">
          @if (hasWidgetChoices()) {
            Press and hold an empty space to add a widget
          } @else {
            No installed extension provides widgets
          }
        </div>
      }
    </div>
    @if (service.movingPanelWidget(); as moving) {
      <div class="wp-move-bar">
        <mat-icon>open_with</mat-icon>
        <span>
          @if (moving.anchor === page().id) {
            Drag the widget, or tap where it should go
          } @else if (targets().length) {
            Tap where the widget should go
          } @else {
            The widget does not fit on this page
          }
        </span>
        <button mat-button (click)="cancelMove()">Cancel</button>
      </div>
    } @else if (pick(); as action) {
      <div class="wp-move-bar">
        <mat-icon>{{ action === 'remove' ? 'delete' : 'open_with' }}</mat-icon>
        <span>
          @if (!pageWidgets().length) {
            No widgets on this page
          } @else if (action === 'remove') {
            Tap the widget to remove
          } @else {
            Tap the widget to move
          }
        </span>
        <button mat-button (click)="pick.set(null)">Cancel</button>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      /* the title is centered between an empty column and the gear */
      .wp-pagebar {
        display: grid;
        grid-template-columns: 48px 1fr 48px;
        align-items: center;
        padding: 0 4px;
        flex: 0 0 auto;
      }
      .wp-title {
        text-align: center;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .wp-settings {
        display: flex;
        gap: 8px;
        padding: 4px 10px 8px;
        flex: 0 0 auto;
      }
      .wp-title-field {
        flex: 1;
      }
      .wp-cols-field {
        width: 90px;
      }
      .wp-body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        /* cells are sized from this width: a scrollbar coming and going
           would resize them and could bring it back again */
        scrollbar-gutter: stable;
        position: relative;
        padding: 0 10px;
      }
      .wp-grid {
        display: grid;
        gap: ${WIDGET_CELL_GAP}px;
      }
      .wp-cell {
        position: relative;
        overflow: hidden;
        border-radius: 10px;
        box-shadow: 0 1px 5px rgba(0, 0, 0, 0.35);
      }
      .wp-empty {
        border-radius: 10px;
        border: 1px dashed rgba(255, 255, 255, 0.14);
        touch-action: manipulation;
      }
      .wp-empty:hover,
      .wp-empty:focus-visible {
        border-color: rgba(41, 182, 246, 0.6);
        outline: none;
      }
      .wp-moving {
        position: relative;
        z-index: 2;
        outline: 2px solid #29b6f6;
        outline-offset: 2px;
      }
      /* over the widget, so a drag moves it instead of reaching its iframe */
      .wp-move-shield {
        position: absolute;
        inset: 0;
        cursor: grab;
        touch-action: none;
      }
      .wp-pick-actions button {
        flex: 1;
      }
      .wp-pick-shield {
        position: absolute;
        inset: 0;
        z-index: 1;
        border-radius: 10px;
        border: 2px dashed #29b6f6;
        background: rgba(41, 182, 246, 0.12);
        cursor: pointer;
      }
      .wp-pick-shield:hover,
      .wp-pick-shield:focus-visible {
        background: rgba(41, 182, 246, 0.35);
        outline: none;
      }
      .wp-slot {
        z-index: 1;
        border-radius: 10px;
        border: 2px dashed rgba(41, 182, 246, 0.7);
        background: rgba(41, 182, 246, 0.12);
        cursor: pointer;
      }
      .wp-slot-hover,
      .wp-slot:hover,
      .wp-slot:focus-visible {
        background: rgba(41, 182, 246, 0.35);
        outline: none;
      }
      .wp-move-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 4px 4px 12px;
        flex: 0 0 auto;
        border-top: 1px solid rgba(255, 255, 255, 0.12);
      }
      .wp-move-bar span {
        flex: 1;
      }
      .wp-hint {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 24px;
        text-align: center;
        opacity: 0.6;
        pointer-events: none;
      }
      .wp-nav {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        flex: 0 0 auto;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      }
      .wp-dots {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 2px;
      }
      .wp-dot {
        width: 20px;
        height: 20px;
        padding: 0;
        border: none;
        background: transparent;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .wp-dot::after {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.3);
      }
      .wp-dot-on::after {
        background: #29b6f6;
      }
    `
  ]
})
export class WidgetPanelComponent implements OnInit, OnDestroy {
  protected service = inject(PlotterExtensionService);
  private app = inject(AppFacade);

  @ViewChild('body', { static: true })
  private body!: ElementRef<HTMLElement>;
  @ViewChild('grid', { static: true })
  private grid!: ElementRef<HTMLElement>;

  protected settingsOpen = signal(false);
  /** Set while the next tap on a widget moves or removes it. */
  protected pick = signal<'move' | 'remove' | null>(null);
  private bodySize = signal({ width: 0, height: 0 });
  private resizeObserver?: ResizeObserver;

  protected pages = this.service.panelPages;
  protected index = computed(() =>
    Math.min(this.service.widgetPanelPage(), this.pages().length - 1)
  );
  protected page = computed(() => this.pages()[this.index()]);
  protected defaultLabel = computed(() => `Page ${this.index() + 1}`);
  protected pageLabel = computed(
    () => this.page().title || this.defaultLabel()
  );

  protected pageWidgets = computed(() =>
    this.service.activePanelWidgets().filter((p) => p.anchor === this.page().id)
  );
  private areaWidgets = computed<AreaWidget[]>(() =>
    this.pageWidgets().map((p) => ({
      col: p.col,
      row: p.row,
      size: this.sizeOf(p)
    }))
  );

  protected cellHeight = computed(() => {
    const cols = this.page().cols;
    const width = this.bodySize().width;
    return Math.max(
      1,
      ((width - (cols - 1) * WIDGET_CELL_GAP) / cols) * CELL_ASPECT
    );
  });
  private area = computed(() => {
    const fitRows = Math.floor(
      (this.bodySize().height + WIDGET_CELL_GAP) /
        (this.cellHeight() + WIDGET_CELL_GAP)
    );
    return pageArea(this.page(), this.pageLabel(), this.areaWidgets(), fitRows);
  });
  protected emptyCells = computed(() => {
    const area = this.area();
    const occupied = occupancy(area, this.areaWidgets());
    const cells: Cell[] = [];
    for (let row = 0; row < area.rows; row++) {
      for (let col = 0; col < area.cols; col++) {
        if (!occupied[row][col]) cells.push({ col, row });
      }
    }
    return cells;
  });
  // Every stored widget on the page counts, including one whose extension
  // is away (its size unknown): it must still fit when the extension returns.
  protected columnChoices = computed(() =>
    columnsThatFit(
      PANEL_COLUMN_CHOICES,
      this.page().cols,
      this.service
        .panel()
        .widgets.filter((p) => p.anchor === this.page().id)
        .map((p) => {
          const def = this.service.widgetDef(p.extension, p.widget);
          return {
            col: p.col,
            row: p.row,
            size: def ? parseSize(def.size) : null
          };
        })
    )
  );
  /** Where the panel widget being moved can be dropped on this page. */
  protected targets = computed<MoveTarget[]>(() => {
    const moving = this.service.movingPanelWidget();
    if (!moving) return [];
    const others = this.pageWidgets()
      .filter((p) => p.instanceId !== moving.instanceId)
      .map((p) => ({ col: p.col, row: p.row, size: this.sizeOf(p) }));
    return moveTargets(
      this.area(),
      others,
      this.sizeOf(moving),
      moving.anchor === this.page().id ? moving : undefined
    );
  });
  protected hasWidgetChoices = computed(
    () => this.service.widgetChoices().length > 0
  );

  ngOnInit() {
    this.resizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      this.bodySize.set({ width, height });
    });
    this.resizeObserver.observe(this.body.nativeElement);
  }

  ngOnDestroy() {
    this.holdCancel();
    this.service.cancelPanelMove();
    this.resizeObserver?.disconnect();
  }

  protected cellStyle(placed: PlacedWidget): Record<string, string> {
    const { cols, rows } = this.sizeOf(placed);
    return {
      'grid-column': `${placed.col + 1} / span ${cols}`,
      'grid-row': `${placed.row + 1} / span ${rows}`
    };
  }

  protected goTo(i: number) {
    this.service.widgetPanelPage.set(
      Math.max(0, Math.min(i, this.pages().length - 1))
    );
  }

  protected setTitle(value: string) {
    const title = value.trim();
    const { id, cols } = this.page();
    this.service.setPanelPage(title ? { id, cols, title } : { id, cols });
  }

  protected setColumns(cols: number) {
    this.service.setPanelPage({ ...this.page(), cols });
  }

  protected startPick(action: 'move' | 'remove') {
    this.cancelMove();
    this.settingsOpen.set(false);
    this.pick.set(action);
  }

  protected pickWidget(placed: PlacedWidget) {
    const action = this.pick();
    this.pick.set(null);
    if (action === 'remove') this.confirmRemove(placed);
    else if (action === 'move') this.service.startMove(placed.instanceId);
  }

  /** Remove a widget once the user confirms: it cannot be undone. */
  private confirmRemove(placed: PlacedWidget) {
    this.app
      .showConfirm(
        `Remove "${this.widgetTitle(placed)}" from this page?`,
        'Remove widget',
        'Remove',
        'Cancel'
      )
      .subscribe((result) => {
        if (result?.ok) this.service.removeWidget(placed.instanceId);
      });
  }

  protected widgetTitle(placed: PlacedWidget): string {
    return (
      this.service.widgetDef(placed.extension, placed.widget)?.title ??
      placed.widget
    );
  }

  /** Offer the widgets that fit at a cell, and place the one chosen. */
  protected addAt(cell: Cell) {
    this.holdCancel();
    if (this.service.movingPanelWidget() || this.pick()) return;
    const candidates: WidgetCandidate[] = [];
    for (const choice of this.service.widgetChoices()) {
      const origin = originAt(
        this.area(),
        this.areaWidgets(),
        parseSize(choice.widget.size),
        cell
      );
      if (origin) candidates.push({ ...choice, origin });
    }
    this.service.openPanelWidgetPicker(
      this.page(),
      this.pageLabel(),
      candidates
    );
  }

  // ---------- press-and-hold on an empty cell ----------

  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private downPoint: { x: number; y: number } | null = null;

  protected holdStart(e: PointerEvent, cell: Cell) {
    this.holdCancel();
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.service.movingPanelWidget()) return;
    this.downPoint = { x: e.clientX, y: e.clientY };
    this.holdTimer = setTimeout(() => this.addAt(cell), HOLD_MS);
  }

  protected holdMove(e: PointerEvent) {
    if (!this.holdTimer || !this.downPoint) return;
    const dx = e.clientX - this.downPoint.x;
    const dy = e.clientY - this.downPoint.y;
    if (dx * dx + dy * dy > MOVE_SLOP_PX * MOVE_SLOP_PX) this.holdCancel();
  }

  protected holdCancel() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.downPoint = null;
  }

  // ---------- moving a widget ----------

  protected drop(target: MoveTarget) {
    this.dragCancel();
    this.service.dropPanelWidget(this.page(), target.origin);
  }

  protected cancelMove() {
    this.dragCancel();
    this.service.cancelPanelMove();
  }

  private drag: {
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;
  private readonly dragOffset = signal<{ x: number; y: number } | null>(null);
  protected readonly dragOver = signal<MoveTarget | null>(null);
  protected dragTransform = computed(() => {
    const offset = this.dragOffset();
    return offset ? `translate(${offset.x}px, ${offset.y}px)` : null;
  });

  protected dragStart(e: PointerEvent) {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (this.drag) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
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

  protected dragMove(e: PointerEvent) {
    if (!this.drag || !this.isDragPointer(e)) return;
    const x = e.clientX - this.drag.x;
    const y = e.clientY - this.drag.y;
    if (!this.drag.moved && x * x + y * y <= MOVE_SLOP_PX * MOVE_SLOP_PX) {
      return;
    }
    this.drag.moved = true;
    this.dragOffset.set({ x, y });
    this.dragOver.set(this.targetAt(e.clientX, e.clientY));
  }

  protected dragEnd(e: PointerEvent) {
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
    const target = this.targetAt(e.clientX, e.clientY);
    if (target) this.drop(target);
  }

  protected pointerCancel(e: PointerEvent) {
    if (this.isDragPointer(e)) this.dragCancel();
  }

  protected dragCancel() {
    this.drag = null;
    this.dragOffset.set(null);
    this.dragOver.set(null);
  }

  /** The drop target under a screen point, if any. */
  private targetAt(x: number, y: number): MoveTarget | null {
    const rect = this.grid.nativeElement.getBoundingClientRect();
    const cols = this.page().cols;
    const width = (rect.width - (cols - 1) * WIDGET_CELL_GAP) / cols;
    const col = Math.floor((x - rect.left) / (width + WIDGET_CELL_GAP));
    const row = Math.floor(
      (y - rect.top) / (this.cellHeight() + WIDGET_CELL_GAP)
    );
    return this.targets().find((t) => t.col === col && t.row === row) ?? null;
  }

  private sizeOf(placed: PlacedWidget) {
    const def = this.service.widgetDef(placed.extension, placed.widget);
    return parseSize(def?.size ?? '1x1');
  }
}
