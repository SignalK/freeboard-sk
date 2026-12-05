import { describe, expect, it, vi } from 'vitest';
import ImageState from 'ol/ImageState';
import ImageStyle from 'ol/style/Image';
import { SimpleChange } from '@angular/core';
import VectorLayer from 'ol/layer/Vector';
import { FBFeatureLayerComponent } from './sk-feature.component';

/**
 * Layer properties given as an input can change after the layer is made, for
 * example a layer shown from a zoom setting that the user changes, and must
 * reach the layer at once.
 */
describe('FBFeatureLayerComponent: layer properties', () => {
  const component = () => {
    const c = Object.create(
      FBFeatureLayerComponent.prototype
    ) as FBFeatureLayerComponent;
    Object.assign(c, { layer: new VectorLayer({ minZoom: 11.9 }) });
    return c;
  };

  it('applies changed layer properties to the layer', () => {
    const c = component();

    c.ngOnChanges({
      layerProperties: new SimpleChange(
        { minZoom: 11.9 },
        { minZoom: 7.9 },
        false
      )
    });

    expect(c['layer']?.getMinZoom()).toBe(7.9);
  });

  it('applies them alongside the other inputs that changed', () => {
    const c = component();

    c.ngOnChanges({
      zIndex: new SimpleChange(1, 450, false),
      layerProperties: new SimpleChange(
        { minZoom: 11.9 },
        { minZoom: 7.9 },
        false
      )
    });

    expect(c['layer']?.getZIndex()).toBe(450);
    expect(c['layer']?.getMinZoom()).toBe(7.9);
  });
});

/**
 * A provider icon's label waits on its image for the icon's size: the fixed
 * offset until then, and a restyle once it has loaded (#1472).
 */
describe('FBFeatureLayerComponent.labelOffsetFor', () => {
  function component(withLayer = true) {
    const c = Object.create(
      FBFeatureLayerComponent.prototype
    ) as FBFeatureLayerComponent;
    const restyled = vi.fn();
    Object.assign(c, {
      layer: withLayer ? new VectorLayer() : undefined,
      onLabelImageLoaded: restyled
    });
    return { c, restyled };
  }

  // A provider icon still loading: no size yet.
  function loadingIcon() {
    let listener: (() => void) | undefined;
    let size: number[] | null = null;
    let state: number = ImageState.LOADING;
    const icon = {
      getSize: () => size,
      getAnchor: () => [24, 48],
      getScaleArray: () => [1, 1],
      getImageState: () => state,
      listenImageChange: (l: () => void) => (listener = l),
      unlistenImageChange: () => undefined,
      load: () => undefined,
      loaded() {
        size = [48, 48];
        state = ImageState.LOADED;
        listener?.();
      }
    };
    return icon;
  }
  const offsetFor = (
    c: FBFeatureLayerComponent,
    icon: object,
    isProvider = true
  ) =>
    c['labelOffsetFor'](
      icon as unknown as ImageStyle,
      isProvider,
      'above',
      -28
    );

  it('keeps the fixed offset until the icon loads, then restyles', () => {
    const { c, restyled } = component();
    const icon = loadingIcon();
    expect(offsetFor(c, icon)).toBe(-28);
    expect(restyled).not.toHaveBeenCalled();
    icon.loaded();
    expect(restyled).toHaveBeenCalledTimes(1);
    expect(offsetFor(c, icon)).toBe(-52);
  });

  it('never measures built-in artwork', () => {
    const { c, restyled } = component();
    const icon = loadingIcon();
    expect(offsetFor(c, icon, false)).toBe(-28);
    icon.loaded();
    expect(offsetFor(c, icon, false)).toBe(-28);
    expect(restyled).not.toHaveBeenCalled();
  });

  it('does not restyle a layer destroyed while the icon loaded', () => {
    const { c, restyled } = component(false);
    const icon = loadingIcon();
    offsetFor(c, icon);
    icon.loaded();
    expect(restyled).not.toHaveBeenCalled();
  });
});

// A split view's map is cleared before its layers are destroyed; the layer is
// still marked destroyed, so a provider image that loads later restyles
// nothing (#1472).
describe('FBFeatureLayerComponent.ngOnDestroy', () => {
  it('marks the layer destroyed when the map has gone first', () => {
    const c = Object.create(
      FBFeatureLayerComponent.prototype
    ) as FBFeatureLayerComponent;
    Object.assign(c, {
      layer: new VectorLayer(),
      mapComponent: { getMap: (): null => null }
    });
    c.ngOnDestroy();
    expect(c['layer']).toBeUndefined();
  });
});
