import { describe, expect, it } from 'vitest';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  mergeTemplates
} from './resource-templates';
import { FALLBACK_BASE_UNITS, fieldUnit } from './template-units';
import {
  WaypointSearch,
  criterionLabel,
  distanceLabel,
  liveSearch,
  matchesSearch,
  templateCounts,
  waypointTemplateId
} from './waypoint-search';

const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: {
      vhf: { type: 'string', title: 'VHF' },
      fuel: { type: 'string', title: 'Fuel', enum: ['Diesel', 'Gas', 'Both'] },
      diesel: { type: 'boolean', title: 'Diesel' },
      depth: { type: 'number', title: 'Depth', 'x-sk-category': 'depth' },
      slips: { type: 'integer', title: 'Slips' },
      'pump.out': { type: 'boolean', title: 'Pump-out' }
    }
  }
};

const templates = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina]);

const wpt = (
  type: string | undefined,
  properties: Record<string, unknown>
) => ({
  type,
  feature: { properties }
});

const search = (criteria: WaypointSearch['criteria']): WaypointSearch => ({
  templateId: 'custom:marina',
  criteria
});

const feet = fieldUnit(
  { kind: 'number', category: 'depth' },
  FALLBACK_BASE_UNITS,
  {
    speed: 'kn',
    temperature: 'C',
    distance: 'naut-mile',
    depth: 'foot',
    length: 'm'
  }
)!;

