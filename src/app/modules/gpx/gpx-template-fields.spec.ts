import { describe, expect, it } from 'vitest';
import {
  iconExtension,
  readIconExtension,
  readTemplateExtensions,
  templateExtensions
} from './gpx-template-fields';
import { ResourceTemplate } from 'src/app/modules/skresources/templates/resource-templates';

const MOORING: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'mooring',
  name: 'Mooring',
  schema: {
    type: 'object',
    properties: {
      depth: { type: 'number', 'x-sk-category': 'depth' },
      buoys: { type: 'integer' },
      free: { type: 'boolean' },
      holding: { type: 'string', enum: ['good', 'poor'] },
      notes: { type: 'string' },
      // not a flat value: never written
      contacts: { type: 'array' },
      // collide with Freeboard's own <signalk> children
      uuid: { type: 'string' },
      template: { type: 'string' },
      // not an XML element name
      'max depth': { type: 'number' },
      // non-ASCII letters are XML name characters
      profundidad_mínima: { type: 'number' },
      // names xml2js cannot read back
      _: { type: 'string' },
      constructor: { type: 'string' },
      toString: { type: 'string' }
    }
  }
};

const lookup = (type: string | undefined) =>
  type === 'mooring' ? MOORING : undefined;

describe('templateExtensions (export)', () => {
  it('writes the root type as template and each field by its key', () => {
    expect(
      templateExtensions(
        'mooring',
        {
          depth: 4.25,
          buoys: 3,
          free: false,
          holding: 'good',
          notes: 'Call ch 16'
        },
        MOORING
      )
    ).toEqual({
      template: 'mooring',
      depth: '4.25',
      buoys: '3',
      free: 'false',
      holding: 'good',
      notes: 'Call ch 16'
    });
  });

  it('writes only the fields the waypoint holds a flat value for', () => {
    expect(
      templateExtensions(
        'mooring',
        {
          depth: null,
          contacts: ['a'],
          notes: { nested: true },
          buoys: Number.NaN,
          // in the bag but not a template field
          cmt: 'comment',
          skIcon: 'marina'
        },
        MOORING
      )
    ).toEqual({ template: 'mooring' });
  });

  it('never writes a field over uuid or template, or one XML cannot name', () => {
    const ext = templateExtensions(
      'mooring',
      { uuid: 'x', template: 'y', 'max depth': 9 },
      MOORING
    );
    expect(ext).toEqual({ template: 'mooring' });
  });

  it('never writes a field whose name xml2js cannot read back', () => {
    expect(
      templateExtensions(
        'mooring',
        { _: 'a', constructor: 'b', toString: 'c' },
        MOORING
      )
    ).toEqual({ template: 'mooring' });
  });

  it('writes a field whose key has non-ASCII letters', () => {
    expect(
      templateExtensions('mooring', { profundidad_mínima: 2.5 }, MOORING)
    ).toEqual({ template: 'mooring', profundidad_mínima: '2.5' });
  });

  it('writes only the template when the template is unknown', () => {
    expect(templateExtensions('acme:fuel', { depth: 3 }, undefined)).toEqual({
      template: 'acme:fuel'
    });
  });

  it('writes nothing for a waypoint with no root type', () => {
    expect(templateExtensions(undefined, { depth: 3 }, MOORING)).toEqual({});
    expect(templateExtensions('', { depth: 3 }, MOORING)).toEqual({});
  });
});

