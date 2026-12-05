import { describe, it, expect, vi } from 'vitest';
import VectorSource from 'ol/source/Vector';
import { Style } from 'ol/style';
import { FBNotes } from 'src/app/types';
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

describe('FreeboardNoteLayerComponent label refit (#1472)', () => {
  it("re-places a label in place once the icon's size is known", () => {
    // the provider icon as it first draws: its image not loaded yet
    const sizeOf = vi.spyOn(Icon.prototype, 'getSize').mockReturnValue(null);
    try {
      const icon = new Icon({
        src: 'chest.svg',
        anchor: [24, 48],
        anchorXUnits: 'pixels',
        anchorYUnits: 'pixels'
      });
      vi.spyOn(icon, 'load').mockImplementation(() => undefined);
      const c = Object.create(
        FreeboardNoteLayerComponent.prototype
      ) as FreeboardNoteLayerComponent;
      const source = new VectorSource();
      Object.assign(c, {
        source,
        mapImages: {
          getSymbol: () => icon,
          isProviderSymbol: (i: unknown) => i instanceof Icon
        }
      });
      c.parseFBNotes([
        [
          'n1',
          {
            name: 'Chest',
            position: { latitude: 25, longitude: -80 },
            properties: { skIcon: 'custom:chest' }
          }
        ]
      ] as unknown as FBNotes);
      const note = source.getFeatures()[0];
      const offset = () => (note.getStyle() as Style).getText()?.getOffsetY();
      expect(offset()).toBe(-12);

      sizeOf.mockReturnValue([48, 48]);
      c['onLabelImageLoaded']();
      // the same feature: one being moved stays where it was dragged
      expect(source.getFeatures()).toEqual([note]);
      expect(offset()).toBe(-52);
    } finally {
      sizeOf.mockRestore();
    }
  });
});
