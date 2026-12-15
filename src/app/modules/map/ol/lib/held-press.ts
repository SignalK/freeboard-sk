import { Map } from 'ol';
import { gestureSeq } from './vertex-delete';

/**
 * Map property naming the gesture whose press was delivered as a right-click —
 * a long-press that opened the chart menu — or `null` when none is outstanding.
 *
 * OpenLayers decides whether a press is a click only by whether the pointer
 * moved, not by how long it was held, so lifting the finger after a long-press
 * still raises `click` and, 250 ms later, `singleclick`. Unchecked, that tap
 * opens a waypoint's details over the menu the user asked for (#1593). A mouse
 * right-click never has this problem: OpenLayers ignores button 2.
 */
export const HELD_PRESS_GESTURE = 'heldPressGesture';

/**
 * The clicks claimed by a held press, keyed by the `originalEvent` they carry.
 * OpenLayers gives a gesture's `click` and its delayed `singleclick` the same
 * `originalEvent`, so the `singleclick` is recognised by that event — never by
 * a flag the next press could clear while it is still pending.
 */
const heldClicks = new WeakSet<Event>();

/** Mark the current gesture as a right-click, called as the menu opens. */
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

/** Whether a `singleclick` belongs to a click a held press claimed. */
export function isHeldClick(originalEvent: Event): boolean {
  return heldClicks.has(originalEvent);
}
