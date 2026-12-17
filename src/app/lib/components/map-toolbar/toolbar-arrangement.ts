/** A right toolbar button as the settings list shows it. */
export interface ToolbarButtonEntry {
  id: string;
  label: string;
  icon?: string;
  svgIcon?: string;
  iconClass?: string;
}

/**
 * The built-in right toolbar buttons the user can arrange, in their default
 * order. The Web Audio warning is left out: it must stay on the toolbar.
 */
export const RIGHT_TOOLBAR_BUTTONS: readonly ToolbarButtonEntry[] = [
  { id: 'widgets', icon: 'av_timer', label: 'Widgets' },
  { id: 'fullscreen', icon: 'fullscreen', label: 'Fullscreen' },
  { id: 'constrainZoom', icon: 'zoom_in_map', label: 'Constrain map zoom' },
  {
    id: 'invertColor',
    icon: 'invert_colors',
    label: 'Invert feature text color'
  },
  { id: 'splitView', icon: 'vertical_split', label: 'Split view' },
  { id: 'experiments', icon: 'science', label: 'Experiments' },
  { id: 'pip', icon: 'videocam', label: 'Show Video' },
  {
    id: 'autopilot',
    svgIcon: 'command-autopilot',
    iconClass: 'ob',
    label: 'Autopilot'
  },
  { id: 'radar', svgIcon: 'radar-iec', iconClass: 'ob', label: 'Radar' }
];

/**
 * Puts the items named in `order` into that order. They swap among the places
 * they hold; an item not named keeps its place, so a button added later (a
 * new extension, the Web Audio warning) appears where it would by default.
 */
export function arrangeToolbar<T extends { id: string }>(
  items: readonly T[],
  order: readonly string[]
): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const listed = items
    .filter((item) => rank.has(item.id))
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  let next = 0;
  return items.map((item) => (rank.has(item.id) ? listed[next++] : item));
}
