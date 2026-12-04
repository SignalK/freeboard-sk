import {
  Directive,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal
} from '@angular/core';

/** Share of the visible width one press of an arrow scrolls. */
export const PAGE_FRACTION = 0.8;

/**
 * Pages a horizontally scrolling strip with arrow buttons placed outside it,
 * for touch screens where its scrollbar is too thin to grab. Tracks whether
 * the strip can scroll back or forward as it scrolls and as it or its content
 * changes size.
 */
@Directive({
  selector: '[fbScrollPager]',
  exportAs: 'fbScrollPager'
})
export class ScrollPagerDirective implements OnDestroy {
  private el: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;

  readonly canBack = signal(false);
  readonly canForward = signal(false);
  /** The content is wider than the strip. */
  readonly overflows = computed(() => this.canBack() || this.canForward());

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;

  constructor() {
    afterNextRender(() => {
      this.el.addEventListener('scroll', this.update, { passive: true });
      // Absent in the unit tests' DOM.
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(this.update);
        this.observeSizes();
      }
      if (typeof MutationObserver !== 'undefined') {
        // Cells come and go with the course data: watch the new ones too.
        this.mutationObserver = new MutationObserver(() => {
          this.observeSizes();
          this.update();
        });
        this.mutationObserver.observe(this.el, { childList: true });
      }
      this.update();
    });
  }

  ngOnDestroy() {
    this.el.removeEventListener('scroll', this.update);
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
  }

  /** Scrolls most of a visible width back (-1) or forward (1). */
  page(direction: -1 | 1) {
    this.el.scrollBy({
      left: direction * this.el.clientWidth * PAGE_FRACTION,
      behavior: 'smooth'
    });
  }

  private observeSizes() {
    const ro = this.resizeObserver;
    if (!ro) {
      return;
    }
    ro.disconnect();
    ro.observe(this.el);
    Array.from(this.el.children).forEach((c) => ro.observe(c));
  }

  private update = () => {
    const { scrollLeft, scrollWidth, clientWidth } = this.el;
    // Fractional scroll positions on high-density screens.
    this.canBack.set(scrollLeft > 1);
    this.canForward.set(scrollLeft + clientWidth < scrollWidth - 1);
  };
}
