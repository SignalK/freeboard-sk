import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotterExtensionOverlay } from './widget-overlay.component';
import { PlotterExtensionService } from './plotterext.service';
import { PlacedWidget } from './types';

// A widget's iframe takes every press, so a widget that never opens its own
// dialog is reached by picking it: a shield over every map widget, and a tap
// on one opens that widget's dialog.
describe('PlotterExtensionOverlay picking a widget to edit', () => {
  let fixture: ComponentFixture<PlotterExtensionOverlay>;
  const pickingMapWidget = signal(false);
  const shownWidgets = signal<PlacedWidget[]>([]);
  const pickMapWidget = vi.fn();
  const placed = (instanceId: string, anchor: PlacedWidget['anchor']) => ({
    instanceId,
    extension: 'wind-flow',
    widget: 'legend',
    anchor,
    col: 0,
    row: 0
  });

  const shields = () =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '.pe-pick-shield'
      )
    );
  const bar = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '.pe-move-bar'
    );

  beforeEach(() => {
    pickingMapWidget.set(false);
    shownWidgets.set([placed('a', 'br'), placed('b', 'tr')]);
    pickMapWidget.mockReset();
    TestBed.configureTestingModule({
      imports: [PlotterExtensionOverlay],
      providers: [
        {
          provide: PlotterExtensionService,
          useValue: {
            filterChips: signal([]),
            shownWidgets,
            widgetDef: () => ({ title: 'Wind flow legend', size: '1x1' }),
            registerHitTester: () => () => undefined,
            areaShift: () => 0,
            attachWidget: () => () => undefined,
            movingWidget: signal(null),
            moveTargets: () => new Proxy({}, { get: () => [] }),
            pickingMapWidget,
            pickMapWidget
          }
        }
      ]
    });
    fixture = TestBed.createComponent(PlotterExtensionOverlay);
    fixture.detectChanges();
  });

  it('shows no shields until a pick starts', () => {
    expect(shields()).toHaveLength(0);
    expect(bar()).toBeNull();
  });

  it('lays a shield over every map widget, named for it', () => {
    pickingMapWidget.set(true);
    fixture.detectChanges();
    expect(shields()).toHaveLength(2);
    expect(shields()[0].getAttribute('aria-label')).toBe(
      'Edit Wind flow legend'
    );
    expect(bar()?.textContent).toContain('Tap the widget to edit');
  });

  it('opens the dialog of the widget tapped', () => {
    pickingMapWidget.set(true);
    fixture.detectChanges();
    const tapped = shields().find(
      (s) => s.closest('[data-anchor]')?.getAttribute('data-anchor') === 'tr'
    );
    tapped?.click();
    expect(pickMapWidget).toHaveBeenCalledWith(shownWidgets()[1]);
  });

  it('opens it from the keyboard too', () => {
    pickingMapWidget.set(true);
    fixture.detectChanges();
    shields()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(pickMapWidget).toHaveBeenCalledTimes(1);
  });

  it('ends the pick on Cancel', () => {
    pickingMapWidget.set(true);
    fixture.detectChanges();
    bar()?.querySelector('button')?.click();
    fixture.detectChanges();
    expect(pickingMapWidget()).toBe(false);
    expect(shields()).toHaveLength(0);
  });

  it('says so when the last widget went while picking', () => {
    pickingMapWidget.set(true);
    shownWidgets.set([]);
    fixture.detectChanges();
    expect(bar()?.textContent).toContain('No widgets on the map');
  });
});
