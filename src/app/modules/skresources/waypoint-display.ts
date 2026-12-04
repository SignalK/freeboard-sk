// The waypoint display choices made by property or for the whole type
// (`resources.displayMatch`, and the Waypoints list's Include dropdown). They
// are saved as a short list of rules and never expanded into waypoint ids, so
// a waypoint source too large to read in full can still be displayed by them.

import { evalCondition } from '../plotterext/filter-condition';
import type { ResourceFilterCondition } from '../plotterext/types';

/** What a choice selects: listed (if `ids`) AND matching every condition. */
export interface DisplaySelection {
  ids?: string[];
  match?: ResourceFilterCondition[];
}

/**
 * What the last reset displays: every waypoint or none. "Exactly these"
 * (`exclusive`) is a reset to `none` plus a show rule. Before any reset it is
 * `all`.
 */
export type DisplayBaseline = 'none' | 'all';

/**
 * A baseline as saved. Releases before #1459 saved an `exclusive` selection
 * as the baseline; `liftSelectionBaseline` turns one into a rule on load.
 */
export type SavedDisplayBaseline = DisplayBaseline | DisplaySelection;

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
 * Which of the saved choices select a waypoint: shown by id (`explicit`, the
 * user's ticks and `resources.show({ ids })`), the baseline, and the show
 * rules, each named by `ruleIdentity`. An unrecognised baseline selects
 * nothing.
 */
export interface Reasons {
  explicit: boolean;
  baseline: boolean;
  rules: string[];
}

/** A rule's identity: its `match`. Rules with the same match are one rule. */
export const ruleIdentity = (rule: DisplaySelection): string =>
  selectionKey({ match: rule.match });

/** The choices that select a waypoint. */
export function reasonsFor(
  choices: DisplayChoices,
  explicit: ReadonlySet<string>,
  id: string,
  resource: unknown
): Reasons {
  const { baseline } = choices;
  return {
    explicit: explicit.has(id),
    baseline: baseline === 'all',
    rules: choices.rules
      .filter((rule) => selects(rule, id, resource))
      .map(ruleIdentity)
  };
}

/** Whether any choice selects the waypoint. */
export const anyReason = (r: Reasons): boolean =>
  r.explicit || r.baseline || r.rules.length > 0;

/** Whether the saved choices display a waypoint. */
export function chosen(
  choices: DisplayChoices,
  explicit: ReadonlySet<string>,
  id: string,
  resource: unknown
): boolean {
  return anyReason(reasonsFor(choices, explicit, id, resource));
}

/**
 * A waypoint's shown flag once what selects it changes from `before` to
 * `after` (an edit, or a load after a hide). The latest choice wins, so:
 *
 * - a choice that now selects it and did not before shows it, even over an
 *   earlier untick (a standing choice follows edits);
 * - with nothing selecting it any more, it is hidden;
 * - otherwise it keeps its flag, so an untick lasts.
 */
export function nextShown(
  shown: boolean,
  before: Reasons,
  after: Reasons
): boolean {
  const gained =
    (after.explicit && !before.explicit) ||
    (after.baseline && !before.baseline) ||
    after.rules.some((rule) => !before.rules.includes(rule));
  if (gained) {
    return true;
  }
  return anyReason(after) && shown;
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
 * - a resource new to the cache is shown when a choice selects it;
 * - one already cached keeps its flag, so a user's untick lasts the session
 *   and a refetch does not undo it, unless what selects it changed (see
 *   `nextShown`);
 * - a resource hidden before it was loaded has `prior` reasons too, and is
 *   treated as cached and hidden.
 *
 * `prior` gives the reasons each flag was last decided on. They are kept
 * apart from the resource because a cached resource may be edited in place.
 * The returned `reasons` are the ones each merged flag was decided on.
 *
 * `keepUnloaded` keeps the cached entries the batch does not contain, for a
 * batch that is one part of the store (one area). Otherwise the batch is the
 * whole store and replaces the cache.
 */
export function mergeIntoCache<R>(
  cache: readonly DisplayEntry<R>[],
  batch: readonly DisplayEntry<R>[],
  reasonsOf: (id: string, resource: R) => Reasons,
  prior: (id: string) => Reasons | undefined,
  keepUnloaded = false
): { entries: DisplayEntry<R>[]; reasons: Map<string, Reasons> } {
  const cached = new Map(cache.map((entry) => [entry[0], entry]));
  const reasons = new Map<string, Reasons>();
  const merged = batch.map(([id, resource]): DisplayEntry<R> => {
    const now = reasonsOf(id, resource);
    reasons.set(id, now);
    const old = cached.get(id);
    const before = prior(id);
    const shown = before
      ? nextShown(!!old?.[2], before, now)
      : old
        ? !!old[2]
        : anyReason(now);
    return [id, resource, shown];
  });
  if (!keepUnloaded) {
    return { entries: merged, reasons };
  }
  const loaded = new Set(batch.map((entry) => entry[0]));
  return {
    entries: cache.filter((entry) => !loaded.has(entry[0])).concat(merged),
    reasons
  };
}

/**
 * The Waypoints list's Include dropdown value for a baseline. One it does
 * not know (a later release's) reads as `none`, as `reasonsFor` treats it.
 */
export function showModeOf(
  baseline: DisplayBaseline | undefined
): DisplayBaseline {
  return baseline === 'all' ? 'all' : 'none';
}

/**
 * The rules with a show rule added. Rules with the same `match` are kept as
 * one, so the saved list stays short however often an extension calls: a
 * rule without `ids` covers every listed subset, and listed ids are merged.
 */
export function withRule(
  rules: readonly DisplaySelection[],
  selection: DisplaySelection
): DisplaySelection[] {
  const identity = ruleIdentity(selection);
  const at = rules.findIndex((rule) => ruleIdentity(rule) === identity);
  if (at === -1) {
    return rules.concat(
      selection.ids
        ? { ids: [...selection.ids], match: selection.match }
        : { match: selection.match }
    );
  }
  const same = rules[at];
  const merged: DisplaySelection =
    !selection.ids || !same.ids
      ? { match: same.match }
      : {
          ids: [...new Set([...same.ids, ...selection.ids])],
          match: same.match
        };
  return rules.map((rule, i) => (i === at ? merged : rule));
}

/**
 * Saved choices whose baseline is a selection, as releases before #1459
 * saved an `exclusive` show: the same display as baseline `none` plus that
 * selection as a rule. Other baselines, including any a later release adds,
 * are left as they are.
 */
export function liftSelectionBaseline(choices: {
  baseline: SavedDisplayBaseline;
  rules: DisplaySelection[];
}): DisplayChoices {
  const { baseline, rules } = choices;
  return baseline && typeof baseline === 'object'
    ? { baseline: 'none', rules: withRule(rules, baseline) }
    : { baseline, rules };
}
