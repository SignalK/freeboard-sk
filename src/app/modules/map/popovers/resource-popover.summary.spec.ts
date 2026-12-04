import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { ResourceTemplatesService } from 'src/app/modules/skresources/templates/resource-templates.service';
import { ResourcePopoverComponent } from './resource-popover.component';

/**
 * A templated waypoint's popover shows its one-line summary under the title,
 * the same line as its list row (#1468). Other popovers show none.
 */
describe('ResourcePopoverComponent — waypoint summary line', () => {
  const wpt = (type: string) => ({
    name: 'Boot Key',
    type,
    description: '',
    feature: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-81.1, 24.7] },
      properties: {}
    }
  });

  function render(type: string, resource: unknown) {
    const templates = signal<unknown[]>([]);
    TestBed.configureTestingModule({
      imports: [ResourcePopoverComponent],
      providers: [
        {
          provide: AppFacade,
          useValue: {
            config: { units: { positionFormat: 'XY' } },
            data: {},
            useInfoPanel: () => true,
            formatValueForDisplay: (v: number) => String(v)
          }
        },
        {
          provide: ResourceTemplatesService,
          useValue: {
            waypointTemplates: templates,
            // Reads the signal, as the real service does through
            // waypointTemplate().
            waypointSummary: (w: { type?: string }) =>
              templates().length && w.type === 'custom:marina'
                ? 'Marina · ★ 4 · Diesel'
                : ''
          }
        }
      ]
    });
    const fixture = TestBed.createComponent(ResourcePopoverComponent);
    fixture.componentRef.setInput('type', type);
    fixture.componentRef.setInput('resource', ['abc', resource]);
    fixture.detectChanges();
    const summary = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('.popover-summary')
        ?.textContent?.trim();
    return { fixture, templates, summary };
  }

  it('shows the summary under the title, once the templates load', () => {
    const { fixture, templates, summary } = render(
      'waypoint',
      wpt('custom:marina')
    );
    expect(summary()).toBeUndefined();
    templates.set([{}]);
    fixture.detectChanges();
    expect(summary()).toBe('Marina · ★ 4 · Diesel');
  });

  it('shows nothing when the line is empty', () => {
    const { fixture, templates, summary } = render('waypoint', wpt('other'));
    templates.set([{}]);
    fixture.detectChanges();
    expect(summary()).toBeUndefined();
  });

  it('shows nothing on a popover that is not a waypoint', () => {
    const { fixture, templates, summary } = render('note', {
      ...wpt('custom:marina'),
      position: { latitude: 24.7, longitude: -81.1 }
    });
    templates.set([{}]);
    fixture.detectChanges();
    expect(summary()).toBeUndefined();
  });
});
