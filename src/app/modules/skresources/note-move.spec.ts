import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { Collection, Feature } from 'ol';
import { SKResourceService } from './resources.service';

/**
 * Move on a note's details (info panel or dialog) asks the map to run the
 * popover's Move on the note the last map tap opened, so the map's world-copy
 * and split-view handling apply, as for waypoints (#1479). The map then edits
 * the rendered feature that tap loaded, which is what moves the icon and yields
 * the coordinates the save persists (#501). Move is offered only for that note,
 * while the tap's feature is still loaded: not after opening the details from a
 * list, nor once a later tap picked something else.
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

describe('startNoteModify (#1479)', () => {
  it('asks the map to move the tapped note feature, and only it', () => {
    const target = feature('note.n1');
    const { s, moves, mapInteract } = svc('note.n1', [
      target,
      feature('note.n2')
    ]);
    expect(s.canMoveNote('n1')).toBe(true);
    s.startNoteModify('n1');
    expect(moves()).toBe(1);
    // the same rendered feature object is what the map edits
    expect(mapInteract.draw.features?.getArray()).toEqual([target]);
  });

  it('does nothing for a note the last tap did not open', () => {
    for (const [tapped, features] of [
      // details opened from a list: no tap
      [null, null],
      [null, [feature('note.n1')]],
      ['note.other', [feature('note.other')]],
      // a later tap on empty water: same overlay, no feature loaded
      ['note.n1', []],
      ['waypoint.n1', [feature('waypoint.n1')]]
    ] as Array<[string | null, Feature[] | null]>) {
      const { s, moves } = svc(tapped, features);
      expect(s.canMoveNote('n1')).toBe(false);
      s.startNoteModify('n1');
      expect(moves()).toBe(0);
    }
  });
});

/**
 * A note linked to no resource is cached with `href: ''`, which the server's
 * schema rejects with a 400: the Move save must send it without one, as the
 * note editor's save does (#1479).
 */
describe('updateNotePosition', () => {
  function saving(href: string | undefined) {
    const puts: Array<Record<string, unknown>> = [];
    const s = Object.create(SKResourceService.prototype) as SKResourceService;
    Object.assign(s as unknown as Record<string, unknown>, {
      fromCache: () => ['n1', { name: 'Reef', href, properties: {} }],
      putToServer: async (_c: string, _id: string, body: object) => {
        puts.push({ ...body });
        return {};
      },
      reopenRelatedDialog: (): void => undefined
    });
    return { s, puts };
  }

  it('saves a note linked to nothing without an empty href', async () => {
    const { s, puts } = saving('');
    await s.updateNotePosition('n1', [-80.5, 25.0]);
    expect(puts).toHaveLength(1);
    expect(puts[0]).not.toHaveProperty('href');
    expect(puts[0]['position']).toEqual({ latitude: 25.0, longitude: -80.5 });
  });

  it("keeps a linked note's href", async () => {
    const href = '/resources/regions/a1479000-0000-4000-8000-000000000002';
    const { s, puts } = saving(href);
    await s.updateNotePosition('n1', [-80.5, 25.0]);
    expect(puts[0]['href']).toBe(href);
  });
});
