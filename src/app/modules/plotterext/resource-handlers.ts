// Handled Edit and Delete (capability `actions.handlers`): an action that
// declares `handles` runs from the host's own Edit or Delete control on the
// stored resources it matches. This module holds the parts that need no
// Angular: which action handles a control on a resource, and the target the
// handler receives. See the Plotter Extensions API spec, "Handling Edit and
// Delete".

import type { ActionHandles, MapTarget } from 'signalk-plotterext-bus/host';
import { ruleApplies, type SelectedTarget, type UsableAction } from './actions';

export type { ActionHandles } from 'signalk-plotterext-bus/host';

/** The resource kinds a handler can take over, by their collection. */
export const HANDLED_COLLECTIONS = {
  waypoints: 'waypoint',
  notes: 'note',
  routes: 'route',
  regions: 'region'
} as const;

export type HandledCollection = keyof typeof HANDLED_COLLECTIONS;
export type HandledKind = (typeof HANDLED_COLLECTIONS)[HandledCollection];

const HANDLED_KINDS = new Set<string>(Object.values(HANDLED_COLLECTIONS));
const CONTROLS = new Set<string>(['edit', 'delete']);

/** The control an action takes over, or undefined for an ordinary action. */
export function handlesOf(a: UsableAction): ActionHandles | undefined {
  const h = a.action.handles;
  return typeof h === 'string' && CONTROLS.has(h)
    ? (h as ActionHandles)
    : undefined;
}

/** A resource as stored, loosely typed: only its geometry is read here. */
interface StoredShape {
  name?: string;
  position?: { latitude?: unknown; longitude?: unknown };
  feature?: {
    geometry?: { type?: string; coordinates?: unknown };
    properties?: { readOnly?: unknown };
  };
  properties?: { readOnly?: unknown };
}

/**
 * Whether the host shows the resource as read-only: `properties.readOnly` on
 * a note, `feature.properties.readOnly` on the others. Nobody edits or
 * deletes such a resource, a handler included.
 */
export function isReadOnly(kind: HandledKind, resource: unknown): boolean {
  const r = (resource ?? {}) as StoredShape;
  return kind === 'note'
    ? r.properties?.readOnly === true
    : r.feature?.properties?.readOnly === true;
}

const lonLat = (p: unknown): [number, number] | undefined =>
  Array.isArray(p) &&
  typeof p[0] === 'number' &&
  typeof p[1] === 'number' &&
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1])
    ? [p[0], p[1]]
    : undefined;

/**
 * The resource's own position: a waypoint's or note's, the first point of a
 * route, the first point of a region's outer boundary.
 */
export function ownPosition(
  kind: HandledKind,
  resource: unknown
): [number, number] | undefined {
  const r = (resource ?? {}) as StoredShape;
  if (kind === 'note') {
    return lonLat([r.position?.longitude, r.position?.latitude]);
  }
  const g = r.feature?.geometry;
  const c = g?.coordinates as unknown[] | undefined;
  if (!Array.isArray(c)) return undefined;
  switch (kind) {
    case 'waypoint':
      return lonLat(c);
    case 'route':
      return lonLat(c[0]);
    case 'region': {
      const ring = (
        g?.type === 'MultiPolygon' ? (c[0] as unknown[])?.[0] : c[0]
      ) as unknown[] | undefined;
      return lonLat(ring?.[0]);
    }
  }
}

/**
 * The target a handler receives for a stored resource. `at` is the point the
 * user selected when the control was chosen on the chart; away from the chart
 * there is none, and the resource's own position stands in. Null when the
 * resource has no usable position.
 */
export function handledTarget(
  collection: HandledCollection,
  id: string,
  resource: unknown,
  at?: [number, number]
): SelectedTarget | null {
  const kind = HANDLED_COLLECTIONS[collection];
  const own = ownPosition(kind, resource);
  const position = at ?? own;
  if (!position) return null;
  const name = (resource as StoredShape | undefined)?.name || undefined;
  const target = {
    kind,
    position,
    id,
    href: `/resources/${collection}/${id}`,
    ...(name ? { name } : {}),
    ...(own && kind !== 'route' && kind !== 'region'
      ? { featurePosition: own }
      : {})
  } as MapTarget;
  return { target, match: resource };
}

/** Whether a handler's target entries of a handled kind apply to the resource. */
function handlerApplies(a: UsableAction, sel: SelectedTarget): boolean {
  return a.rules.some(
    (r) => HANDLED_KINDS.has(r.kind) && ruleApplies(r, sel, a.extension)
  );
}

/**
 * The action that handles `control` on the resource, among the visible
 * actions `candidates` (in manifest order, every extension's). Within one
 * extension the first matching action wins; between extensions the one whose
 * id sorts first, so every host and every load agrees. `onConflict` hears the
 * extensions that also matched.
 */
export function chooseHandler(
  control: ActionHandles,
  sel: SelectedTarget,
  candidates: UsableAction[],
  onConflict?: (winner: string, others: string[]) => void
): UsableAction | undefined {
  const byExtension = new Map<string, UsableAction>();
  for (const a of candidates) {
    if (handlesOf(a) !== control || byExtension.has(a.extension)) continue;
    if (handlerApplies(a, sel)) byExtension.set(a.extension, a);
  }
  if (!byExtension.size) return undefined;
  const ids = [...byExtension.keys()].sort();
  if (ids.length > 1) onConflict?.(ids[0], ids.slice(1));
  return byExtension.get(ids[0]);
}
