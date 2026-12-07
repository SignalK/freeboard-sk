import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';

import { FBMapComponent } from './fb-map.component';

// The waypoint popover's Notes button carries a count of the waypoint's
// notes. Exercised on a bare prototype instance, as in
// fb-map.popover-missing.spec.ts.

type Bare = {
  notesTarget: (o: object) => string | null;
  countPopoverNotes: (id: string | null) => Promise<void>;
  popoverNotesFor: () => string | null;
  popoverNoteCount: ReturnType<typeof signal<number>>;
};

const bareComponent = (infoPanel = false) => {
  const cmp = Object.create(FBMapComponent.prototype);
  const target = signal<string | null>(null);
  const fetches: Array<{ id: string; resolve: (n: unknown[]) => void }> = [];
  cmp.app = { useInfoPanel: () => infoPanel };
  cmp.popoverNotesFor = target;
  cmp.popoverNoteCount = signal(0);
  cmp.countedNotesFor = null;
  cmp.skres = {
    getRelatedNotes: (collection: string, id: string) => {
      expect(collection).toBe('waypoints');
      return new Promise((resolve) => fetches.push({ id, resolve }));
    }
  };
  return { cmp: cmp as Bare, target, fetches };
};

const popover = (type: string, show = true) => ({ show, type, id: 'w1' });

describe('FBMapComponent — note count on the popover Notes button', () => {
  it('counts the notes of a shown waypoint popover', () => {
    const { cmp } = bareComponent();
    expect(cmp.notesTarget(popover('waypoint'))).toBe('w1');
    expect(cmp.notesTarget(popover('waypoint', false))).toBeNull();
    for (const type of ['route', 'region', 'note']) {
      expect(cmp.notesTarget(popover(type))).toBeNull();
    }
  });

  it('fetches nothing where the info panel shows the notes', () => {
    const { cmp } = bareComponent(true);
    expect(cmp.notesTarget(popover('waypoint'))).toBeNull();
  });

  it('sets the count once the notes arrive', async () => {
    const { cmp, target, fetches } = bareComponent();
    target.set('w1');
    const done = cmp.countPopoverNotes('w1');
    fetches[0].resolve([['n1'], ['n2'], ['n3']]);
    await done;
    expect(cmp.popoverNoteCount()).toBe(3);
  });

  it("keeps a newer popover's count over a late answer", async () => {
    const { cmp, target, fetches } = bareComponent();
    target.set('w1');
    const first = cmp.countPopoverNotes('w1');
    target.set('w2');
    const second = cmp.countPopoverNotes('w2');
    fetches[1].resolve([['n1']]);
    await second;
    fetches[0].resolve([['a'], ['b'], ['c']]);
    await first;
    expect(cmp.popoverNoteCount()).toBe(1);
  });

  it("recounts the same waypoint's notes without blanking the badge", async () => {
    const { cmp, target, fetches } = bareComponent();
    target.set('w1');
    const first = cmp.countPopoverNotes('w1');
    fetches[0].resolve([['n1']]);
    await first;
    const again = cmp.countPopoverNotes('w1');
    expect(cmp.popoverNoteCount()).toBe(1);
    fetches[1].resolve([['n1'], ['n2']]);
    await again;
    expect(cmp.popoverNoteCount()).toBe(2);
  });

  it('clears the count when the popover closes', async () => {
    const { cmp } = bareComponent();
    cmp.popoverNoteCount.set(4);
    (cmp as unknown as { countedNotesFor: string }).countedNotesFor = 'w1';
    await cmp.countPopoverNotes(null);
    expect(cmp.popoverNoteCount()).toBe(0);
  });
});
