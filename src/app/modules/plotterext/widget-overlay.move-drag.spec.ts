import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotterExtensionOverlay } from './widget-overlay.component';
import { PlotterExtensionService } from './plotterext.service';
import { AnchorId, PlacedWidget } from './types';
import { Cell } from './widget-placement';
import { pointerEvent } from './windows/testing';

// A move can end outside the overlay, as when a resize hides the widget being
// dragged. The drag still in hand must end with it, or the next move starts
// with the old offset and hovered cell.
describe('PlotterExtensionOverlay drag of a widget being moved', () => {
  let fixture: ComponentFixture<PlotterExtensionOverlay>;
  const movingWidget = signal<PlacedWidget | null>(null);
  const dropMovingWidget = vi.fn();
  const cancelMove = vi.fn();
  const everyCell: Cell[] = [0, 1].flatMap((row) =>
    [0, 1, 2, 3].map((col) => ({ col, row }))
  );
  const noTargets = { tr: [], ct: [], cb: [], bl: [], br: [] };
  const moveTargets = signal<Record<AnchorId, Cell[]>>(noTargets);

  beforeEach(() => {
    movingWidget.set(null);
    moveTargets.set({ ...noTargets, tr: everyCell });
    dropMovingWidget.mockReset();
    cancelMove.mockReset();
    TestBed.configureTestingModule({
      imports: [PlotterExtensionOverlay],
      providers: [
        {
          provide: PlotterExtensionService,
          useValue: {
            filterChips: signal([]),
            activeWidgets: signal([]),
            shownWidgets: signal([]),
            widgetDef: () => null,
            registerHitTester: () => () => undefined,
            areaShift: (anchor: AnchorId) => (anchor === 'ct' ? 0.5 : 0),
            movingWidget,
            pickingMapWidget: signal(false),
            moveTargets,
            dropMovingWidget,
            cancelMove
          }
        }
      ]
    });
    fixture = TestBed.createComponent(PlotterExtensionOverlay);
    fixture.detectChanges();
  });

  it('drops the drag offset when the move ends elsewhere', () => {
    const overlay = fixture.componentInstance;
    movingWidget.set({
      instanceId: 'i',
      extension: 'e',
      widget: 'w',
      anchor: 'br',
      col: 0,
      row: 0
    });
    fixture.detectChanges();
    const target = document.createElement('div');
    target.setPointerCapture = () => undefined;
    const down = pointerEvent('pointerdown', { x: 100, y: 100 });
    Object.defineProperty(down, 'target', { value: target });
    overlay.dragStart(down);
    overlay.dragMove(pointerEvent('pointermove', { x: 160, y: 100 }));
    expect(overlay.dragTransform()).toBe('translate(60px, 0px)');

    movingWidget.set(null);
    fixture.detectChanges();
    expect(overlay.dragTransform()).toBeNull();
  });

  it('draws an area shifted as the service judges it', () => {
    const shift = (anchor: AnchorId) =>
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLElement>(`.pe-anchor[data-anchor="${anchor}"]`)
        ?.style.getPropertyValue('--pe-center-shift');
    expect(shift('ct')).toContain('* 0.5');
    expect(shift('cb')).toBe('');
  });

  // Lay out the top-right area (4 x 2 cells) as 400 x 200 px at the origin,
  // and start moving a widget with the first finger on its top-left cell.
  const startDrag = (from: AnchorId = 'tr') => {
    const overlay = fixture.componentInstance;
    movingWidget.set({
      instanceId: 'i',
      extension: 'e',
      widget: 'w',
      anchor: from,
      col: 0,
      row: 0
    });
    fixture.detectChanges();
    const area = (fixture.nativeElement as HTMLElement).querySelector(
      '.pe-anchor[data-anchor="tr"]'
    ) as HTMLElement;
    area.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 400,
        bottom: 200,
        width: 400,
        height: 200
      }) as DOMRect;
    const target = document.createElement('div');
    target.setPointerCapture = () => undefined;
    const down = pointerEvent('pointerdown', {
      x: 50,
      y: 50,
      pointerType: 'touch'
    });
    Object.defineProperty(down, 'target', { value: target });
    overlay.dragStart(down);
    return { overlay, target };
  };

  const secondFinger = (
    overlay: PlotterExtensionOverlay,
    target: HTMLElement
  ) => {
    const at = { x: 350, y: 150, pointerId: 2, pointerType: 'touch' as const };
    const down = pointerEvent('pointerdown', { ...at, isPrimary: false });
    Object.defineProperty(down, 'target', { value: target });
    overlay.dragStart(down);
    overlay.dragEnd(pointerEvent('pointerup', { ...at, isPrimary: false }));
    overlay.pointerCancel(
      pointerEvent('pointercancel', { ...at, isPrimary: false })
    );
  };

  it('ignores a second finger before the first has moved', () => {
    const { overlay, target } = startDrag();
    secondFinger(overlay, target);
    expect(cancelMove).not.toHaveBeenCalled();
    expect(dropMovingWidget).not.toHaveBeenCalled();

    const to = { x: 350, y: 150, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('tr', { col: 3, row: 1 });
    expect(cancelMove).not.toHaveBeenCalled();
  });

  it('ignores a second finger while the first is dragging', () => {
    const { overlay, target } = startDrag();
    const to = { x: 150, y: 50, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    secondFinger(overlay, target);
    expect(dropMovingWidget).not.toHaveBeenCalled();
    expect(overlay.dragTransform()).toBe('translate(100px, 0px)');

    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('tr', { col: 1, row: 0 });
  });

  it('ignores a second finger moving, before and during the drag', () => {
    const { overlay } = startDrag();
    const other = { pointerId: 2, pointerType: 'touch' as const };
    overlay.dragMove(
      pointerEvent('pointermove', {
        x: 350,
        y: 150,
        ...other,
        isPrimary: false
      })
    );
    expect(overlay.dragTransform()).toBeNull();

    const to = { x: 150, y: 50, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    overlay.dragMove(
      pointerEvent('pointermove', {
        x: 350,
        y: 150,
        ...other,
        isPrimary: false
      })
    );
    expect(overlay.dragTransform()).toBe('translate(100px, 0px)');

    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('tr', { col: 1, row: 0 });
  });

  it('lets a new move start its own drag when it replaces one in hand', () => {
    const { overlay, target } = startDrag();
    overlay.dragMove(
      pointerEvent('pointermove', { x: 150, y: 50, pointerType: 'touch' })
    );
    movingWidget.set({
      instanceId: 'j',
      extension: 'e',
      widget: 'w',
      anchor: 'tr',
      col: 1,
      row: 1
    });
    fixture.detectChanges();
    expect(overlay.dragTransform()).toBeNull();

    const next = { pointerId: 4, pointerType: 'touch' as const };
    const down = pointerEvent('pointerdown', { x: 150, y: 150, ...next });
    Object.defineProperty(down, 'target', { value: target });
    overlay.dragStart(down);
    const to = { x: 350, y: 150, ...next };
    overlay.dragMove(pointerEvent('pointermove', to));
    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('tr', { col: 3, row: 1 });
  });

  // On a narrow screen the areas lie over each other (#1649): put top center
  // over the left half of the top-right area.
  const coverWithTopCenter = () => {
    const area = (fixture.nativeElement as HTMLElement).querySelector(
      '.pe-anchor[data-anchor="ct"]'
    ) as HTMLElement;
    area.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
  };

  it('drops on the target shown, not on another area under the pointer', () => {
    const { overlay } = startDrag();
    coverWithTopCenter();
    moveTargets.set({ ...noTargets, ct: [{ col: 1, row: 0 }] });
    const to = { x: 150, y: 50, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    expect(overlay.isHovered('ct', { col: 1, row: 0 })).toBe(true);
    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('ct', { col: 1, row: 0 });
  });

  // Two targets may share a strip up to 16 px wide. A tap there hits the one
  // drawn on top, so a drop has to as well.
  it.each([
    { from: 'br' as const, on: 'ct', cell: { col: 1, row: 0 } },
    { from: 'tr' as const, on: 'tr', cell: { col: 1, row: 0 } }
  ])(
    'drops on $on where two targets meet, moving a widget from $from',
    ({ from, on, cell }) => {
      const { overlay } = startDrag(from);
      coverWithTopCenter();
      moveTargets.set({
        ...noTargets,
        tr: everyCell,
        ct: [{ col: 1, row: 0 }]
      });
      const to = { x: 150, y: 50, pointerType: 'touch' as const };
      overlay.dragMove(pointerEvent('pointermove', to));
      overlay.dragEnd(pointerEvent('pointerup', to));
      expect(dropMovingWidget).toHaveBeenCalledWith(on, cell);
    }
  );

  it('drops nowhere when no target is under the pointer', () => {
    const { overlay } = startDrag();
    moveTargets.set(noTargets);
    const to = { x: 150, y: 50, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).not.toHaveBeenCalled();
    expect(cancelMove).not.toHaveBeenCalled();
  });

  // isPrimary is per pointer type, so a pen is primary while a finger drags.
  it('keeps the drag when a pointer of another type presses', () => {
    const { overlay, target } = startDrag();
    const pen = pointerEvent('pointerdown', {
      x: 350,
      y: 150,
      pointerId: 3,
      pointerType: 'pen'
    });
    Object.defineProperty(pen, 'target', { value: target });
    overlay.dragStart(pen);

    const to = { x: 150, y: 50, pointerType: 'touch' as const };
    overlay.dragMove(pointerEvent('pointermove', to));
    overlay.dragEnd(pointerEvent('pointerup', to));
    expect(dropMovingWidget).toHaveBeenCalledWith('tr', { col: 1, row: 0 });
  });
});
