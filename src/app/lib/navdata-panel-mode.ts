/**
 * How much of the route navigation panel is shown.
 *
 * - `full`: every control and value.
 * - `simple`: the values steered by: bearing (BRG), cross-track error (XTE)
 *   and distance (DTG) to the next point. The buttons are in full.
 * - `hidden`: only the button that brings the panel back.
 */
export type NavPanelMode = 'full' | 'simple' | 'hidden';

const MODES: readonly NavPanelMode[] = ['full', 'simple', 'hidden'];

/** The localStorage key the mode chosen on this device is remembered under. */
export const NAVDATA_MODE_KEY = 'fb-navdata-panel-mode';

/** The mode the panel button switches to from `mode`: full, simple, hidden, full… */
export function nextNavPanelMode(mode: NavPanelMode): NavPanelMode {
  return MODES[(MODES.indexOf(mode) + 1) % MODES.length];
}

/** The mode chosen on this device, if there is a valid one. */
export function loadNavPanelMode(key = NAVDATA_MODE_KEY): NavPanelMode | null {
  try {
    const raw = localStorage.getItem(key);
    return MODES.find((m) => m === raw) ?? null;
  } catch {
    return null;
  }
}

export function saveNavPanelMode(mode: NavPanelMode, key = NAVDATA_MODE_KEY) {
  try {
    localStorage.setItem(key, mode);
  } catch {
    // Storage full or blocked: the panel opens in its default mode next time.
  }
}
