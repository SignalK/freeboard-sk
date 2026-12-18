import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MediaMatcher } from '@angular/cdk/layout';
import { MatTooltip } from '@angular/material/tooltip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideTooltipDefaults } from './tooltip-defaults';

@Component({
  imports: [MatTooltip],
  template: `<button matTooltip="Close">x</button>`
})
class TooltipHostComponent {}

/** A screen that can or cannot hover, as `(any-hover: none)` reports it. */
const screenThatHovers = (hovers: boolean) => ({
  matchMedia: (query: string) =>
    ({
      matches: query === '(any-hover: none)' ? !hovers : false
    }) as MediaQueryList
});

const render = (hovers: boolean) => {
  vi.useFakeTimers();
  TestBed.configureTestingModule({
    providers: [
      provideTooltipDefaults(),
      { provide: MediaMatcher, useValue: screenThatHovers(hovers) }
    ]
  });
  const fixture = TestBed.createComponent(TooltipHostComponent);
  fixture.detectChanges();
  const button = (fixture.nativeElement as HTMLElement).querySelector(
    'button'
  ) as HTMLButtonElement;
  const tooltip = fixture.debugElement.children[0].injector.get(MatTooltip);
  const settle = (ms = 0) => {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
    vi.advanceTimersByTime(ms);
  };
  return { settle, button, tooltip };
};

describe('tooltip defaults', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('shows no tooltip for the mouse events of a tap on a touch-only screen (#1619)', () => {
    const { settle, button, tooltip } = render(false);
    button.dispatchEvent(new MouseEvent('mouseenter'));
    settle(100);
    expect(tooltip._isTooltipVisible()).toBe(false);
  });

  it('shows the tooltip on a long press on a touch-only screen', () => {
    const { settle, button, tooltip } = render(false);
    button.dispatchEvent(new Event('touchstart'));
    settle(500);
    expect(tooltip._isTooltipVisible()).toBe(true);
  });

  it('keeps hover tooltips on a screen with a mouse', () => {
    const { settle, button, tooltip } = render(true);
    button.dispatchEvent(new MouseEvent('mouseenter'));
    settle(100);
    expect(tooltip._isTooltipVisible()).toBe(true);
  });
});
