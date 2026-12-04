import { describe, it, expect, vi } from 'vitest';
import { of } from 'rxjs';
import { SKResourceService } from './resources.service';

/**
 * Deleting a waypoint is the one moment the app knows it is gone rather than
 * merely not loaded, so it is where its explicit show is dropped. Exercise
 * `deleteWaypoint` on a bare prototype instance with `app` and the server
 * calls stubbed.
 */
function svcWithWaypoints(confirm: boolean, deleteResult: Promise<void>) {
  const svc = Object.create(SKResourceService.prototype) as SKResourceService;
  const selections = { waypoints: ['w1', 'w2'] };
  const parseHttpErrorResponse = vi.fn();
  (svc as unknown as { app: unknown }).app = {
    config: { selections },
    saveConfig: vi.fn(),
    parseHttpErrorResponse,
    showConfirm: () => of({ ok: confirm, checked: false })
  };
  (svc as unknown as { fetchRelatedNotes: unknown }).fetchRelatedNotes =
    async () => [];
  const deleteFromServer = vi.fn(() => deleteResult);
  svc.deleteFromServer = deleteFromServer;
  return { svc, selections, parseHttpErrorResponse, deleteFromServer };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('deleteWaypoint', () => {
  it('drops the deleted waypoint from the explicit shows', async () => {
    const { svc, selections } = svcWithWaypoints(true, Promise.resolve());

    await svc.deleteWaypoint('w1');
    await settled();

    expect(selections.waypoints).toEqual(['w2']);
  });

  it('keeps it when the server delete fails', async () => {
    const { svc, selections, parseHttpErrorResponse } = svcWithWaypoints(
      true,
      Promise.reject(new Error('offline'))
    );

    await svc.deleteWaypoint('w1');
    await settled();

    expect(selections.waypoints).toEqual(['w1', 'w2']);
    expect(parseHttpErrorResponse).toHaveBeenCalledOnce();
  });

  it('keeps it when the delete is not confirmed', async () => {
    const { svc, selections } = svcWithWaypoints(false, Promise.resolve());

    await svc.deleteWaypoint('w1');
    await settled();

    expect(selections.waypoints).toEqual(['w1', 'w2']);
  });

  it('deletes the attached notes even when saving the config fails', async () => {
    const { svc, deleteFromServer } = svcWithWaypoints(true, Promise.resolve());
    const app = (svc as unknown as { app: Record<string, unknown> }).app;
    app.showConfirm = () => of({ ok: true, checked: true });
    app.saveConfig = () => {
      throw new Error('QuotaExceededError');
    };
    (svc as unknown as { fetchRelatedNotes: unknown }).fetchRelatedNotes =
      async () => [['n1', {}]];

    await svc.deleteWaypoint('w1');
    await settled();

    expect(deleteFromServer).toHaveBeenCalledWith('notes', 'n1');
  });
});
