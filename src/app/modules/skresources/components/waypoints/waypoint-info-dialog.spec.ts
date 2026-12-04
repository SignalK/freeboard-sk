import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it, vi } from 'vitest';

import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  findTemplate,
  mergeTemplates
} from '../../templates/resource-templates';
import { WaypointInfoDialog } from './waypoint-info-dialog';

/**
 * The read-only Waypoint Details dialog shows what the info panel shows,
 * and offers Edit unless the waypoint is read only (#1468).
 */
const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: { fuel: { type: 'string', title: 'Fuel' } }
  },
  views: { detail: { text: '| | |\n|---|---|\n| Fuel | {{fuel}} |' } }
};

function render(readOnly = false, description = 'Call *ahead*') {
  const close = vi.fn();
  const templates = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina])
  );
  TestBed.configureTestingModule({
    imports: [WaypointInfoDialog],
    providers: [
      provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          waypoint: new SKWaypoint({
            name: 'Boot Key',
            description,
            type: 'custom:marina',
            feature: {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [-81.1, 24.7] },
              properties: { fuel: 'diesel', ...(readOnly ? { readOnly } : {}) }
            }
          } as never)
        }
      },
      {
        provide: ResourceTemplatesService,
        useValue: {
          waypointTemplate: (t?: string) => findTemplate(templates(), t),
          formatNumber: (v: number) => String(v),
          viewFormatters: {}
        }
      }
    ]
  });
  const fixture = TestBed.createComponent(WaypointInfoDialog);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(label)
    );
  return { el, close, button };
}

describe('WaypointInfoDialog', () => {
  it('shows the waypoint as the info panel does', () => {
    const { el } = render();
    expect(el.textContent).toContain('Marina');
    expect(el.querySelector('.wpt-name')?.textContent).toContain('Boot Key');
    expect(el.querySelector('.wpt-description em')?.textContent).toBe('ahead');
    expect(
      Array.from(el.querySelectorAll('.wpt-view td')).map((d) =>
        d.textContent?.trim()
      )
    ).toEqual(['Fuel', 'diesel']);
  });

  it('hands over to the edit dialog on Edit', () => {
    const { button, close } = render();
    button('EDIT')?.click();
    expect(close).toHaveBeenCalledExactlyOnceWith('edit');
  });

  it('closes without editing on Close', () => {
    const { button, close } = render();
    button('CLOSE')?.click();
    expect(close).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('offers no Edit for a read-only waypoint', () => {
    const { button } = render(true);
    expect(button('EDIT')).toBeUndefined();
    expect(button('CLOSE')).toBeDefined();
  });
});
