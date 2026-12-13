import { describe, expect, it } from 'vitest';
import type { GmlDataset } from '@dirkwa/s-100/gml';

import { attrNodes, featuresToDraw, fishingOnly, gmlDetails } from './s122';

const SQUARE = {
  type: 'Polygon',
  coordinates: [
    [
      [166, -22],
      [167, -22],
      [167, -21],
      [166, -22]
    ]
  ]
};

const dataset = (ids: string[]): GmlDataset =>
  ({
    features: ids.map((id) => ({
      id,
      code: 'MarineProtectedArea',
      primitive: 'Surface',
      geometry: SQUARE,
      attributes: {
        featureName: [{ name: ['Great South Lagoon Park'] }],
        restriction: ['1', '4']
      },
      references: [
        {
          role: 'responsibleAuthority',
          ref: 'AUTH.1',
          association: 'protectedAreaAuthority'
        }
      ]
    })),
    information: [
      {
        id: 'AUTH.1',
        code: 'Authority',
        attributes: { featureName: [{ name: ['Province Sud'] }] },
        references: []
      }
    ]
  }) as unknown as GmlDataset;

describe('S-122 charts', () => {
  it('turns GML attributes into the attribute tree the S-101 details show', () => {
    expect(
      attrNodes({ featureName: [{ name: ['A'] }], restriction: ['1', '4'] })
    ).toEqual([
      {
        code: 'featureName',
        value: '',
        children: [{ code: 'name', value: 'A', children: [] }]
      },
      { code: 'restriction', value: '1', children: [] },
      { code: 'restriction', value: '4', children: [] }
    ]);
  });

  it('shows the information a feature links to, its authority', () => {
    const ds = dataset(['MPA.1']);
    const details = gmlDetails(ds.features[0], ds, undefined);
    expect(details.code).toBe('MarineProtectedArea');
    expect(details.information).toEqual([
      {
        code: 'Authority',
        attrs: [
          {
            code: 'featureName',
            value: '',
            children: [{ code: 'name', value: 'Province Sud', children: [] }]
          }
        ]
      }
    ]);
  });

  it('draws a feature a neighbouring dataset already drew only once', () => {
    const ds = dataset(['MPA.1', 'MPA.2']);
    expect(featuresToDraw(ds, new Set(['MPA.1'])).map((f) => f.id)).toEqual([
      'MPA.2'
    ]);
  });
});

describe('fishingOnly()', () => {
  const area = (restriction?: string[]) =>
    ({
      ...dataset(['a']).features[0],
      attributes: restriction ? { restriction } : {}
    }) as GmlDataset['features'][number];

  it('is true only for areas restricting fishing or trawling alone', () => {
    expect(fishingOnly(area(['4']))).toBe(true);
    expect(fishingOnly(area(['3', '6']))).toBe(true);
    expect(fishingOnly(area(['1', '4']))).toBe(false);
    expect(fishingOnly(area([]))).toBe(false);
    expect(fishingOnly(area())).toBe(false);
  });
});
