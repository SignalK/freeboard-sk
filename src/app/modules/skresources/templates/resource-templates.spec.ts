import { describe, expect, it } from 'vitest';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  allowedIcons,
  findTemplate,
  iconGlobMatch,
  iconMode,
  ignoredRequiredFields,
  isReservedName,
  mergeTemplates,
  offeredTemplates,
  overridesBuiltin,
  parseTemplateListing,
  templateFields
} from './resource-templates';

const template = (
  id: string,
  extra: Partial<ResourceTemplate> = {}
): ResourceTemplate => ({
  resourceType: 'waypoints',
  id,
  name: id,
  schema: { type: 'object', properties: {} },
  ...extra
});

describe('template registry', () => {
  it('offers only the six built-ins, by name, with no provider', () => {
    const merged = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, []);
    expect(merged.map((t) => [t.id, t.name])).toEqual([
      ['pob', 'Alarms (legacy)'],
      ['pseudoaton', 'Pseudo AtoN (legacy)'],
      ['whale', 'Sightings (legacy)'],
      ['start-boat', 'Start Boat (legacy)'],
      ['start-pin', 'Start Pin (legacy)'],
      ['waypoint', 'Waypoint (legacy)']
    ]);
    expect(merged.every((t) => t.builtin)).toBe(true);
    // Freeboard's waypoints always had a description.
    expect(merged.every((t) => t.includeDescription === true)).toBe(true);
  });

  it('lists provider templates after the built-ins, by name', () => {
    const merged = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
      template('custom:marina', { name: 'Marina' }),
      template('struct:dive', { name: 'Dive site' })
    ]);
    expect(merged.map((t) => t.name)).toEqual([
      'Alarms (legacy)',
      'Pseudo AtoN (legacy)',
      'Sightings (legacy)',
      'Start Boat (legacy)',
      'Start Pin (legacy)',
      'Waypoint (legacy)',
      'Dive site',
      'Marina'
    ]);
  });

  it('lets a provider template replace the built-in with the same id', () => {
    const pob = template('pob', {
      name: 'Person overboard',
      schema: {
        type: 'object',
        properties: { reportedBy: { type: 'string' } }
      }
    });
    const merged = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [pob]);
    expect(merged).toHaveLength(6);
    expect(merged.filter((t) => t.id === 'pob')).toEqual([pob]);
    // It is the provider's now, so it is listed with the provider's.
    expect(merged[5]).toBe(pob);
    expect(merged[5].builtin).toBeUndefined();
  });

  it('drops malformed optional members of a provider template', () => {
    const [t] = parseTemplateListing(
      {
        'waypoints:custom:bad': {
          ...template('custom:bad'),
          icon: 7,
          icons: 'marina',
          summary: 'fuel',
          includeDescription: 'yes',
          userCreatable: 'no',
          description: 3
        }
      },
      'waypoints'
    );
    expect(t.icon).toBeUndefined();
    expect(t.icons).toBeUndefined();
    expect(t.summary).toBeUndefined();
    expect(t.includeDescription).toBeUndefined();
    expect(t.userCreatable).toBeUndefined();
    expect(t.description).toBeUndefined();
    // and one that is well formed is kept as it is
    const [ok] = parseTemplateListing(
      {
        'waypoints:custom:ok': {
          ...template('custom:ok'),
          icon: 'marina',
          icons: ['marina'],
          includeDescription: true,
          userCreatable: false
        }
      },
      'waypoints'
    );
    expect(ok).toMatchObject({
      icon: 'marina',
      icons: ['marina'],
      includeDescription: true,
      userCreatable: false
    });
  });

  it('reads a listing, skipping entries that cannot be templates', () => {
    const listing = {
      'waypoints:custom:marina': template('custom:marina'),
      'waypoints:custom:noschema': { ...template('x'), schema: undefined },
      'notes:custom:bridge': {
        ...template('custom:bridge'),
        resourceType: 'notes'
      },
      'waypoints:custom:fake': { ...template('custom:fake'), builtin: true },
      junk: 'not an object'
    };
    const parsed = parseTemplateListing(listing, 'waypoints');
    expect(parsed.map((t) => t.id)).toEqual(['custom:marina', 'custom:fake']);
    expect(parsed[1].builtin).toBeUndefined();
    expect(parseTemplateListing(null, 'waypoints')).toEqual([]);
  });
});

describe('templates a picker offers', () => {
  const absent = template('custom:a');
  const creatable = template('custom:b', { userCreatable: true });
  const managed = template('actcapt:marina', { userCreatable: false });
  const all = [absent, creatable, managed];

  it('leaves out a template that is not user creatable', () => {
    expect(offeredTemplates(all).map((t) => t.id)).toEqual([
      'custom:a',
      'custom:b'
    ]);
  });

  it('keeps one the resource already has, in its place', () => {
    expect(offeredTemplates(all, 'waypoint', 'actcapt:marina')).toEqual(all);
  });
});

