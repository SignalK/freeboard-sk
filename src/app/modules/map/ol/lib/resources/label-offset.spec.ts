import { describe, it, expect, vi } from 'vitest';
import { Icon } from 'ol/style';
import ImageState from 'ol/ImageState';
import ImageStyle from 'ol/style/Image';
import { labelOffsetY, whenImageLoaded } from './label-offset';

// An icon whose size is given, so it is known without loading the image.
const sized = (size: [number, number], anchor: [number, number], scale = 1) =>
  new Icon({
    src: 'icon.svg',
    size,
    anchor,
    anchorXUnits: 'pixels',
    anchorYUnits: 'pixels',
    scale
  });

describe('labelOffsetY (#1472)', () => {
  it('reproduces the built-in waypoint and AIS label offsets', () => {
    // waypoint.svg: 24 x 24 anchored at its foot; ais_*.svg: 32 x 32, anchor 16
    expect(labelOffsetY(sized([24, 24], [12, 24]), 'above')).toBe(-28);
    expect(labelOffsetY(sized([32, 32], [17, 16]), 'below')).toBe(22);
  });

  it('places a label above a taller icon clear of its top', () => {
    // a 48 px treasure chest anchored at its foot
    expect(labelOffsetY(sized([48, 48], [24, 48]), 'above')).toBe(-52);
  });

  it('places a label below a taller icon clear of its bottom', () => {
    // a 64 px ship anchored at its centre
    expect(labelOffsetY(sized([32, 64], [16, 32]), 'below')).toBe(38);
  });

  it('applies the icon scale', () => {
    expect(labelOffsetY(sized([48, 48], [24, 48], 0.5), 'above')).toBe(-28);
    expect(labelOffsetY(sized([32, 64], [16, 32], 0.5), 'below')).toBe(22);
  });

  it('clears an icon flipped by a negative scale', () => {
    // 32 x 32 anchored at its centre, drawn upside down: still 16 px each way
    expect(labelOffsetY(sized([32, 32], [16, 16], -1), 'above')).toBe(-20);
    expect(labelOffsetY(sized([32, 32], [16, 16], -1), 'below')).toBe(22);
    // anchored at its foot and flipped, it hangs below the point
    expect(labelOffsetY(sized([48, 48], [24, 48], -1), 'above')).toBe(-4);
    expect(labelOffsetY(sized([48, 48], [24, 48], -1), 'below')).toBe(54);
  });

  it('clears an icon that turns at any heading', () => {
    // 16 x 16 anchored at its foot: turned 180 degrees it hangs 16 px below
    // the anchor, so a label below goes past its farthest corner (#1472)
    const foot = sized([16, 16], [8, 16]);
    expect(labelOffsetY(foot, 'below', true)).toBeCloseTo(
      Math.hypot(8, 16) + 6
    );
    expect(labelOffsetY(foot, 'above', true)).toBeCloseTo(
      -Math.hypot(8, 16) - 4
    );
    // scaled with the icon
    expect(
      labelOffsetY(sized([16, 16], [8, 16], 2), 'below', true)
    ).toBeCloseTo(2 * Math.hypot(8, 16) + 6);
  });

  it('is null until the icon has a size', () => {
    const unloaded = new Icon({ src: 'icon.svg', anchor: [12, 24] });
    expect(labelOffsetY(unloaded, 'above')).toBeNull();
    expect(labelOffsetY(sized([0, 0], [0, 0]), 'below')).toBeNull();
  });
});

describe('whenImageLoaded (#1472)', () => {
  // A stand-in image whose state the test moves along.
  function fakeImage(state: number) {
    let listener: (() => void) | undefined;
    const image = {
      state,
      getImageState: () => image.state,
      listenImageChange: vi.fn((l: () => void) => (listener = l)),
      unlistenImageChange: vi.fn(),
      load: vi.fn(),
      settle(next: number) {
        image.state = next;
        listener?.();
      }
    };
    return image;
  }
  const asImage = (i: object) => i as unknown as ImageStyle;

  it('calls back once the image loads, and stops listening', () => {
    const image = fakeImage(ImageState.IDLE);
    const onLoaded = vi.fn();
    whenImageLoaded(asImage(image), new WeakSet(), onLoaded);
    expect(image.load).toHaveBeenCalled();
    image.settle(ImageState.LOADING);
    expect(onLoaded).not.toHaveBeenCalled();
    image.settle(ImageState.LOADED);
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(image.unlistenImageChange).toHaveBeenCalled();
  });

  it('does not call back for an image that fails to load', () => {
    const image = fakeImage(ImageState.LOADING);
    const onLoaded = vi.fn();
    whenImageLoaded(asImage(image), new WeakSet(), onLoaded);
    image.settle(ImageState.ERROR);
    expect(onLoaded).not.toHaveBeenCalled();
    expect(image.unlistenImageChange).toHaveBeenCalled();
  });

  it('waits once per image, and not at all for a settled one', () => {
    const awaited = new WeakSet<ImageStyle>();
    const image = fakeImage(ImageState.IDLE);
    whenImageLoaded(asImage(image), awaited, vi.fn());
    whenImageLoaded(asImage(image), awaited, vi.fn());
    expect(image.listenImageChange).toHaveBeenCalledTimes(1);

    const loaded = fakeImage(ImageState.LOADED);
    whenImageLoaded(asImage(loaded), awaited, vi.fn());
    expect(loaded.listenImageChange).not.toHaveBeenCalled();
  });
});
