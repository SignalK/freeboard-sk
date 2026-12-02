import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it, vi } from 'vitest';

import { AppFacade } from '../../../../app.facade';
import { CourseService } from '../../../course';
import { SKWaypoint } from '../../resource-classes';
import { SKResourceService } from '../../resources.service';
import { SKResourceGroupService } from '../groups/groups.service';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  findTemplate,
  mergeTemplates
} from '../../templates/resource-templates';
import { WaypointPanel } from './waypoint-panel';

/**
 * The panel names a templated waypoint's template, lists its fields and
 * says where it came from. Plain and built-in waypoints show as before.
 */

const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: {
      fuel: { type: 'string', title: 'Fuel', enum: ['none', 'diesel'] },
      minDepth: {
        type: 'number',
        title: 'Minimum depth',
        'x-sk-category': 'depth'
      },
      pumpOut: { type: 'boolean', title: 'Pump out' },
      vhf: { type: 'string', title: 'VHF channel' }
    }
  }
};

function render(
  type: string,
  properties: Record<string, unknown>,
  $source?: string
) {
  const waypoints = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina])
  );
  TestBed.configureTestingModule({
    imports: [WaypointPanel],
    providers: [
      provideNoopAnimations(),
      {
        provide: AppFacade,
        useValue: {
          config: { units: { positionFormat: 'XY' } },
          data: { activeWaypoint: null },
          featureFlags: () => ({})
        }
      },
      {
        provide: ResourceTemplatesService,
        useValue: {
          waypointTemplate: (t?: string) => findTemplate(waypoints(), t),
          // The funnel's job; a stand-in that marks what went through it.
          formatNumber: (v: number) => `${v}<u>`
        }
      },
      {
        provide: SKResourceService,
        useValue: { getRelatedNotes: vi.fn(async () => []) }
      },
      {
        provide: SKResourceGroupService,
        useValue: { with: vi.fn(async () => []) }
      },
      { provide: CourseService, useValue: {} },
      { provide: MatDialog, useValue: {} }
    ]
  });
  const fixture = TestBed.createComponent(WaypointPanel);
  const w = new SKWaypoint({
    name: 'Boot Key',
    type,
    feature: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-81.09, 24.7] },
      properties
    },
    ...($source ? { $source } : {})
  } as never);
  fixture.componentRef.setInput('waypoint', w);
  fixture.componentRef.setInput('id', 'abc');
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const fieldRows = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('.wpt-template-fields > div')).map((d) =>
    d.textContent?.trim()
  );

describe('waypoint panel templates', () => {
  it('names the template and lists the fields with values, plus the source', () => {
    const el = render(
      'custom:marina',
      { fuel: 'diesel', minDepth: 2.1, pumpOut: true, skIcon: 'marina' },
      'signalk-activecaptain-resources'
    );
    expect(el.textContent).toContain('Marina');
    expect(el.textContent).not.toContain('custom:marina');
    expect(fieldRows(el)).toEqual([
      'Fuel',
      'diesel',
      'Minimum depth',
      '2.1<u>',
      'Pump out',
      'Yes',
      'Source',
      'signalk-activecaptain-resources'
    ]);
  });

  it('shows a plain waypoint as before', () => {
    const el = render(
      'custom:unknown',
      { fuel: 'diesel' },
      'resources-provider'
    );
    expect(el.textContent).toContain('custom:unknown');
    expect(el.querySelector('.wpt-template-fields')).toBeNull();
  });

  it('shows a built-in template as before', () => {
    const el = render('pseudoaton', {}, 'resources-provider');
    expect(el.textContent).toContain('pseudoaton');
    expect(el.querySelector('.wpt-template-fields')).toBeNull();
  });
});
