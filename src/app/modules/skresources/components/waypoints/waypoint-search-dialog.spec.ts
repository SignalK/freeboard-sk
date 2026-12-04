import { OverlayContainer } from '@angular/cdk/overlay';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  mergeTemplates
} from '../../templates/resource-templates';
import { FALLBACK_BASE_UNITS } from '../../templates/template-units';
import { WaypointSearch } from '../../templates/waypoint-search';
import { WaypointSearchService } from '../../templates/waypoint-search.service';
import { PlotterExtensionService } from '../../../plotterext/plotterext.service';
import {
  WaypointSearchDialog,
  WaypointSearchDialogResult
} from './waypoint-search-dialog';

const marina: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'custom:marina',
  name: 'Marina',
  schema: {
    type: 'object',
    properties: {
      vhf: { type: 'string', title: 'VHF' },
      fuel: { type: 'string', title: 'Fuel', enum: ['Diesel', 'Gas'] },
      diesel: { type: 'boolean', title: 'Diesel' },
      depth: { type: 'number', title: 'Depth', 'x-sk-category': 'depth' },
      slips: { type: 'integer', title: 'Slips' },
      constructor: { type: 'boolean', title: 'Under construction' }
    }
  }
};

const FOOT = 0.3048;

let templates: ReturnType<typeof signal<ResourceTemplate[]>>;

async function open(
  current: WaypointSearch | null = null,
  provided: ResourceTemplate[] = [marina]
) {
  const close = vi.fn<(r?: WaypointSearchDialogResult) => void>();
  templates = signal(mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, provided));
  TestBed.configureTestingModule({
    imports: [WaypointSearchDialog],
    providers: [
      provideNoopAnimations(),
      {
        provide: AppFacade,
        useValue: {
          config: {
            units: {
              speed: 'kn',
              temperature: 'C',
              distance: 'naut-mile',
              depth: 'foot',
              length: 'm'
            }
          }
        }
      },
      {
        provide: ResourceTemplatesService,
        useValue: {
          waypointTemplates: templates,
          baseUnits: signal(FALLBACK_BASE_UNITS)
        }
      },
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: PlotterExtensionService,
        useValue: { setHostResourceFilter: () => {} }
      },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          waypoints: [
            { type: 'custom:marina' },
            { type: 'custom:marina' },
            { type: 'custom:marina' }
          ],
          loadedByArea: false,
          total: 7,
          hasFix: true
        }
      }
    ]
  });
  TestBed.inject(WaypointSearchService).set(current);
  const fixture = TestBed.createComponent(WaypointSearchDialog);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, close };
}

/** The dialog's own members the specs drive, beyond the DOM. */
type Dialog = {
  selectTemplate(id: string): void;
  search(): void;
  clearForm(): void;
};

const host = (f: ComponentFixture<WaypointSearchDialog>) =>
  f.nativeElement as HTMLElement;

const dialog = (f: ComponentFixture<WaypointSearchDialog>) =>
  f.componentInstance as unknown as Dialog;

function type(
  f: ComponentFixture<WaypointSearchDialog>,
  selector: string,
  text: string
) {
  const input = host(f).querySelector(selector) as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  f.detectChanges();
}

async function chooseMarina(f: ComponentFixture<WaypointSearchDialog>) {
  dialog(f).selectTemplate('custom:marina');
  f.detectChanges();
  await f.whenStable();
}

