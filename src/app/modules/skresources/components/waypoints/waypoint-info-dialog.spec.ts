import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it, vi } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { CourseService } from 'src/app/modules/course';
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

function render(
  readOnly = false,
  description = 'Call *ahead*',
  template: ResourceTemplate = marina,
  $source?: string,
  opts: { canMove?: boolean; active?: string; noteCount?: number } = {
    canMove: true
  }
) {
  const close = vi.fn();
  const course = { navigateToWaypoint: vi.fn(), clearCourse: vi.fn() };
  const templates = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [template])
  );
  TestBed.configureTestingModule({
    imports: [WaypointInfoDialog],
    providers: [
      provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: AppFacade,
        useValue: {
          config: { units: { positionFormat: 'XY' } },
          data: { activeWaypoint: opts.active ?? null }
        }
      },
      { provide: CourseService, useValue: course },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          id: 'w1',
          canMove: opts.canMove,
          ...(opts.noteCount !== undefined
            ? { noteCount: Promise.resolve(opts.noteCount) }
            : {}),
          waypoint: new SKWaypoint({
            name: 'Boot Key',
            description,
            type: 'custom:marina',
            ...($source ? { $source } : {}),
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
  return { el, close, button, course, fixture };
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

  it('offers no Edit, Move or Delete for a read-only waypoint', () => {
    const { button } = render(true);
    expect(button('EDIT')).toBeUndefined();
    expect(button('MOVE')).toBeUndefined();
    expect(button('DELETE')).toBeUndefined();
    expect(button('GO TO')).toBeDefined();
    expect(button('NOTES')).toBeDefined();
    expect(button('CLOSE')).toBeDefined();
  });

  it('hands over Notes and Delete', () => {
    for (const action of ['NOTES', 'DELETE']) {
      TestBed.resetTestingModule();
      const { button, close } = render();
      button(action)?.click();
      expect(close).toHaveBeenCalledExactlyOnceWith(action.toLowerCase());
    }
  });

  it('cannot delete the waypoint being navigated to', () => {
    const { button } = render(false, '', marina, undefined, {
      canMove: true,
      active: 'w1'
    });
    expect(button('DELETE')?.disabled).toBe(true);
  });

  it('hands over to the map Move', () => {
    const { button, close } = render();
    button('MOVE')?.click();
    expect(close).toHaveBeenCalledExactlyOnceWith('move');
  });

  it('offers no Move when it was not opened from the map', () => {
    const { button } = render(false, '', marina, undefined, {
      canMove: false
    });
    expect(button('MOVE')).toBeUndefined();
  });

  it('navigates to the waypoint and closes', () => {
    const { button, close, course } = render();
    button('GO TO')?.click();
    expect(course.navigateToWaypoint).toHaveBeenCalledExactlyOnceWith('w1');
    expect(close).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('stops navigating to the active waypoint', () => {
    const { button, close, course } = render(false, '', marina, undefined, {
      canMove: true,
      active: 'w1'
    });
    expect(button('GO TO')).toBeUndefined();
    button('STOP')?.click();
    expect(course.clearCourse).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('shows the position', () => {
    const { el } = render();
    expect(el.querySelector('.wpt-info-position')?.textContent).toMatch(
      /Lat:\s*24\.70000\s*Lon:\s*-81\.10000/
    );
  });

  it('falls back to the fields and shows the source without a view', () => {
    const { el } = render(false, '', { ...marina, views: undefined }, 'ac');
    expect(el.querySelector('.wpt-view')).toBeNull();
    expect(
      Array.from(el.querySelectorAll('.wpt-template-fields > div')).map((d) =>
        d.textContent?.trim()
      )
    ).toEqual(['Fuel', 'diesel', 'Source', 'ac']);
  });

  describe('note count on Notes', () => {
    const badge = async (noteCount?: number) => {
      const { button, fixture } = render(false, '', marina, undefined, {
        canMove: true,
        noteCount
      });
      await fixture.whenStable();
      fixture.detectChanges();
      const notes = button('NOTES')!;
      return {
        hidden: notes.classList.contains('mat-badge-hidden'),
        // Material's small badge is a dot: it hides the number.
        dot: notes.classList.contains('mat-badge-small'),
        text: notes.querySelector('.mat-badge-content')?.textContent?.trim()
      };
    };

    it('shows how many notes link to the waypoint', async () => {
      expect(await badge(3)).toEqual({ hidden: false, dot: false, text: '3' });
    });

    it('shows no badge without notes', async () => {
      expect((await badge(0)).hidden).toBe(true);
      TestBed.resetTestingModule();
      expect((await badge()).hidden).toBe(true);
    });
  });
});
