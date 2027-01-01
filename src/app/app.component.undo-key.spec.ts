import { describe, expect, it, vi } from 'vitest';

import { AppComponent } from './app.component';

const ctrlZ = () =>
  new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });

/** The app with a route being drawn, and the given bottom sheet open or not. */
const drawing = (openSheet: object | null) => {
  const cmp = Object.create(AppComponent.prototype);
  cmp.mapInteract = { canUndo: () => true };
  cmp.bottomSheet = { _openedBottomSheetRef: openSheet };
  cmp.fbMap = { undoInteraction: vi.fn() };
  return cmp;
};

/**
 * The route list stays open while a route is drawn, so its Points sheet can
 * open over the drawing. Ctrl-Z then belongs to the sheet alone.
 */
describe('AppComponent: Ctrl-Z while drawing', () => {
  it('steps the drawing back', () => {
    const cmp = drawing(null);
    const e = ctrlZ();
    cmp.onDocumentKeydown(e);
    expect(cmp.fbMap.undoInteraction).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it('leaves the drawing alone while a bottom sheet is open', () => {
    const cmp = drawing({});
    const e = ctrlZ();
    cmp.onDocumentKeydown(e);
    expect(cmp.fbMap.undoInteraction).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });
});