describe('WaypointSearchDialog', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lists a template that is not user creatable (#1450)', async () => {
    const { fixture } = await open(null, [{ ...marina, userCreatable: false }]);
    const select = fixture.debugElement.query(
      By.css('mat-select[aria-label="Template"]')
    ).componentInstance as MatSelect;
    select.open();
    fixture.detectChanges();
    await fixture.whenStable();
    const names = Array.from(
      TestBed.inject(OverlayContainer)
        .getContainerElement()
        .querySelectorAll('mat-option')
    ).map((o) => o.textContent?.trim());
    expect(names).toContain('Marina (3)');
  });

  it('shows one row per field of the chosen template', async () => {
    const { fixture } = await open();
    const fieldRows = '[data-field]:not([data-field="distance"])';
    expect(host(fixture).querySelector(fieldRows)).toBeNull();
    await chooseMarina(fixture);
    const keys = Array.from(host(fixture).querySelectorAll(fieldRows)).map(
      (e) => e.getAttribute('data-field')
    );
    expect(keys).toEqual([
      'vhf',
      'fuel',
      'diesel',
      'depth',
      'slips',
      'constructor'
    ]);
    // A depth is entered in the user's unit; a whole number in its base.
    expect(
      host(fixture).querySelector('[data-field="depth"]')?.textContent
    ).toContain('ft');
  });

  it('builds a search from the rows, blank rows meaning any', async () => {
    const { fixture, close } = await open();
    await chooseMarina(fixture);
    type(fixture, 'input[data-field="vhf"]', ' 16 ');
    type(fixture, '[data-field="depth"] input[data-limit="min"]', '10');
    const yes = Array.from(
      host(fixture).querySelectorAll('[data-field="diesel"] button')
    ).find((b) => b.textContent?.trim() === 'Yes') as HTMLButtonElement;
    yes.click();
    fixture.detectChanges();

    dialog(fixture).search();
    const search = close.mock.calls[0][0]?.search;
    expect(search?.templateId).toBe('custom:marina');
    expect(search?.criteria).toEqual([
      { key: 'vhf', kind: 'text', contains: '16' },
      { key: 'diesel', kind: 'boolean', equals: true },
      { key: 'depth', kind: 'number', atLeast: expect.any(Number) }
    ]);
    // 10 ft entered, stored in metres.
    const depth = search?.criteria[2] as { atLeast: number };
    expect(depth.atLeast).toBeCloseTo(10 * FOOT, 9);
  });

  it('does not search while a limit is not a number', async () => {
    const { fixture, close } = await open();
    await chooseMarina(fixture);
    type(fixture, '[data-field="depth"] input[data-limit="min"]', 'deep');
    expect(host(fixture).textContent).toContain('Enter a number');
    dialog(fixture).search();
    expect(close).not.toHaveBeenCalled();
  });

  it('wants a whole number for an integer field', async () => {
    const { fixture, close } = await open();
    await chooseMarina(fixture);
    type(fixture, '[data-field="slips"] input[data-limit="max"]', '2.5');
    expect(host(fixture).textContent).toContain('Enter a whole number');
    dialog(fixture).search();
    expect(close).not.toHaveBeenCalled();
  });

  it('rejects a highest limit below the lowest', async () => {
    const { fixture, close } = await open();
    await chooseMarina(fixture);
    type(fixture, '[data-field="depth"] input[data-limit="min"]', '10');
    type(fixture, '[data-field="depth"] input[data-limit="max"]', '5');
    expect(host(fixture).textContent).toContain('Less than the lowest');
    dialog(fixture).search();
    expect(close).not.toHaveBeenCalled();
  });

  it('opens on the current search, its limits in the user unit', async () => {
    const { fixture } = await open({
      templateId: 'custom:marina',
      criteria: [{ key: 'depth', kind: 'number', atLeast: 3 * FOOT }]
    });
    const min = host(fixture).querySelector(
      '[data-field="depth"] input[data-limit="min"]'
    ) as HTMLInputElement;
    expect(min.value).toBe('3');
  });

  it('clears the search when searching with no template', async () => {
    const { fixture, close } = await open({
      templateId: 'custom:marina',
      criteria: []
    });
    dialog(fixture).clearForm();
    fixture.detectChanges();
    dialog(fixture).search();
    expect(close).toHaveBeenCalledExactlyOnceWith({ search: null });
  });

  it('searches by distance alone, any template, entered in the user unit', async () => {
    const { fixture, close } = await open();
    expect(host(fixture).textContent).toContain('Any template (7)');
    type(fixture, 'input[data-field="distance"]', '5');
    dialog(fixture).search();
    const search = close.mock.calls[0][0]?.search;
    expect(search?.templateId).toBeNull();
    expect(search?.criteria).toEqual([]);
    expect(search?.withinMetres).toBeCloseTo(5 * 1852, 6);
  });

  it('does not search while the distance is not a number', async () => {
    const { fixture, close } = await open();
    type(fixture, 'input[data-field="distance"]', 'far');
    expect(host(fixture).textContent).toContain('Enter a distance');
    dialog(fixture).search();
    expect(close).not.toHaveBeenCalled();
  });

  it('opens on the current distance in the user unit', async () => {
    const { fixture } = await open({
      templateId: null,
      criteria: [],
      withinMetres: 2 * 1852
    });
    const input = host(fixture).querySelector(
      'input[data-field="distance"]'
    ) as HTMLInputElement;
    expect(input.value).toBe('2');
  });

  it('counts each template against the templates there are now', async () => {
    const { fixture } = await open();
    const counts = () =>
      (
        fixture.componentInstance as unknown as {
          counts(): Map<string, number>;
        }
      ).counts();
    expect(counts().get('custom:marina')).toBe(3);
    // The list's refresh lands after the dialog opened: no marina template.
    templates.set(mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, []));
    expect(counts().get('custom:marina')).toBeUndefined();
    expect(counts().get('waypoint')).toBe(3);
  });

  it('keeps exact limits when reopened and searched unchanged', async () => {
    const { fixture, close } = await open({
      templateId: 'custom:marina',
      criteria: [{ key: 'depth', kind: 'number', atLeast: 1.23456789 }],
      withinMetres: 1234.56789
    });
    dialog(fixture).search();
    const search = close.mock.calls[0][0]?.search;
    expect(search?.criteria).toEqual([
      { key: 'depth', kind: 'number', atLeast: 1.23456789 }
    ]);
    expect(search?.withinMetres).toBe(1234.56789);
  });

  it('searches a template with a field named like an Object member', async () => {
    const { fixture, close } = await open();
    await chooseMarina(fixture);
    expect(() => dialog(fixture).search()).not.toThrow();
    expect(close.mock.calls[0][0]?.search?.criteria).toEqual([]);
  });

  it('forgets a reopened limit once another template is chosen', async () => {
    const { fixture, close } = await open({
      templateId: 'custom:marina',
      criteria: [{ key: 'depth', kind: 'number', atLeast: 10 * FOOT }]
    });
    templates.set(
      mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
        marina,
        {
          ...marina,
          id: 'custom:dock',
          name: 'Dock',
          schema: {
            type: 'object',
            properties: { depth: { type: 'number', title: 'Depth' } }
          }
        }
      ])
    );
    dialog(fixture).selectTemplate('custom:dock');
    fixture.detectChanges();
    await fixture.whenStable();
    // "10" is what the marina limit showed, but here it means 10 m.
    type(fixture, '[data-field="depth"] input[data-limit="min"]', '10');
    dialog(fixture).search();
    expect(close.mock.calls[0][0]?.search?.criteria).toEqual([
      { key: 'depth', kind: 'number', atLeast: 10 }
    ]);
  });
});
