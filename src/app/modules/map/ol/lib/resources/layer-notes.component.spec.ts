import { describe, it, expect } from 'vitest';
import { Icon } from 'ol/style';
import { FreeboardNoteLayerComponent } from './layer-notes.component';
import { SKNote } from 'src/app/modules/skresources';

// A 48 px chest anchored at its foot, its size given so it needs no load.
const CHEST = new Icon({
  src: 'chest.svg',
  size: [48, 48],
  anchor: [24, 48],
  anchorXUnits: 'pixels',
  anchorYUnits: 'pixels'
});

function labelOffset(isProvider: boolean) {
  const c = Object.create(
    FreeboardNoteLayerComponent.prototype
  ) as FreeboardNoteLayerComponent;
  Object.assign(c, {
    mapImages: { getSymbol: () => CHEST, isProviderSymbol: () => isProvider }
  });
  return c
    .buildStyle({ properties: { skIcon: 'custom:chest' } } as unknown as SKNote)
    .getText()
    ?.getOffsetY();
}

describe('FreeboardNoteLayerComponent label offset (#1472)', () => {
  it('places the label above a provider icon', () => {
    expect(labelOffset(true)).toBe(-52);
  });

  it('keeps the fixed offset for built-in artwork', () => {
    expect(labelOffset(false)).toBe(-12);
  });
});
