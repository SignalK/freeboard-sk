import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimpleChange } from '@angular/core';
import { Map as OlMap } from 'ol';
import type { AnimationOptions } from 'ol/View';
import ViewHint from 'ol/ViewHint';
import { fromLonLat } from 'ol/proj';
import VectorLayer from 'ol/layer/Vector';
import RenderEvent from 'ol/render/Event';
import type { FrameState } from 'ol/Map';
import { create as createTransform } from 'ol/transform';
import { MapComponent } from './map.component';
import {
  FOLLOWS_VESSEL,
  FollowsVessel,
  SHIFT_VESSEL_END,
  ViewDirective
} from './view.directive';

describe('ViewDirective: settled view changes', () => {
  let map: OlMap | null;

  beforeEach(() => {
    vi.useFakeTimers();
    map = new OlMap({});
  });
  afterEach(() => vi.useRealTimers());

  const mounted = () => {
    const directive = new ViewDirective(
      { detach: (): void => undefined } as never,
      { getMap: () => map } as unknown as MapComponent
    );
    directive.ngOnInit();
    directive.ngAfterViewInit();
    const emitted = vi.fn();
    directive.centerChange.subscribe(emitted);
    directive.zoomChange.subscribe(emitted);
    directive.rotationChange.subscribe(emitted);
    const moveView = () => {
      const view = directive.getView()!;
      view.setCenter([1000, 0]);
      view.setZoom(5);
      view.setRotation(0.3);
    };
    return { directive, emitted, moveView };
  };

  it('reports a change once it has settled', () => {
    const { emitted, moveView } = mounted();
    moveView();
    expect(emitted).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(emitted).toHaveBeenCalledTimes(3);
  });

  it('reports nothing once its map has gone, mid change', () => {
    const { directive, emitted, moveView } = mounted();
    moveView();

    directive.ngOnDestroy();
    map = null;

    expect(() => vi.runAllTimers()).not.toThrow();
    expect(emitted).not.toHaveBeenCalled();
  });
});

