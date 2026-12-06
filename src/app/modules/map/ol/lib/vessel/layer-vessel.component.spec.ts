import { beforeEach, describe, it, expect, vi } from 'vitest';
import { SimpleChange, type ChangeDetectorRef } from '@angular/core';
import Style from 'ol/style/Style';
import Icon from 'ol/style/Icon';
import VectorSource from 'ol/source/Vector';
import { Point } from 'ol/geom';
import { toLonLat } from 'ol/proj';
import View from 'ol/View';
import type { MapComponent } from '../map.component';
import type { MapImageRegistry } from '../map-image-registry.service';
import {
  VesselComponent,
  STALE_VESSEL_OPACITY,
  INACTIVE_VESSEL_OPACITY,
  selfVesselIcon,
  selfVesselIconType,
  selfVesselSide,
  SELF_VESSEL_SIDE_HYSTERESIS
} from './layer-vessel.component';
import type { OwnVesselIconType } from 'src/app/modules/icons/vessels';

/**
 * When self position stops updating, the own-vessel icon must say so on the
 * chart rather than relying on the transient status message that prompted
 * #672. `parseVessel()` reads only plain fields, so exercise it on a bare
 * prototype instance (same approach as layer-aistargets.component.spec).
 */
function vessel(stale: boolean) {
  const c = Object.create(VesselComponent.prototype) as VesselComponent;
  Object.assign(c, {
    position: [1, 2],
    heading: 0,
    stale,
    mapImages: { getExternalSymbol: (): null => null }
  });
  return c;
}

/** Styles set on the feature, normalised to an array. */
function styles(c: VesselComponent): Style[] {
  const s = c.vessel?.getStyle();
  return (Array.isArray(s) ? s : [s]) as Style[];
}

describe('VesselComponent stale position indication (#672)', () => {
  it('marks a stale vessel with a "?" badge and dims the icon', () => {
    const c = vessel(true);
    c.parseVessel();

    const s = styles(c);
    expect(s.length).toBe(2);
    expect(s[1].getText()?.getText()).toBe('?');
    expect(s[0].getImage()?.getOpacity()).toBe(STALE_VESSEL_OPACITY);
  });

  it('shows no badge and a fully opaque icon when position is current', () => {
    const c = vessel(false);
    c.parseVessel();

    const s = styles(c);
    expect(s.length).toBe(1);
    expect(s[0].getImage()?.getOpacity()).toBe(1);
  });

  it('restores the icon when position resumes', () => {
    const c = vessel(true);
    c.parseVessel();
    c.stale = false;
    c.parseVessel();

    const s = styles(c);
    expect(s.length).toBe(1);
    expect(s[0].getImage()?.getOpacity()).toBe(1);
  });
});

