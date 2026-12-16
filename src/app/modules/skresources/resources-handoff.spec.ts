import { describe, it, expect, vi } from 'vitest';
import { of } from 'rxjs';
import { SKResourceService } from './resources.service';

/**
 * The host's Edit and Delete hand over to an extension's handler (capability
 * `actions.handlers`): when one runs, no host dialog or confirmation opens.
 * Exercised on a bare prototype instance with the server and dialogs stubbed.
 */
function svc(handled: boolean) {
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const runResourceHandler = vi.fn(() => handled);
  Object.defineProperty(s, 'plotterExt', {
    configurable: true,
    value: {
      mayHandleResource: () => true,
      runResourceHandler,
      resourceHandler: () => undefined
    }
  });
  const showConfirm = vi.fn(() => of({ ok: false, checked: false }));
  const open = vi.fn(() => ({ afterClosed: () => of({ save: false }) }));
  const stored = { name: 'Reef run' };
  Object.assign(s as unknown as Record<string, unknown>, {
    app: {
      sIsFetching: { set: vi.fn() },
      parseHttpErrorResponse: vi.fn(),
      showConfirm
    },
    dialog: { open },
    fromServer: async () => stored,
    storedResource: async () => stored,
    fetchRelatedNotes: async () => []
  });
  return { s, runResourceHandler, open, showConfirm, stored };
}

describe('Edit handed to an extension', () => {
  it('runs the waypoint handler and opens no dialog', async () => {
    const { s, runResourceHandler, open, stored } = svc(true);

    await s.editWaypointInfo('w1');

    expect(runResourceHandler).toHaveBeenCalledWith(
      'edit',
      'waypoints',
      'w1',
      stored
    );
    expect(open).not.toHaveBeenCalled();
  });

  it('runs the route handler and opens no dialog', async () => {
    const { s, runResourceHandler, open } = svc(true);

    await s.editRouteInfo('r1');

    expect(runResourceHandler).toHaveBeenCalledWith(
      'edit',
      'routes',
      'r1',
      expect.anything()
    );
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the host dialog when no handler runs', async () => {
    const { s, open } = svc(false);

    await s.editWaypointInfo('w1');

    expect(open).toHaveBeenCalledOnce();
  });
});

describe('Delete of a route handed to an extension', () => {
  it('resolves false, so callers keep the live buffer', async () => {
    const { s, showConfirm } = svc(true);

    await expect(s.deleteRoute('r1', [-80.1, 25.2])).resolves.toBe(false);
    expect(showConfirm).not.toHaveBeenCalled();
  });
});
