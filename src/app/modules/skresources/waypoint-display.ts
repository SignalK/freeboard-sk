// The waypoint display choices made by property or for the whole type
// (`resources.displayMatch`, and the Waypoints list's check-all). They are
// saved as a short list of rules and never expanded into waypoint ids, so a
// waypoint source too large to read in full can still be displayed by them.

import { evalCondition } from '../plotterext/filter-condition';
import type { ResourceFilterCondition } from '../plotterext/types';

/** What a choice selects: listed (if `ids`) AND matching every condition. */
export interface DisplaySelection {
  ids?: string[];
  match?: ResourceFilterCondition[];
}

/**
 * What the last reset displays: every waypoint, none, or exactly a selection.
 * Before any reset it is `none`.
 */
export type DisplayBaseline = 'none' | 'all' | DisplaySelection;

/** The saved choices: the last reset, and the show rules made since. */
export interface DisplayChoices {
  baseline: DisplayBaseline;
  rules: DisplaySelection[];
}

/** A cache entry: `[id, resource, shown]`. */
export type DisplayEntry<R = unknown> = [string, R, boolean?];

/** Whether a selection selects the resource. */
export function selects(
  selection: DisplaySelection,
  id: string,
  resource: unknown
): boolean {
  return (
    (!selection.ids || selection.ids.includes(id)) &&
    (!selection.match ||
      selection.match.every((cond) => evalCondition(cond, resource)))
  );
}

/**
 * Whether the saved choices display a waypoint: shown by id (`explicit`, the
 * user's ticks and `resources.show({ ids })`), OR selected by a show rule, OR
 * displayed by the baseline. An unrecognised baseline displays nothing.
 */
export function chosen(
  choices: DisplayChoices,
  explicit: ReadonlySet<string>,
  id: string,
  resource: unknown
): boolean {
  const { baseline } = choices;
  return (
    explicit.has(id) ||
    choices.rules.some((rule) => selects(rule, id, resource)) ||
    baseline === 'all' ||
    (typeof baseline === 'object' && selects(baseline, id, resource))
  );
}

/**
 * A key that is the same for equal selections, whatever the order of their
 * object keys (a saved config may come back with its keys reordered).
 */
export function selectionKey(selection: DisplaySelection): string {
  return JSON.stringify(selection, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : value
  );
}

/**
 * Merge freshly loaded entries into the cache. This is the one place a
 * resource enters the cache, so it is the one place its shown flag is first
 * decided:
 *
 * - a resource new to the cache is shown when `isChosen` says so;
 * - one already cached keeps its flag, so a user's untick lasts the session
 *   and a refetch does not undo it;
 * - unless an edit changed whether the saved choices select it, in which case
 *   the choices decide again (a standing choice follows edits).
 *
 * `keepUnloaded` keeps the cached entries the batch does not contain, for a
 * batch that is one part of the store (one area). Otherwise the batch is the
 * whole store and replaces the cache.
 */
export function mergeIntoCache<R>(
  cache: readonly DisplayEntry<R>[],
  batch: readonly DisplayEntry<R>[],
  isChosen: (id: string, resource: R) => boolean,
  keepUnloaded = false
): DisplayEntry<R>[] {
  const cached = new Map(cache.map((entry) => [entry[0], entry]));
  const merged = batch.map(([id, resource]): DisplayEntry<R> => {
    const old = cached.get(id);
    const now = isChosen(id, resource);
    const shown = old && isChosen(id, old[1]) === now ? !!old[2] : now;
    return [id, resource, shown];
  });
  if (!keepUnloaded) {
    return merged;
  }
  const loaded = new Set(batch.map((entry) => entry[0]));
  return cache.filter((entry) => !loaded.has(entry[0])).concat(merged);
}
