import { describe, expect, it, vi } from 'vitest';

import { usableActions, type UsableAction } from './actions';
import {
  chooseHandler,
  handledTarget,
  handlesOf,
  isReadOnly,
  mayHandle,
  pointPosition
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

describe('pointPosition', () => {
  it('is the point of a waypoint, or of a note that has one', () => {
    expect(pointPosition('waypoint', diveSite)).toEqual([-80.3741, 25.1406]);
    expect(
      pointPosition('note', { position: { latitude: 25.1, longitude: -80.3 } })
    ).toEqual([-80.3, 25.1]);
  });

  it('makes none up for a route, a region or an attached note', () => {
    const line = [
      [-80.1, 25.1],
      [-80.2, 25.2]
    ];
    expect(
      pointPosition('route', { feature: { geometry: { coordinates: line } } })
    ).toBeUndefined();
    expect(
      pointPosition('region', {
        feature: { geometry: { coordinates: [line] } }
      })
    ).toBeUndefined();
    expect(
      pointPosition('note', { href: '/resources/regions/r1' })
    ).toBeUndefined();
  });
});

describe('handledTarget', () => {
  it('has no position away from the chart, only the waypoint’s own point', () => {
    expect(handledTarget('waypoints', 'w1', diveSite)).toEqual({
      kind: 'waypoint',
      featurePosition: [-80.3741, 25.1406],
      id: 'w1',
      href: '/resources/waypoints/w1',
      name: 'Molasses Reef'
    });
  });

  it('carries the selected point when the control was chosen on the chart', () => {
    const t = handledTarget('waypoints', 'w1', diveSite, [-80.37, 25.14]);
    expect(t.position).toEqual([-80.37, 25.14]);
    expect(t.featurePosition).toEqual([-80.3741, 25.1406]);
  });

  it('gives an attached note only its identity', () => {
    const note = { name: 'Mooring ball', href: '/resources/regions/r1' };
    expect(handledTarget('notes', 'n1', note)).toEqual({
      kind: 'note',
      id: 'n1',
      href: '/resources/notes/n1',
      name: 'Mooring ball'
    });
  });
  it('names a route’s live buffer, as on any route target', () => {
    expect(
      handledTarget('routes', 'r1', { name: 'Reef run' }, undefined, 'buf-7')
    ).toEqual({
      kind: 'route',
      id: 'r1',
      href: '/resources/routes/r1',
      name: 'Reef run',
      routeId: 'buf-7'
    });
    expect(
      handledTarget('waypoints', 'w9', diveSite, undefined, 'buf-7')
    ).not.toHaveProperty('routeId');
  });
});

describe('mayHandle', () => {
  it('is true only for an action handling the control on that kind', () => {
    const actions = actionsOf('dive', [
      handler('d', 'delete', [siteTypes]),
      handler('e', 'edit', ['note'])
    ]);
    expect(mayHandle('delete', 'waypoint', actions)).toBe(true);
    expect(mayHandle('delete', 'note', actions)).toBe(false);
    expect(mayHandle('edit', 'note', actions)).toBe(true);
    expect(mayHandle('delete', 'route', [])).toBe(false);
  });
});

describe('chooseHandler', () => {
  it('finds the action handling the control on a matching resource', () => {
    const actions = actionsOf('dive', [
      handler('edit-site', 'edit', [siteTypes]),
      handler('delete-site', 'delete', [siteTypes])
    ]);
    expect(
      chooseHandler('edit', 'waypoint', diveSite, actions)?.action.id
    ).toBe('edit-site');
    expect(
      chooseHandler('delete', 'waypoint', diveSite, actions)?.action.id
    ).toBe('delete-site');
  });

  it('ignores resources the match leaves out, and ordinary actions', () => {
    const actions = actionsOf('dive', [
      handler('edit-mooring', 'edit', [
        { kind: 'waypoint', match: [{ path: 'type', op: 'eq', value: 'x' }] }
      ]),
      { ...handler('details', undefined, [siteTypes]) }
    ]);
    expect(
      chooseHandler('edit', 'waypoint', diveSite, actions)
    ).toBeUndefined();
  });

  it('ignores target entries of kinds that cannot be handled', () => {
    const actions = actionsOf('dive', [
      handler('edit-here', 'edit', ['position', 'track'])
    ]);
    expect(
      chooseHandler('edit', 'waypoint', diveSite, actions)
    ).toBeUndefined();
  });

  it('takes the first matching action of an extension, in manifest order', () => {
    const actions = actionsOf('dive', [
      handler('first', 'edit', ['waypoint']),
      handler('second', 'edit', [siteTypes])
    ]);
    expect(
      chooseHandler('edit', 'waypoint', diveSite, actions)?.action.id
    ).toBe('first');
  });

  it('gives a contested resource to the lowest extension id, and reports it', () => {
    const onConflict = vi.fn();
    const actions = [
      ...actionsOf('zeta', [handler('z-edit', 'edit', ['waypoint'])]),
      ...actionsOf('alpha', [handler('a-edit', 'edit', [siteTypes])])
    ];
    const chosen = chooseHandler(
      'edit',
      'waypoint',
      diveSite,
      actions,
      onConflict
    );
    expect(chosen?.extension).toBe('alpha');
    expect(onConflict).toHaveBeenCalledWith('alpha', ['zeta']);
  });

  it('reports no conflict when one extension matches', () => {
    const onConflict = vi.fn();
    chooseHandler(
      'edit',
      'waypoint',
      diveSite,
      actionsOf('dive', [handler('e', 'edit', ['waypoint'])]),
      onConflict
    );
    expect(onConflict).not.toHaveBeenCalled();
  });

  it('matches an attached note, which has no position', () => {
    const note = { name: '[dive] Mooring ball', href: '/resources/regions/r1' };
    const actions = actionsOf('dive', [
      handler('edit-note', 'edit', [
        {
          kind: 'note',
          match: [{ path: 'name', op: 'contains', value: '[dive]' }]
        }
      ])
    ]);
    expect(chooseHandler('edit', 'note', note, actions)?.action.id).toBe(
      'edit-note'
    );
  });
});
