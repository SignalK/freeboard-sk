import { describe, expect, it } from 'vitest';
import { Convert } from 'src/app/lib/convert';
import { ResourceTemplate } from './resource-templates';
import {
  DisplayFunnel,
  detailFields,
  detailView,
  formatTemplateNumber,
  formatViewNumber,
  formatViewPosition,
  markdownLine,
  summaryText,
  viewFormatters,
  viewUnit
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
const formatters = viewFormatters({
  baseUnits: () => FALLBACK_BASE_UNITS,
  funnel,
  positionFormat: () => 'XY'
});
/** A waypoint holding the bag, as the panel and list pass one. */
const wpt = (properties: Record<string, unknown>, description?: string) => ({
  name: 'Boot Key',
  ...(description !== undefined ? { description } : {}),
  feature: {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-81.1, 24.7] },
    properties
  }
});
const fieldGrid = (
  template: ResourceTemplate | undefined,
  bag: Record<string, unknown>
) => detailFields(template, wpt(bag), formatters);
const summaryLine = (
  template: ResourceTemplate | undefined,
  bag: Record<string, unknown>
) => summaryText(template, wpt(bag), formatters);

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

describe('template summary line (no summary view)', () => {
  it('lists the summary fields in order, depth in the user unit', () => {
    expect(
      summaryLine(marina, {
        fuelDiesel: true,
        pumpOut: false,
        minDepth: 2.1,
        vhf: '16'
      })
    ).toBe('Diesel · 6.9ft · 16');
  });

  it('leaves out missing values and fields the template does not declare', () => {
    expect(summaryLine(marina, { vhf: '' })).toBe('');
    expect(summaryLine(marina, { minDepth: 3 })).toBe('9.8ft');
  });

  it('is empty without a summary or a template', () => {
    expect(summaryLine({ ...marina, summary: undefined }, { vhf: '16' })).toBe(
      ''
    );
    expect(summaryLine(undefined, { vhf: '16' })).toBe('');
  });
});

describe('template field display', () => {
  it('shows every field with a value, labelled, in schema order', () => {
    expect(
      fieldGrid(marina, {
        fuelDiesel: false,
        minDepth: 2.1,
        fuel: 'diesel',
        slips: 12,
        address: { city: 'Marathon' },
        skIcon: 'marina'
      })
    ).toEqual([
      { field: 'fuelDiesel', title: 'Diesel', value: 'No' },
      { field: 'minDepth', title: 'Minimum depth', value: '6.9ft' },
      { field: 'fuel', title: 'Fuel', value: 'diesel' },
      { field: 'slips', title: 'Slips', value: '12' }
    ]);
  });

  it('skips values of the wrong kind rather than showing them', () => {
    expect(fieldGrid(marina, { pumpOut: 'yes', minDepth: 'deep' })).toEqual([]);
  });

  it('is empty without a template', () => {
    expect(fieldGrid(undefined, { vhf: '16' })).toEqual([]);
  });

  describe('choice titles (#1478)', () => {
    const choices = [
      { const: 'full', title: 'Full service' },
      { const: 'dock', title: 'Dock only' }
    ];
    const service = (keyword: 'oneOf' | 'anyOf'): ResourceTemplate => ({
      resourceType: 'waypoints',
      id: 'custom:service',
      name: 'Service',
      schema: {
        type: 'object',
        properties: {
          service: { type: 'string', title: 'Service', [keyword]: choices }
        }
      }
    });

    it('shows a oneOf choice by its title, as a view does', () => {
      expect(fieldGrid(service('oneOf'), { service: 'full' })).toEqual([
        { field: 'service', title: 'Service', value: 'Full service' }
      ]);
    });

    it('shows an anyOf choice by its title', () => {
      expect(fieldGrid(service('anyOf'), { service: 'dock' })).toEqual([
        { field: 'service', title: 'Service', value: 'Dock only' }
      ]);
    });

    it('shows a value with no matching title as stored', () => {
      expect(fieldGrid(service('oneOf'), { service: 'fuel' })).toEqual([
        { field: 'service', title: 'Service', value: 'fuel' }
      ]);
    });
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
    expect(fieldGrid(visit, bag)).toEqual([
      { field: 'lastModified', title: 'Last updated', value: local },
      { field: 'note', title: 'Note', value: iso }
    ]);
    expect(summaryLine(visit, bag)).toBe(local);
  });

  it('shows a value that is no date-time as stored', () => {
    for (const value of ['soon', '2026-02-30T00:00:00Z', '1']) {
      const bag = { lastModified: value };
      expect(fieldGrid(visit, bag)[0].value).toBe(value);
      expect(summaryLine(visit, bag)).toBe(value);
    }
  });
});

