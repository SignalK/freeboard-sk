import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { SKResourceService } from './resources.service';

/**
 * A provider can refuse a move (capability `actions.handlers`: Move stays with
 * the host and the provider enforces its rules on the write). The user is
 * told, and the chart shows the resource where the server has it, so the
 * cache is put back and republished for the layer to redraw.
 */
function svc<T>(cacheName: string, entries: Array<[string, T]>) {
  const s = Object.create(SKResourceService.prototype) as SKResourceService;
  const cache = signal(entries);
  const parseHttpErrorResponse = vi.fn();
  Object.assign(s as unknown as Record<string, unknown>, {
    app: { parseHttpErrorResponse },
    [cacheName]: cache,
    fromCache: (_c: string, id: string) => cache().find((e) => e[0] === id),
    putToServer: () => Promise.reject(new Error('refused'))
  });
  return { s, cache, parseHttpErrorResponse };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('a refused move', () => {
  it('puts a waypoint back where the server has it', async () => {
    const wpt = {
      position: { latitude: 25.1, longitude: -80.3 },
      feature: { geometry: { type: 'Point', coordinates: [-80.3, 25.1] } }
    };
    const { s, cache, parseHttpErrorResponse } = svc('waypointCacheSignal', [
      ['w1', wpt]
    ]);
    const before = cache();

    s.updateWaypointPosition('w1', [-80.5, 25.3]);
    await settled();

    expect(wpt.feature.geometry.coordinates).toEqual([-80.3, 25.1]);
    expect(wpt.position).toEqual({ latitude: 25.1, longitude: -80.3 });
    expect(cache()).not.toBe(before);
    expect(parseHttpErrorResponse).toHaveBeenCalledOnce();
  });

  it('puts a region back as the server has it', async () => {
    const ring = [
      [-80.1, 25.1],
      [-80.2, 25.1],
      [-80.2, 25.2],
      [-80.1, 25.1]
    ];
    const region = {
      feature: { geometry: { type: 'Polygon', coordinates: [ring] } }
    };
    const { s, cache, parseHttpErrorResponse } = svc('regionCacheSignal', [
      ['r1', region]
    ]);
    const before = cache();

    s.updateRegionCoords('r1', [ring.map(([x, y]) => [x - 1, y])]);
    await settled();

    expect(region.feature.geometry.coordinates).toEqual([ring]);
    expect(cache()).not.toBe(before);
    expect(parseHttpErrorResponse).toHaveBeenCalledOnce();
  });

  it('puts a note back where the server has it', async () => {
    const note = { href: '', position: { latitude: 25.1, longitude: -80.3 } };
    const { s, cache, parseHttpErrorResponse } = svc('noteCacheSignal', [
      ['n1', note]
    ]);
    const before = cache();

    await s.updateNotePosition('n1', [-80.5, 25.3]);

    expect(note.position).toEqual({ latitude: 25.1, longitude: -80.3 });
    expect(cache()).not.toBe(before);
    expect(parseHttpErrorResponse).toHaveBeenCalledOnce();
  });
});