describe('type to template matching', () => {
  const templates = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
    template('custom:marina')
  ]);

  it('matches a template id exactly', () => {
    expect(findTemplate(templates, 'custom:marina')?.id).toBe('custom:marina');
  });

  it('is case-sensitive for template ids', () => {
    expect(findTemplate(templates, 'custom:Marina')).toBeUndefined();
  });

  it('still reads a legacy mixed-case built-in', () => {
    expect(findTemplate(templates, 'pseudoAtoN')?.id).toBe('pseudoaton');
  });

  it('leaves an unknown or missing type as a plain waypoint', () => {
    expect(findTemplate(templates, 'myapp:dive')).toBeUndefined();
    expect(findTemplate(templates, '')).toBeUndefined();
    expect(findTemplate(templates, undefined)).toBeUndefined();
  });
});

describe('template fields', () => {
  it('shows the editable kinds in schema order with their keywords', () => {
    const fields = templateFields(
      template('custom:marina', {
        schema: {
          type: 'object',
          properties: {
            fuel: { type: 'string', title: 'Fuel', enum: ['none', 'diesel'] },
            minDepth: {
              type: 'number',
              title: 'Minimum depth',
              'x-sk-category': 'depth',
              minimum: 0,
              maximum: 30
            },
            slips: { type: 'integer' },
            pumpOut: { type: 'boolean', description: 'Has a pump out' },
            notes: { type: 'string', maxLength: 200, readOnly: true }
          },
          required: ['fuel']
        }
      })
    );
    expect(fields.map((f) => [f.key, f.kind])).toEqual([
      ['fuel', 'choice'],
      ['minDepth', 'number'],
      ['slips', 'integer'],
      ['pumpOut', 'boolean'],
      ['notes', 'text']
    ]);
    expect(fields[0]).toMatchObject({
      title: 'Fuel',
      required: true,
      choices: ['none', 'diesel']
    });
    expect(fields[1]).toMatchObject({
      category: 'depth',
      minimum: 0,
      maximum: 30,
      required: false
    });
    expect(fields[2].title).toBe('slips');
    expect(fields[3].description).toBe('Has a pump out');
    expect(fields[4]).toMatchObject({ readOnly: true, maxLength: 200 });
  });

  it('skips nested, array, type-list and reserved fields', () => {
    const fields = templateFields(
      template('custom:x', {
        schema: {
          type: 'object',
          properties: {
            address: { type: 'object' },
            amenities: { type: 'array' },
            either: { type: ['number', 'null'] },
            skIcon: { type: 'string' },
            readOnly: { type: 'boolean' },
            skipper: { type: 'string' }
          }
        }
      })
    );
    expect(fields.map((f) => f.key)).toEqual(['skipper']);
  });

  it('reads a choice list only when it is a list of strings', () => {
    const [f] = templateFields(
      template('custom:x', {
        schema: {
          type: 'object',
          properties: { level: { type: 'string', enum: [1, 2] } }
        }
      })
    );
    expect(f.kind).toBe('text');
  });

  it('marks a date-time text field, and no other format', () => {
    const fields = templateFields(
      template('custom:x', {
        schema: {
          type: 'object',
          properties: {
            lastModified: { type: 'string', format: 'date-time' },
            website: { type: 'string', format: 'uri' },
            when: {
              type: 'string',
              format: 'date-time',
              enum: ['2026-01-01T00:00:00Z']
            }
          }
        }
      })
    );
    expect(fields.map((f) => [f.key, f.format])).toEqual([
      ['lastModified', 'date-time'],
      ['website', undefined],
      ['when', undefined]
    ]);
  });

  it('knows the reserved names', () => {
    expect(isReservedName('skIcon')).toBe(true);
    expect(isReservedName('skType')).toBe(true);
    expect(isReservedName('readOnly')).toBe(true);
    expect(isReservedName('sky')).toBe(false);
    expect(isReservedName('skiff')).toBe(false);
    expect(isReservedName('coordinatesMeta')).toBe(false);
    expect(isReservedName('coordinatesMeta', 'routes')).toBe(true);
  });
});

