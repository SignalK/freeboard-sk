import { describe, expect, it, vi } from 'vitest';

import { FBMapComponent } from './fb-map.component';

// The chart menu's "Edit widget" starts picking a map widget, the way to
// reach a widget whose iframe never opens its own dialog.
describe('FBMapComponent: Edit widget in the chart menu', () => {
  it('starts picking a map widget to edit', () => {
    const cmp = Object.create(FBMapComponent.prototype);
    cmp.plotterExt = { startMapWidgetPick: vi.fn() };
    cmp.onContextMenuAction('edit_widget', [0, 0]);
    expect(cmp.plotterExt.startMapWidgetPick).toHaveBeenCalledTimes(1);
  });
});
