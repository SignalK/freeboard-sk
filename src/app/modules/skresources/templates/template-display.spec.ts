import { describe, expect, it } from 'vitest';
import { ResourceTemplate } from './resource-templates';
import {
  DisplayFunnel,
  NumberFormatter,
  displayFields,
  formatTemplateNumber,
  summaryLine
} from './template-display';
import { FALLBACK_BASE_UNITS } from './template-units';

/** A funnel showing depths in feet, as a user with imperial depth would. */
const calls: Array<Parameters<DisplayFunnel>> = [];
const funnel: DisplayFunnel = (value, unit, options) => {
  calls.push([value, unit, options]);
  if (unit === 'm' && options?.category === 'depth') {
    return `${(value * 3.280839895013124).toFixed(1)}ft`;
  }
  return `${value.toFixed(1)}${unit}`;
};
const formatNumber: NumberFormatter = (value, field) =>
  formatTemplateNumber(value, field, FALLBACK_BASE_UNITS, funnel);

const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: {
      fuelDiesel: { type: 'boolean', title: 'Diesel' },
      pumpOut: { type: 'boolean', title: 'Pump out' },
      minDepth: {
        type: 'number',
        title: 'Minimum depth',
        'x-sk-category': 'depth'
      },
      fuel: { type: 'string', title: 'Fuel', enum: ['none', 'diesel'] },
      slips: { type: 'integer', title: 'Slips' },
      vhf: { type: 'string', title: 'VHF channel' },
      address: { type: 'object', title: 'Address' }
    }
  },
  summary: ['fuelDiesel', 'pumpOut', 'minDepth', 'vhf', 'nope']
};

describe('template summary line', () => {
  it('lists the summary fields in order, depth in the user unit', () => {
    expect(
      summaryLine(
        marina,
        { fuelDiesel: true, pumpOut: false, minDepth: 2.1, vhf: '16' },
        formatNumber
      )
    ).toBe('Diesel · 6.9ft · 16');
  });

  it('leaves out missing values and fields the template does not declare', () => {
    expect(summaryLine(marina, { vhf: '' }, formatNumber)).toBe('');
    expect(summaryLine(marina, { minDepth: 3 }, formatNumber)).toBe('9.8ft');
  });

  it('is empty without a summary or a template', () => {
    expect(
      summaryLine(
        { ...marina, summary: undefined },
        { vhf: '16' },
        formatNumber
      )
    ).toBe('');
    expect(summaryLine(undefined, { vhf: '16' }, formatNumber)).toBe('');
  });
});

describe('template field display', () => {
  it('shows every field with a value, labelled, in schema order', () => {
    expect(
      displayFields(
        marina,
        {
          fuelDiesel: false,
          minDepth: 2.1,
          fuel: 'diesel',
          slips: 12,
          address: { city: 'Marathon' },
          skIcon: 'marina'
        },
        formatNumber
      )
    ).toEqual([
      { key: 'fuelDiesel', title: 'Diesel', value: 'No' },
      { key: 'minDepth', title: 'Minimum depth', value: '6.9ft' },
      { key: 'fuel', title: 'Fuel', value: 'diesel' },
      { key: 'slips', title: 'Slips', value: '12' }
    ]);
  });

  it('skips values of the wrong kind rather than showing them', () => {
    expect(
      displayFields(marina, { pumpOut: 'yes', minDepth: 'deep' }, formatNumber)
    ).toEqual([]);
  });
});

describe('template number formatting', () => {
  it('sends a quantity the funnel knows through it', () => {
    calls.length = 0;
    formatTemplateNumber(
      2,
      { kind: 'number', category: 'depth' },
      FALLBACK_BASE_UNITS,
      funnel
    );
    formatTemplateNumber(
      2,
      { kind: 'number', category: 'distance' },
      FALLBACK_BASE_UNITS,
      funnel
    );
    formatTemplateNumber(
      2,
      { kind: 'number', category: 'speed' },
      FALLBACK_BASE_UNITS,
      funnel
    );
    expect(calls).toEqual([
      [2, 'm', { category: 'depth' }],
      [2, 'm', undefined],
      [2, 'm/s', undefined]
    ]);
  });

  it('shows a whole-number quantity in the user unit too', () => {
    expect(
      formatTemplateNumber(
        3,
        { kind: 'integer', category: 'depth' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('9.8ft');
  });

  it('shows a time in seconds, as the dialog enters it', () => {
    calls.length = 0;
    expect(
      formatTemplateNumber(
        30,
        { kind: 'number', category: 'time' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('30s');
    expect(calls).toEqual([]);
  });

  it('adds no unit to a category that is not a quantity', () => {
    const units = {
      ...FALLBACK_BASE_UNITS,
      epoch: 'Epoch Seconds',
      unitless: 'tr'
    };
    expect(
      formatTemplateNumber(
        1700000000,
        { kind: 'number', category: 'epoch' },
        units,
        funnel
      )
    ).toBe('1700000000');
    expect(
      formatTemplateNumber(
        3,
        { kind: 'integer', category: 'unitless' },
        units,
        funnel
      )
    ).toBe('3');
  });

  it('shows a category named like an Object member as a bare number', () => {
    for (const category of ['constructor', 'toString']) {
      expect(
        formatTemplateNumber(
          4,
          { kind: 'number', category },
          FALLBACK_BASE_UNITS,
          funnel
        )
      ).toBe('4');
    }
  });

  it('shows other categories in the base unit', () => {
    expect(
      formatTemplateNumber(
        101325,
        { kind: 'number', category: 'pressure' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('101325Pa');
    expect(
      formatTemplateNumber(
        3,
        { kind: 'integer', category: 'pressure' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('3Pa');
    expect(
      formatTemplateNumber(
        1.5,
        { kind: 'number', category: 'rtmTest' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('1.5');
    expect(
      formatTemplateNumber(
        2.25,
        { kind: 'number' },
        FALLBACK_BASE_UNITS,
        funnel
      )
    ).toBe('2.25');
  });
});

describe('date-time template fields', () => {
  const visit: ResourceTemplate = {
    resourceType: 'waypoints',
    id: 'custom:visit',
    name: 'Visit',
    schema: {
      type: 'object',
      properties: {
        lastModified: {
          type: 'string',
          format: 'date-time',
          title: 'Last updated'
        },
        note: { type: 'string', title: 'Note' }
      }
    },
    summary: ['lastModified']
  };
  const iso = '2026-04-17T11:34:10.679Z';
  // The same call the display makes, so the check holds in any locale and
  // time zone the CI host has.
  const local = new Date(iso).toLocaleString();

  it('shows a date-time in local time in the panel and the list', () => {
    const bag = { lastModified: iso, note: iso };
    expect(displayFields(visit, bag, formatNumber)).toEqual([
      { key: 'lastModified', title: 'Last updated', value: local },
      { key: 'note', title: 'Note', value: iso }
    ]);
    expect(summaryLine(visit, bag, formatNumber)).toBe(local);
  });

  it('shows a value that is no date-time as stored', () => {
    for (const value of ['soon', '2026-02-30T00:00:00Z', '1']) {
      const bag = { lastModified: value };
      expect(displayFields(visit, bag, formatNumber)[0].value).toBe(value);
      expect(summaryLine(visit, bag, formatNumber)).toBe(value);
    }
  });
});
