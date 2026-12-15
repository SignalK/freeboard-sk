import { describe, expect, it, vi } from 'vitest';

import { usableActions, type UsableAction } from './actions';
import {
  chooseHandler,
  handledTarget,
  handlesOf,
  isReadOnly,
  ownPosition
} from './resource-handlers';

const diveSite = {
  name: 'Molasses Reef',
  type: 'divesite:site',
  feature: {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-80.3741, 25.1406] },
    properties: {}
  }
};

const siteTypes = {
  kind: 'waypoint',
  match: [{ path: 'type', op: 'in', value: ['divesite:site'] }]
};

/** The usable actions of one extension's manifest `actions`. */
const actionsOf = (extension: string, actions: unknown[]): UsableAction[] =>
  usableActions(extension, extension, actions, '1', () => true);

const handler = (id: string, handles: unknown, targets: unknown[]) => ({
  id,
  title: id,
  handles,
  targets,
  action: { type: 'openWindow', panel: 'editor' }
});

describe('handlesOf', () => {
  it('reads edit and delete, and nothing else', () => {
    const [edit, del, move, none] = actionsOf('x', [
      handler('e', 'edit', ['waypoint']),
      handler('d', 'delete', ['waypoint']),
      handler('m', 'move', ['waypoint']),
      handler('n', undefined, ['waypoint'])
    ]);
    expect(handlesOf(edit)).toBe('edit');
    expect(handlesOf(del)).toBe('delete');
    expect(handlesOf(move)).toBeUndefined();
    expect(handlesOf(none)).toBeUndefined();
  });
});

describe('isReadOnly', () => {
  it('reads feature.properties.readOnly, and properties.readOnly on a note', () => {
    const ro = { feature: { properties: { readOnly: true } } };
    expect(isReadOnly('waypoint', ro)).toBe(true);
    expect(isReadOnly('route', ro)).toBe(true);
    expect(isReadOnly('region', ro)).toBe(true);
    expect(isReadOnly('note', ro)).toBe(false);
    expect(isReadOnly('note', { properties: { readOnly: true } })).toBe(true);
    expect(isReadOnly('waypoint', diveSite)).toBe(false);
    expect(isReadOnly('waypoint', undefined)).toBe(false);
  });
});

describe('ownPosition', () => {
  it('is the point of a waypoint or note', () => {
    expect(ownPosition('waypoint', diveSite)).toEqual([-80.3741, 25.1406]);
    expect(
      ownPosition('note', { position: { latitude: 25.1, longitude: -80.3 } })
    ).toEqual([-80.3, 25.1]);
  });

  it('is the first point of a route and of a region’s outer boundary', () => {
    const line = [
      [-80.1, 25.1],
      [-80.2, 25.2]
    ];
    expect(
      ownPosition('route', { feature: { geometry: { coordinates: line } } })
    ).toEqual([-80.1, 25.1]);
    expect(
      ownPosition('region', {
        feature: { geometry: { type: 'Polygon', coordinates: [line] } }
      })
    ).toEqual([-80.1, 25.1]);
    expect(
      ownPosition('region', {
        feature: { geometry: { type: 'MultiPolygon', coordinates: [[line]] } }
      })
    ).toEqual([-80.1, 25.1]);
  });

  it('is undefined without usable geometry', () => {
    expect(ownPosition('waypoint', {})).toBeUndefined();
    expect(ownPosition('note', { position: {} })).toBeUndefined();
  });
});

describe('handledTarget', () => {
  it('uses the resource’s own position away from the chart', () => {
    expect(handledTarget('waypoints', 'w1', diveSite)).toEqual({
      target: {
        kind: 'waypoint',
        position: [-80.3741, 25.1406],
        featurePosition: [-80.3741, 25.1406],
        id: 'w1',
        href: '/resources/waypoints/w1',
        name: 'Molasses Reef'
      },
      match: diveSite
    });
  });

  it('uses the selected point when the control was chosen on the chart', () => {
    const sel = handledTarget('waypoints', 'w1', diveSite, [-80.37, 25.14]);
    expect(sel?.target.position).toEqual([-80.37, 25.14]);
    expect(sel?.target.featurePosition).toEqual([-80.3741, 25.1406]);
  });

  it('gives a route no featurePosition, since it is not a point', () => {
    const route = {
      name: 'Out',
      feature: { geometry: { coordinates: [[-80.1, 25.1]] } }
    };
    const sel = handledTarget('routes', 'r1', route);
    expect(sel?.target).toEqual({
      kind: 'route',
      position: [-80.1, 25.1],
      id: 'r1',
      href: '/resources/routes/r1',
      name: 'Out'
    });
  });

  it('is null for a resource without a usable position', () => {
    expect(handledTarget('waypoints', 'w1', { name: 'x' })).toBeNull();
  });
});

describe('chooseHandler', () => {
  const sel = handledTarget('waypoints', 'w1', diveSite)!;

  it('finds the action handling the control on a matching resource', () => {
    const actions = actionsOf('dive', [
      handler('edit-site', 'edit', [siteTypes]),
      handler('delete-site', 'delete', [siteTypes])
    ]);
    expect(chooseHandler('edit', sel, actions)?.action.id).toBe('edit-site');
    expect(chooseHandler('delete', sel, actions)?.action.id).toBe(
      'delete-site'
    );
  });

  it('ignores resources the match leaves out, and ordinary actions', () => {
    const actions = actionsOf('dive', [
      handler('edit-mooring', 'edit', [
        { kind: 'waypoint', match: [{ path: 'type', op: 'eq', value: 'x' }] }
      ]),
      { ...handler('details', undefined, [siteTypes]) }
    ]);
    expect(chooseHandler('edit', sel, actions)).toBeUndefined();
  });

  it('ignores target entries of kinds that cannot be handled', () => {
    const actions = actionsOf('dive', [
      handler('edit-here', 'edit', ['position', 'track'])
    ]);
    expect(chooseHandler('edit', sel, actions)).toBeUndefined();
  });

  it('takes the first matching action of an extension, in manifest order', () => {
    const actions = actionsOf('dive', [
      handler('first', 'edit', ['waypoint']),
      handler('second', 'edit', [siteTypes])
    ]);
    expect(chooseHandler('edit', sel, actions)?.action.id).toBe('first');
  });

  it('gives a contested resource to the lowest extension id, and reports it', () => {
    const onConflict = vi.fn();
    const actions = [
      ...actionsOf('zeta', [handler('z-edit', 'edit', ['waypoint'])]),
      ...actionsOf('alpha', [handler('a-edit', 'edit', [siteTypes])])
    ];
    const chosen = chooseHandler('edit', sel, actions, onConflict);
    expect(chosen?.extension).toBe('alpha');
    expect(onConflict).toHaveBeenCalledWith('alpha', ['zeta']);
  });

  it('reports no conflict when one extension matches', () => {
    const onConflict = vi.fn();
    chooseHandler(
      'edit',
      sel,
      actionsOf('dive', [handler('e', 'edit', ['waypoint'])]),
      onConflict
    );
    expect(onConflict).not.toHaveBeenCalled();
  });
});
