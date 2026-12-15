import { Map } from 'ol';
import { gestureSeq } from './vertex-delete';

/**
 * Map property naming the gesture whose press was delivered as a right-click —
 * a long-press, the touch form of it — or `null` when none is outstanding.
 *
 * OpenLayers decides whether a press is a click only by whether the pointer
 * moved, not by how long it was held, so lifting the finger after a long-press
 * still raises `click` and, 250 ms later, `singleclick`. Unchecked, that tap
 * opens a waypoint's details over the chart menu the long-press opened (#1593).
 * A mouse right-click never has this problem: OpenLayers ignores button 2.
 *
 * The release is tagged as a held press rather than dropped: whether it still
 * counts as a tap is the consumer's call. Where no menu opened it may be the
 * only way to place a point, and `Draw` adds a vertex on release regardless,
 * which the route editor must still pick up.
 */
export const HELD_PRESS_GESTURE = 'heldPressGesture';

/**
 * The clicks of held presses, keyed by the `originalEvent` they carry.
 * OpenLayers gives a gesture's `click` and its delayed `singleclick` the same
 * `originalEvent`, so the `singleclick` is recognised by that event — never by
 * a flag the next press could clear while it is still pending.
 */
const heldClicks = new WeakSet<Event>();

/** Mark the current gesture as a right-click, as it is delivered. */
export function markHeldPress(map: Pick<Map, 'get' | 'set'>): void {
  map.set(HELD_PRESS_GESTURE, gestureSeq(map));
}

/**
 * At `click`, which OpenLayers raises synchronously on release: whether the
 * releasing gesture was held into a right-click. If so, the click is claimed
 * so its `singleclick` can be dropped too. A gesture marked here but released
 * after a drag raises no click, and its stale marker can never match a later
 * gesture's id.
 */
export function claimHeldClick(
  map: Pick<Map, 'get' | 'set'>,
  originalEvent: Event
): boolean {
  if (map.get(HELD_PRESS_GESTURE) !== gestureSeq(map)) {
    return false;
  }
  map.set(HELD_PRESS_GESTURE, null);
  heldClicks.add(originalEvent);
  return true;
}

/** Whether a `singleclick` is the release of a held press. */
export function isHeldClick(originalEvent: Event): boolean {
  return heldClicks.has(originalEvent);
}
