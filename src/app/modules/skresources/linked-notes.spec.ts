import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { SKResourceService } from './resources.service';

/**
 * No extension handles Edit or Delete here (capability `actions.handlers`).
 * `plotterExt` is a getter on the prototype, so it is defined, not assigned.
 */
function noHandlers(s: SKResourceService) {
  Object.defineProperty(s, 'plotterExt', {
    configurable: true,
    value: {
      mayHandleResource: () => false,
      runResourceHandler: () => false,
      resourceHandler: () => undefined
    }
  });
  Object.assign(s as unknown as Record<string, unknown>, {
    storedResource: async () => undefined
  });
}
import { isNoteLinkedTo } from './linked-notes';

/**
 * Freeboard asks the server for the notes linked to a resource with an `href`
 * query, but each notes provider does its own filtering and a plugin can
 * ignore the query (#1553). `serverNotes` is what the server answers whatever
 * it was asked, so only Freeboard's own check can drop the unlinked notes.
 */
const UNLINKED = {
  zone1: { name: 'No href', position: { latitude: 1, longitude: 2 } },
  zone2: { name: 'Other waypoint', href: '/resources/waypoints/w2' },
  zone3: { name: 'Same id, another type', href: '/resources/routes/w1' },
  zone4: { name: 'Not a string', href: 42 }
};
const LINKED = { n1: { name: 'Fuel dock', href: '/resources/waypoints/w1' } };

function svc(serverNotes: Record<string, unknown>) {
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const get = vi.fn(() => of(structuredClone(serverNotes)));
  const open = vi.fn((..._args: unknown[]) => ({
    afterClosed: () => of({ result: false })
  }));
  const showConfirm = vi.fn((..._args: unknown[]) =>
    of({ ok: true, checked: true })
  );
  const deleteFromServer = vi.fn(async (..._args: unknown[]) => undefined);
  Object.assign(s as unknown as Record<string, unknown>, {
    app: {
      skApiVersion: 2,
      config: { selections: {} },
      sIsFetching: { set: (): void => undefined },
      saveConfig: vi.fn(),
      parseHttpErrorResponse: vi.fn(),
      showConfirm
    },
    signalk: { api: { get } },
    selectionIsFiltered: () => false,
    selectionRemove: vi.fn(),
    refreshRegions: vi.fn(),
    dialog: { open },
    deleteFromServer
  });
  noHandlers(s);
  return { s, get, open, showConfirm, deleteFromServer };
}

const ids = (notes: unknown) => (notes as Array<[string]>).map((n) => n[0]);
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('Notes linked to a resource, from a provider that ignores href (#1553)', () => {
  it('counts only the linked notes', async () => {
    const { s, get } = svc({ ...UNLINKED, ...LINKED });
    expect(await s.countRelatedNotes('waypoints', 'w1')).toBe(1);
    expect(get).toHaveBeenCalledExactlyOnceWith(
      2,
      '/resources/notes?href=/resources/waypoints/w1'
    );
  });

  it('counts none when no note links to the waypoint', async () => {
    const { s } = svc(UNLINKED);
    expect(await s.countRelatedNotes('waypoints', 'w1')).toBe(0);
  });

  it('gives the panels only the linked notes', async () => {
    const { s } = svc({ ...UNLINKED, ...LINKED });
    expect(ids(await s.getRelatedNotes('waypoints', 'w1'))).toEqual(['n1']);
  });

  it('lists only the linked notes', async () => {
    const { s, open } = svc({ ...UNLINKED, ...LINKED });
    await s.showRelatedNotes('w1', 'waypoint');
    const { data } = open.mock.calls[0][1] as { data: { notes: unknown } };
    expect(ids(data.notes)).toEqual(['n1']);
  });

  it("lists the same notes when the list reopens with the resource's path", async () => {
    const { s, open } = svc({ ...UNLINKED, ...LINKED });
    await s.showRelatedNotes('/resources/waypoints/w1', 'waypoint');
    const { data } = open.mock.calls[0][1] as { data: { notes: unknown } };
    expect(ids(data.notes)).toEqual(['n1']);
  });

  it('lists a group of notes as the server sends it, linked or not', async () => {
    const { s, get, open } = svc(UNLINKED);
    await s.showRelatedNotes('g1', 'group');
    expect(get).toHaveBeenCalledExactlyOnceWith(2, '/resources/notes?group=g1');
    const { data } = open.mock.calls[0][1] as { data: { notes: unknown } };
    expect(ids(data.notes)).toEqual(Object.keys(UNLINKED));
  });

  const deletes: Array<[string, (s: SKResourceService) => Promise<unknown>]> = [
    ['waypoints', (s) => s.deleteWaypoint('x1')],
    ['routes', (s) => s.deleteRoute('x1')],
    ['regions', (s) => s.deleteRegion('x1')]
  ];

  for (const [collection, del] of deletes) {
    it(`${collection}: a delete neither offers nor deletes unlinked notes`, async () => {
      const { s, showConfirm, deleteFromServer } = svc(UNLINKED);
      await del(s);
      await settled();
      // the fifth argument is the "Delete attached Notes." checkbox's label
      expect(showConfirm.mock.calls[0][4]).toBe('');
      expect(deleteFromServer.mock.calls).toEqual([[collection, 'x1']]);
    });

    it(`${collection}: a delete takes the linked notes along`, async () => {
      const { s, showConfirm, deleteFromServer } = svc({
        ...UNLINKED,
        n1: { name: 'Linked', href: `/resources/${collection}/x1` }
      });
      await del(s);
      await settled();
      expect(showConfirm.mock.calls[0][4]).toBe('Delete attached Notes.');
      expect(deleteFromServer.mock.calls).toEqual([
        [collection, 'x1'],
        ['notes', 'n1']
      ]);
    });
  }

  it('keeps older notes that name their region', async () => {
    const { s } = svc({
      ...UNLINKED,
      old1: { title: 'Bare id', region: 'r1' },
      old2: {
        title: 'Path with a URN',
        region: '/resources/regions/urn:mrn:signalk:uuid:r1'
      }
    });
    expect(ids(await s.getRelatedNotes('regions', 'r1'))).toEqual([
      'old1',
      'old2'
    ]);
  });
});

describe('isNoteLinkedTo', () => {
  const target = '/resources/waypoints/w1';

  it.each([
    ['/resources/waypoints/w1', true],
    ['/signalk/v2/api/resources/waypoints/w1', true],
    ['resources/waypoints/w1', true],
    ['/resources/waypoints/w10', false],
    ['/resources/routes/w1', false],
    ['w1', false],
    ['', false],
    [undefined, false],
    [null, false],
    [42, false]
  ])('%s → %s', (href, linked) => {
    expect(isNoteLinkedTo(href, target)).toBe(linked);
  });

  it('takes a bare id to be a region, on either side', () => {
    expect(isNoteLinkedTo('r1', '/resources/regions/r1')).toBe(true);
    expect(isNoteLinkedTo('/resources/regions/r1', 'r1')).toBe(true);
    expect(isNoteLinkedTo('r1', 'r1')).toBe(true);
  });

  it('links nothing to an empty target', () => {
    expect(isNoteLinkedTo('', '')).toBe(false);
    expect(isNoteLinkedTo('/', '/')).toBe(false);
  });
});
