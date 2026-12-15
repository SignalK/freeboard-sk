import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChangeDetectorRef,
  ElementRef,
  Injector,
  NgZone,
  runInInjectionContext
} from '@angular/core';
import { Map, MapBrowserEvent, View } from 'ol';
import { FBClickEvent, MapComponent } from './map.component';
import { markHeldPressOpenedMenu } from './held-press';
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
  readonly clone: PointerEvent;

  constructor(
    private map: Map,
    private cmp: MapComponent,
    private pointerType = 'touch'
  ) {
    this.clone = pointer('pointerdown', pointerType);
  }

  down() {
    handlers(this.cmp).pointerDownHandler(
      pointer('pointerdown', this.pointerType)
    );
    return this;
  }

  /** Lift without a click, as after a drag. */
  lift() {
    handlers(this.cmp).pointerUpHandler(pointer('pointerup', this.pointerType));
    return this;
  }

  up() {
    this.lift();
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

const held = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map(([e]) => (e as FBClickEvent).heldPress);

const OPENED_MENU = { openedMenu: true };

/**
 * A long-press acts as a right-click. Lifting the finger still makes
 * OpenLayers report a click, which is tagged as a held press, with whether it
 * opened a menu, so the chart can tell it from a tap (#1593).
 */
describe('MapComponent: the release of a held press is tagged', () => {
  let map: Map;
  let cmp: MapComponent;
  let menu: ReturnType<typeof vi.fn>;
  let clicked: ReturnType<typeof vi.fn>;
  let singleClicked: ReturnType<typeof vi.fn>;
  let opensMenu: boolean;

  beforeEach(() => {
    opensMenu = true;
    vi.useFakeTimers();
    map = new Map({ view: new View({ center: [0, 0], zoom: 2 }) });
    // A press reads its map coordinate from a rendered frame, which a map
    // under jsdom never draws; where it lands does not matter here.
    map.getEventCoordinate = () => [0, 0];
    map.getEventPixel = () => [10, 10];
    map.forEachFeatureAtPixel = vi.fn() as typeof map.forEachFeatureAtPixel;
    cmp = mapComponent(map);
    // Stands in for the chart, which records the menu as it opens it.
    menu = vi.fn(() => {
      if (opensMenu) {
        markHeldPressOpenedMenu(map);
      }
    });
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

  it('reports a tap as a plain click', () => {
    new Press(map, cmp).down().up().singleClick();

    expect(menu).not.toHaveBeenCalled();
    expect(held(clicked)).toEqual([undefined]);
    expect(held(singleClicked)).toEqual([undefined]);
  });

  it('tags the release of a long-press that opened a menu', () => {
    const press = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    press.up().singleClick();

    expect(menu).toHaveBeenCalledOnce();
    expect(held(clicked)).toEqual([OPENED_MENU]);
    expect(held(singleClicked)).toEqual([OPENED_MENU]);
  });

  it('tags the release of a long-press that opened no menu', () => {
    opensMenu = false;
    const press = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    press.up().singleClick();

    expect(held(singleClicked)).toEqual([{ openedMenu: false }]);
  });

  it('tags the release of a held left mouse button', () => {
    const press = new Press(map, cmp, 'mouse').down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    press.up().singleClick();

    expect(menu).toHaveBeenCalledOnce();
    expect(held(singleClicked)).toEqual([OPENED_MENU]);
  });

  it("tags the release after the browser's own touch long-press menu", () => {
    const press = new Press(map, cmp).down();
    handlers(cmp).rightClickHandler(pointer('contextmenu'));
    // The chart opens this menu from its own contextmenu listener.
    markHeldPressOpenedMenu(map);
    press.up().singleClick();

    expect(held(clicked)).toEqual([OPENED_MENU]);
    expect(held(singleClicked)).toEqual([OPENED_MENU]);
  });

  it('keeps the tag on a long-press click past a quick next press', () => {
    // OpenLayers delays singleclick by 250 ms and a new press does not cancel
    // it, so the held press's singleclick can arrive mid-way through the next.
    const first = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    first.up();
    const next = new Press(map, cmp).down();
    first.singleClick();
    next.up().singleClick();

    expect(held(singleClicked)).toEqual([OPENED_MENU, undefined]);
  });

  it('does not carry a long-press over to the next tap', () => {
    const first = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    first.up().singleClick();

    new Press(map, cmp).down().up().singleClick();

    expect(held(singleClicked)).toEqual([OPENED_MENU, undefined]);
  });

  it('does not tag the next tap after a long-press released with no click', () => {
    const first = new Press(map, cmp).down();
    vi.advanceTimersByTime(MENU_HOLD_MS);
    first.lift();

    new Press(map, cmp).down().up().singleClick();

    expect(held(singleClicked)).toEqual([undefined]);
  });
});
