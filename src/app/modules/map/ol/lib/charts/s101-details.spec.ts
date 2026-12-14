import { describe, expect, it } from 'vitest';
import type { AttrNode, S101Dataset } from '@dirkwa/s-100/s101';

import {
  detailRows,
  detailSections,
  featureName,
  s101Details,
  sameFeatureKey,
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

  it('shows each of a repeated complex attribute apart, and a value once', () => {
    const text = (category: string, headline: string, body: string) =>
      attr('textContent', '', [
        attr('categoryOfText', category),
        attr('information', '', [
          attr('headline', headline),
          attr('text', body)
        ])
      ]);
    const details = {
      code: 'MarineProtectedArea',
      attrs: [
        attr('colour', '1'),
        attr('colour', '1'),
        text('1', 'Summary', 'A lagoon reserve'),
        text('1', 'Managing authority', 'Province Sud')
      ],
      information: [],
      names
    };
    expect(detailSections(details)).toEqual({
      rows: [{ label: 'Colour', value: 'White' }],
      sections: [
        {
          title: 'textContent',
          rows: [
            { label: 'categoryOfText', value: '1' },
            { label: 'Information, headline', value: 'Summary' },
            { label: 'Information, Text', value: 'A lagoon reserve' }
          ]
        },
        {
          title: 'textContent',
          rows: [
            { label: 'categoryOfText', value: '1' },
            { label: 'Information, headline', value: 'Managing authority' },
            { label: 'Information, Text', value: 'Province Sud' }
          ]
        }
      ]
    });
  });

  it('keeps repeated values whole, commas and all', () => {
    const rows = detailRows(
      [
        attr('objectName', 'A, B'),
        attr('objectName', 'A, B'),
        attr('objectName', 'A')
      ],
      undefined
    );
    expect(rows).toEqual([{ label: 'objectName', value: 'A, B, A' }]);
  });

  it('keeps a repeated attribute apart when its parts sit in one wrapper', () => {
    const text = (headline: string, body: string) =>
      attr('textContent', '', [
        attr('information', '', [
          attr('headline', headline),
          attr('text', body)
        ])
      ]);
    const sections = detailSections({
      code: 'MarineProtectedArea',
      attrs: [
        text('Summary', 'A lagoon reserve'),
        text('Rules', 'No anchoring')
      ],
      information: [],
      names: undefined
    }).sections;
    expect(sections.map((s) => s.rows.map((r) => r.value))).toEqual([
      ['Summary', 'A lagoon reserve'],
      ['Rules', 'No anchoring']
    ]);
  });

  it('tells features apart whose parts are grouped differently', () => {
    const info = (headline: string, body: string) =>
      attr('information', '', [attr('headline', headline), attr('text', body)]);
    const apart = {
      code: 'MarineProtectedArea',
      attrs: [
        attr('textContent', '', [info('A', 'a')]),
        attr('textContent', '', [info('B', 'b')])
      ],
      information: [],
      names: undefined
    };
    const together = {
      ...apart,
      attrs: [attr('textContent', '', [info('A', 'a'), info('B', 'b')])]
    };
    expect(sameFeatureKey(apart)).not.toBe(sameFeatureKey(together));
  });

  it('shows codes where the catalogue has no names', () => {
    const details = s101Details(ds, 7, undefined);
    expect(details && typeName(details)).toBe('LightAllAround');
    expect(detailRows([attr('colour', '3')], undefined)).toEqual([
      { label: 'colour', value: '3' }
    ]);
  });

  it('lists a feature drawn in two cells once, and features showing different details apart', () => {
    const details = s101Details(ds, 7, names);
    if (!details) {
      throw new Error('feature 7 missing');
    }
    const otherCell = {
      ...details,
      attrs: details.attrs.map((a) =>
        a.code === 'scaleMinimum' ? attr('scaleMinimum', '89999') : a
      ),
      names: undefined
    };
    expect(sameFeatureKey(otherCell)).toBe(sameFeatureKey(details));
    const otherInformation = {
      ...details,
      information: [
        {
          code: 'NauticalInformation',
          attrs: [attr('information', '', [attr('text', 'Fog signal')])]
        }
      ]
    };
    expect(sameFeatureKey(otherInformation)).not.toBe(sameFeatureKey(details));
  });
});
