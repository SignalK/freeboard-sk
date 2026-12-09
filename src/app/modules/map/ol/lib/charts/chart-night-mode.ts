import { computed, inject, type Signal } from '@angular/core';

import { AppFacade } from 'src/app/app.facade';
import { SKStreamFacade } from 'src/app/modules';

/**
 * Whether Freeboard is in night mode, set by the vessel's mode or forced by
 * the user; charts pick their palette from it. Call in an injection context.
 */
export function chartNightMode(): Signal<boolean> {
  const stream = inject(SKStreamFacade);
  const app = inject(AppFacade);
  return computed(() => stream.selfNightMode() || app.uiCtrl().forceNightMode);
}
