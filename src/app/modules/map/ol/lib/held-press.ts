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
 * Map property naming the held gesture that opened a menu. Recorded as the menu
 * opens, while the press is still down, because the menu's own state is no
 * guide 250 ms after the release: by the `singleclick` a tap on its backdrop
 * may already have closed it.
 */
export const HELD_PRESS_MENU_GESTURE = 'heldPressMenuGesture';

/** What a held press did, as carried by the click its release raises. */
export interface HeldPress {
  /** Whether the press opened a menu, which its release must not cover. */
  openedMenu: boolean;
}

/**
 * The clicks of held presses, keyed by the `originalEvent` they carry.
 * OpenLayers gives a gesture's `click` and its delayed `singleclick` the same
 * `originalEvent`, so the `singleclick` is recognised by that event — never by
 * a flag the next press could clear while it is still pending.
 */
const heldClicks = new WeakMap<Event, HeldPress>();

/** Mark the current gesture as a right-click, as it is delivered. */
export function markHeldPress(map: Pick<Map, 'get' | 'set'>): void {
  map.set(HELD_PRESS_GESTURE, gestureSeq(map));
}

/**
 * Record that a menu opened for the current gesture. Only a gesture already
 * marked held counts: a mouse right-click or the menu key raises no click.
 */
export function markHeldPressOpenedMenu(map: Pick<Map, 'get' | 'set'>): void {
  const seq = gestureSeq(map);
  if (map.get(HELD_PRESS_GESTURE) === seq) {
    map.set(HELD_PRESS_MENU_GESTURE, seq);
  }
}

/**
 * At `click`, which OpenLayers raises synchronously on release: what the
 * releasing gesture did if it was held into a right-click, else `undefined`.
 * The answer is kept for its `singleclick`. A gesture marked here but released
 * after a drag raises no click, and its stale marker can never match a later
 * gesture's id.
 */
export function claimHeldClick(
  map: Pick<Map, 'get' | 'set'>,
  originalEvent: Event
): HeldPress | undefined {
  const seq = gestureSeq(map);
  if (map.get(HELD_PRESS_GESTURE) !== seq) {
    return undefined;
  }
  const held = { openedMenu: map.get(HELD_PRESS_MENU_GESTURE) === seq };
  map.set(HELD_PRESS_GESTURE, null);
  map.set(HELD_PRESS_MENU_GESTURE, null);
  heldClicks.set(originalEvent, held);
  return held;
}

/** What a held press did, if a `singleclick` is the release of one. */
export function heldPressOf(originalEvent: Event): HeldPress | undefined {
  return heldClicks.get(originalEvent);
}
