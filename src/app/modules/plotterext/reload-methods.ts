import {
  RpcError,
  type ContextKind,
  type MethodHandler,
  type UiReloadErrorReason
} from 'signalk-plotterext-bus/host';
import { parseParams } from './method-params';

// The schema loads with the validator on the first call, keeping TypeBox out
// of the initial bundle.
const schemas = () => import('./reload-params');

/**
 * Host method handler for the `ui.reload` capability: reload Freeboard's whole
 * page, so a touch-only or kiosk display can be refreshed without a keyboard.
 *
 * `hard` is accepted but changes nothing here. It asks the host to bypass an
 * offline copy of itself, and Freeboard keeps none: it has no service worker,
 * and its bundles have hashed names, so a normal reload fetches a new build.
 */
export interface ReloadMethodsDeps {
  /** The calling context's kind. A background runtime may not reload. */
  kind: ContextKind;
  /** Reloads the page: `AppFacade.restartApp()`, which saves first. */
  reload: () => void;
}

export function createReloadMethods(
  deps: ReloadMethodsDeps
): Record<string, MethodHandler> {
  return {
    'ui.reload': async (params) => {
      if (deps.kind === 'background') {
        // A runtime that reloaded whenever it loaded would never stop.
        throw new RpcError(
          'ui.reload is not allowed from a background runtime',
          {
            reason: 'ui.notAllowed' satisfies UiReloadErrorReason
          }
        );
      }
      await parseParams(
        (await schemas()).ReloadParams,
        params ?? {},
        'ui.badRequest' satisfies UiReloadErrorReason
      );
      // Reload on a later task, so the response reaches the caller first.
      setTimeout(deps.reload);
      return {};
    }
  };
}
