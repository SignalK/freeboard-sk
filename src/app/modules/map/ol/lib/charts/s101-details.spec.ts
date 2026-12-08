import { describe, expect, it } from 'vitest';
import type { AttrNode, S101Dataset } from '@dirkwa/s-100/s101';

import {
  detailRows,
  detailSections,
  featureName,
  s101Details,
  typeName,
  type S101Names
} from './s101-details';

const names: S101Names = {
  types: {
    LightAllAround: 'Light All Around',
    NauticalInformation: 'Nautical Information'
  },
  attributes: {
    colour: 'Colour',
    rhythmOfLight: 'Rhythm of Light',
    lightCharacteristic: 'Light Characteristic',
    featureName: 'Feature Name',
    name: 'Name',
    information: 'Information',
    text: 'Text'
  },
  values: {
    colour: { '1': 'White', '3': 'Red' },
    lightCharacteristic: { '2': 'Flashing' }
  }
};

const attr = (
  code: string,
  value = '',
  children: AttrNode[] = []
): AttrNode => ({
  code,
  value,
  children
});

const ds = {
  features: new Map([
    [
      7,
      {
        id: 7,
        code: 'LightAllAround',
        attrs: [
          attr('featureName', '', [
            attr('language', 'fra'),
            attr('name', 'Pointe-Lévy')
          ]),
          attr('colour', '1'),
          attr('colour', '3'),
          attr('rhythmOfLight', '', [
            attr('lightCharacteristic', '2'),
            attr('signalPeriod', '4')
          ]),
          attr('scaleMinimum', '29999'),
          attr('valueOfNominalRange', '12')
        ],
        inas: [
          {
            rrnm: 150,
            rrid: 3,
            association: 'additionalInformation',
            role: 'theInformation'
          }
        ],
        spas: [],
        fasc: [],
        masks: []
      }
    ]
  ]),
  information: new Map([
    [
      3,
      {
        id: 3,
        code: 'NauticalInformation',
        attrs: [attr('information', '', [attr('text', 'Private light')])],
        inas: []
      }
    ]
  ])
} as unknown as S101Dataset;

describe('S-101 feature details', () => {
  it('names the feature from the feature catalogue', () => {
    const details = s101Details(ds, 7, names);
    expect(details && typeName(details)).toBe('Light All Around');
    expect(details && featureName(details)).toBe('Pointe-Lévy');
    expect(s101Details(ds, 8, names)).toBeUndefined();
  });

  it('shows attributes with readable names and listed values', () => {
    const details = s101Details(ds, 7, names);
    expect(
      details &&
        detailSections(details, (c, v) =>
          c === 'valueOfNominalRange' ? `${v} NM` : v
        )
    ).toEqual({
      rows: [
        { label: 'Feature Name', value: 'Pointe-Lévy' },
        { label: 'Colour', value: 'White, Red' },
        { label: 'Rhythm of Light, Light Characteristic', value: 'Flashing' },
        { label: 'Rhythm of Light, signalPeriod', value: '4' },
        { label: 'valueOfNominalRange', value: '12 NM' }
      ],
      sections: [
        {
          title: 'Nautical Information',
          rows: [{ label: 'Information', value: 'Private light' }]
        }
      ]
    });
  });

  it('shows codes where the catalogue has no names', () => {
    const details = s101Details(ds, 7, undefined);
    expect(details && typeName(details)).toBe('LightAllAround');
    expect(detailRows([attr('colour', '3')], undefined)).toEqual([
      { label: 'colour', value: '3' }
    ]);
  });
});
