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

/** What tapping an image opens. */
const dialogOpen = vi.fn();

/** The panel the last render() made, for its outputs. */
let lastPanel: WaypointPanel;

function render(
  type: string,
  properties: Record<string, unknown>,
  $source?: string,
  extra: {
    description?: string;
    template?: ResourceTemplate;
    canMove?: boolean;
  } = {}
) {
  const waypoints = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [extra.template ?? marina])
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
          formatNumber: (v: number) => `${v}<u>`,
          viewFormatters: { number: (v: number) => `${v}<u>` }
        }
      },
      {
        provide: SKResourceService,
        useValue: {
          getRelatedNotes: vi.fn(async () => []),
          canMoveWaypoint: () => extra.canMove ?? false
        }
      },
      {
        provide: SKResourceGroupService,
        useValue: { with: vi.fn(async () => []) }
      },
      { provide: CourseService, useValue: {} },
      { provide: MatDialog, useValue: { open: dialogOpen } }
    ]
  });
  const fixture = TestBed.createComponent(WaypointPanel);
  lastPanel = fixture.componentInstance;
  const w = new SKWaypoint({
    name: 'Boot Key',
    type,
    ...(extra.description !== undefined
      ? { description: extra.description }
      : {}),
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

describe('waypoint panel views and description', () => {
  const withViews = (detail?: string, format?: string): ResourceTemplate => ({
    ...marina,
    ...(detail !== undefined
      ? { views: { detail: { text: detail, ...(format ? { format } : {}) } } }
      : {})
  });
  const table =
    '| | |\n|---|---|\n{{#minDepth}}| Depth | {{minDepth}} |\n{{/minDepth}}| Fuel | {{fuel}} |';
  const bag = { fuel: 'diesel', minDepth: 2.1 };
  const cells = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.wpt-view td')).map((d) =>
      d.textContent?.trim()
    );
  /** The panel's details, in display order: description, view, fields. */
  const order = (el: HTMLElement) =>
    Array.from(
      el.querySelectorAll('.wpt-description, .wpt-view, .wpt-template-fields')
    ).map((e) => e.className.split(' ')[0]);

  it('shows the detail view in place of the fields, and keeps the source', () => {
    const el = render('custom:marina', bag, 'ac', {
      template: withViews(table)
    });
    expect(cells(el)).toEqual(['Depth', '2.1<u>', 'Fuel', 'diesel']);
    expect(fieldRows(el)).toEqual(['Source', 'ac']);
    expect(el.textContent).toContain('Boot Key');
  });

  it('shows the description before the view', () => {
    const el = render('custom:marina', bag, 'ac', {
      template: withViews(table),
      description: 'Call ahead on *16*'
    });
    expect(order(el)).toEqual([
      'wpt-description',
      'wpt-view',
      'wpt-template-fields'
    ]);
    expect(el.querySelector('.wpt-description em')?.textContent).toBe('16');
  });

  it('shows the description before the fields when there is no view', () => {
    const el = render('custom:marina', bag, undefined, {
      description: 'Call ahead'
    });
    expect(order(el)).toEqual(['wpt-description', 'wpt-template-fields']);
  });

  it('leaves the description to a view that prints it', () => {
    const el = render('custom:marina', bag, undefined, {
      template: withViews('Fuel: {{fuel}}\n\n{{{@description}}}'),
      description: 'Call *ahead*'
    });
    expect(el.querySelector('.wpt-description')).toBeNull();
    expect(el.querySelector('.wpt-view em')?.textContent).toBe('ahead');
  });

  it('shows nothing for a blank description', () => {
    for (const description of ['', '  \n\t ']) {
      TestBed.resetTestingModule();
      const el = render('custom:marina', bag, undefined, { description });
      expect(el.querySelector('.wpt-description')).toBeNull();
    }
  });

  it('shows the description of a plain waypoint', () => {
    const el = render('custom:unknown', {}, undefined, {
      description: 'Anchorage'
    });
    expect(el.querySelector('.wpt-description')?.textContent).toContain(
      'Anchorage'
    );
  });

  it('falls back to the fields, quietly, when the view does not render', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const template of [
        withViews('{{#fuel}}unclosed'),
        withViews('{{fuel}}', 'text/html')
      ]) {
        TestBed.resetTestingModule();
        const el = render('custom:marina', bag, undefined, { template });
        expect(el.querySelector('.wpt-view')).toBeNull();
        expect(fieldRows(el)).toEqual([
          'Fuel',
          'diesel',
          'Minimum depth',
          '2.1<u>'
        ]);
      }
      // The test bed has no icon registry; that complaint is not ours.
      const ours = errors.mock.calls.filter(
        (args) => !String(args[1]).includes('Error retrieving icon')
      );
      expect(ours).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it('renders every heading level in the description and the view', () => {
    const el = render('custom:marina', bag, undefined, {
      template: withViews('##### Five\n\n###### Six'),
      description: '##### Desc five\n\n###### Desc six'
    });
    expect(el.querySelector('.wpt-view h5')?.textContent).toBe('Five');
    expect(el.querySelector('.wpt-view h6')?.textContent).toBe('Six');
    expect(el.querySelector('.wpt-description h5')?.textContent).toBe(
      'Desc five'
    );
    expect(el.querySelector('.wpt-description h6')?.textContent).toBe(
      'Desc six'
    );
  });

  it('keeps raw HTML in a view sanitized', () => {
    const el = render('custom:marina', bag, undefined, {
      template: withViews('<img src="x" onerror="alert(1)"> {{fuel}}')
    });
    const img = el.querySelector('.wpt-view img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('onerror')).toBeNull();
  });
});

describe('waypoint panel Move', () => {
  const moveButton = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('MOVE')
    );

  it('offers Move after a click on the map, and emits it', () => {
    TestBed.resetTestingModule();
    const el = render('custom:marina', {}, undefined, { canMove: true });
    const moved: string[] = [];
    lastPanel.move.subscribe((id) => moved.push(id));
    const button = moveButton(el);
    expect(button?.disabled).toBe(false);
    button?.click();
    expect(moved).toEqual(['abc']);
  });

  it('offers no Move when opened from a list', () => {
    TestBed.resetTestingModule();
    const el = render('custom:marina', {}, undefined, { canMove: false });
    expect(moveButton(el)).toBeUndefined();
  });
});

describe('waypoint panel images', () => {
  it('opens an image in the description enlarged when tapped', () => {
    dialogOpen.mockClear();
    const el = render('custom:marina', {}, undefined, {
      description: '![Dock](https://example.com/dock.jpg)'
    });
    const img = el.querySelector<HTMLImageElement>('.wpt-description img');
    expect(img).not.toBeNull();
    img!.click();
    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(dialogOpen.mock.calls[0][1].data).toEqual({
      src: 'https://example.com/dock.jpg',
      alt: 'Dock'
    });
  });
});
