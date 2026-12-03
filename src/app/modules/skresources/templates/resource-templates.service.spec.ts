import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { SignalKClient } from 'signalk-client-angular';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppFacade } from 'src/app/app.facade';
import { ResourceTemplatesService } from './resource-templates.service';
import { templateFields } from './resource-templates';

/**
 * An override of a built-in may not require a field: Freeboard treats them
 * as optional and says so once per template (#1430).
 */
describe('ResourceTemplatesService, templates overriding a built-in', () => {
  const template = (id: string, required: string[]) => ({
    resourceType: 'waypoints',
    id,
    name: id,
    schema: {
      type: 'object',
      properties: { depth: { type: 'number' } },
      required
    }
  });

  function service(listing: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: { skApiVersion: 2, debug: vi.fn() }
        },
        {
          provide: SignalKClient,
          useValue: {
            api: { get: () => of(listing) },
            get: () => of({})
          }
        }
      ]
    });
    return TestBed.inject(ResourceTemplatesService);
  }

  afterEach(() => vi.restoreAllMocks());

  it('warns once that an override requires fields, and makes them optional', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const svc = service({
      'waypoints:waypoint': template('waypoint', ['depth'])
    });
    await svc.refresh();
    await svc.refresh();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('waypoints:waypoint');
    expect(warn.mock.calls[0][0]).toContain('depth');
    const override = svc.waypointTemplate('waypoint');
    expect(templateFields(override).map((f) => f.required)).toEqual([false]);
  });

  it("doesn't warn about a template that overrides nothing", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const svc = service({
      'waypoints:custom:marina': template('custom:marina', ['depth']),
      'waypoints:whale': template('whale', [])
    });
    await svc.refresh();
    expect(warn).not.toHaveBeenCalled();
    expect(
      templateFields(svc.waypointTemplate('custom:marina')).map(
        (f) => f.required
      )
    ).toEqual([true]);
  });
});
