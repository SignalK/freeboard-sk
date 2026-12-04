import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { Collection, Feature } from 'ol';
import { SKResourceService } from './resources.service';

/**
 * Move on a waypoint's details (info panel or dialog) asks the map to run
 * the popover's Move on the waypoint the last map tap opened, so the map's
 * world-copy and split-view handling apply (#1468). It is offered only for
 * that waypoint, while the tap's feature is still loaded: not after opening
 * the details from a list, nor once a later tap picked something else.
 */
const feature = (id: string) => {
  const f = new Feature();
  f.setId(id);
  return f;
};

function svc(tapped: string | null, features: Feature[] | null) {
  const mapInteract = {
    draw: { features: features && new Collection(features) },
    tapped: signal(tapped),
    moveTapped: new Subject<void>()
  };
  let moves = 0;
  mapInteract.moveTapped.subscribe(() => moves++);
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  Object.assign(s as unknown as Record<string, unknown>, { mapInteract });
  return { s, moves: () => moves, mapInteract };
}

describe('startWaypointModify', () => {
  it('asks the map to move the tapped waypoint, and only it', () => {
    const target = feature('waypoint.w1');
    const { s, moves, mapInteract } = svc('waypoint.w1', [
      feature('trail.self.local'),
      target
    ]);
    expect(s.canMoveWaypoint('w1')).toBe(true);
    s.startWaypointModify('w1');
    expect(moves()).toBe(1);
    expect(mapInteract.draw.features?.getArray()).toEqual([target]);
  });

  it('does nothing for a waypoint the last tap did not open', () => {
    for (const [tapped, features] of [
      [null, null],
      ['waypoint.other', [feature('waypoint.other')]],
      // a later tap on empty water: same overlay, no feature loaded
      ['waypoint.w1', []],
      ['note.w1', [feature('note.w1')]]
    ] as Array<[string | null, Feature[] | null]>) {
      const { s, moves } = svc(tapped, features);
      expect(s.canMoveWaypoint('w1')).toBe(false);
      s.startWaypointModify('w1');
      expect(moves()).toBe(0);
    }
  });
});
