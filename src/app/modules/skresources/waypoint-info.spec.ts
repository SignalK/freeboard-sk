import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SKResourceService } from './resources.service';
import { WaypointInfoDialog } from './components/waypoints/waypoint-info-dialog';

/**
 * Where the info panel isn't used (narrow screens, or Prefer Info Panel
 * off), a waypoint's Info opens its details read only, and the dialog's
 * Edit hands over to the edit dialog (#1468).
 *
 * `showWaypointInfo` reads only `app.sIsFetching`, `fromServer`, `dialog`
 * and `editWaypointInfo`, so exercise it on a bare prototype instance.
 */
let narrow = false;

function svc(closeWith: unknown) {
  const opened: Array<{ component: unknown; config: Record<string, unknown> }> =
    [];
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const editWaypointInfo = vi.fn();
  Object.assign(s as unknown as Record<string, unknown>, {
    app: {
      sIsFetching: { set: (): void => undefined },
      isNarrowScreen: () => narrow
    },
    fromServer: async () => ({
      name: 'Boot Key',
      feature: { properties: { readOnly: true } }
    }),
    editWaypointInfo,
    startWaypointModify: vi.fn(),
    deleteWaypoint: vi.fn(),
    showRelatedNotes: vi.fn(),
    getRelatedNotes: async () => [['n1'], ['n2']],
    canMoveWaypoint: () => true,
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
  return { s, opened, editWaypointInfo };
}

describe('Waypoint Details dialog', () => {
  beforeEach(() => (narrow = false));

  it('opens read only, sized to its content like Note Details', async () => {
    const { s, opened, editWaypointInfo } = svc(undefined);
    await s.showWaypointInfo('w1');
    expect(opened).toHaveLength(1);
    expect(opened[0].component).toBe(WaypointInfoDialog);
    expect(opened[0].config).toMatchObject({
      width: 'fit-content',
      minWidth: 'min(350px, 100vw)',
      maxWidth: '90vw',
      maxHeight: '100vh',
      data: { id: 'w1', waypoint: { name: 'Boot Key' }, canMove: true }
    });
    expect(editWaypointInfo).not.toHaveBeenCalled();
  });

  it('counts the notes that link to the waypoint, for the Notes badge', async () => {
    const { s, opened } = svc(undefined);
    await s.showWaypointInfo('w1');
    const data = opened[0].config['data'] as { noteCount: Promise<number> };
    expect(await data.noteCount).toBe(2);
  });

  it('takes the whole width of a phone', async () => {
    narrow = true;
    const { s, opened } = svc(undefined);
    await s.showWaypointInfo('w1');
    expect(opened[0].config).toMatchObject({ maxWidth: '100vw' });
  });

  it('opens the edit dialog when closed with Edit', async () => {
    const { s, editWaypointInfo } = svc('edit');
    await s.showWaypointInfo('w1');
    expect(editWaypointInfo).toHaveBeenCalledExactlyOnceWith('w1');
  });

  it("opens from a map popover's Info too", async () => {
    const { s, opened } = svc(undefined);
    s.resourceProperties({ id: 'w1', type: 'waypoint' });
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0].component).toBe(WaypointInfoDialog);
  });

  it('starts the map Move when closed with Move', async () => {
    const { s } = svc('move');
    await s.showWaypointInfo('w1');
    expect(s.startWaypointModify).toHaveBeenCalledExactlyOnceWith('w1');
  });

  it('deletes, or lists the notes, when closed with those', async () => {
    const del = svc('delete');
    await del.s.showWaypointInfo('w1');
    expect(del.s.deleteWaypoint).toHaveBeenCalledExactlyOnceWith('w1');

    const notes = svc('notes');
    await notes.s.showWaypointInfo('w1');
    expect(notes.s.showRelatedNotes).toHaveBeenCalledExactlyOnceWith(
      'w1',
      'waypoint'
    );
  });
});
