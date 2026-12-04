import { describe, expect, it, vi } from 'vitest';
import { Collection, Feature } from 'ol';
import { SKResourceService } from './resources.service';

/**
 * Move on a waypoint's details (info panel or dialog) starts the map's
 * Modify interaction on the waypoint feature the opening map click loaded,
 * as Move does for notes (#1468). Without that feature (details opened from
 * a list) Move is not offered and does nothing.
 */
const feature = (id: string) => {
  const f = new Feature();
  f.setId(id);
  return f;
};

function svc(features: Feature[] | null) {
  const mapInteract = {
    draw: { features: features && new Collection(features) },
    startModifying: vi.fn()
  };
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  Object.assign(s as unknown as Record<string, unknown>, { mapInteract });
  return { s, mapInteract };
}

describe('startWaypointModify', () => {
  it('modifies only the clicked waypoint feature', () => {
    const target = feature('waypoint.w1');
    const { s, mapInteract } = svc([target, feature('note.n1')]);
    expect(s.canMoveWaypoint('w1')).toBe(true);
    s.startWaypointModify('w1');
    expect(mapInteract.startModifying).toHaveBeenCalledWith({
      type: 'waypoint'
    });
    expect(mapInteract.draw.features?.getArray()).toEqual([target]);
  });

  it('does nothing without the clicked feature', () => {
    for (const features of [null, [feature('waypoint.other')]]) {
      const { s, mapInteract } = svc(features);
      expect(s.canMoveWaypoint('w1')).toBe(false);
      s.startWaypointModify('w1');
      expect(mapInteract.startModifying).not.toHaveBeenCalled();
    }
  });
});
