import { describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PAGE_FRACTION, ScrollPagerDirective } from './scroll-pager.directive';

@Component({
  imports: [ScrollPagerDirective],
  template: `<div id="strip" fbScrollPager #pager="fbScrollPager"></div>`
})
class HostComponent {}

/** jsdom does no layout: a 200px strip over `content` px of content. */
async function mount(content: number) {
  const fixture = TestBed.createComponent(HostComponent);
  const strip = fixture.nativeElement.querySelector('#strip') as HTMLElement;
  let left = 0;
  Object.defineProperties(strip, {
    clientWidth: { get: () => 200 },
    scrollWidth: { get: () => content },
    scrollLeft: { get: () => left }
  });
  const scrollBy = vi.fn();
  strip.scrollBy = scrollBy as unknown as typeof strip.scrollBy;
  fixture.detectChanges();
  await fixture.whenStable();
  const pager =
    fixture.debugElement.children[0].injector.get(ScrollPagerDirective);
  const scrollTo = (x: number) => {
    left = x;
    strip.dispatchEvent(new Event('scroll'));
  };
  return { pager, scrollBy, scrollTo };
}

describe('ScrollPagerDirective', () => {
  it('does not overflow when the content fits', async () => {
    const { pager } = await mount(150);
    expect(pager.overflows()).toBe(false);
  });

  it('can only go forward at the start of wider content', async () => {
    const { pager } = await mount(500);
    expect(pager.overflows()).toBe(true);
    expect(pager.canBack()).toBe(false);
    expect(pager.canForward()).toBe(true);
  });

  it('follows the scroll position', async () => {
    const { pager, scrollTo } = await mount(500);
    scrollTo(100);
    expect(pager.canBack()).toBe(true);
    expect(pager.canForward()).toBe(true);
    scrollTo(300);
    expect(pager.canBack()).toBe(true);
    expect(pager.canForward()).toBe(false);
  });

  it('pages most of a visible width back or forward', async () => {
    const { pager, scrollBy } = await mount(500);
    pager.page(1);
    expect(scrollBy).toHaveBeenLastCalledWith({
      left: 200 * PAGE_FRACTION,
      behavior: 'smooth'
    });
    pager.page(-1);
    expect(scrollBy).toHaveBeenLastCalledWith({
      left: -200 * PAGE_FRACTION,
      behavior: 'smooth'
    });
  });
});