describe('VesselComponent without a position', () => {
  function withSource(position: [number, number] | undefined) {
    const c = vessel(false);
    c.position = position;
    c.source = new VectorSource();
    return c;
  }

  it('draws no vessel until a position arrives, then draws it there', () => {
    const c = withSource(undefined);
    c.parseVessel();
    expect(c.source?.getFeatures()).toEqual([]);

    c.position = [1, 2];
    c.parseVessel();
    const features = c.source?.getFeatures() ?? [];
    expect(features.length).toBe(1);
    const at = toLonLat((features[0].getGeometry() as Point).getCoordinates());
    expect(at[0]).toBeCloseTo(1);
    expect(at[1]).toBeCloseTo(2);
  });

  it('removes the vessel when its position is cleared', () => {
    const c = withSource([1, 2]);
    c.parseVessel();
    expect(c.source?.getFeatures().length).toBe(1);

    c.position = undefined;
    c.parseVessel();
    expect(c.source?.getFeatures()).toEqual([]);
    expect(c.vessel).toBeUndefined();
  });

  describe('actual-size scaling with a custom icon', () => {
    const fakeIcon = () => {
      const icon = {
        size: null as [number, number] | null,
        scale: 1 as number | [number, number],
        change: null as (() => void) | null,
        clone: () => icon,
        setRotateWithView: () => icon,
        getSize: () => icon.size,
        setScale: (scale: number | [number, number]) => {
          icon.scale = scale;
          return icon;
        },
        getScale: () => icon.scale,
        listenImageChange: (cb: () => void) => {
          icon.change = cb;
        },
        unlistenImageChange: (cb: () => void) => {
          if (icon.change === cb) {
            icon.change = null;
          }
        }
      };
      return icon;
    };

    it('recalculates once the icon reports its size', () => {
      const icon = fakeIcon();
      const c = new VesselComponent(
        { detach: (): void => undefined } as unknown as ChangeDetectorRef,
        {
          getMap: () => ({
            getView: () => ({
              getResolution: () => 0.5,
              getProjection: () => 'EPSG:3857'
            })
          })
        } as unknown as MapComponent,
        {
          getExternalSymbol: () => icon as unknown as Icon
        } as unknown as MapImageRegistry
      );
      Object.assign(c, {
        position: [0, 0],
        heading: 0,
        stale: false,
        vessel: {},
        actualSize: true,
        iconScale: 1,
        lengthOverall: 120,
        beam: 10
      });
      vi.spyOn(c, 'parseVessel').mockImplementation(() => undefined);

      c.generateSelfStyle();
      expect(icon.change).toBeTruthy();

      icon.size = [30, 60];
      icon.change?.();

      expect(icon.change).toBeNull();
      expect(icon.scale).toEqual([
        expect.closeTo(20 / 30, 6),
        expect.closeTo(240 / 60, 6)
      ]);
    });
  });

  describe('actual-size scaling follows the vessel latitude', () => {
    const component = () => {
      const c = Object.create(VesselComponent.prototype) as VesselComponent;
      Object.assign(c, {
        layer: { setProperties: (): void => undefined },
        source: {},
        actualSize: true,
        iconScale: 0.9,
        mapImages: { getExternalSymbol: (): null => null }
      });
      vi.spyOn(c, 'generateSelfStyle').mockImplementation(() => undefined);
      vi.spyOn(c, 'parseVessel').mockImplementation(() => undefined);
      return c;
    };

    it('recalculates the scale when the position changes', () => {
      const c = component();
      c.ngOnChanges({
        position: new SimpleChange([0, 0], [10, 50], false)
      });

      expect(c.generateSelfStyle).toHaveBeenCalled();
      expect(c.parseVessel).toHaveBeenCalled();
    });

    it('leaves the style alone for a heading-only change', () => {
      const c = component();
      c.ngOnChanges({
        heading: new SimpleChange(0, 1, false)
      });

      expect(c.generateSelfStyle).not.toHaveBeenCalled();
      expect(c.parseVessel).toHaveBeenCalled();
    });
  });
});

describe('own-vessel symbol override loading after the map (#1202)', () => {
  const overrides: { [id: string]: Icon } = {};
  const component = () => {
    const c = Object.create(VesselComponent.prototype) as VesselComponent;
    Object.assign(c, {
      id: 'self',
      position: [1, 2],
      heading: 0,
      stale: false,
      iconType: 'classic',
      layer: { setProperties: (): void => undefined },
      source: new VectorSource(),
      mapImages: {
        getExternalSymbol: (id: string): Icon | null => overrides[id] ?? null
      }
    });
    c.parseVessel();
    return c;
  };
  const src = (c: VesselComponent) =>
    ((c.vessel?.getStyle() as Style).getImage() as Icon).getSrc();
  const symbolsLoad = (c: VesselComponent) => {
    const previous = c.symbolsRevision;
    c.symbolsRevision = previous + 1;
    c.ngOnChanges({
      symbolsRevision: new SimpleChange(previous, c.symbolsRevision, false)
    });
  };

  beforeEach(() => {
    delete overrides['vessel-self'];
  });

  it('switches to the override once symbols have loaded', () => {
    const c = component();
    expect(src(c)).toContain('self.png');

    overrides['vessel-self'] = new Icon({ src: './plugin-self.svg' });
    symbolsLoad(c);

    expect(src(c)).toContain('plugin-self.svg');
  });

  it('picks up an override that only arrives on a later load (login)', () => {
    const c = component();
    symbolsLoad(c);
    expect(src(c)).toContain('self.png');

    overrides['vessel-self'] = new Icon({ src: './plugin-self.svg' });
    symbolsLoad(c);

    expect(src(c)).toContain('plugin-self.svg');
  });
});

describe('own-vessel icon while another vessel is selected', () => {
  it('keeps the chosen shape and dims it', () => {
    const c = Object.create(VesselComponent.prototype) as VesselComponent;
    Object.assign(c, {
      id: 'self',
      activeId: 'other',
      position: [1, 2],
      heading: 0,
      stale: false,
      iconType: 'catamaran',
      mapImages: { getExternalSymbol: (): null => null }
    });

    c.parseVessel();

    const image = (c.vessel?.getStyle() as Style).getImage() as Icon;
    expect(image.getSrc()).toContain('self_catamaran.svg');
    expect(image.getOpacity()).toBe(INACTIVE_VESSEL_OPACITY);
  });
});

