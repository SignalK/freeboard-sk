import { describe, expect, it, vi } from 'vitest';
import { SKResourceService } from './resources.service';
import { RelatedNotesDialog } from './components/notes/relatednotes-dialog';

/**
 * A note is its own resource, linked to its parent only by href, so the
 * Notes dialog of a read-only waypoint, route or region must still take new
 * notes (#1521). `showRelatedNotes` reads only `app.sIsFetching`,
 * `listFromServer`, `dialog` and `showNoteEditor`, so exercise it on a bare
 * prototype instance.
 */
function svc(closeWith: unknown) {
  const opened: Array<{ component: unknown; config: Record<string, unknown> }> =
    [];
  const href = '/resources/waypoints/w1';
  const notes = [['n1', { name: 'Fuel dock', href, properties: {} }]];
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const showNoteEditor = vi.fn();
  Object.assign(s as unknown as Record<string, unknown>, {
    app: { sIsFetching: { set: (): void => undefined } },
    listFromServer: async () => notes,
    showNoteEditor,
    dialog: {
      open: (component: unknown, config: Record<string, unknown>) => {
        opened.push({ component, config });
        return {
          afterClosed: () => ({
            subscribe: (fn: (r: unknown) => void) => fn(closeWith)
          })
        };
      }
    }
  });
  return { s, opened, notes, showNoteEditor };
}

describe('Related notes of a resource (#1521)', () => {
  it('opens the dialog with no read-only flag from the parent', async () => {
    const { s, opened, notes } = svc({ result: false });
    await s.showRelatedNotes('w1', 'waypoint');

    expect(opened).toHaveLength(1);
    expect(opened[0].component).toBe(RelatedNotesDialog);
    expect(opened[0].config['data']).toEqual({
      notes,
      relatedBy: 'waypoint'
    });
  });

  it('adds a note linked to the parent', async () => {
    const { s, showNoteEditor } = svc({ result: true, data: 'add' });
    await s.showRelatedNotes('w1', 'waypoint');

    expect(showNoteEditor).toHaveBeenCalledExactlyOnceWith({
      type: 'waypoint',
      href: { id: '/resources/waypoints/w1', exists: true }
    });
  });
});