describe('ViewDirective: animation', () => {
  let map: OlMap;

  beforeEach(() => {
    vi.useFakeTimers();
    map = new OlMap({});
  });
  afterEach(() => vi.useRealTimers());

  const mounted = (enableAnimation: boolean, center = [0, 0]) => {
    const directive = new ViewDirective(
      { detach: (): void => undefined } as never,
      { getMap: () => map } as unknown as MapComponent
    );
    directive.enableAnimation = enableAnimation;
    directive.ngOnChanges({
      center: new SimpleChange(undefined, center, true),
      zoom: new SimpleChange(undefined, 10, true)
    });
    directive.ngOnInit();
    const view = directive.getView()!;
    const animate = vi.spyOn(view, 'animate');
    // Angular sets the input before it calls ngOnChanges.
    const change = (key: string, value: unknown) => {
      Object.assign(directive, { [key]: value });
      directive.ngOnChanges({
        [key]: new SimpleChange(undefined, value, false)
      });
    };
    return { directive, view, animate, change };
  };

  it('moves the view at once when animation is off', () => {
    const { view, animate, change } = mounted(false);
    change('center', [10, 20]);
    change('rotation', 0.5);

    expect(animate).not.toHaveBeenCalled();
    expect(view.getCenter()).toEqual(fromLonLat([10, 20]));
    expect(view.getRotation()).toBe(0.5);
  });

  it('glides to a new centre and rotation when animation is on', () => {
    const { view, animate, change } = mounted(true);
    change('center', [10, 20]);
    change('rotation', 0.5);

    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[0][0]).toMatchObject({
      center: fromLonLat([10, 20])
    });
    // The second change keeps the centre on its way.
    expect(animate.mock.calls[1][0]).toMatchObject({
      center: fromLonLat([10, 20]),
      rotation: 0.5
    });
    expect(view.getAnimating()).toBe(true);
  });

  it('keeps gliding after the replaced animation reports its cancel', () => {
    const { animate, change } = mounted(true);
    change('center', [10, 20]);
    change('center', [10.001, 20]);
    // OpenLayers reports the cancelled animation in a zero-delay timeout.
    vi.advanceTimersByTime(0);
    change('center', [10.002, 20]);

    expect(animate).toHaveBeenCalledTimes(3);
  });

  it('glides continuously while the centre changes once a second', () => {
    const { animate, change } = mounted(true);
    change('center', [10, 20]);
    vi.advanceTimersByTime(1000);
    change('center', [10.001, 20]);

    const follow = animate.mock.calls[1][0] as AnimationOptions;
    expect(follow.duration).toBe(900);
    expect(follow.easing?.(0.5)).toBe(0.5);
  });

  it('zooms quickly', () => {
    const { animate, change } = mounted(true);
    change('zoom', 12);

    expect(animate.mock.calls[0][0]).toMatchObject({ zoom: 12, duration: 250 });
  });

  it('does not restart for an unchanged centre', () => {
    const { animate, change } = mounted(true);
    change('center', [0, 0]);

    expect(animate).not.toHaveBeenCalled();
  });

  it('crosses the antimeridian into the world copy on screen', () => {
    const { animate, change } = mounted(true, [179.9, 0]);
    change('center', [-179.9, 0]);

    const target = (animate.mock.calls[0][0] as AnimationOptions).center!;
    const world = 2 * 20037508.342789244;
    expect(target[0]).toBeCloseTo(fromLonLat([-179.9, 0])[0] + world, 3);
  });

  it('leaves a gesture animation to finish', () => {
    const { view, animate, change } = mounted(true);
    view.animate({ zoom: 11, duration: 250 });
    animate.mockClear();
    change('center', [10, 20]);

    expect(animate).not.toHaveBeenCalled();
    // The gesture animation ends: the change is applied then.
    view.cancelAnimations();
    map.dispatchEvent('moveend');
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0]).toMatchObject({
      center: fromLonLat([10, 20])
    });
  });

  it('drops a deferred change that a newer one replaces', () => {
    const { view, animate, change } = mounted(true);
    view.animate({ zoom: 11, duration: 250 });
    animate.mockClear();
    change('center', [10, 20]);
    // Back where the view already is: nothing to defer, nothing to replay.
    change('center', [0, 0]);
    view.cancelAnimations();
    map.dispatchEvent('moveend');

    expect(animate).not.toHaveBeenCalled();
    expect(view.getCenter()).toEqual(fromLonLat([0, 0]));
  });

  it('applies a deferred change at once if animation was turned off', () => {
    const { view, animate, change } = mounted(true);
    view.animate({ zoom: 11, duration: 250 });
    animate.mockClear();
    change('center', [10, 20]);
    change('enableAnimation', false);
    view.cancelAnimations();
    map.dispatchEvent('moveend');

    expect(animate).not.toHaveBeenCalled();
    expect(view.getCenter()).toEqual(fromLonLat([10, 20]));
  });

  it('applies a centre that arrives with animation turned off', () => {
    const { directive, view, change } = mounted(true);
    change('center', [10, 20]);
    Object.assign(directive, { enableAnimation: false, center: [30, 40] });
    directive.ngOnChanges({
      center: new SimpleChange([10, 20], [30, 40], false),
      enableAnimation: new SimpleChange(true, false, false)
    });

    expect(view.getAnimating()).toBe(false);
    expect(view.getCenter()).toEqual(fromLonLat([30, 40]));
  });

  it('forgets its target once the user takes over the view', () => {
    const { view, animate, change } = mounted(true);
    change('center', [10, 20]);
    view.setHint(ViewHint.INTERACTING, 1);
    change('center', [11, 20]);
    view.setHint(ViewHint.INTERACTING, -1);
    // Back to the target the gesture cancelled: still a move.
    change('center', [10, 20]);

    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[1][0]).toMatchObject({
      center: fromLonLat([10, 20])
    });
  });

  it('follows the gesture while the user interacts', () => {
    const { view, animate, change } = mounted(true);
    view.setHint(ViewHint.INTERACTING, 1);
    change('center', [10, 20]);

    expect(animate).not.toHaveBeenCalled();
    expect(view.getCenter()).toEqual(fromLonLat([10, 20]));
  });
});