describe('readTemplateExtensions (import)', () => {
  it('types the fields by the schema of a known template', () => {
    const r = readTemplateExtensions(
      {
        uuid: 'abc',
        template: 'mooring',
        depth: '4.25',
        buoys: '3',
        free: 'true',
        holding: 'good',
        notes: '42'
      },
      lookup
    );
    expect(r.type).toBe('mooring');
    expect(r.fields).toStrictEqual({
      depth: 4.25,
      buoys: 3,
      free: true,
      holding: 'good',
      notes: '42'
    });
  });

  it('reads the xsd:boolean spellings 1 and 0', () => {
    expect(
      readTemplateExtensions({ template: 'mooring', free: '0' }, lookup).fields
    ).toStrictEqual({ free: false });
  });

  it('keeps text that does not parse as its declared type', () => {
    expect(
      readTemplateExtensions(
        { template: 'mooring', depth: 'deep', buoys: 'three', free: 'yes' },
        lookup
      ).fields
    ).toStrictEqual({ depth: 'deep', buoys: 'three', free: 'yes' });
    expect(
      readTemplateExtensions({ template: 'mooring', depth: '' }, lookup).fields
    ).toStrictEqual({ depth: '' });
  });

  it('reads a fraction in an integer field back as the number stored', () => {
    expect(
      readTemplateExtensions({ template: 'mooring', buoys: '2.5' }, lookup)
        .fields
    ).toStrictEqual({ buoys: 2.5 });
  });

  it('trims a padded template id before looking it up', () => {
    const r = readTemplateExtensions(
      { template: '\n  mooring\n', depth: '4' },
      lookup
    );
    expect(r.type).toBe('mooring');
    expect(r.fields).toStrictEqual({ depth: 4 });
  });

  it('reads back a field whose key has non-ASCII letters', () => {
    expect(
      readTemplateExtensions(
        { template: 'mooring', profundidad_mínima: '2.5' },
        lookup
      ).fields
    ).toStrictEqual({ profundidad_mínima: 2.5 });
  });

  it('keeps every field as a string when the template is unknown', () => {
    const r = readTemplateExtensions(
      { template: 'acme:fuel', depth: '4.25', free: 'true' },
      lookup
    );
    expect(r.type).toBe('acme:fuel');
    expect(r.fields).toStrictEqual({ depth: '4.25', free: 'true' });
  });

  it('keeps a child the known template does not declare, as a string', () => {
    expect(
      readTemplateExtensions({ template: 'mooring', owner: '7' }, lookup).fields
    ).toStrictEqual({ owner: '7' });
  });

  it('restores nothing without a template', () => {
    expect(readTemplateExtensions({ uuid: 'abc', depth: '4' }, lookup)).toEqual(
      { fields: {} }
    );
    expect(readTemplateExtensions(undefined, lookup)).toEqual({ fields: {} });
  });

  it('skips reserved names and elements that are not plain text', () => {
    expect(
      readTemplateExtensions(
        {
          template: 'mooring',
          skIcon: 'marina',
          readOnly: 'true',
          constructor: 'b',
          notes: { _: 'text', $: { lang: 'en' } }
        },
        lookup
      ).fields
    ).toStrictEqual({});
  });
});

describe('iconExtension (export)', () => {
  it('writes skIcon as it is stored', () => {
    expect(iconExtension('custom:orca')).toEqual({ skIcon: 'custom:orca' });
    expect(iconExtension('marina')).toEqual({ skIcon: 'marina' });
  });

  it('writes the icon trimmed, as import reads it', () => {
    expect(iconExtension(' custom:orca\n')).toEqual({ skIcon: 'custom:orca' });
  });

  it('writes nothing for a missing, blank or non-text icon', () => {
    expect(iconExtension(undefined)).toEqual({});
    expect(iconExtension('  ')).toEqual({});
    expect(iconExtension(42)).toEqual({});
  });
});

describe('readIconExtension (import)', () => {
  it('restores skIcon, trimming padding', () => {
    expect(readIconExtension({ skIcon: 'custom:orca' })).toBe('custom:orca');
    expect(readIconExtension({ skIcon: '\n  custom:orca\n' })).toBe(
      'custom:orca'
    );
  });

  it('restores nothing without a usable skIcon', () => {
    expect(readIconExtension(undefined)).toBeUndefined();
    expect(readIconExtension({ uuid: 'abc' })).toBeUndefined();
    expect(readIconExtension({ skIcon: '   ' })).toBeUndefined();
    // an element with attributes parses to an object
    expect(
      readIconExtension({ skIcon: { _: 'custom:orca', $: { a: '1' } } })
    ).toBeUndefined();
  });
});
