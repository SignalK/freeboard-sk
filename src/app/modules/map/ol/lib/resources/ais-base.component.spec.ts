import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { Icon } from 'ol/style';
import { AISBaseLayerComponent, SKTarget } from './ais-base.component';
import { AISFlagsLayerComponent } from './layer-aisflags.component';
import { AISTargetsLayerComponent } from './layer-aistargets.component';
import { AISTargetsTrackLayerComponent } from './layer-aistargets-track.component';
import { AISVesselsLayerComponent } from './layer-aisvessels.component';
import { AISWindLayerComponent } from './layer-aiswind.component';
import { MapComponent } from '../map.component';
import { MapImageRegistry } from '../map-image-registry.service';
import { AppFacade } from 'src/app/app.facade';

/**
 * Behaviour tests for the vessel display filters resolved by
 * `okToRenderTarget()` (#478). The "Buddies only" filter is a `-998` sentinel in
 * `filterShipTypes` (mirroring the `-999` "IMO only" sentinel) and must AND with
 * the other filters, so a target renders only when it satisfies every active one.
 *
 * `okToRenderTarget` only reads plain instance fields, so exercise it on a bare
 * prototype instance — no Angular DI needed (same approach as the chart-opacity
 * spec).
 */
function component(fields: {
  targets: Map<string, SKTarget>;
  filterShipTypes?: number[];
  filterByShipType?: boolean;
  filterIds?: string[];
}) {
  const c = Object.create(
    AISBaseLayerComponent.prototype
  ) as AISBaseLayerComponent;
  Object.assign(c, fields);
  return c as unknown as { okToRenderTarget: (id: string) => boolean };
}

function vessel(props: Partial<SKTarget>): SKTarget {
  return { registrations: {}, ...props } as SKTarget;
}

describe('okToRenderTarget — Buddies only filter (#478)', () => {
  const buddy = vessel({ buddy: true });
  const stranger = vessel({ buddy: false });

  it('renders every vessel when the buddies-only sentinel is absent', () => {
    const c = component({
      targets: new Map([
        ['b', buddy],
        ['s', stranger]
      ]),
      filterShipTypes: []
    });
    expect(c.okToRenderTarget('b')).toBe(true);
    expect(c.okToRenderTarget('s')).toBe(true);
  });

  it('renders only buddies when the -998 sentinel is set', () => {
    const c = component({
      targets: new Map([
        ['b', buddy],
        ['s', stranger]
      ]),
      filterShipTypes: [-998]
    });
    expect(c.okToRenderTarget('b')).toBe(true);
    expect(c.okToRenderTarget('s')).toBe(false);
  });

  it('hides a non-vessel target (no buddy flag) when buddies-only is set', () => {
    const aton = vessel({}); // buddy undefined
    const c = component({
      targets: new Map([['a', aton]]),
      filterShipTypes: [-998]
    });
    expect(c.okToRenderTarget('a')).toBe(false);
  });

  it('ANDs with IMO only — a buddy without an IMO is hidden', () => {
    const buddyWithImo = vessel({
      buddy: true,
      registrations: { imo: 'IMO1234567' }
    });
    const buddyNoImo = vessel({ buddy: true });
    const c = component({
      targets: new Map([
        ['bi', buddyWithImo],
        ['bn', buddyNoImo]
      ]),
      filterShipTypes: [-998, -999]
    });
    expect(c.okToRenderTarget('bi')).toBe(true);
    expect(c.okToRenderTarget('bn')).toBe(false);
  });

  it('ANDs with a filterIds selection', () => {
    const c = component({
      targets: new Map([
        ['b', buddy],
        ['s', stranger]
      ]),
      filterShipTypes: [-998],
      filterIds: ['s'] // stranger selected, but not a buddy
    });
    expect(c.okToRenderTarget('s')).toBe(false);
    // buddy is a buddy but not in the id selection
    expect(c.okToRenderTarget('b')).toBe(false);
  });

  it('ANDs with the ship-type filter', () => {
    const buddyCargo = vessel({ buddy: true, type: { id: 70, name: 'Cargo' } });
    const strangerCargo = vessel({
      buddy: false,
      type: { id: 70, name: 'Cargo' }
    });
    const c = component({
      targets: new Map([
        ['bc', buddyCargo],
        ['sc', strangerCargo]
      ]),
      filterByShipType: true,
      filterShipTypes: [70, -998]
    });
    expect(c.okToRenderTarget('bc')).toBe(true);
    expect(c.okToRenderTarget('sc')).toBe(false);
  });
});

