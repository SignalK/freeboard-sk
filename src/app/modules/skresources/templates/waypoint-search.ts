/**
 * Searching the Waypoints list by template and by that template's field
 * values (#3077 §2.1 step 8). Client-side, over the waypoints Freeboard has
 * loaded. Field tests go through the condition grammar extension filters
 * use, so there is one set of comparison rules.
 */

import { GeoUtils } from 'src/app/lib/geoutils';
import { Position } from 'src/app/types';
import { evalCondition } from '../../plotterext/filter-condition';
import type { ResourceFilterCondition } from '../../plotterext/types';
import {
  PLAIN_WAYPOINT_TEMPLATE,
  ResourceTemplate,
  TemplateField,
  findTemplate,
  templateFields
} from './resource-templates';
import { FieldUnit, entryText } from './template-units';

/**
 * One field condition. Number limits are held in the field's stored (base)
 * unit, whatever unit they were entered in.
 */
export type FieldCriterion =
  | { key: string; kind: 'text'; contains: string }
  | { key: string; kind: 'choice'; equals: string }
  | { key: string; kind: 'boolean'; equals: boolean }
  | {
      key: string;
      kind: 'number' | 'integer';
      atLeast?: number;
      atMost?: number;
    };

/**
 * A search: the template waypoints must have (null for any) and its field
 * conditions, and how far from the vessel they may be.
 */
export interface WaypointSearch {
  templateId: string | null;
  criteria: FieldCriterion[];
  /** Within this distance of the vessel, in metres. */
  withinMetres?: number;
}

/** Whether a search asks for anything at all. */
const isEmpty = (s: WaypointSearch) =>
  s.templateId === null && s.withinMetres === undefined;

/** The id of the template a waypoint has, as the editor and list show it. */
export const waypointTemplateId = (
  templates: readonly ResourceTemplate[],
  type: string | undefined
): string => findTemplate(templates, type)?.id ?? PLAIN_WAYPOINT_TEMPLATE;

/**
 * The part of a search that still applies: null once its template is gone,
 * and without conditions on fields the template no longer has (or has with
 * another kind).
 */
export const liveSearch = (
  search: WaypointSearch | null,
  templates: readonly ResourceTemplate[]
): WaypointSearch | null => {
  if (!search || isEmpty(search)) {
    return null;
  }
  if (search.templateId === null) {
    return search.criteria.length ? { ...search, criteria: [] } : search;
  }
  const template = templates.find((t) => t.id === search.templateId);
  if (!template) {
    return null;
  }
  const kinds = new Map(templateFields(template).map((f) => [f.key, f.kind]));
  const criteria = search.criteria.filter((c) => kinds.get(c.key) === c.kind);
  return criteria.length === search.criteria.length
    ? search
    : { ...search, criteria };
};

// A limit entered in feet and stored in metres is not exact in binary, so
// "at least 10 ft" must still match a depth saved as 10 ft.
const slack = (v: number) => 1e-9 * Math.max(1, Math.abs(v));

/** A criterion as conditions on `value`, the field's stored value. */
export const criterionConditions = (
  c: FieldCriterion
): ResourceFilterCondition[] => {
  switch (c.kind) {
    case 'text':
      return [{ path: 'value', op: 'contains', value: c.contains }];
    case 'choice':
    case 'boolean':
      return [{ path: 'value', op: 'eq', value: c.equals, exact: true }];
    default: {
      const conds: ResourceFilterCondition[] = [];
      if (c.atLeast !== undefined) {
        conds.push({
          path: 'value',
          op: 'gte',
          value: c.atLeast - slack(c.atLeast)
        });
      }
      if (c.atMost !== undefined) {
        conds.push({
          path: 'value',
          op: 'lte',
          value: c.atMost + slack(c.atMost)
        });
      }
      return conds;
    }
  }
};

/** The waypoint fields a search reads. */
export interface SearchableWaypoint {
  type?: string;
  feature?: {
    properties?: Record<string, unknown> | null;
    geometry?: { coordinates?: unknown };
  };
}

/**
 * Whether a waypoint has the search's template, meets every condition and is
 * close enough to `vessel`. With no vessel position, a distance limit matches
 * nothing.
 */
export const matchesSearch = (
  search: WaypointSearch,
  templates: readonly ResourceTemplate[],
  waypoint: SearchableWaypoint,
  vessel: Position | null = null
): boolean => {
  if (
    search.templateId !== null &&
    waypointTemplateId(templates, waypoint.type) !== search.templateId
  ) {
    return false;
  }
  if (search.withinMetres !== undefined) {
    const at = waypoint.feature?.geometry?.coordinates;
    // A malformed position would make the distance maths throw, which
    // would stop the whole list filtering.
    if (
      !vessel ||
      !Array.isArray(at) ||
      !Number.isFinite(at[0]) ||
      !Number.isFinite(at[1])
    ) {
      return false;
    }
    const metres = GeoUtils.distanceTo(vessel, at as Position);
    if (metres > search.withinMetres + slack(search.withinMetres)) {
      return false;
    }
  }
  const bag = waypoint.feature?.properties ?? {};
  // Each field is tested on its own value: a field key may contain a `.`,
  // which a condition path would read as nesting.
  return search.criteria.every((c) => {
    const subject = { value: bag[c.key] };
    return criterionConditions(c).every((cond) => evalCondition(cond, subject));
  });
};

/** How many of the waypoints have each template, by template id. */
export const templateCounts = (
  templates: readonly ResourceTemplate[],
  waypoints: readonly SearchableWaypoint[]
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const w of waypoints) {
    const id = waypointTemplateId(templates, w.type);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
};

/**
 * A number limit as entered: in the field's entry unit, with its symbol. A
 * chip repeats what the user typed, so this uses the entry unit rather than
 * the display funnel, as the waypoint dialog does (see template-details.ts).
 */
export const limitText = (stored: number, unit: FieldUnit | null): string => {
  const shown = entryText(unit ? unit.toDisplay(stored) : stored);
  return unit?.symbol ? `${shown} ${unit.symbol}` : shown;
};

/** A criterion as a chip label, e.g. `Depth ≥ 3 m` or `Diesel: yes`. */
export const criterionLabel = (
  c: FieldCriterion,
  field: Pick<TemplateField, 'title'>,
  unit: FieldUnit | null
): string => {
  switch (c.kind) {
    case 'text':
      return `${field.title} contains "${c.contains}"`;
    case 'choice':
      return `${field.title}: ${c.equals}`;
    case 'boolean':
      return `${field.title}: ${c.equals ? 'yes' : 'no'}`;
    default: {
      const min = c.atLeast === undefined ? null : limitText(c.atLeast, unit);
      const max = c.atMost === undefined ? null : limitText(c.atMost, unit);
      if (min !== null && max !== null) {
        return `${field.title} ${min} – ${max}`;
      }
      return min !== null
        ? `${field.title} ≥ ${min}`
        : `${field.title} ≤ ${max}`;
    }
  }
};

/** A distance limit as a chip label, e.g. `Within 5 NM`. */
export const distanceLabel = (
  withinMetres: number,
  unit: FieldUnit | null
): string => `Within ${limitText(withinMetres, unit)}`;