describe('selfVesselIcon own-vessel types', () => {
  const noOverrides = {
    getExternalSymbol: (): null => null
  } as unknown as MapImageRegistry;

  it.each<[OwnVesselIconType, string]>([
    ['classic', 'self.png'],
    ['monohull', 'self_monohull.svg'],
    ['catamaran', 'self_catamaran.svg'],
    ['trimaran', 'self_trimaran.svg'],
    ['powerboat', 'self_powerboat.svg']
  ])('draws a %s from its own icon', (type, file) => {
    const icon = selfVesselIcon(noOverrides, 0.9, type);
    expect(icon.getSrc()).toContain(file);
    expect(icon.getScale()).toBe(0.9);
  });

  it('defaults to the original red sailboat', () => {
    expect(selfVesselIcon(noOverrides).getSrc()).toContain('self.png');
  });

  describe('with a symbol provider override (#1202)', () => {
    const override = new Icon({ src: './custom-self.svg' });
    const withOverride = {
      getExternalSymbol: (): Icon => override
    } as unknown as MapImageRegistry;

    it('draws the override for the default vessel symbol', () => {
      const icon = selfVesselIcon(withOverride, 1.2, 'classic');
      expect(icon.getSrc()).toContain('custom-self.svg');
      expect(icon.getScale()).toBe(1.2);
    });

    it('draws the chosen built-in for any other icon type', () => {
      const icon = selfVesselIcon(withOverride, 1.2, 'catamaran');
      expect(icon.getSrc()).toContain('self_catamaran.svg');
    });

    it('keeps the override when following the hull type', () => {
      expect(
        selfVesselIconType(withOverride, 'hullType', 'catamaran', 36)
      ).toBe('classic');
      expect(selfVesselIconType(noOverrides, 'hullType', 'catamaran', 36)).toBe(
        'catamaran'
      );
    });
  });
});

