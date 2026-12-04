/**
 * The template filter on the Export to GPX dialog's waypoint list (#1454).
 * A waypoint is listed when its template has a chip. Ticks are kept for
 * every waypoint, but only the listed ones count and are exported, so
 * removing a chip and adding it back restores its ticks.
 */

import type { ResourceTemplate } from 'src/app/modules/skresources/templates/resource-templates';
import {
  templateCounts,
  waypointTemplateId
} from 'src/app/modules/skresources/templates/waypoint-search';

/** The indexes of the waypoints whose template is in `filter`. */
export const shownWaypoints = (
  templates: readonly ResourceTemplate[],
  waypoints: readonly { type?: string }[],
  filter: readonly string[]
): number[] => {
  const chosen = new Set(filter);
  const shown: number[] = [];
  waypoints.forEach((w, i) => {
    if (chosen.has(waypointTemplateId(templates, w.type))) {
      shown.push(i);
    }
  });
  return shown;
};

/** A chip: a chosen template, by name. */
export interface FilterChip {
  id: string;
  name: string;
}

/**
 * The chips for `filter`, in the order they were added. A template that is
 * no longer installed keeps its id as its name.
 */
export const filterChips = (
  templates: readonly ResourceTemplate[],
  filter: readonly string[]
): FilterChip[] =>
  filter.map((id) => ({
    id,
    name: templates.find((t) => t.id === id)?.name ?? id
  }));

/**
 * The templates the add dialog offers: every one without a chip, in the
 * template list's order, with how many of the waypoints it has.
 */
export const filterOptions = (
  templates: readonly ResourceTemplate[],
  waypoints: readonly { type?: string }[],
  filter: readonly string[]
): FilterChip[] => {
  const chosen = new Set(filter);
  const counts = templateCounts(templates, waypoints);
  return templates
    .filter((t) => !chosen.has(t.id))
    .map((t) => ({ id: t.id, name: `${t.name} (${counts.get(t.id) ?? 0})` }));
};

/** The ticks among the listed waypoints, for the Select shown checkbox. */
export interface ShownSelection {
  count: number;
  all: boolean;
  some: boolean;
}

export const shownSelection = (
  ticked: readonly boolean[],
  shown: readonly number[]
): ShownSelection => {
  const count = shown.filter((i) => ticked[i]).length;
  const all = shown.length !== 0 && count === shown.length;
  return { count, all, some: count !== 0 && !all };
};

/** The ticks to export: those of the listed waypoints only. */
export const exportedTicks = (
  ticked: readonly boolean[],
  shown: readonly number[]
): boolean[] => {
  const listed = new Set(shown);
  return ticked.map((t, i) => t && listed.has(i));
};