describe('template views', () => {
  type Views = Record<string, { text: string; format?: string }>;
  const viewed = (views: Views | undefined): ResourceTemplate => ({
    ...marina,
    views
  });

  describe('the summary view', () => {
    it('makes the row summary, as plain text on one line', () => {
      const t = viewed({
        summary: {
          text: '{{fuel}}{{#minDepth}} · **{{minDepth}}**{{/minDepth}}\n\n_[VHF {{vhf}}](http://x)_'
        }
      });
      expect(summaryLine(t, { fuel: 'diesel', minDepth: 2.1, vhf: '16' })).toBe(
        'diesel · 6.9ft VHF 16'
      );
    });

    it('keeps escaped Markdown characters as text', () => {
      const t = viewed({ summary: { text: '{{vhf}}' } });
      expect(summaryLine(t, { vhf: 'Smith_&_Sons* [north]' })).toBe(
        'Smith_&_Sons* [north]'
      );
    });

    it('drops raw HTML', () => {
      const t = viewed({ summary: { text: '<b>Fuel</b> {{{fuel}}}' } });
      expect(summaryLine(t, { fuel: 'diesel' })).toBe('Fuel diesel');
    });

    it('cuts a long summary off with an ellipsis', () => {
      const text = summaryLine(viewed({ summary: { text: '{{vhf}}' } }), {
        vhf: 'x'.repeat(500)
      });
      expect(text.length).toBe(200);
      expect(text.endsWith('…')).toBe(true);
    });

    it('falls back to the summary fields when it does not render', () => {
      const bag = { fuelDiesel: true, minDepth: 2.1 };
      for (const views of <Views[]>[
        { summary: { text: '{{#fuel}}unclosed' } },
        { summary: { text: '{{> partial}}' } },
        { summary: { text: '{{fuel}}', format: 'text/html' } },
        { detail: { text: 'only a detail view' } }
      ]) {
        expect(summaryLine(viewed(views), bag)).toBe('Diesel · 6.9ft');
      }
    });
  });

  describe('the detail view', () => {
    it('renders Markdown with the user units, an enum value and the position', () => {
      const t = viewed({
        detail: {
          text: '| | |\n|---|---|\n{{#minDepth}}| Depth | {{minDepth}} |\n{{/minDepth}}| Fuel | {{fuel}} |\n| At | {{@position}} |'
        }
      });
      expect(
        detailView(t, wpt({ minDepth: 2.1, fuel: 'diesel' }), formatters)
      ).toEqual({
        markdown:
          '| | |\n|---|---|\n| Depth | 6.9ft |\n| Fuel | diesel |\n| At | 24.70000, -81.10000 |',
        placesDescription: false
      });
    });

    it('says when it places the description itself', () => {
      for (const text of ['{{{@description}}}', 'Notes: {{@description}}']) {
        const view = detailView(
          viewed({ detail: { text } }),
          wpt({}, 'Good *holding*'),
          formatters
        );
        expect(view?.placesDescription).toBe(true);
      }
    });

    it('leaves the description to the panel when the view only tests it', () => {
      for (const text of [
        '{{#@description}}Has notes{{/@description}}',
        '{{^@description}}No notes{{/@description}}',
        '{{#@description,fuel}}Info{{/@description,fuel}}'
      ]) {
        const view = detailView(
          viewed({ detail: { text } }),
          wpt({ fuel: 'diesel' }, 'Good holding'),
          formatters
        );
        expect(view?.placesDescription).toBe(false);
      }
    });

    it('is null without a view, or when the view does not render', () => {
      for (const views of <Array<Views | undefined>>[
        undefined,
        { summary: { text: '{{fuel}}' } },
        { detail: { text: '{{#fuel}}unclosed' } },
        { detail: { text: '{{=<% %>=}}' } },
        { detail: { text: '{{fuel}}', format: 'text/html' } }
      ]) {
        expect(
          detailView(viewed(views), wpt({ fuel: 'diesel' }), formatters)
        ).toBeNull();
      }
      expect(detailView(undefined, wpt({}), formatters)).toBeNull();
    });
  });

  describe('number formatting', () => {
    const request = (
      category: string | undefined,
      extra: { unit?: string; symbol?: boolean } = {}
    ) => ({
      field: 'f',
      schema: {},
      category,
      symbol: true,
      ...extra
    });
    const fmt = (
      value: number,
      category: string | undefined,
      extra?: { unit?: string; symbol?: boolean }
    ) =>
      formatViewNumber(
        value,
        request(category, extra),
        FALLBACK_BASE_UNITS,
        funnel
      );

    it('shows the user unit through the funnel, with or without its symbol', () => {
      calls.length = 0;
      expect(fmt(2.1, 'depth')).toBe('6.9ft');
      fmt(2.1, 'depth', { symbol: false });
      expect(calls).toEqual([
        [2.1, 'm', { category: 'depth' }],
        [2.1, 'm', { category: 'depth', noSymbol: true }]
      ]);
    });

    it('converts to a unit the view names, by name or by symbol', () => {
      calls.length = 0;
      fmt(2, 'depth', { unit: 'foot' });
      fmt(2, 'depth', { unit: 'ft' });
      fmt(2, 'depth', { unit: 'meter' });
      fmt(5, 'speed', { unit: 'kn', symbol: false });
      expect(calls).toEqual([
        [2, 'm', { unit: 'foot' }],
        [2, 'm', { unit: 'foot' }],
        [2, 'm', { unit: 'm' }],
        [5, 'm/s', { unit: 'kn', noSymbol: true }]
      ]);
    });

    it("can't convert to a unit of another category, or an unknown one", () => {
      calls.length = 0;
      expect(fmt(2, 'depth', { unit: 'kn' })).toBeNull();
      expect(fmt(2, 'depth', { unit: 'furlong' })).toBeNull();
      expect(fmt(2, 'pressure', { unit: 'hPa' })).toBeNull();
      expect(fmt(2, undefined, { unit: 'ft' })).toBeNull();
      expect(calls).toEqual([]);
    });

    it('shows a category the funnel does not know in its base unit', () => {
      expect(fmt(101325, 'pressure')).toBe('101325Pa');
      expect(fmt(101325, 'pressure', { symbol: false })).toBe('101325');
    });

    it('resolves units against the base unit', () => {
      expect(viewUnit('m', 'nmi')).toBe('naut-mile');
      expect(viewUnit('m', 'fathom')).toBe('fathom');
      expect(viewUnit('m/s', 'km/h')).toBe('km/h');
      expect(viewUnit('K', 'F')).toBe('F');
      expect(viewUnit('m', 'm')).toBe('m');
      expect(viewUnit('m', 'kn')).toBeUndefined();
      expect(viewUnit('ratio', 'ratio')).toBeUndefined();
      expect(viewUnit('ratio', '%')).toBe('percent');
      expect(viewUnit('m', 'constructor')).toBeUndefined();
      expect(viewUnit('m/s', 'kts')).toBe('kn');
      expect(viewUnit('K', '°F')).toBe('F');
    });

    it('knows a common abbreviation when the server renames a symbol', () => {
      const real = Convert.getSymbol('foot');
      Convert.setSymbol('foot', 'foot');
      try {
        expect(viewUnit('m', 'ft')).toBe('foot');
        expect(viewUnit('m', 'foot')).toBe('foot');
      } finally {
        Convert.setSymbol('foot', real);
      }
    });
  });

  it('shows the position in the user format', () => {
    const p = { latitude: 24.7, longitude: -81.1 };
    expect(formatViewPosition(p, 'latitude', 'HDd')).toMatch(/^N/);
    expect(formatViewPosition(p, 'longitude', 'HDd')).toMatch(/^W/);
    expect(formatViewPosition(p, 'position', 'XY')).toBe('24.70000, -81.10000');
  });

  it('shows a date-time in local time', () => {
    const iso = '2026-04-17T11:34:10.679Z';
    expect(formatters.dateTime?.(iso, { field: 'f', schema: {} })).toBe(
      new Date(iso).toLocaleString()
    );
  });

  it('keeps code blocks and the alt text of images', () => {
    expect(markdownLine('```\nVHF 16\n```')).toBe('VHF 16');
    expect(markdownLine('![Fuel](x.png) ![Ice][i]\n\n[i]: y.png')).toBe(
      'Fuel Ice'
    );
  });

  it('reads a paragraph and a table as words', () => {
    expect(markdownLine('a **b**c\n\n| x | y |\n|---|---|\n| 1 | 2 |')).toBe(
      'a bc x y 1 2'
    );
  });
});
