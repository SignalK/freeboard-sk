import {
  RPC_ERRORS,
  RpcError,
  type MethodHandler
} from 'signalk-plotterext-bus/host';
import type { StoredDisplayType } from 'src/app/modules/skresources/resources.service';
import type { DisplaySelection } from 'src/app/modules/skresources/waypoint-display';
import { isValidFilterCondition } from './filter-condition';
import { parseParams } from './method-params';
import type { ResourceFilterCondition } from './types';

// The schema loads with the validator on the first call, keeping TypeBox out
// of the initial bundle.
const schemas = () => import('./resource-display-params');

/** The types Freeboard shows and hides one resource at a time. */
export type PerItemDisplayType = StoredDisplayType | 'charts';

/** The types that take a standing `match` or an `exclusive` show. */
export type MatchDisplayType = 'waypoints';

const PER_ITEM: readonly PerItemDisplayType[] = [
  'routes',
  'waypoints',
  'regions',
  'charts'
];

const isPerItem = (type: string): type is PerItemDisplayType =>
  (PER_ITEM as readonly string[]).includes(type);

const isMatchType = (type: string): type is MatchDisplayType =>
  type === 'waypoints';

export interface ResourceDisplayMethodsDeps {
  /** Show or hide these resources of a per-item type, leaving the rest alone. */
  setVisible: (
    type: PerItemDisplayType,
    ids: string[],
    visible: boolean
  ) => Promise<void>;
  /** Show or hide every resource of a per-item type. A reset. */
  setAllVisible: (type: PerItemDisplayType, visible: boolean) => Promise<void>;
  /** Also show what the selection selects, now and as more is loaded. */
  addShowRule: (type: MatchDisplayType, selection: DisplaySelection) => void;
  /** Show exactly what the selection selects. A reset. */
  showExactly: (type: MatchDisplayType, selection: DisplaySelection) => void;
  /** Turn the notes layer on or off. Freeboard has no per-note display choice. */
  setNotesLayer: (visible: boolean) => void;
}

const badRequest = (message: string) =>
  new RpcError(message, {
    code: RPC_ERRORS.INVALID_PARAMS,
    reason: 'resources.badRequest'
  });

const notSupported = (verb: string, type: string) =>
  new RpcError(`Cannot ${verb} ${type}`, {
    reason: 'resources.typeNotSupported',
    data: { type }
  });

/**
 * Host method handlers for the `resources.display` and
 * `resources.displayMatch` capabilities — `resources.show` /
 * `resources.hide` on stored resources.
 *
 * - `ids`: shown or hidden one resource at a time, for every per-item type.
 * - `all`: a reset, for every per-item type and for notes.
 * - `match` and `exclusive`: waypoints only. Notes take a `match` show by
 *   turning the layer on (the spec's coarser-host rule). Routes, regions and
 *   charts refuse both with `resources.typeNotSupported`.
 *
 * Notes are a whole-layer type, so `hide` by `ids` is refused. Any other type
 * is refused.
 */
export function createResourceDisplayMethods(
  deps: ResourceDisplayMethodsDeps
): Record<string, MethodHandler> {
  const handler =
    (visible: boolean): MethodHandler =>
    async (params) => {
      const { type, ids, match, all, exclusive } = await parseParams(
        (await schemas()).DisplayParams,
        params,
        'resources.badRequest'
      );
      const verb = visible ? 'show' : 'hide';
      if (match && !match.every(isValidFilterCondition)) {
        throw badRequest('match must be an array of valid conditions');
      }
      if (all && (ids || match || exclusive !== undefined)) {
        throw badRequest('all takes no ids, match or exclusive');
      }
      if (!visible && (match || exclusive !== undefined)) {
        throw badRequest('match and exclusive apply to resources.show only');
      }
      if (!ids && !match && !all) {
        throw badRequest('one of ids, match or all is required');
      }
      const conditions = match as ResourceFilterCondition[] | undefined;

      if (all) {
        if (type === 'notes') {
          deps.setNotesLayer(visible);
        } else if (isPerItem(type)) {
          await deps.setAllVisible(type, visible);
        } else {
          throw notSupported(verb, type);
        }
        return {};
      }
      if (exclusive) {
        if (!isMatchType(type)) {
          throw notSupported(verb, type);
        }
        deps.showExactly(type, { ids, match: conditions });
        return {};
      }
      if (conditions) {
        if (type === 'notes') {
          deps.setNotesLayer(true);
        } else if (isMatchType(type)) {
          deps.addShowRule(type, { ids, match: conditions });
        } else {
          throw notSupported(verb, type);
        }
        return {};
      }
      // `ids` alone: the resources.display behaviour.
      const listed = ids as string[];
      if (isPerItem(type)) {
        await deps.setVisible(type, listed, visible);
        return {};
      }
      if (type === 'notes' && visible) {
        deps.setNotesLayer(true);
        return {};
      }
      throw notSupported(verb, type);
    };
  return {
    'resources.show': handler(true),
    'resources.hide': handler(false)
  };
}
