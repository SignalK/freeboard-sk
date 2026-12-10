import { Map as OlMap } from 'ol';
import Collection, { CollectionEvent } from 'ol/Collection';
import { EventsKey } from 'ol/events';
import BaseLayer from 'ol/layer/Base';
import BaseVectorLayer from 'ol/layer/BaseVector';
import LayerGroup from 'ol/layer/Group';
import ImageLayer from 'ol/layer/Image';
import Layer from 'ol/layer/Layer';
import TileLayer from 'ol/layer/Tile';
import VectorImageLayer from 'ol/layer/VectorImage';
import VectorLayer from 'ol/layer/Vector';
import VectorTileLayer from 'ol/layer/VectorTile';
import WebGLTileLayer from 'ol/layer/WebGLTile';
import { ObjectEvent } from 'ol/Object';
import { unByKey } from 'ol/Observable';
import { FrameState } from 'ol/Map';
import RasterSource from 'ol/source/Raster';
import {
  followChartExtents,
  followImageFilter
} from '../ol/lib/charts/chart-utils';
import { ON_TWIN, OnTwin, releaseTiles, TWIN_VISIBLE } from '../ol/lib/util';

/*
 * The split view's second pane shows the main chart's layers through twins:
 * a layer of the same kind with the same source and properties. Sharing the
 * source means both panes draw the very same features (so a tap on either hits
 * the same Feature objects) and vector tiles are fetched and decoded once;
 * raster tiles are kept by each pane, the browser's cache serving the second.
 * Each twin follows its original as layers come and go and as their
 * properties and styles change.
 */

/**
 * Not copied: an unmanaged layer's own map, a group's child collection, a
 * layer's request to be told about its twins, and what it says of their
 * visibility (see twinVisible).
 */
const NOT_COPIED = new Set(['map', 'layers', ON_TWIN, TWIN_VISIBLE]);

/** Whether a layer's twins are shown: as it says, else as it is. */
function twinVisible(layer: BaseLayer): boolean {
  const own = layer.get(TWIN_VISIBLE);
  return typeof own === 'boolean' ? own : layer.getVisible();
}

interface Twin {
  layer: BaseLayer;
  stop: () => void;
}

/** Layers already reported as not shown in the second pane. */
const unmirrored = new WeakSet<BaseLayer>();

/**
 * A twin for a layer that draws its own element instead of using a renderer,
 * such as the background of a MapStyle chart. Its element can be in only one
 * map, so the twin copies the original's output into an element of its own,
 * then puts the original's element back as its own map drew it. On its first
 * frame it has nothing to put back yet, so it asks the original to be drawn
 * again on its own map.
 */
function elementTwin(layer: Layer): Layer {
  const own = document.createElement('div');
  let theirs: HTMLElement | null = null;
  return new Layer({
    source: layer.getSource() ?? undefined,
    render: (frameState: FrameState) => {
      const before = theirs?.style.cssText;
      // OL's typings demand a target, but without one the layer draws into
      // an element of its own, which is what is copied here
      const drawn = layer.render(frameState, null as unknown as HTMLElement);
      if (drawn instanceof HTMLElement) {
        theirs = drawn;
        own.className = drawn.className;
        own.style.cssText = drawn.style.cssText;
        if (before !== undefined) {
          drawn.style.cssText = before;
        } else {
          layer.changed();
        }
      }
      return own;
    }
  });
}

function createTwin(
  layer: BaseLayer
): { twin: BaseLayer; stopChildren?: () => void } | null {
  if (layer instanceof LayerGroup) {
    const twin = new LayerGroup();
    return {
      twin,
      stopChildren: mirrorCollection(layer.getLayers(), twin.getLayers())
    };
  }
  // The class name gives a chart its own canvas, as on the main chart, so a
  // chart's brightness and contrast filter applies to that chart alone.
  const className = layer.getClassName();
  // How a vector layer draws is set when it is made, not by properties.
  const drawing =
    layer instanceof BaseVectorLayer
      ? {
          declutter: layer.getDeclutter(),
          renderBuffer: layer.getRenderBuffer(),
          updateWhileAnimating: layer.getUpdateWhileAnimating(),
          updateWhileInteracting: layer.getUpdateWhileInteracting()
        }
      : {};
  if (layer instanceof VectorTileLayer) {
    return {
      twin: new VectorTileLayer({
        className,
        ...drawing,
        renderMode: layer.getRenderMode()
      })
    };
  }
  if (layer instanceof VectorLayer) {
    return { twin: new VectorLayer({ className, ...drawing }) };
  }
  if (layer instanceof VectorImageLayer) {
    return {
      twin: new VectorImageLayer({
        className,
        ...drawing,
        imageRatio: layer.getImageRatio()
      })
    };
  }
  // A WebGL tile layer's style is not a property: a layer styled for its data
  // hands its twin the style through ON_TWIN.
  if (layer instanceof WebGLTileLayer) {
    return {
      twin: new WebGLTileLayer({
        className,
        source: layer.getSource() ?? undefined
      })
    };
  }
  if (layer instanceof TileLayer) {
    return { twin: new TileLayer({ className }) };
  }
  if (layer instanceof ImageLayer) {
    // A raster source (a MapStyle chart's hillshading) computes one image for
    // one view: two maps would each throw away the other's, endlessly.
    if (layer.getSource() instanceof RasterSource) {
      return null;
    }
    return { twin: new ImageLayer({ className }) };
  }
  // Only a plain Layer: a subclass draws through a renderer of its own.
  if (Object.getPrototypeOf(layer) === Layer.prototype) {
    return { twin: elementTwin(layer as Layer) };
  }
  return null;
}

