import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetPanelComponent } from './widget-panel.component';
import { of } from 'rxjs';
import { AppFacade } from 'src/app/app.facade';
import { PlotterExtensionService } from './plotterext.service';
import { PlotterWidgetFrame } from './widget-frame.component';
import { PlacedWidget, WIDGET_CELL_GAP, WidgetPanelPage } from './types';
import { pointerEvent } from './windows/testing';

@Component({ selector: 'fb-plotterext-widget', template: '' })
class StubWidgetFrame {
  readonly placed = input<PlacedWidget>();
}

// jsdom does no layout: hand the panel its body size.
class StubResizeObserver {
  static last: StubResizeObserver | null = null;
  constructor(private callback: ResizeObserverCallback) {
    StubResizeObserver.last = this;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  resize(width: number, height: number) {
    this.callback(
      [{ contentRect: { width, height } } as ResizeObserverEntry],
      this as unknown as ResizeObserver
    );
  }
}

describe('WidgetPanelComponent moving a widget', () => {
  const WIDTH = 300;
  // three columns of (300 - 2 gaps) / 3 wide; rows as tall as the panel cells
  const colWidth = (WIDTH - 2 * WIDGET_CELL_GAP) / 3;
  const rowHeight = colWidth * (9.5 / 11);
  const centre = (col: number, row: number) => ({
    x: col * (colWidth + WIDGET_CELL_GAP) + colWidth / 2,
    y: row * (rowHeight + WIDGET_CELL_GAP) + rowHeight / 2
  });

  const gauge: PlacedWidget = {
    instanceId: 'g1',
    extension: 'ext',
    widget: 'gauge',
    anchor: 'p1',
    col: 0,
    row: 0
  };

  let fixture: ComponentFixture<WidgetPanelComponent>;
  let pages: ReturnType<typeof signal<WidgetPanelPage[]>>;
  let page: ReturnType<typeof signal<number>>;
  let moving: ReturnType<typeof signal<PlacedWidget | null>>;
  let size: string;
  let widgets: PlacedWidget[];
  const dropPanelWidget = vi.fn();
  const cancelPanelMove = vi.fn();
  const openPanelWidgetPicker = vi.fn();
  const removeWidget = vi.fn();
  const startMove = vi.fn();
  const showConfirm = vi.fn();

  const el = () => fixture.nativeElement as HTMLElement;
  const bar = () =>
    el().querySelector('.wp-move-bar span')?.textContent?.trim();

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', StubResizeObserver);
    pages = signal([
      { id: 'p1', cols: 3 },
      { id: 'p2', cols: 3 }
    ]);
    page = signal(0);
    moving = signal(null);
    size = '1x1';
    widgets = [gauge];
    dropPanelWidget.mockReset();
    cancelPanelMove.mockReset().mockImplementation(() => moving.set(null));
    openPanelWidgetPicker.mockReset();
    removeWidget.mockReset();
    startMove.mockReset();
    showConfirm.mockReset().mockReturnValue(of({ ok: true, checked: false }));
    TestBed.configureTestingModule({
      imports: [WidgetPanelComponent],
      providers: [
        { provide: AppFacade, useValue: { showConfirm } },
        {
          provide: PlotterExtensionService,
          useValue: {
            panelPages: pages,
            widgetPanelPage: page,
            activePanelWidgets: () => widgets,
            panel: () => ({ pages: pages(), widgets: widgets }),
            widgetDef: () => ({ size }),
            widgetChoices: () => [],
            movingPanelWidget: moving,
            cancelPanelMove,
            dropPanelWidget,
            openPanelWidgetPicker,
            removeWidget,
            startMove,
            setPanelPage: () => undefined
          }
        }
      ]
    });
    TestBed.overrideComponent(WidgetPanelComponent, {
      remove: { imports: [PlotterWidgetFrame] },
      add: { imports: [StubWidgetFrame] }
    });
    fixture = TestBed.createComponent(WidgetPanelComponent);
    fixture.detectChanges();
    StubResizeObserver.last?.resize(WIDTH, 300);
    const grid = el().querySelector('.wp-grid') as HTMLElement;
    grid.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: WIDTH, height: 300 }) as DOMRect;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  const beginMove = () => {
    moving.set(gauge);
    fixture.detectChanges();
  };

  const shield = () => el().querySelector('.wp-move-shield') as HTMLElement;

  it('drops the widget at the cell it is dragged to', () => {
    beginMove();
    const from = centre(0, 0);
    const to = centre(2, 1);
    shield().dispatchEvent(pointerEvent('pointerdown', from));
    shield().dispatchEvent(pointerEvent('pointermove', to));
    shield().dispatchEvent(pointerEvent('pointerup', to));
    expect(dropPanelWidget).toHaveBeenCalledWith(pages()[0], {
      col: 2,
      row: 1
    });
  });

  it('keeps the drag when a second finger lifts', () => {
    beginMove();
    const from = centre(0, 0);
    const to = centre(2, 1);
    shield().dispatchEvent(pointerEvent('pointerdown', from));
    shield().dispatchEvent(
      pointerEvent('pointerdown', { ...to, pointerId: 2, isPrimary: false })
    );
    shield().dispatchEvent(pointerEvent('pointerup', { ...to, pointerId: 2 }));
    shield().dispatchEvent(
      pointerEvent('pointercancel', { ...to, pointerId: 2 })
    );
    expect(cancelPanelMove).not.toHaveBeenCalled();
    shield().dispatchEvent(pointerEvent('pointermove', to));
    shield().dispatchEvent(pointerEvent('pointerup', to));
    expect(dropPanelWidget).toHaveBeenCalledWith(pages()[0], {
      col: 2,
      row: 1
    });
  });

