import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotterExtensionOverlay } from './widget-overlay.component';
import { PlotterExtensionService } from './plotterext.service';

interface Chip {
  type: string;
  extension: string;
  label: string;
  compact: boolean;
}

// A new filter's chip is large so it is not forgotten; the user can shrink it
// to the compact chip, and clear it from either (#1512).
describe('PlotterExtensionOverlay filter chips', () => {
  let fixture: ComponentFixture<PlotterExtensionOverlay>;
  let filterChips: ReturnType<typeof signal<Chip[]>>;
  let compactFilterChip: ReturnType<typeof vi.fn>;
  let clearResourceFilter: ReturnType<typeof vi.fn>;

  const chip = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.pe-chip');
  const buttons = () =>
    Array.from(chip()?.querySelectorAll('button') ?? []).map((b) =>
      b.getAttribute('aria-label')
    );

  beforeEach(() => {
    filterChips = signal<Chip[]>([
      {
        type: 'waypoints',
        extension: 'ext-a',
        label: 'Diesel marinas',
        compact: false
      }
    ]);
    compactFilterChip = vi.fn();
    clearResourceFilter = vi.fn();
    TestBed.configureTestingModule({
      imports: [PlotterExtensionOverlay],
      providers: [
        {
          provide: PlotterExtensionService,
          useValue: {
            filterChips,
            compactFilterChip,
            clearResourceFilter,
            shownWidgets: signal([]),
            widgetDef: () => null,
            registerHitTester: () => () => undefined,
            areaShift: () => 0,
            movingWidget: signal(null),
            pickingMapWidget: signal(false),
            moveTargets: () => new Proxy({}, { get: () => [] })
          }
        }
      ]
    });
    fixture = TestBed.createComponent(PlotterExtensionOverlay);
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('shows a new filter large, with shrink to the left of clear', () => {
    expect(chip()?.classList).toContain('pe-chip-large');
    expect(buttons()).toEqual([
      'Make filter indicator smaller',
      'Clear filter'
    ]);
  });

  it('shrinks the chip it belongs to', () => {
    (chip()?.querySelector('.pe-chip-shrink') as HTMLButtonElement).click();
    expect(compactFilterChip).toHaveBeenCalledWith('ext-a', 'waypoints');
    expect(clearResourceFilter).not.toHaveBeenCalled();
  });

  it('shows a shrunk chip small, with only clear', () => {
    filterChips.update(([c]) => [{ ...c, compact: true }]);
    fixture.detectChanges();
    expect(chip()?.classList).not.toContain('pe-chip-large');
    expect(buttons()).toEqual(['Clear filter']);

    (chip()?.querySelector('.pe-chip-clear') as HTMLButtonElement).click();
    expect(clearResourceFilter).toHaveBeenCalledWith('ext-a', 'waypoints');
  });
});
