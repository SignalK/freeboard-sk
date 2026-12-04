import { describe, expect, it, vi } from 'vitest';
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
function svc(closeWith: unknown) {
  const opened: Array<{ component: unknown; config: Record<string, unknown> }> =
    [];
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const editWaypointInfo = vi.fn();
  Object.assign(s as unknown as Record<string, unknown>, {
    app: { sIsFetching: { set: (): void => undefined } },
    fromServer: async () => ({ name: 'Boot Key', feature: {} }),
    editWaypointInfo,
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
  it('opens read only, sized to fit a phone', async () => {
    const { s, opened, editWaypointInfo } = svc(undefined);
    await s.showWaypointInfo('w1');
    expect(opened).toHaveLength(1);
    expect(opened[0].component).toBe(WaypointInfoDialog);
    expect(opened[0].config).toMatchObject({
      maxWidth: '100vw',
      maxHeight: '100vh',
      data: { waypoint: { name: 'Boot Key' } }
    });
    expect(editWaypointInfo).not.toHaveBeenCalled();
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
});
