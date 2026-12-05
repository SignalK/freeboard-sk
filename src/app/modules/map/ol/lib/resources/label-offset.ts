import ImageState from 'ol/ImageState';
import ImageStyle from 'ol/style/Image';

/** Where a marker's name label sits relative to its icon. */
export type LabelPlacement = 'above' | 'below';

// Clearance between the icon's edge and the label's centre line. These are the
// gaps the built-in waypoint (24 x 24 px, anchored at its foot: 28 px above)
// and AIS vessel (32 x 32 px, anchored 16 px down: 22 px below) labels already
// use, so a provider icon the size of the built-in keeps the built-in's label.
const LABEL_GAP_ABOVE = 4;
const LABEL_GAP_BELOW = 6;

/**
 * The label's `offsetY` that places it just clear of `image` as drawn, above
 * or below its anchor: `-(anchorY x scale) - gap` above, `(height - anchorY) x
 * scale + gap` below. Null until the image has loaded and its size is known,
 * and for an image that loads with no size (some browsers report an SVG
 * without width/height as 0 x 0); the caller keeps its fixed offset then.
 * The icon is measured unrotated, as the built-in offsets are: an AIS vessel
 * drawn bow-up is longest unrotated, so turning it only shortens its reach
 * below the anchor.
 */
export function labelOffsetY(
  image: ImageStyle,
  placement: LabelPlacement
): number | null {
  const size = image.getSize();
  const anchor = image.getAnchor();
  if (!size?.[0] || !size[1] || !anchor) {
    return null;
  }
  const sy = image.getScaleArray()[1];
  // a negative scale flips the icon, so take whichever edge is drawn higher
  const edges = [-anchor[1] * sy, (size[1] - anchor[1]) * sy];
  return placement === 'above'
    ? Math.min(...edges) - LABEL_GAP_ABOVE
    : Math.max(...edges) + LABEL_GAP_BELOW;
}

/**
 * Call `onLoaded` once `image` has loaded. Nothing is awaited for an image that
 * has already loaded or failed (it won't change again, so a listener would
 * never be removed), nor for one already in `awaited`.
 */
export function whenImageLoaded(
  image: ImageStyle,
  awaited: WeakSet<ImageStyle>,
  onLoaded: () => void
) {
  const settled = [ImageState.LOADED, ImageState.ERROR];
  if (awaited.has(image) || settled.includes(image.getImageState())) {
    return;
  }
  awaited.add(image);
  const onChange = () => {
    const state = image.getImageState();
    if (state === ImageState.LOADED || state === ImageState.ERROR) {
      image.unlistenImageChange(onChange);
      if (state === ImageState.LOADED) {
        onLoaded();
      }
    }
  };
  image.listenImageChange(onChange);
  image.load();
}