/**
 * An expired target is listed in `removeIds` once, in an update the layer may
 * never see, and a target lost in a reconnect is not listed at all. Either way
 * it is missing from the next `targets`, so that alone must clear it (#1601).
 */
describe('a target missing from the new targets (#1601)', () => {
  const GONE = 'vessels.urn:mrn:imo:mmsi:111111111';
  const KEPT = 'vessels.urn:mrn:imo:mmsi:222222222';

  const map = { addLayer: vi.fn(), removeLayer: vi.fn(), render: vi.fn() };
  const icon = new Icon({ src: 'target.svg' });

  function sailing(): SKTarget {
    return {
      position: [24.9, 60.1],
      orientation: 0,
      lastUpdated: new Date(),
      registrations: {},
      wind: { twd: 1 },
      vectors: {
        cog: [
          [24.9, 60.1],
          [24.9, 60.2]
        ]
      }
    } as unknown as SKTarget;
  }

  const track = [
    [
      [24.8, 60.1],
      [24.9, 60.1]
    ]
  ];

  const layers: Array<{
    name: string;
    type: Type<AISBaseLayerComponent>;
    prefixes: string[];
    inputs?: Record<string, unknown>;
  }> = [
    {
      name: 'vessels',
      type: AISVesselsLayerComponent,
      prefixes: ['ais-', 'cog-'],
      inputs: { cogLineLength: 10 }
    },
    {
      name: 'other targets',
      type: AISTargetsLayerComponent,
      prefixes: ['', 'cog-'],
      inputs: { cogLineLength: 10 }
    },
    {
      name: 'flags',
      type: AISFlagsLayerComponent,
      prefixes: ['flag-'],
      inputs: { flagged: [GONE, KEPT] }
    },
    { name: 'wind', type: AISWindLayerComponent, prefixes: ['wind-'] },
    {
      name: 'tracks',
      type: AISTargetsTrackLayerComponent,
      prefixes: ['track-'],
      inputs: {
        tracks: new Map([
          [GONE, track],
          [KEPT, track]
        ])
      }
    }
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: layers.map((l) => l.type),
      providers: [
        { provide: MapComponent, useValue: { getMap: () => map } },
        {
          provide: MapImageRegistry,
          useValue: {
            getVessel: () => icon,
            getAtoN: () => icon,
            isProviderSymbol: () => false
          }
        },
        { provide: AppFacade, useValue: {} }
      ]
    }).compileComponents();
  });

  function open({ type, inputs }: (typeof layers)[number]) {
    const fixture = TestBed.createComponent(type);
    const set = (values: Record<string, unknown>) => {
      Object.entries(values).forEach(([name, value]) =>
        fixture.componentRef.setInput(name, value)
      );
      fixture.detectChanges();
    };
    set({
      targetContext: 'vessels',
      targets: new Map([
        [GONE, sailing()],
        [KEPT, sailing()]
      ]),
      ...inputs
    });
    const drawn = () =>
      fixture.componentInstance.source
        ?.getFeatures()
        .map((f) => f.getId())
        .sort();
    return { set, drawn };
  }

  const featuresOf = (prefixes: string[], ids: string[]) =>
    prefixes.flatMap((p) => ids.map((id) => p + id)).sort();

  it.each(layers)('is cleared from the $name layer', (layer) => {
    const { set, drawn } = open(layer);
    expect(drawn()).toEqual(featuresOf(layer.prefixes, [GONE, KEPT]));

    set({
      targets: new Map([[KEPT, sailing()]]),
      updateIds: [KEPT],
      removeIds: []
    });
    expect(drawn()).toEqual(featuresOf(layer.prefixes, [KEPT]));
  });

  it.each(layers)(
    'stays off the $name layer when the targets come back after a reconnect',
    (layer) => {
      const { set, drawn } = open(layer);

      // the stream reopens with no targets, then the server resends one
      set({ targets: new Map(), updateIds: [], removeIds: [] });
      expect(drawn()).toEqual([]);

      set({ targets: new Map([[KEPT, sailing()]]), updateIds: [KEPT] });
      expect(drawn()).toEqual(featuresOf(layer.prefixes, [KEPT]));
    }
  );
});
