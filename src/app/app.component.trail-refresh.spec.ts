import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppComponent } from './app.component';
import { SKSTREAM_MODE } from './modules';
import { Position } from './types';

// processTrail() runs on the 5 s timer and for every trail the server sends.
// An empty trail used to be answered with another request, so a server with
// nothing recorded was asked again as fast as it could reply (#1643).
// Exercised on a bare prototype instance, as in the trail-return spec.
describe('AppComponent — refreshing the server trail', () => {
  const at = (n: number): Position => [n / 1000, 0];
  const points = (count: number) =>
    Array.from({ length: count }, (_, i) => at(i + 1));

  const TICK = 5000;
  const TICKS_PER_REFRESH = 60;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const component = (
    trail: Position[],
    position: Position | null,
    mode = SKSTREAM_MODE.REALTIME,
    trailRefreshed = { at: Date.now(), position }
  ) => {
    const cmp = Object.create(AppComponent.prototype);
    cmp.mode = mode;
    cmp.trailRefreshed = trailRefreshed;
    cmp.app = {
      config: { vessels: { trail: true } },
      data: {
        serverTrail: true,
        vessels: { showSelf: true, self: { position } }
      },
      db: { saveTrail: vi.fn() },
      selfTrail: signal(trail),
      selfTrailFromServer: signal([]),
      selfTrailTimed: signal(null),
      serverTrailWanted: () => true,
      stampTrailPoint: vi.fn()
    };
    cmp.stream = { requestTrailFromServer: vi.fn() };
    return {
      timerTicks: (count: number) => {
        for (let i = 0; i < count; i++) {
          vi.advanceTimersByTime(TICK);
          cmp.processTrail();
        }
      },
      reply: (data: Position[][]) =>
        cmp.handleTrailUpdate({ action: 'get', mode: 'trail', data }),
      moveTo: (p: Position) => (cmp.app.data.vessels.self.position = p),
      trail: () => cmp.app.selfTrail() as Position[],
      request: cmp.stream.requestTrailFromServer as ReturnType<typeof vi.fn>
    };
  };

  it('does not answer an empty trail with another request, without a position', () => {
    const cmp = component([], null);
    cmp.reply([]);
    expect(cmp.request).not.toHaveBeenCalled();
  });

  it('does not answer an empty trail with another request, at 60 points', () => {
    const cmp = component(points(60), at(60));
    cmp.reply([]);
    expect(cmp.request).not.toHaveBeenCalled();
  });

  it('counts the first reply as a refresh, with no local trail yet', () => {
    // as at startup: never refreshed, and the reply comes before a timer tick
    [[], [[at(1), at(2)]]].forEach((reply) => {
      const cmp = component([], at(3), SKSTREAM_MODE.REALTIME, {
        at: 0,
        position: null
      });
      cmp.reply(reply);
      cmp.timerTicks(1);
      expect(cmp.request).not.toHaveBeenCalled();
    });
  });

  it('does not request from the timer while the vessel stays put', () => {
    [component([], null), component(points(60), at(60))].forEach((cmp) => {
      cmp.timerTicks(3 * TICKS_PER_REFRESH);
      expect(cmp.request).not.toHaveBeenCalled();
    });
  });

  it('requests the recent trail every 5 minutes under way, however many points were added', () => {
    // the length never lands on a round number and the timer adds no point
    // itself, as when each vessel update adds one
    const cmp = component(points(7), at(7));
    cmp.reply([]);
    cmp.moveTo(at(8));
    cmp.timerTicks(TICKS_PER_REFRESH - 1);
    expect(cmp.request).not.toHaveBeenCalled();
    cmp.timerTicks(1);
    expect(cmp.request).toHaveBeenCalledExactlyOnceWith(true);

    // still nothing recorded: asked again 5 minutes on, not before
    cmp.reply([]);
    cmp.moveTo(at(9));
    cmp.timerTicks(TICKS_PER_REFRESH - 1);
    expect(cmp.request).toHaveBeenCalledOnce();
    cmp.timerTicks(1);
    expect(cmp.request).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a request the server is slow to answer', () => {
    const cmp = component(points(7), at(7));
    cmp.moveTo(at(8));
    cmp.timerTicks(TICKS_PER_REFRESH + 10);
    expect(cmp.request).toHaveBeenCalledOnce();
  });

  it('does not refresh from the timer during history playback', () => {
    const cmp = component(points(7), at(7), SKSTREAM_MODE.PLAYBACK);
    cmp.moveTo(at(8));
    cmp.timerTicks(2 * TICKS_PER_REFRESH);
    expect(cmp.request).not.toHaveBeenCalled();
  });

  it('carries on from the last point of a trail the server does have', () => {
    const cmp = component(points(60), at(60));
    cmp.reply([[at(58), at(59)]]);
    expect(cmp.trail()).toEqual([at(59)]);
    expect(cmp.request).not.toHaveBeenCalled();
  });
});
