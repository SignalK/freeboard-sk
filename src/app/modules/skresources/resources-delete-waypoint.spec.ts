import { describe, it, expect, vi } from 'vitest';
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
  noHandlers(svc);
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

describe('deleteWaypoint with a handler (actions.handlers)', () => {
  it('hands the Delete over: no confirmation, nothing deleted', async () => {
    const { svc, deleteFromServer } = svcWithWaypoints(true, Promise.resolve());
    const showConfirm = vi.fn();
    (svc as unknown as { app: Record<string, unknown> }).app.showConfirm =
      showConfirm;
    const runResourceHandler = vi.fn(() => true);
    Object.defineProperty(svc, 'plotterExt', {
      value: {
        mayHandleResource: () => true,
        runResourceHandler,
        resourceHandler: () => undefined
      }
    });
    const site = { name: 'Molasses Reef' };
    (svc as unknown as { storedResource: unknown }).storedResource = async () =>
      site;

    await svc.deleteWaypoint('w1', [-80.37, 25.14]);
    await settled();

    expect(runResourceHandler).toHaveBeenCalledWith(
      'delete',
      'waypoints',
      'w1',
      site,
      [-80.37, 25.14]
    );
    expect(showConfirm).not.toHaveBeenCalled();
    expect(deleteFromServer).not.toHaveBeenCalled();
  });

  it('leaves an attached note whose Delete an extension handles', async () => {
    const { svc, deleteFromServer } = svcWithWaypoints(true, Promise.resolve());
    (svc as unknown as { app: Record<string, unknown> }).app.showConfirm = () =>
      of({ ok: true, checked: true });
    (svc as unknown as { fetchRelatedNotes: unknown }).fetchRelatedNotes =
      async () => [
        ['n1', { name: 'mine' }],
        ['n2', { name: 'theirs' }]
      ];
    Object.defineProperty(svc, 'plotterExt', {
      value: {
        mayHandleResource: () => true,
        runResourceHandler: () => false,
        resourceHandler: (_c: string, _t: string, id: string) =>
          id === 'n2' ? {} : undefined
      }
    });

    await svc.deleteWaypoint('w1');
    await settled();

    expect(deleteFromServer).toHaveBeenCalledWith('notes', 'n1');
    expect(deleteFromServer).not.toHaveBeenCalledWith('notes', 'n2');
  });
});

describe('a Delete the host cannot check for a handler', () => {
  it('stops with the error when the resource cannot be read', async () => {
    const { svc, deleteFromServer, parseHttpErrorResponse } = svcWithWaypoints(
      true,
      Promise.resolve()
    );
    const showConfirm = vi.fn();
    (svc as unknown as { app: Record<string, unknown> }).app.showConfirm =
      showConfirm;
    Object.defineProperty(svc, 'plotterExt', {
      value: {
        mayHandleResource: () => true,
        runResourceHandler: () => false,
        resourceHandler: () => undefined
      }
    });
    (svc as unknown as { storedResource: unknown }).storedResource = () =>
      Promise.reject(new Error('offline'));

    await svc.deleteWaypoint('w1');
    await settled();

    expect(parseHttpErrorResponse).toHaveBeenCalledOnce();
    expect(showConfirm).not.toHaveBeenCalled();
    expect(deleteFromServer).not.toHaveBeenCalled();
  });

  it('does not read it when no extension handles Delete for the kind', async () => {
    const { svc, deleteFromServer, parseHttpErrorResponse } = svcWithWaypoints(
      true,
      Promise.resolve()
    );
    const storedResource = vi.fn(() => Promise.reject(new Error('offline')));
    (svc as unknown as { storedResource: unknown }).storedResource =
      storedResource;

    await svc.deleteWaypoint('w1');
    await settled();

    expect(storedResource).not.toHaveBeenCalled();
    expect(parseHttpErrorResponse).not.toHaveBeenCalled();
    expect(deleteFromServer).toHaveBeenCalledWith('waypoints', 'w1');
  });
});

describe('a handled note Delete from the related-notes list', () => {
  it('forgets the list, so a later note dialog does not reopen it', async () => {
    const { svc } = svcWithWaypoints(true, Promise.resolve());
    Object.defineProperty(svc, 'plotterExt', {
      value: {
        mayHandleResource: () => true,
        runResourceHandler: () => true,
        resourceHandler: () => undefined
      }
    });
    const s = svc as unknown as { reOpen: unknown };
    s.reOpen = { key: 'waypoint', value: 'w1' };

    await svc.deleteNote('n1');

    expect(s.reOpen).toEqual({ key: null, value: null });
  });
});
