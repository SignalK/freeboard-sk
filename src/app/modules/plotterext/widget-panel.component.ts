// The widget panel shown in the side drawer: pages of widget cells, for
// readings wanted now and then rather than on the chart all the time. Only
// the page on screen is loaded; the drawer destroys the panel when it closes.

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
import { columnsThatFit, originAt, pageArea } from './widget-panel';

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
    }
    <div class="wp-body" #body>
      <div
        class="wp-grid"
        [style.grid-template-columns]="'repeat(' + page().cols + ', 1fr)'"
        [style.grid-auto-rows.px]="cellHeight()"
      >
        @for (placed of pageWidgets(); track placed.instanceId) {
          <div class="wp-cell" [style]="cellStyle(placed)">
            <fb-plotterext-widget [placed]="placed"></fb-plotterext-widget>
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
      </div>
      @if (!pageWidgets().length) {
        <div class="wp-hint">
          @if (hasWidgetChoices()) {
            Press and hold an empty space to add a widget
          } @else {
            No installed extension provides widgets
          }
        </div>
      }
    </div>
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

  @ViewChild('body', { static: true })
  private body!: ElementRef<HTMLElement>;

  protected settingsOpen = signal(false);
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

  /** Offer the widgets that fit at a cell, and place the one chosen. */
  protected addAt(cell: Cell) {
    this.holdCancel();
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

  private sizeOf(placed: PlacedWidget) {
    const def = this.service.widgetDef(placed.extension, placed.widget);
    return parseSize(def?.size ?? '1x1');
  }
}
