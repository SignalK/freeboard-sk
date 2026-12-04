import { describe, expect, it } from 'vitest';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  mergeTemplates
} from '../skresources/templates/resource-templates';
import {
  exportedTicks,
  filterChips,
  filterOptions,
  shownSelection,
  shownWaypoints
} from './gpx-waypoint-filter';

const provided = (id: string, name: string): ResourceTemplate => ({
  resourceType: 'waypoints',
  id,
  name,
  schema: { type: 'object', properties: {} }
});

const templates = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
  provided('marina', 'Marina'),
  provided('anchorage', 'Anchorage')
]);

const waypoints = [
  { type: undefined },
  { type: 'marina' },
  { type: 'gpx-thing' },
  { type: 'anchorage' },
  { type: 'marina' },
  { type: 'whale' }
];

describe('GPX export waypoint filter', () => {
  it('lists plain waypoints, and those of no installed template, under Waypoint', () => {
    expect(shownWaypoints(templates, waypoints, ['waypoint'])).toEqual([0, 2]);
  });

  it('lists the waypoints of every chosen template, in list order', () => {
    expect(
      shownWaypoints(templates, waypoints, ['marina', 'waypoint'])
    ).toEqual([0, 1, 2, 4]);
  });

  it('lists nothing with no chips', () => {
    expect(shownWaypoints(templates, waypoints, [])).toEqual([]);
  });

  it('lists a built-in override under the built-in chip', () => {
    const overridden = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
      provided('whale', 'Whale sighting')
    ]);
    expect(shownWaypoints(overridden, waypoints, ['whale'])).toEqual([5]);
    expect(filterChips(overridden, ['whale'])).toEqual([
      { id: 'whale', name: 'Whale sighting' }
    ]);
  });

  it('names chips by template, in the order added', () => {
    expect(filterChips(templates, ['waypoint', 'marina', 'gone'])).toEqual([
      { id: 'waypoint', name: 'Waypoint (legacy)' },
      { id: 'marina', name: 'Marina' },
      { id: 'gone', name: 'gone' }
    ]);
  });

  it('offers every template without a chip, with its count', () => {
    const offered = filterOptions(templates, waypoints, ['waypoint']);
    expect(offered.map((o) => o.id)).not.toContain('waypoint');
    expect(offered).toContainEqual({ id: 'marina', name: 'Marina (2)' });
    expect(offered).toContainEqual({ id: 'anchorage', name: 'Anchorage (1)' });
    // a template with none of the waypoints is still offered
    expect(offered).toContainEqual({
      id: 'start-pin',
      name: 'Start Pin (legacy) (0)'
    });
    expect(offered).toHaveLength(templates.length - 1);
  });

  it('offers a template that is not user creatable', () => {
    const managed = mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
      { ...provided('ac:marina', 'AC Marina'), userCreatable: false }
    ]);
    expect(
      filterOptions(managed, [{ type: 'ac:marina' }], ['waypoint'])
    ).toContainEqual({ id: 'ac:marina', name: 'AC Marina (1)' });
  });

  it('counts and checks only the listed ticks', () => {
    const ticked = [true, true, false, false, false, false];
    expect(shownSelection(ticked, [0, 2])).toEqual({
      count: 1,
      all: false,
      some: true
    });
    expect(shownSelection(ticked, [0])).toEqual({
      count: 1,
      all: true,
      some: false
    });
    expect(shownSelection(ticked, [])).toEqual({
      count: 0,
      all: false,
      some: false
    });
  });

  it('exports only waypoints both ticked and listed', () => {
    expect(exportedTicks([true, true, false, true], [0, 2])).toEqual([
      true,
      false,
      false,
      false
    ]);
  });
});