describe('template icons', () => {
  it('matches a namespaced glob against the full reference', () => {
    expect(iconGlobMatch('custom:poi_*', 'custom:poi_marina')).toBe(true);
    expect(iconGlobMatch('custom:poi_*', 'acme:poi_marina')).toBe(false);
    expect(iconGlobMatch('custom:poi_*', 'poi_marina')).toBe(false);
  });

  it('matches a bare glob against the id in any namespace', () => {
    expect(iconGlobMatch('poi_*', 'custom:poi_marina')).toBe(true);
    expect(iconGlobMatch('poi_*', 'acme:poi_fuel')).toBe(true);
    expect(iconGlobMatch('poi_*', 'poi_fuel')).toBe(true);
    expect(iconGlobMatch('poi_*', 'custom:marina')).toBe(false);
  });

  it('treats only * as a wildcard', () => {
    expect(iconGlobMatch('a.b', 'axb')).toBe(false);
    expect(iconGlobMatch('a.b', 'a.b')).toBe(true);
    expect(iconGlobMatch('(x)+', '(x)+')).toBe(true);
    expect(iconGlobMatch('marina', 'marina-2')).toBe(false);
  });

  it('tells free, fixed and constrained icons apart', () => {
    expect(iconMode(template('a'))).toBe('free');
    expect(iconMode(template('a', { icons: [] }))).toBe('free');
    expect(iconMode(template('a', { icons: ['marina'] }))).toBe('fixed');
    expect(iconMode(template('a', { icons: ['custom:poi_*'] }))).toBe(
      'constrained'
    );
    expect(iconMode(template('a', { icons: ['marina', 'fuel'] }))).toBe(
      'constrained'
    );
  });

  it('offers listed icons in order, then candidates a pattern matches', () => {
    const t = template('a', {
      icons: ['marina', 'custom:poi_*', 'acme:buoy', 'fuel']
    });
    const candidates = [
      'anchorage',
      'fuel',
      'custom:poi_fuel',
      'custom:other',
      'garmin:poi_x'
    ];
    expect(allowedIcons(t, candidates)).toEqual([
      'marina',
      'acme:buoy',
      'fuel',
      'custom:poi_fuel'
    ]);
  });

  it('reads a bare entry as the id in any namespace', () => {
    const candidates = ['marina', 'fuel', 'custom:orca', 'custom:marina'];
    expect(
      allowedIcons(template('a', { icons: ['orca'] }), candidates)
    ).toEqual(['custom:orca']);
    expect(
      allowedIcons(template('a', { icons: ['marina'] }), candidates)
    ).toEqual(['marina', 'custom:marina']);
    // Listed but nowhere to be found: still offered, as written.
    expect(
      allowedIcons(template('a', { icons: ['kraken'] }), candidates)
    ).toEqual(['kraken']);
  });

  it('allows nothing when a template does not limit its icons', () => {
    expect(allowedIcons(template('a'), ['marina'])).toEqual([]);
  });
});

// A provider template with a built-in's bare id overrides that built-in
// (#3407 §1.5, #1430). Every waypoint of that type shows under it, and for
// `waypoint` every plain waypoint too, so none of its fields may block Save.
describe('templates that override a built-in', () => {
  const withRequired = (id: string) =>
    template(id, {
      schema: {
        type: 'object',
        properties: {
          species: { type: 'string', title: 'Species' },
          count: { type: 'integer', title: 'Count' }
        },
        required: ['species', 'count']
      }
    });

  it("is an override when a provider's template has a built-in's id", () => {
    expect(overridesBuiltin(withRequired('whale'))).toBe(true);
    expect(overridesBuiltin(withRequired('waypoint'))).toBe(true);
    expect(overridesBuiltin(withRequired('custom:whale'))).toBe(false);
    expect(overridesBuiltin(BUILTIN_WAYPOINT_TEMPLATES[0])).toBe(false);
    expect(
      overridesBuiltin({ ...withRequired('whale'), resourceType: 'notes' })
    ).toBe(false);
    expect(overridesBuiltin(undefined)).toBe(false);
  });

  it('treats every field of an override as optional, of `waypoint` too', () => {
    for (const id of ['whale', 'waypoint']) {
      const fields = templateFields(withRequired(id));
      expect(fields.map((f) => [f.key, f.required])).toEqual([
        ['species', false],
        ['count', false]
      ]);
    }
  });

  it("keeps a template's required fields when it overrides nothing", () => {
    expect(
      templateFields(withRequired('custom:whale')).map((f) => f.required)
    ).toEqual([true, true]);
  });

  it('names the required fields an override declares, for the warning', () => {
    expect(ignoredRequiredFields(withRequired('whale'))).toEqual([
      'species',
      'count'
    ]);
    expect(ignoredRequiredFields(withRequired('custom:whale'))).toEqual([]);
    // Only fields the form shows: not a missing or a reserved name.
    const odd = withRequired('pob');
    odd.schema.required = ['count', 'missing', 'skIcon'];
    expect(ignoredRequiredFields(odd)).toEqual(['count']);
    expect(ignoredRequiredFields(template('pob'))).toEqual([]);
  });
});
