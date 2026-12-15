// Handled Edit and Delete (capability `actions.handlers`): an action that
// declares `handles` runs from the host's own Edit or Delete control on the
// stored resources it matches. This module holds the parts that need no
// Angular: which action handles a control on a resource, and the target the
// handler receives. See the Plotter Extensions API spec, "Handling Edit and
// Delete".

import type { ActionHandles, HandledTarget } from 'signalk-plotterext-bus/host';
import type { UsableAction } from './actions';
import { evalCondition } from './filter-condition';

export type { ActionHandles, HandledTarget } from 'signalk-plotterext-bus/host';

/** The resource kinds a handler can take over, by their collection. */
export const HANDLED_COLLECTIONS = {
  waypoints: 'waypoint',
  notes: 'note',
  routes: 'route',
  regions: 'region'
} as const;

export type HandledCollection = keyof typeof HANDLED_COLLECTIONS;
export type HandledKind = (typeof HANDLED_COLLECTIONS)[HandledCollection];

const CONTROLS = new Set<string>(['edit', 'delete']);

/** The control an action takes over, or undefined for an ordinary action. */
export function handlesOf(a: UsableAction): ActionHandles | undefined {
  const h = a.action.handles;
  return typeof h === 'string' && CONTROLS.has(h)
    ? (h as ActionHandles)
    : undefined;
}

/** A resource as stored, loosely typed: only these fields are read here. */
interface StoredShape {
  name?: string;
  position?: { latitude?: unknown; longitude?: unknown };
  feature?: {
    geometry?: { coordinates?: unknown };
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
 * The resource's own position when it is a point that has one: a waypoint,
 * or a note with a position. A route, a region or a note attached to another
 * resource has none, and none is made up.
 */
export function pointPosition(
  kind: HandledKind,
  resource: unknown
): [number, number] | undefined {
  const r = (resource ?? {}) as StoredShape;
  switch (kind) {
    case 'waypoint':
      return lonLat(r.feature?.geometry?.coordinates);
    case 'note':
      return lonLat([r.position?.longitude, r.position?.latitude]);
    default:
      return undefined;
  }
}

/**
 * The target a handler receives for a stored resource. `at` is the point the
 * user selected when the control was chosen on the chart; away from the chart
 * nothing was selected, and the target has no `position`. `routeId` names the
 * route's live buffer, when it has one, as on any route target.
 */
export function handledTarget(
  collection: HandledCollection,
  id: string,
  resource: unknown,
  at?: [number, number],
  routeId?: string
): HandledTarget {
  const kind = HANDLED_COLLECTIONS[collection];
  const name = (resource as StoredShape | undefined)?.name || undefined;
  const featurePosition = pointPosition(kind, resource);
  return {
    kind,
    id,
    href: `/resources/${collection}/${id}`,
    ...(at ? { position: at } : {}),
    ...(name ? { name } : {}),
    ...(featurePosition ? { featurePosition } : {}),
    ...(kind === 'route' && routeId ? { routeId } : {})
  };
}

/**
 * Whether any of `candidates` could handle `control` on a resource of `kind`,
 * before its `match` is known: lets the host skip reading a resource that no
 * handler could take.
 */
export function mayHandle(
  control: ActionHandles,
  kind: HandledKind,
  candidates: UsableAction[]
): boolean {
  return candidates.some(
    (a) => handlesOf(a) === control && a.rules.some((r) => r.kind === kind)
  );
}

/**
 * Whether an action's target entries include the resource: an entry of its
 * kind whose `match` (if any) holds against the stored resource.
 */
function handlerApplies(
  a: UsableAction,
  kind: HandledKind,
  resource: unknown
): boolean {
  return a.rules.some(
    (r) =>
      r.kind === kind &&
      (r.match ?? []).every((c) => evalCondition(c, resource))
  );
}

/**
 * The action that handles `control` on a resource of `kind`, among the visible
 * actions `candidates` (in manifest order, every extension's). Within one
 * extension the first matching action wins; between extensions the one whose
 * id sorts first, so every host and every load agrees. `onConflict` hears the
 * extensions that also matched.
 */
export function chooseHandler(
  control: ActionHandles,
  kind: HandledKind,
  resource: unknown,
  candidates: UsableAction[],
  onConflict?: (winner: string, others: string[]) => void
): UsableAction | undefined {
  const byExtension = new Map<string, UsableAction>();
  for (const a of candidates) {
    if (handlesOf(a) !== control || byExtension.has(a.extension)) continue;
    if (handlerApplies(a, kind, resource)) byExtension.set(a.extension, a);
  }
  if (!byExtension.size) return undefined;
  const ids = [...byExtension.keys()].sort();
  if (ids.length > 1) onConflict?.(ids[0], ids.slice(1));
  return byExtension.get(ids[0]);
}