function copyProperties(from: BaseLayer, to: BaseLayer) {
  const properties = { ...from.getProperties() };
  NOT_COPIED.forEach((key) => delete properties[key]);
  to.setProperties(properties);
  to.setVisible(twinVisible(from));
}

function twinOf(layer: BaseLayer): Twin | null {
  let made: ReturnType<typeof createTwin> = null;
  const keys: EventsKey[] = [];
  let forget: (() => void) | undefined;
  const stop = () => {
    unByKey(keys);
    made?.stopChildren?.();
    forget?.();
  };
  try {
    made = createTwin(layer);
    if (!made) {
      if (!unmirrored.has(layer)) {
        unmirrored.add(layer);
        console.warn(
          'Split view: a layer of this kind is not shown in the second pane',
          layer
        );
      }
      return null;
    }
    const { twin } = made;
    copyProperties(layer, twin);
    const background = layer.getBackground();
    if (background) {
      twin.setBackground(background);
    }
    keys.push(
      layer.on('propertychange', (e: ObjectEvent) => {
        if (e.key === 'visible' || e.key === TWIN_VISIBLE) {
          twin.setVisible(twinVisible(layer));
        } else if (!NOT_COPIED.has(e.key)) {
          twin.set(e.key, layer.get(e.key));
        }
      })
    );
    if (twin instanceof Layer) {
      keys.push(...followImageFilter(twin));
      const onTwin = layer.get(ON_TWIN) as OnTwin | undefined;
      // A vector layer that takes its twins in hand styles them itself: its
      // style may depend on the map it is drawn on.
      const copiesStyle = !onTwin;
      forget = onTwin?.(twin);
      if (
        copiesStyle &&
        layer instanceof BaseVectorLayer &&
        twin instanceof BaseVectorLayer
      ) {
        twin.setStyle(layer.getStyle());
      }
      // A new style or background is not a property change, and a layer
      // redrawn with the same style (a style's sprite sheet arriving, a new
      // wind indicator) signals only 'change'; the twin is redrawn with it.
      keys.push(
        layer.on('change', () => {
          const background = layer.getBackground() || undefined;
          if (twin.getBackground() !== background) {
            twin.setBackground(background);
          }
          if (
            copiesStyle &&
            layer instanceof BaseVectorLayer &&
            twin instanceof BaseVectorLayer &&
            twin.getStyle() !== layer.getStyle()
          ) {
            twin.setStyle(layer.getStyle());
          } else {
            twin.changed();
          }
        })
      );
    }
    return { layer: twin, stop };
  } catch (err) {
    // Whatever was set up so far (a group's own twins included) goes again.
    stop();
    made?.twin.dispose();
    console.warn('Split view: a layer could not be shown in both panes', err);
    return null;
  }
}

/**
 * Keeps `to` holding a twin of every layer in `from`, in the same order.
 * Returns a function that stops following and removes the twins.
 */
export function mirrorCollection(
  from: Collection<BaseLayer>,
  to: Collection<BaseLayer>
): () => void {
  const twins = new Map<BaseLayer, Twin>();

  const add = (layer: BaseLayer) => {
    if (twins.has(layer)) {
      return;
    }
    const twin = twinOf(layer);
    if (!twin) {
      return;
    }
    twins.set(layer, twin);
    const index = from
      .getArray()
      .filter((l) => twins.has(l))
      .indexOf(layer);
    to.insertAt(index < 0 ? to.getLength() : index, twin.layer);
  };

  const remove = (layer: BaseLayer) => {
    const twin = twins.get(layer);
    if (!twin) {
      return;
    }
    to.remove(twin.layer);
    twin.stop();
    const gone = twin.layer;
    if (gone instanceof Layer) {
      // Its listener on the shared source would keep the twin alive. And a
      // raster chart's preload, left by the last frame to a timer, then finds
      // no source and loads nothing.
      gone.setSource(null);
      // Its tiles would keep their decoded vector tiles in the shared source
      // for as long as the chart is shown.
      releaseTiles(gone);
    }
    // Drops the twin's renderer, and its canvas or WebGL context, once that
    // timer has run: it reads the renderer's layer, which disposing clears.
    setTimeout(() => gone.dispose(), 0);
    twins.delete(layer);
  };

  from.forEach(add);
  const keys = [
    from.on('add', (e: CollectionEvent<BaseLayer>) => add(e.element)),
    from.on('remove', (e: CollectionEvent<BaseLayer>) => remove(e.element))
  ];
  return () => {
    unByKey(keys);
    [...twins.keys()].forEach(remove);
  };
}

/**
 * Shows every layer of `source` on `target` as well, sharing their sources.
 * Returns a function that stops following and takes the twins off `target`.
 */
export function mirrorLayers(source: OlMap, target: OlMap): () => void {
  const group = new LayerGroup();
  target.addLayer(group);
  // A twin takes its original's extent, placed for the world copy the main
  // chart shows; the second pane re-places it for its own.
  followChartExtents(target);
  const stop = mirrorCollection(source.getLayers(), group.getLayers());
  return () => {
    stop();
    target.removeLayer(group);
    group.dispose();
  };
}