describe('ViewDirective: layers drawn at the vessel', () => {
  let map: OlMap;

  beforeEach(() => {
    vi.useFakeTimers();
    map = new OlMap({});
  });
  afterEach(() => vi.useRealTimers());

  // A frame with the view at `center`, one Mercator metre a pixel.
  const render = (layer: VectorLayer, center: number[], on = map) => {
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn()
    };
    const transform = createTransform();
    transform[0] = 1;
    transform[3] = -1;
    transform[4] = -center[0];
    transform[5] = center[1];
    const frameState = {
      coordinateToPixelTransform: transform,
      viewState: { center }
    } as unknown as FrameState;
    on.dispatchEvent(new RenderEvent('precompose', undefined, frameState));
    // Device pixels at twice the CSS pixels.
    const toCanvas = createTransform();
    toCanvas[0] = 2;
    toCanvas[3] = 2;
    const args = [toCanvas, frameState, context as never] as const;
    layer.dispatchEvent(new RenderEvent('prerender', ...args));
    layer.dispatchEvent(new RenderEvent('postrender', ...args));
    return context;
  };

  const mounted = (follows: FollowsVessel) => {
    const directive = new ViewDirective(
      { detach: (): void => undefined } as never,
      { getMap: () => map } as unknown as MapComponent
    );
    directive.enableAnimation = true;
    directive.ngOnChanges({
      center: new SimpleChange(undefined, [0, 0], true),
      zoom: new SimpleChange(undefined, 10, true)
    });
    directive.ngOnInit();
    directive.ngAfterViewInit();
    const layer = new VectorLayer({
      properties: { [FOLLOWS_VESSEL]: follows }
    });
    map.addLayer(layer);
    const change = (value: unknown) => {
      Object.assign(directive, { center: value });
      directive.ngOnChanges({
        center: new SimpleChange(undefined, value, false)
      });
    };
    return { directive, layer, change };
  };

  it('keeps the vessel in place while the chart follows it', () => {
    const { directive, layer, change } = mounted(true);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    const target = fromLonLat([10.001, 20]);
    const now = directive.getView()!.getCenter()!;

    const context = render(layer, now);

    // The rest of the glide, east, in device pixels.
    const [dx, dy] = context.translate.mock.calls[0];
    expect(dx).toBeCloseTo((now[0] - target[0]) * 2);
    expect(dy).toBeCloseTo((target[1] - now[1]) * 2);
    expect(context.restore).toHaveBeenCalledTimes(
      context.save.mock.calls.length
    );
  });

  it('keeps the vessel in place on a second map showing the same view', () => {
    const { directive, change } = mounted(true);
    // The split view's synced second chart: a map with a view directive of
    // its own, showing the main chart's view instead.
    const second = new OlMap({});
    const own = new ViewDirective(
      { detach: (): void => undefined } as never,
      { getMap: () => second } as unknown as MapComponent
    );
    own.ngOnInit();
    own.ngAfterViewInit();
    second.setView(directive.getView()!);
    const twin = new VectorLayer({ properties: { [FOLLOWS_VESSEL]: true } });
    second.addLayer(twin);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    const target = fromLonLat([10.001, 20]);
    const now = directive.getView()!.getCenter()!;

    const context = render(twin, now, second);

    const [dx] = context.translate.mock.calls[0];
    expect(dx).toBeCloseTo((now[0] - target[0]) * 2);
    expect(dx).not.toBe(0);
    own.ngOnDestroy();
  });

  it('leaves the vessel where it is drawn once the glide ends', () => {
    const { directive, layer, change } = mounted(true);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    vi.runAllTimers();

    const context = render(layer, directive.getView()!.getCenter()!);

    expect(context.translate).not.toHaveBeenCalled();
  });

  it('leaves the vessel where it is drawn on a single move', () => {
    const { directive, layer, change } = mounted(true);
    change([10, 20]);

    const context = render(layer, directive.getView()!.getCenter()!);

    expect(context.translate).not.toHaveBeenCalled();
  });

  it('leaves a layer drawn at a vessel the view does not follow', () => {
    let followed = true;
    const { directive, layer, change } = mounted(() => followed);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    followed = false;

    const context = render(layer, directive.getView()!.getCenter()!);

    expect(context.translate).not.toHaveBeenCalled();
    expect(context.restore).toHaveBeenCalledTimes(
      context.save.mock.calls.length
    );
  });

  it('moves only the vessel end of a line from the vessel', () => {
    const { directive, layer, change } = mounted(true);
    const shiftVesselEnd = vi.fn();
    layer.set(SHIFT_VESSEL_END, shiftVesselEnd);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    const target = fromLonLat([10.001, 20]);
    const now = directive.getView()!.getCenter()!;

    const context = render(layer, now);

    const [[dx, dy]] = shiftVesselEnd.mock.calls[0];
    expect(dx).toBeCloseTo(now[0] - target[0]);
    expect(dy).toBeCloseTo(now[1] - target[1]);
    expect(dx).not.toBe(0);
    expect(context.translate).not.toHaveBeenCalled();
  });

  it('puts the vessel end back once the glide ends', () => {
    const { directive, layer, change } = mounted(true);
    const shiftVesselEnd = vi.fn();
    layer.set(SHIFT_VESSEL_END, shiftVesselEnd);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);
    vi.runAllTimers();

    render(layer, directive.getView()!.getCenter()!);

    expect(shiftVesselEnd).toHaveBeenCalledWith([0, 0]);
  });

  it('leaves the end of a line from a vessel the view does not follow', () => {
    const { directive, layer, change } = mounted(() => false);
    const shiftVesselEnd = vi.fn();
    layer.set(SHIFT_VESSEL_END, shiftVesselEnd);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);

    render(layer, directive.getView()!.getCenter()!);

    expect(shiftVesselEnd).toHaveBeenCalledWith([0, 0]);
  });

  it('leaves other layers alone', () => {
    const { directive, layer, change } = mounted(false);
    change([10, 20]);
    vi.advanceTimersByTime(1000);
    change([10.001, 20]);

    const context = render(layer, directive.getView()!.getCenter()!);

    expect(context.save).not.toHaveBeenCalled();
    expect(context.translate).not.toHaveBeenCalled();
  });
});