describe('own-vessel left/right overrides (#1508)', () => {
  const deg = (d: number) => (d * Math.PI) / 180;

  describe('selfVesselSide', () => {
    it.each<[number, 'left' | 'right']>([
      [45, 'right'],
      [90, 'right'],
      [135, 'right'],
      [225, 'left'],
      [270, 'left'],
      [315, 'left'],
      [-90, 'left'],
      [450, 'right']
    ])('puts a bow at %i° on the %s', (angle, side) => {
      expect(selfVesselSide(deg(angle))).toBe(side);
    });

    it('keeps the current side near straight up and straight down', () => {
      const inside = SELF_VESSEL_SIDE_HYSTERESIS / 2;
      expect(selfVesselSide(-inside, 'right')).toBe('right');
      expect(selfVesselSide(inside, 'left')).toBe('left');
      expect(selfVesselSide(Math.PI + inside, 'right')).toBe('right');
      expect(selfVesselSide(Math.PI - inside, 'left')).toBe('left');
    });

    it('switches once the bow is past the boundary by the margin', () => {
      const past = SELF_VESSEL_SIDE_HYSTERESIS * 1.5;
      expect(selfVesselSide(-past, 'right')).toBe('left');
      expect(selfVesselSide(past, 'left')).toBe('right');
      expect(selfVesselSide(Math.PI + past, 'right')).toBe('left');
      expect(selfVesselSide(Math.PI - past, 'left')).toBe('right');
    });

    it('keeps the current side without a heading', () => {
      expect(selfVesselSide(NaN, 'left')).toBe('left');
    });
  });

  const registry = (overrides: { [id: string]: Icon }) =>
    ({
      getExternalSymbol: (id: string): Icon | null => overrides[id] ?? null
    }) as unknown as MapImageRegistry;
  const both = () => ({
    'vessel-self': new Icon({ src: './self.svg' }),
    'vessel-self-right': new Icon({ src: './self-right.svg' }),
    'vessel-self-left': new Icon({ src: './self-left.svg' })
  });

  describe('selfVesselIcon', () => {
    it('draws the variant for the side', () => {
      const images = registry(both());
      expect(selfVesselIcon(images, 1, 'classic', 'right').getSrc()).toContain(
        'self-right.svg'
      );
      expect(selfVesselIcon(images, 1, 'classic', 'left').getSrc()).toContain(
        'self-left.svg'
      );
    });

    it('falls back to vessel-self when the side has no variant', () => {
      const images = registry({
        'vessel-self': new Icon({ src: './self.svg' }),
        'vessel-self-right': new Icon({ src: './self-right.svg' })
      });
      expect(selfVesselIcon(images, 1, 'classic', 'left').getSrc()).toContain(
        '/self.svg'
      );
    });

    it('falls back to the built-in without the variant or vessel-self', () => {
      const images = registry({
        'vessel-self-right': new Icon({ src: './self-right.svg' })
      });
      expect(selfVesselIcon(images, 1, 'classic', 'left').getSrc()).toContain(
        'self.png'
      );
    });

    it('ignores the variants for an icon picked by hand', () => {
      const images = registry(both());
      expect(
        selfVesselIcon(images, 1, 'catamaran', 'right').getSrc()
      ).toContain('self_catamaran.svg');
    });

    it('needs vessel-self to stand in for the hull type icon', () => {
      const images = registry({
        'vessel-self-right': new Icon({ src: './self-right.svg' })
      });
      expect(selfVesselIconType(images, 'hullType', 'catamaran', 36)).toBe(
        'catamaran'
      );
    });
  });

  describe('VesselComponent', () => {
    const component = (heading: number, viewRotation = 0) => {
      const view = new View();
      const c = new VesselComponent(
        { detach: (): void => undefined } as unknown as ChangeDetectorRef,
        {
          getMap: () => ({
            getView: () => view,
            addLayer: (): void => undefined,
            render: (): void => undefined
          })
        } as unknown as MapComponent,
        registry(both())
      );
      Object.assign(c, {
        id: 'self',
        position: [1, 2],
        heading: deg(heading),
        viewRotation: deg(viewRotation),
        stale: false,
        iconType: 'classic'
      });
      c.ngOnInit();
      return c;
    };
    const src = (c: VesselComponent) =>
      ((c.vessel?.getStyle() as Style).getImage() as Icon).getSrc();
    const steer = (c: VesselComponent, heading: number) => {
      const previous = c.heading;
      c.heading = deg(heading);
      c.ngOnChanges({ heading: new SimpleChange(previous, c.heading, false) });
    };
    const turnMap = (c: VesselComponent, rotation: number) => {
      const previous = c.viewRotation;
      c.viewRotation = deg(rotation);
      c.ngOnChanges({
        viewRotation: new SimpleChange(previous, c.viewRotation, false)
      });
    };

    it('draws the variant for the half the bow points into', () => {
      expect(src(component(90))).toContain('self-right.svg');
      expect(src(component(270))).toContain('self-left.svg');
    });

    it('rotates the variant to the heading', () => {
      const c = component(120);
      const image = (c.vessel?.getStyle() as Style).getImage() as Icon;
      expect(image.getRotation()).toBeCloseTo(deg(120));
      expect(image.getRotateWithView()).toBe(true);
    });

    it('adds the view rotation to the heading', () => {
      // heading 60° on a map turned 120° anticlockwise: the bow is on the left
      expect(src(component(60, -120))).toContain('self-left.svg');
    });

    it('switches variant when the map turns', () => {
      const c = component(60);
      expect(src(c)).toContain('self-right.svg');

      turnMap(c, -120);

      expect(src(c)).toContain('self-left.svg');
    });

    it('keeps its side in heading-up mode through hard turns', () => {
      const c = component(0);
      const side = src(c);
      // 30° per update, the map turned to the new heading in the same update
      for (let heading = 30; heading <= 720; heading += 30) {
        c.heading = deg(heading);
        c.viewRotation = -deg(heading);
        c.ngOnChanges({
          heading: new SimpleChange(0, c.heading, false),
          viewRotation: new SimpleChange(0, c.viewRotation, false)
        });
        expect(src(c)).toBe(side);
      }
      for (let heading = 690; heading >= 0; heading -= 30) {
        c.heading = deg(heading);
        c.viewRotation = -deg(heading);
        c.ngOnChanges({
          heading: new SimpleChange(0, c.heading, false),
          viewRotation: new SimpleChange(0, c.viewRotation, false)
        });
        expect(src(c)).toBe(side);
      }
    });

    it('does not flip on heading noise around straight up', () => {
      const c = component(20);
      expect(src(c)).toContain('self-right.svg');

      steer(c, 355);
      expect(src(c)).toContain('self-right.svg');
      steer(c, 5);
      steer(c, 352);
      expect(src(c)).toContain('self-right.svg');

      steer(c, 340);
      expect(src(c)).toContain('self-left.svg');
      steer(c, 5);
      expect(src(c)).toContain('self-left.svg');
    });

    it('dims the variant while another vessel is selected', () => {
      const c = component(270);
      c.activeId = 'other';
      c.parseVessel();
      const image = (c.vessel?.getStyle() as Style).getImage() as Icon;
      expect(image.getSrc()).toContain('self-left.svg');
      expect(image.getOpacity()).toBe(INACTIVE_VESSEL_OPACITY);
    });
  });
});
