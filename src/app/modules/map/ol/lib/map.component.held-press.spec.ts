import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChangeDetectorRef,
  ElementRef,
  Injector,
  NgZone,
  runInInjectionContext
} from '@angular/core';
import { Map, MapBrowserEvent, View } from 'ol';
import { MapComponent } from './map.component';
import { MapService } from './map.service';

const zone = {
  run: <T>(fn: () => T) => fn(),
  runOutsideAngular: <T>(fn: () => T) => fn()
};

// The long-press hold that opens the chart menu (MapComponent.MENU_HOLD_MS).
const MENU_HOLD_MS = 500;

type Handlers = {
  pointerDownHandler: (e: PointerEvent) => void;
  pointerUpHandler: (e: PointerEvent) => void;
  rightClickHandler: (e: MouseEvent) => void;
  emitClickEvent: (e: MapBrowserEvent) => void;
  emitSingleClickEvent: (e: MapBrowserEvent) => void;
};

function mapComponent(map: Map): MapComponent {
  const injector = Injector.create({
    providers: [
      { provide: ChangeDetectorRef, useValue: { detach: () => undefined } },
      {
        provide: ElementRef,
        useValue: new ElementRef(document.createElement('div'))
      },
      { provide: MapService, useValue: { clearFeatureUrls: () => undefined } },
      { provide: NgZone, useValue: zone }
    ]
  });
  const cmp = runInInjectionContext(injector, () => new MapComponent());
  (cmp as unknown as { map: Map }).map = map;
  return cmp;
}

const handlers = (cmp: MapComponent) => cmp as unknown as Handlers;

function pointer(type: string, pointerType = 'touch'): PointerEvent {
  const e = new MouseEvent(type, { clientX: 10, clientY: 10 });
  Object.assign(e, { pointerId: 1, pointerType });
  return e as PointerEvent;
}

/**
 * One finger press as OpenLayers reports it: the DOM down and up, then the
 * `click` and the delayed `singleclick`, both carrying OpenLayers' own clone of
 * the down event as their `originalEvent`.
 */
class Press {
  readonly clone = pointer('pointerdown');

  constructor(
    private map: Map,
    private cmp: MapComponent
  ) {}

  down() {
    handlers(this.cmp).pointerDownHandler(pointer('pointerdown'));
    return this;
  }

  up() {
    handlers(this.cmp).pointerUpHandler(pointer('pointerup'));
    handlers(this.cmp).emitClickEvent(this.event('click'));
    return this;
  }

  singleClick() {
    handlers(this.cmp).emitSingleClickEvent(this.event('singleclick'));
    return this;
  }

  private event(type: string): MapBrowserEvent {
    const e = new MapBrowserEvent(type, this.map, this.clone);
    e.pixel = [10, 10];
    e.coordinate = [0, 0];
    return e;
  }
}

/**
 * A long-press acts as a right-click: it opens the chart menu, and lifting the
 * finger must not then run the tap action as well (#1593).
 */
describe('MapComponent: a held press opens the menu without clicking', () => {
  let map: Map;
  let cmp: MapComponent;
  let menu: ReturnType<typeof vi.fn>;
  let clicked: ReturnType<typeof vi.fn>;
  let singleClicked: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    map = new Map({ view: new View({ center: [0, 0], zoom: 2 }) });
    // A press reads its map coordinate from a rendered frame, which a map
    // under jsdom never draws; where it lands does not matter here.
    map.getEventCoordinate = () => [0, 0];
    map.getEventPixel = () => [10, 10];
    map.forEachFeatureAtPixel = vi.fn() as typeof map.forEachFeatureAtPixel;
    cmp = mapComponent(map);
    menu = vi.fn();
    clicked = vi.fn();
    singleClicked = vi.fn();
    cmp.mapContextMenu.subscribe(menu);
    cmp.mapClick.subscribe(clicked);
    cmp.mapSingleClick.subscribe(singleClicked);
  });

  afterEach(() => {
    vi.useRealTimers();
    map.dispose();
  });

  it('still clicks on a tap', () => {
    new Press(map, cmp).down().up().singleClick();

    expect(menu).not.toHaveBeenCalled();
    expect(clicked).toHaveBeenCalledOnce();
    expect(singleClicked).toHaveBeenCalledOnce();
  });

  it('sends no click when a long-press is released', () => {
    const press = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    press.up().singleClick();

    expect(menu).toHaveBeenCalledOnce();
    expect(clicked).not.toHaveBeenCalled();
    expect(singleClicked).not.toHaveBeenCalled();
  });

  it("sends no click after the browser's own touch long-press menu", () => {
    const press = new Press(map, cmp).down();
    handlers(cmp).rightClickHandler(pointer('contextmenu'));
    press.up().singleClick();

    expect(clicked).not.toHaveBeenCalled();
    expect(singleClicked).not.toHaveBeenCalled();
  });

  it('keeps the click of a long-press suppressed past a quick next press', () => {
    // OpenLayers delays singleclick by 250 ms and a new press does not cancel
    // it, so the held press's singleclick can arrive mid-way through the next.
    const held = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    held.up();
    const next = new Press(map, cmp).down();
    held.singleClick();

    expect(singleClicked).not.toHaveBeenCalled();

    next.up().singleClick();
    expect(clicked).toHaveBeenCalledOnce();
    expect(singleClicked).toHaveBeenCalledOnce();
  });

  it('does not carry a long-press over to the next tap', () => {
    const held = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    held.up().singleClick();

    new Press(map, cmp).down().up().singleClick();

    expect(clicked).toHaveBeenCalledOnce();
    expect(singleClicked).toHaveBeenCalledOnce();
  });
});