  it('ends the move when the widget itself is tapped', () => {
    beginMove();
    const at = centre(0, 0);
    shield().dispatchEvent(pointerEvent('pointerdown', at));
    shield().dispatchEvent(pointerEvent('pointerup', at));
    expect(cancelPanelMove).toHaveBeenCalled();
    expect(dropPanelWidget).not.toHaveBeenCalled();
  });

  it('offers every cell of another page, and drops on the one tapped', () => {
    beginMove();
    expect(bar()).toBe('Drag the widget, or tap where it should go');
    page.set(1);
    fixture.detectChanges();
    expect(bar()).toBe('Tap where the widget should go');
    const slots = el().querySelectorAll<HTMLElement>('.wp-slot');
    expect(slots.length).toBe(9);
    slots[4].click();
    expect(dropPanelWidget).toHaveBeenCalledWith(pages()[1], {
      col: 1,
      row: 1
    });
  });

  it('says so when the widget does not fit on the page shown', () => {
    // a 2x2 widget, and a two-column page two rows tall with one cell taken
    pages.set([
      { id: 'p1', cols: 3 },
      { id: 'p2', cols: 2 }
    ]);
    size = '2x2';
    widgets = [gauge, { ...gauge, instanceId: 'g2', anchor: 'p2', col: 1 }];
    StubResizeObserver.last?.resize(WIDTH, 200);
    beginMove();
    page.set(1);
    fixture.detectChanges();
    expect(el().querySelectorAll('.wp-slot').length).toBe(0);
    expect(bar()).toBe('The widget does not fit on this page');
  });

  it('does not add a widget while one is being moved', () => {
    const empty = () => el().querySelector('.wp-empty') as HTMLElement;
    beginMove();
    empty().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(openPanelWidgetPicker).not.toHaveBeenCalled();

    moving.set(null);
    fixture.detectChanges();
    empty().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(openPanelWidgetPicker).toHaveBeenCalled();
  });

  it('hides the empty-page hint during a move', () => {
    page.set(1);
    fixture.detectChanges();
    expect(el().querySelector('.wp-hint')).not.toBeNull();
    beginMove();
    expect(el().querySelector('.wp-hint')).toBeNull();
  });

  describe('picking a widget from the page settings', () => {
    const button = (label: string) =>
      Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes(label)
      );
    const pickShields = () =>
      el().querySelectorAll<HTMLElement>('.wp-pick-shield');
    const pickFromSettings = (label: string) => {
      (
        el().querySelector('[aria-label="Page settings"]') as HTMLElement
      ).click();
      fixture.detectChanges();
      button(label)?.click();
      fixture.detectChanges();
    };

    it('removes the widget tapped after Remove widget, once confirmed', () => {
      pickFromSettings('Remove widget');
      expect(bar()).toBe('Tap the widget to remove');
      expect(pickShields().length).toBe(1);
      pickShields()[0].click();
      fixture.detectChanges();
      expect(showConfirm).toHaveBeenCalledWith(
        'Remove "gauge" from this page?',
        'Remove widget',
        'Remove',
        'Cancel'
      );
      expect(removeWidget).toHaveBeenCalledWith('g1');
      expect(pickShields().length).toBe(0);
      expect(bar()).toBeUndefined();
    });

    it('keeps the widget when the removal is not confirmed', () => {
      showConfirm.mockReturnValue(of(null));
      pickFromSettings('Remove widget');
      pickShields()[0].click();
      expect(showConfirm).toHaveBeenCalled();
      expect(removeWidget).not.toHaveBeenCalled();
    });

    it('starts moving the widget tapped after Move widget', () => {
      pickFromSettings('Move widget');
      expect(bar()).toBe('Tap the widget to move');
      pickShields()[0].click();
      expect(startMove).toHaveBeenCalledWith('g1');
      expect(showConfirm).not.toHaveBeenCalled();
      expect(removeWidget).not.toHaveBeenCalled();
    });

    it('leaves every widget in place on Cancel', () => {
      pickFromSettings('Remove widget');
      button('Cancel')?.click();
      fixture.detectChanges();
      expect(pickShields().length).toBe(0);
      expect(removeWidget).not.toHaveBeenCalled();
      expect(startMove).not.toHaveBeenCalled();
    });

    it('offers neither on a page without widgets', () => {
      page.set(1);
      fixture.detectChanges();
      (
        el().querySelector('[aria-label="Page settings"]') as HTMLElement
      ).click();
      fixture.detectChanges();
      expect(button('Remove widget')?.disabled).toBe(true);
      expect(button('Move widget')?.disabled).toBe(true);
    });

    it('does not add a widget while one is being picked', () => {
      pickFromSettings('Remove widget');
      const empty = el().querySelector('.wp-empty') as HTMLElement;
      empty.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      expect(openPanelWidgetPicker).not.toHaveBeenCalled();
    });
  });
});
