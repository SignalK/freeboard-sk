import { MatMenuPanel } from '@angular/material/menu';

/** Vertical distance between toolbar buttons: a 40 px FAB in a 48 px item with 5 px padding above and below. */
export const TOOLBAR_ITEM_PITCH = 58;

export type ToolbarTone = 'warning' | 'alarm';

export interface ToolbarColors {
  fg?: string;
  bg?: string;
}

/** One button on a map toolbar, shown either as a button or as an overflow menu entry. */
export interface ToolbarItem {
  id: string;
  /** Material icon ligature. Ignored when `svgIcon` is set. */
  icon?: string;
  svgIcon?: string;
  /** Extra classes for the icon, e.g. `ob` for the IEC symbol set. */
  iconClass?: string;
  /** Shown as the button's tooltip, and as its label in the overflow menu. */
  tooltip: string;
  /** Button colour class. When omitted, `tone`, then `active`, picks it. */
  buttonClass?: string;
  /** An engaged mode or pending indicator. A hidden active item puts a dot on the overflow button. */
  active?: boolean;
  /**
   * Something needs the user's attention: drawn in the warning (`button-accent`)
   * or alarm (`button-warn`) colours. A hidden item with a tone puts a dot on
   * the overflow button.
   */
  tone?: ToolbarTone;
  /** `#rrggbb` colours drawn over those of the button's class; one left out keeps the class's. */
  colors?: ToolbarColors;
  /** Exposed as `aria-pressed`: the button is a toggle that is switched on. */
  pressed?: boolean;
  disabled?: boolean;
  /** Count shown on the button. A hidden item with a badge puts a dot on the overflow button. */
  badge?: number;
  /** The button is ringed: something behind it has not been dealt with yet. */
  pulse?: boolean;
  /**
   * While `pulse` is on, the ring pulses for a few seconds when it comes on
   * and again each time this value changes, e.g. on every new alert.
   */
  pulseKey?: string;
  /** Opens this menu (a submenu when the item is in the overflow menu). */
  menu?: MatMenuPanel;
  action?: () => void;
  /**
   * This item is the toolbar's overflow menu. It takes the last visible slot
   * when the toolbar overflows, and the hidden items go at the top of its menu.
   * Without one, the toolbar adds its own overflow button.
   */
  overflowAnchor?: boolean;
  /**
   * Always shown, at the bottom of the toolbar after every other button,
   * however few fit: an emergency button must stay where the crew expect it.
   */
  pinned?: boolean;
  /** Kept in the overflow menu, by the user's choice, however many buttons fit. */
  inMenu?: boolean;
}

export interface ToolbarSplit<T> {
  /** Items shown as buttons, excluding the overflow anchor once the toolbar has overflowed. */
  shown: T[];
  /** Items that did not fit, in toolbar order. */
  overflow: T[];
  overflowed: boolean;
  /** Pinned items, shown after everything else, the overflow button included. */
  pinned: T[];
}

/** How many buttons fit in a toolbar whose content box is `height` px tall. */
export function toolbarSlots(height: number): number {
  return Math.max(0, Math.floor(height / TOOLBAR_ITEM_PITCH));
}

/**
 * Splits toolbar items between the buttons that fit in `slots` and an overflow
 * menu. The order never changes: when the items don't all fit, the first
 * `slots - 1` are shown and the last slot goes to the overflow button. Pinned
 * items take their slots first and are never moved into the menu. Items kept
 * in the menu go there even when everything else fits.
 */
export function splitToolbar<T>(
  items: readonly T[],
  slots: number,
  isAnchor: (item: T) => boolean = () => false,
  isPinned: (item: T) => boolean = () => false,
  isInMenu: (item: T) => boolean = () => false
): ToolbarSplit<T> {
  const pinned = items.filter(isPinned);
  const free = items.filter((item) => !isPinned(item));
  const room = slots - pinned.length;
  const bar = free.filter((item) => !isInMenu(item));
  if (bar.length === free.length && free.length <= room) {
    return { shown: free, overflow: [], overflowed: false, pinned };
  }
  const rest = bar.filter((item) => !isAnchor(item));
  const shown = rest.slice(0, Math.max(0, room - 1));
  return {
    shown,
    overflow: free.filter((item) => !isAnchor(item) && !shown.includes(item)),
    overflowed: true,
    pinned
  };
}

const COMPARED_KEYS = [
  'id',
  'icon',
  'svgIcon',
  'iconClass',
  'tooltip',
  'buttonClass',
  'active',
  'tone',
  'pressed',
  'disabled',
  'badge',
  'pulse',
  'pulseKey',
  'menu',
  'overflowAnchor',
  'pinned',
  'inMenu'
] as const;

/**
 * Whether two item lists render the same, ignoring `action`. The host builds
 * a fresh list with fresh closures on every change detection pass; comparing
 * them by value stops that from re-rendering (or re-triggering) anything
 * reading the split.
 */
export function sameToolbarItems(
  a: readonly ToolbarItem[],
  b: readonly ToolbarItem[]
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, i) =>
        COMPARED_KEYS.every((k) => item[k] === b[i][k]) &&
        item.colors?.fg === b[i].colors?.fg &&
        item.colors?.bg === b[i].colors?.bg
    )
  );
}

/** Whether a hidden item needs the overflow button to show a dot. */
export function needsAttention(item: ToolbarItem): boolean {
  return !!item.active || !!item.badge || !!item.tone;
}

/** The badge as drawn on the button: a count over 99 does not fit, so it shows as `99+`. */
export function toolbarBadgeText(item: ToolbarItem): string {
  if (!item.badge) return '';
  return item.badge > 99 ? '99+' : String(item.badge);
}

/** An overflow menu entry's text: the tooltip, plus the badge count if any. */
export function toolbarMenuLabel(item: ToolbarItem): string {
  return item.badge ? `${item.tooltip} (${item.badge})` : item.tooltip;
}

const TONE_BUTTON_CLASS: Record<ToolbarTone, string> = {
  warning: 'button-accent',
  alarm: 'button-warn'
};

/** The colour class of the item's button. */
export function toolbarButtonClass(item: ToolbarItem): string {
  if (item.buttonClass) return item.buttonClass;
  if (item.tone) return TONE_BUTTON_CLASS[item.tone];
  return item.active ? 'button-primary' : 'button-toolbar';
}