describe('waypoint search', () => {
  describe('by template', () => {
    it('matches on the root type, not the icon', () => {
      const s = search([]);
      expect(
        matchesSearch(s, templates, {
          type: 'custom:marina',
          feature: { properties: { skIcon: 'anchorage' } }
        })
      ).toBe(true);
      expect(
        matchesSearch(s, templates, {
          type: 'waypoint',
          feature: { properties: { skIcon: 'custom:marina' } }
        })
      ).toBe(false);
    });

    it('compares the type exactly, without symbol namespace tolerance', () => {
      const bare: ResourceTemplate = { ...marina, id: 'marina' };
      const both = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina, bare]);
      const s: WaypointSearch = { templateId: 'marina', criteria: [] };
      expect(matchesSearch(s, both, wpt('marina', {}))).toBe(true);
      expect(matchesSearch(s, both, wpt('custom:marina', {}))).toBe(false);
    });

    it('counts a waypoint with no or an unknown type as a plain waypoint', () => {
      expect(waypointTemplateId(templates, undefined)).toBe('waypoint');
      expect(waypointTemplateId(templates, 'gpx-thing')).toBe('waypoint');
      const s: WaypointSearch = { templateId: 'waypoint', criteria: [] };
      expect(matchesSearch(s, templates, wpt(undefined, {}))).toBe(true);
      expect(matchesSearch(s, templates, wpt('gpx-thing', {}))).toBe(true);
    });

    it('reads a legacy spelling as its built-in', () => {
      const s: WaypointSearch = { templateId: 'pseudoaton', criteria: [] };
      expect(matchesSearch(s, templates, wpt('pseudoAtoN', {}))).toBe(true);
    });

    it('counts the waypoints of each template', () => {
      const counts = templateCounts(templates, [
        wpt('custom:marina', {}),
        wpt('custom:marina', {}),
        wpt(undefined, {}),
        wpt('pseudoAtoN', {})
      ]);
      expect(counts.get('custom:marina')).toBe(2);
      expect(counts.get('waypoint')).toBe(1);
      expect(counts.get('pseudoaton')).toBe(1);
      expect(counts.get('whale')).toBeUndefined();
    });
  });

  describe('by field', () => {
    it('text: contains, ignoring case', () => {
      const s = search([{ key: 'vhf', kind: 'text', contains: 'ch 16' }]);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { vhf: 'Ch 16 / 68' }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { vhf: 'Ch 9' }))
      ).toBe(false);
      expect(matchesSearch(s, templates, wpt('custom:marina', {}))).toBe(false);
    });

    it('choice: equals exactly', () => {
      const s = search([{ key: 'fuel', kind: 'choice', equals: 'Diesel' }]);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { fuel: 'Diesel' }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { fuel: 'diesel' }))
      ).toBe(false);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { fuel: 'Both' }))
      ).toBe(false);
    });

    it('yes/no: a missing value is neither yes nor no', () => {
      const yes = search([{ key: 'diesel', kind: 'boolean', equals: true }]);
      const no = search([{ key: 'diesel', kind: 'boolean', equals: false }]);
      expect(
        matchesSearch(yes, templates, wpt('custom:marina', { diesel: true }))
      ).toBe(true);
      expect(
        matchesSearch(yes, templates, wpt('custom:marina', { diesel: false }))
      ).toBe(false);
      expect(
        matchesSearch(no, templates, wpt('custom:marina', { diesel: false }))
      ).toBe(true);
      expect(matchesSearch(no, templates, wpt('custom:marina', {}))).toBe(
        false
      );
    });

    it('number: at least and at most, inclusive', () => {
      const s = search([
        { key: 'depth', kind: 'number', atLeast: 2, atMost: 4 }
      ]);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 2 }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 4 }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 1.9 }))
      ).toBe(false);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 4.1 }))
      ).toBe(false);
      expect(matchesSearch(s, templates, wpt('custom:marina', {}))).toBe(false);
    });

    it('number: a limit entered in feet is compared in metres', () => {
      // 10 ft entered and stored the way the waypoint editor stores it.
      const atLeast = feet.toStored(10);
      const s = search([{ key: 'depth', kind: 'number', atLeast }]);
      expect(
        matchesSearch(
          s,
          templates,
          wpt('custom:marina', { depth: feet.toStored(10) })
        )
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 3.048 }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { depth: 3.0 }))
      ).toBe(false);
    });

    it('integer: compares whole numbers', () => {
      const s = search([{ key: 'slips', kind: 'integer', atMost: 50 }]);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { slips: 50 }))
      ).toBe(true);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { slips: 51 }))
      ).toBe(false);
    });

    it('reads a field whose key contains a dot as one field', () => {
      const s = search([{ key: 'pump.out', kind: 'boolean', equals: true }]);
      expect(
        matchesSearch(s, templates, wpt('custom:marina', { 'pump.out': true }))
      ).toBe(true);
    });

    it('needs every condition to hold', () => {
      const s = search([
        { key: 'diesel', kind: 'boolean', equals: true },
        { key: 'depth', kind: 'number', atLeast: 3 }
      ]);
      expect(
        matchesSearch(
          s,
          templates,
          wpt('custom:marina', { diesel: true, depth: 3.4 })
        )
      ).toBe(true);
      expect(
        matchesSearch(
          s,
          templates,
          wpt('custom:marina', { diesel: true, depth: 2 })
        )
      ).toBe(false);
    });
  });

  describe('liveSearch', () => {
    it('drops a search whose template is gone', () => {
      const builtinsOnly = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, []);
      expect(liveSearch(search([]), builtinsOnly)).toBeNull();
      expect(liveSearch(null, templates)).toBeNull();
    });

    it('drops conditions on fields the template no longer has', () => {
      const s = search([
        { key: 'diesel', kind: 'boolean', equals: true },
        { key: 'gone', kind: 'boolean', equals: true },
        { key: 'vhf', kind: 'number', atLeast: 1 }
      ]);
      expect(liveSearch(s, templates)?.criteria).toEqual([
        { key: 'diesel', kind: 'boolean', equals: true }
      ]);
    });

    it('returns the same search when nothing changed', () => {
      const s = search([{ key: 'diesel', kind: 'boolean', equals: true }]);
      expect(liveSearch(s, templates)).toBe(s);
    });
  });

  describe('criterionLabel', () => {
    it('labels each kind', () => {
      const f = { title: 'X' };
      expect(
        criterionLabel({ key: 'x', kind: 'text', contains: '16' }, f, null)
      ).toBe('X contains "16"');
      expect(
        criterionLabel({ key: 'x', kind: 'choice', equals: 'Gas' }, f, null)
      ).toBe('X: Gas');
      expect(
        criterionLabel({ key: 'x', kind: 'boolean', equals: false }, f, null)
      ).toBe('X: no');
      expect(
        criterionLabel({ key: 'x', kind: 'integer', atMost: 5 }, f, null)
      ).toBe('X ≤ 5');
    });

    it('shows a number limit in the user unit', () => {
      const f = { title: 'Depth' };
      const atLeast = feet.toStored(10);
      expect(
        criterionLabel({ key: 'depth', kind: 'number', atLeast }, f, feet)
      ).toBe('Depth ≥ 10 ft');
      expect(
        criterionLabel(
          { key: 'depth', kind: 'number', atLeast, atMost: feet.toStored(20) },
          f,
          feet
        )
      ).toBe('Depth 10 ft – 20 ft');
    });
  });

  describe('by distance from the vessel', () => {
    const vessel: [number, number] = [-80.45, 25.0];
    // About 1.1 km and 11 km north of the vessel.
    const near = {
      type: undefined,
      feature: { geometry: { coordinates: [-80.45, 25.01] } }
    };
    const far = {
      type: undefined,
      feature: { geometry: { coordinates: [-80.45, 25.1] } }
    };
    const any = (withinMetres: number): WaypointSearch => ({
      templateId: null,
      criteria: [],
      withinMetres
    });

    it('matches waypoints within the distance, of any template', () => {
      expect(matchesSearch(any(2000), templates, near, vessel)).toBe(true);
      expect(matchesSearch(any(2000), templates, far, vessel)).toBe(false);
      expect(
        matchesSearch(
          any(2000),
          templates,
          { ...near, type: 'custom:marina' },
          vessel
        )
      ).toBe(true);
    });

    it('combines the distance with the template', () => {
      const s: WaypointSearch = { ...any(2000), templateId: 'custom:marina' };
      expect(matchesSearch(s, templates, near, vessel)).toBe(false);
      expect(
        matchesSearch(s, templates, { ...near, type: 'custom:marina' }, vessel)
      ).toBe(true);
    });

    it('skips a waypoint whose position is malformed', () => {
      const bad = { feature: { geometry: { coordinates: ['bad', 25] } } };
      expect(() =>
        matchesSearch(any(1e9), templates, bad, vessel)
      ).not.toThrow();
      expect(matchesSearch(any(1e9), templates, bad, vessel)).toBe(false);
    });

    it('matches nothing without a vessel position', () => {
      expect(matchesSearch(any(1e9), templates, near, null)).toBe(false);
    });

    it('matches any template when no template is chosen', () => {
      const s: WaypointSearch = {
        templateId: null,
        criteria: [],
        withinMetres: 1e9
      };
      expect(
        matchesSearch(s, templates, { ...near, type: 'pseudoAtoN' }, vessel)
      ).toBe(true);
    });

    it('keeps a distance-only search, and drops one that asks for nothing', () => {
      const s = any(500);
      expect(liveSearch(s, templates)).toBe(s);
      expect(
        liveSearch({ templateId: null, criteria: [] }, templates)
      ).toBeNull();
    });

    it('labels the distance in the user unit', () => {
      const nm = fieldUnit(
        { kind: 'number', category: 'distance' },
        FALLBACK_BASE_UNITS,
        {
          speed: 'kn',
          temperature: 'C',
          distance: 'naut-mile',
          depth: 'foot',
          length: 'm'
        }
      );
      expect(distanceLabel(9260, nm)).toBe(`Within 5 ${nm?.symbol}`);
    });
  });
});