describe('ViewDirective: reduced motion', () => {
  let listener: ((e: { matches: boolean }) => void) | undefined;
  const query = {
    matches: false,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => {
      listener = l;
    },
    removeEventListener: vi.fn()
  };

  beforeEach(() => {
    query.matches = false;
    listener = undefined;
    vi.stubGlobal('matchMedia', () => query);
  });
  afterEach(() => vi.unstubAllGlobals());

  const mounted = () => {
    const directive = new ViewDirective(
      { detach: (): void => undefined } as never,
      { getMap: () => new OlMap({}) } as unknown as MapComponent
    );
    directive.enableAnimation = true;
    directive.ngOnChanges({
      center: new SimpleChange(undefined, [0, 0], true),
      zoom: new SimpleChange(undefined, 10, true)
    });
    directive.ngOnInit();
    const view = directive.getView()!;
    const animate = vi.spyOn(view, 'animate');
    const change = (key: string, value: unknown) => {
      Object.assign(directive, { [key]: value });
      directive.ngOnChanges({
        [key]: new SimpleChange(undefined, value, false)
      });
    };
    return { directive, view, animate, change };
  };

  it('moves the view at once when the user asks for reduced motion', () => {
    query.matches = true;
    const { view, animate, change } = mounted();
    change('center', [10, 20]);

    expect(animate).not.toHaveBeenCalled();
    expect(view.getCenter()).toEqual(fromLonLat([10, 20]));
  });

  it('finishes a running animation when reduced motion is turned on', () => {
    const { view, change } = mounted();
    change('center', [10, 20]);
    expect(view.getAnimating()).toBe(true);

    query.matches = true;
    listener?.({ matches: true });

    expect(view.getAnimating()).toBe(false);
    expect(view.getCenter()).toEqual(fromLonLat([10, 20]));
  });

  it('stops listening when destroyed', () => {
    const { directive } = mounted();
    directive.ngOnDestroy();

    expect(query.removeEventListener).toHaveBeenCalledWith('change', listener);
  });
});
