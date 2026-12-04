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

/**
 * A templated waypoint's one-line summary, shared by the list row and the
 * map popover (#1468): the template's name, then its summary view as plain
 * text, or else its summary fields.
 */
describe('ResourceTemplatesService.waypointSummary', () => {
  const marina = (views?: Record<string, { text: string }>) => ({
    resourceType: 'waypoints',
    id: 'custom:marina',
    name: 'Marina',
    schema: {
      type: 'object',
      properties: { diesel: { type: 'boolean', title: 'Diesel' } }
    },
    summary: ['diesel'],
    ...(views ? { views } : {})
  });
  const wpt = (diesel: boolean, type = 'custom:marina') => ({
    name: 'Boot Key',
    type,
    feature: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-81.1, 24.7] },
      properties: { diesel }
    }
  });

  async function service(template: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppFacade,
          useValue: {
            skApiVersion: 2,
            debug: vi.fn(),
            config: { units: { positionFormat: 'XY' } },
            formatValueForDisplay: (v: number) => String(v)
          }
        },
        {
          provide: SignalKClient,
          useValue: {
            api: { get: () => of({ 'waypoints:custom:marina': template }) },
            get: () => of({})
          }
        }
      ]
    });
    const svc = TestBed.inject(ResourceTemplatesService);
    await svc.refresh();
    return svc;
  }

  it('comes from the summary view, as plain text', async () => {
    const svc = await service(
      marina({
        summary: {
          text: '**Fuel:** {{#diesel}}diesel{{/diesel}}{{^diesel}}none{{/diesel}}'
        }
      })
    );
    expect(svc.waypointSummary(wpt(true))).toBe('Marina · Fuel: diesel');
    expect(svc.waypointSummary(wpt(false))).toBe('Marina · Fuel: none');
  });

  it('falls back to the summary fields when the view does not render', async () => {
    const svc = await service(
      marina({ summary: { text: '{{#diesel}}unclosed' } })
    );
    expect(svc.waypointSummary(wpt(true))).toBe('Marina · Diesel');
    expect(svc.waypointSummary(wpt(false))).toBe('Marina');
  });

  it('is empty for a plain waypoint or a built-in template', async () => {
    const svc = await service(marina());
    expect(svc.waypointSummary(wpt(true, 'other'))).toBe('');
    expect(svc.waypointSummary(wpt(true, 'pseudoaton'))).toBe('');
    expect(svc.waypointSummary({})).toBe('');
  });
});
