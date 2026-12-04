import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { WaypointDialog } from './waypoint-dialog';
import { fromUtm } from 'src/app/lib/coord-entry';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  ResourceTemplate,
  findTemplate,
  mergeTemplates
} from '../../templates/resource-templates';
import { FALLBACK_BASE_UNITS } from '../../templates/template-units';
import { setSymbolRegistry } from 'src/app/modules/icons';

/**
 * The waypoint dialog takes a position in DD, DDM, DMS or UTM, and always
 * saves it as WGS84 decimal degrees.
 */

type Closed = {
  save: boolean;
  waypoint: {
    name: string;
    description: string;
    type: string;
    feature: {
      geometry: { coordinates: number[] };
      properties: Record<string, unknown>;
    };
  };
};

/** The registry as a provider-less server, or one publishing `provided`. */
function templatesStub(provided: ResourceTemplate[] = []) {
  const waypointTemplates = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, provided)
  );
  return {
    waypointTemplates,
    baseUnits: signal(FALLBACK_BASE_UNITS),
    refresh: vi.fn(async () => undefined),
    waypointTemplate: (type?: string) => findTemplate(waypointTemplates(), type)
  };
}

interface OpenOptions {
  templates?: ReturnType<typeof templatesStub>;
  properties?: Record<string, unknown>;
  description?: string;
}

async function open(
  coordinates: [number, number],
  positionFormat = 'XY',
  type = 'waypoint',
  options: OpenOptions = {}
) {
  const close = vi.fn<(r: Closed) => void>();
  const templates = options.templates ?? templatesStub();
  TestBed.configureTestingModule({
    imports: [WaypointDialog],
    providers: [
      provideNoopAnimations(),
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: AppFacade,
        useValue: {
          config: {
            units: {
              positionFormat,
              speed: 'kn',
              temperature: 'C',
              distance: 'naut-mile',
              depth: 'foot',
              length: 'm'
            }
          }
        }
      },
      { provide: ResourceTemplatesService, useValue: templates },
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          title: 'Waypoint',
          addMode: true,
          waypoint: {
            name: 'a waypoint',
            description: options.description ?? '',
            type,
            feature: {
              geometry: { type: 'Point', coordinates },
              properties: options.properties ?? {}
            }
          }
        }
      }
    ]
  });
  const fixture = TestBed.createComponent(WaypointDialog);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, close, templates };
}

const el = (f: ComponentFixture<WaypointDialog>) =>
  f.nativeElement as HTMLElement;

/** The editable position fields, in template order. */
const positionInputs = (f: ComponentFixture<WaypointDialog>) =>
  Array.from(
    el(f).querySelectorAll('._ap-wpt-coords input')
  ) as HTMLInputElement[];

/** Types `text` one key at a time over the field's content, as a user
 *  would after selecting it. */
function keys(
  f: ComponentFixture<WaypointDialog>,
  input: HTMLInputElement,
  text: string
) {
  input.focus();
  input.select(); // typing replaces what the field held
  for (const ch of text) {
    const from = input.selectionStart ?? input.value.length;
    const to = input.selectionEnd ?? from;
    input.value = input.value.slice(0, from) + ch + input.value.slice(to);
    input.setSelectionRange(from + 1, from + 1);
    input.dispatchEvent(
      new InputEvent('input', { inputType: 'insertText', data: ch })
    );
    f.detectChanges();
  }
}

function paste(
  f: ComponentFixture<WaypointDialog>,
  input: HTMLInputElement,
  value: string,
  inputType = 'insertFromPaste'
) {
  input.value = value;
  input.dispatchEvent(new InputEvent('input', { inputType, data: value }));
  input.dispatchEvent(new Event('blur'));
  f.detectChanges();
}

function type(
  f: ComponentFixture<WaypointDialog>,
  input: HTMLInputElement,
  value: string
) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  f.detectChanges();
}

/** The hemisphere shown by each list, latitude first. A list shows its
 *  value once its options exist, one change detection after the first. */
function hemispheres(f: ComponentFixture<WaypointDialog>) {
  f.detectChanges();
  return Array.from(el(f).querySelectorAll('._ap-wpt-hem mat-select')).map(
    (s) => s.textContent?.trim()
  );
}

/** Picks `option` in the `index`th list of the dialog. */
async function pick(
  f: ComponentFixture<WaypointDialog>,
  index: number,
  option: string
) {
  const lists = f.debugElement.queryAll(By.directive(MatSelect));
  lists[index].componentInstance.open();
  f.detectChanges();
  await f.whenStable();
  const item = Array.from(
    TestBed.inject(OverlayContainer)
      .getContainerElement()
      .querySelectorAll('mat-option')
  ).find((o) => o.textContent?.trim() === option) as HTMLElement;
  item.click();
  f.detectChanges();
  await f.whenStable();
}

/** The text each format chip shows. */
const LABEL = {
  DD: 'Latitude / Longitude',
  DDM: "DD° MM.MMM'",
  DMS: `DD° MM' SS.SS"`
};

async function choose(f: ComponentFixture<WaypointDialog>, label: string) {
  const btn = Array.from(
    el(f).querySelectorAll('._ap-wpt-position mat-chip-option button')
  ).find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  btn.click();
  f.detectChanges();
  await f.whenStable();
}

const saveButton = (f: ComponentFixture<WaypointDialog>) =>
  Array.from(el(f).querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'SAVE'
  ) as HTMLButtonElement;

const templateSelect = (f: ComponentFixture<WaypointDialog>) =>
  f.debugElement.query(By.css('mat-select[aria-label="Template"]'));

/** The template the dropdown shows. A list shows its value once its
 *  options exist, one change detection after the first. */
const selectedTemplate = (f: ComponentFixture<WaypointDialog>) => {
  f.detectChanges();
  return (templateSelect(f).nativeElement as HTMLElement)
    .querySelector('.mat-mdc-select-value-text')
    ?.textContent?.trim();
};

const overlayOptions = () =>
  Array.from(
    TestBed.inject(OverlayContainer)
      .getContainerElement()
      .querySelectorAll('mat-option')
  ) as HTMLElement[];

/** The templates the dropdown offers, in order. */
async function templateNames(f: ComponentFixture<WaypointDialog>) {
  const select = templateSelect(f).componentInstance as MatSelect;
  select.open();
  f.detectChanges();
  await f.whenStable();
  const names = overlayOptions().map((o) => o.textContent?.trim());
  select.close();
  f.detectChanges();
  await f.whenStable();
  return names;
}

async function pickTemplate(f: ComponentFixture<WaypointDialog>, name: string) {
  (templateSelect(f).componentInstance as MatSelect).open();
  f.detectChanges();
  await f.whenStable();
  overlayOptions()
    .find((o) => o.textContent?.trim() === name)
    ?.click();
  f.detectChanges();
  await f.whenStable();
}

/** The waypoint name field (the position group comes first in the form). */
const nameInput = (f: ComponentFixture<WaypointDialog>) =>
  Array.from(el(f).querySelectorAll('mat-form-field'))
    .find((m) => m.querySelector('mat-label')?.textContent?.trim() === 'Name')
    ?.querySelector('input') as HTMLInputElement;

function save(
  f: ComponentFixture<WaypointDialog>,
  close: Mock<(r: Closed) => void>
) {
  saveButton(f).click();
  const result = close.mock.calls.at(-1)?.[0] as Closed;
  expect(result.save).toBe(true);
  return result.waypoint.feature.geometry.coordinates;
}

describe('waypoint dialog position entry', () => {
  it('opens in the notation of the position display setting', async () => {
    const { fixture } = await open([-3.5, 47.6375], 'DMdH');
    const [lat, lon] = positionInputs(fixture);
    expect(lat.value).toBe(`47° 38.250'`);
    expect(lon.value).toBe(`3° 30.000'`);
    expect(hemispheres(fixture)).toEqual(['N', 'W']);
  });

  it('takes the hemisphere from its list', async () => {
    const { fixture, close } = await open([0, 0]);
    const [lat, lon] = positionInputs(fixture);
    type(fixture, lat, '47.6375');
    type(fixture, lon, '3.5');
    await pick(fixture, 0, 'S');
    await pick(fixture, 1, 'W');
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(-47.6375, 9);
    expect(x).toBeCloseTo(-3.5, 9);
  });

  it('converts a position pasted in another notation, hemisphere included', async () => {
    const { fixture, close } = await open([0, 0]);
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, `47° 38.25' S`);
    expect(lat.value).toBe('47.6375°');
    expect(hemispheres(fixture)[0]).toBe('S');
    expect(save(fixture, close)[1]).toBeCloseTo(-47.6375, 9);
  });

  it('converts a position dropped into the field', async () => {
    const { fixture, close } = await open([0, 0], 'DMdH');
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, `47° 38' 15" S`, 'insertFromDrop');
    expect(lat.value).toBe(`47° 38.250'`);
    expect(hemispheres(fixture)[0]).toBe('S');
    expect(save(fixture, close)[1]).toBeCloseTo(-47.6375, 9);
  });

  it('keeps the hemisphere of a pasted zero', async () => {
    const { fixture, close } = await open([0, 0]);
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, '0 S');
    expect(hemispheres(fixture)[0]).toBe('S');
    type(fixture, lat, '12');
    expect(save(fixture, close)[1]).toBe(-12);
  });

  it('refuses a hemisphere letter that does not belong to the axis', async () => {
    const { fixture } = await open([0, 0], 'DMdH');
    const [lat] = positionInputs(fixture);
    keys(fixture, lat, '2459.5E');
    expect(lat.value).toBe(`24° 59.5' E`);
    lat.dispatchEvent(new Event('blur')); // an error shows once touched
    fixture.detectChanges();
    expect(el(fixture).textContent).toContain('Not a valid latitude.');
    expect(saveButton(fixture).disabled).toBe(true);
  });

  it('keeps the full precision when only the hemisphere changes', async () => {
    const { fixture, close } = await open([-3.123456789, 47.987654321], 'DMdH');
    await pick(fixture, 0, 'S');
    await pick(fixture, 1, 'E');
    expect(save(fixture, close)).toEqual([3.123456789, -47.987654321]);
  });

  it('leaves the text alone on a forward Delete over a mark', async () => {
    const { fixture } = await open([0, 47.6375], 'DMdH');
    const [lat] = positionInputs(fixture);
    lat.focus();
    lat.value = `47 38.250'`; // the browser removed the degree mark
    lat.setSelectionRange(2, 2);
    lat.dispatchEvent(
      new InputEvent('input', { inputType: 'deleteContentForward' })
    );
    fixture.detectChanges();
    expect(lat.value).toBe(`47° 38.250'`);
  });

  it('moves the list to a hemisphere letter typed after the value', async () => {
    const { fixture, close } = await open([0, 0]);
    const [lat] = positionInputs(fixture);
    type(fixture, lat, '47.6375 S');
    expect(lat.value).toBe('47.6375°');
    expect(hemispheres(fixture)[0]).toBe('S');
    await pick(fixture, 0, 'N');
    expect(save(fixture, close)[1]).toBeCloseTo(47.6375, 9);
  });

  it('adds the marks by itself: digits are enough', async () => {
    const { fixture, close } = await open([0, 0], 'DMdH');
    const [lat, lon] = positionInputs(fixture);
    keys(fixture, lat, '4738250');
    keys(fixture, lon, '00330');
    expect(lat.value).toBe(`47° 38.250'`);
    expect(lon.value).toBe(`003° 30'`);
    await pick(fixture, 1, 'W');
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(47.6375, 9);
    expect(x).toBeCloseTo(-3.5, 9);
  });

  it('writes a short entry out in full on leaving the field', async () => {
    const { fixture } = await open([0, 0], 'DMdH');
    const [lat] = positionInputs(fixture);
    type(fixture, lat, '55');
    expect(lat.value).toBe(`55° 00.000'`);
  });

  it('saves the original position untouched when only the format changes', async () => {
    const original: [number, number] = [-3.123456789, 47.987654321];
    const { fixture, close } = await open(original);
    await choose(fixture, LABEL.DMS);
    await choose(fixture, 'UTM');
    await choose(fixture, LABEL.DDM);
    expect(save(fixture, close)).toEqual(original);
  });

  it('saves typed degrees, minutes and seconds as decimal degrees', async () => {
    const { fixture, close } = await open([0, 0]);
    await choose(fixture, LABEL.DMS);
    const [lat, lon] = positionInputs(fixture);
    type(fixture, lat, `47° 38' 15" S`);
    type(fixture, lon, `003° 30' 00" W`);
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(-47.6375, 9);
    expect(x).toBeCloseTo(-3.5, 9);
  });

  it('saves a UTM entry as WGS84 lon/lat', async () => {
    const { fixture, close } = await open([0, 0]);
    await choose(fixture, 'UTM');
    const [zone, easting, northing] = positionInputs(fixture);
    type(fixture, zone, '31');
    type(fixture, easting, '448252');
    type(fixture, northing, '5411955');
    const [x, y] = save(fixture, close);
    expect(x).toBeCloseTo(2.2945, 4);
    expect(y).toBeCloseTo(48.8584, 4);
  });

  it('saves a southern UTM entry with a negative latitude', async () => {
    const { fixture, close } = await open([0, 0]);
    await choose(fixture, 'UTM');
    fixture.debugElement
      .query(By.directive(MatSelect))
      .componentInstance.open();
    fixture.detectChanges();
    await fixture.whenStable();
    const south = Array.from(
      TestBed.inject(OverlayContainer)
        .getContainerElement()
        .querySelectorAll('mat-option')
    ).find((o) => o.textContent?.trim() === 'S') as HTMLElement;
    south.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const [zone, easting, northing] = positionInputs(fixture);
    type(fixture, zone, '56');
    type(fixture, easting, '334901');
    type(fixture, northing, '6252289');
    const expected = fromUtm({
      zone: 56,
      hemisphere: 'S',
      easting: 334901,
      northing: 6252289
    });
    const [x, y] = save(fixture, close);
    expect(y).toBeLessThan(0);
    expect([x, y]).toEqual(expected);
  });

  it('disables SAVE when the UTM zone is out of range', async () => {
    const { fixture } = await open([0, 0]);
    await choose(fixture, 'UTM');
    const [zone] = positionInputs(fixture);
    type(fixture, zone, '61');
    expect(saveButton(fixture).disabled).toBe(true);
    expect(
      el(fixture).querySelector('._ap-wpt-error[role="alert"]')?.textContent
    ).toContain('Not a valid UTM position');
    type(fixture, zone, '31');
    expect(saveButton(fixture).disabled).toBe(false);
  });

  it('disables SAVE while a coordinate is not valid', async () => {
    const { fixture } = await open([0, 0]);
    const [lat] = positionInputs(fixture);
    type(fixture, lat, '95');
    expect(saveButton(fixture).disabled).toBe(true);
    expect(el(fixture).textContent).toContain('Not a valid latitude.');
    type(fixture, lat, '45 N');
    expect(saveButton(fixture).disabled).toBe(false);
  });

  it('keeps the active format when its chip is clicked again', async () => {
    const { fixture } = await open([-3.5, 47.6375], 'DMdH');
    await choose(fixture, LABEL.DDM);
    const [lat] = positionInputs(fixture);
    expect(lat.value).toBe(`47° 38.250'`);
    const selected = el(fixture).querySelectorAll(
      '._ap-wpt-position mat-chip-option.mat-mdc-chip-selected'
    );
    expect(Array.from(selected).map((c) => c.textContent?.trim())).toEqual([
      LABEL.DDM
    ]);
  });

  it('can save a position on the UTM band limit', async () => {
    const { fixture } = await open([-179.5, 84]);
    await choose(fixture, 'UTM');
    expect(saveButton(fixture).disabled).toBe(false);
  });

  it('explains that UTM does not cover polar positions', async () => {
    const { fixture } = await open([10, 85]);
    await choose(fixture, 'UTM');
    expect(el(fixture).textContent).toContain('UTM covers 80°S to 84°N only');
    expect(saveButton(fixture).disabled).toBe(true);
  });

  it('shows both the coverage hint and an invalid UTM entry', async () => {
    const { fixture } = await open([10, 85]);
    await choose(fixture, 'UTM');
    const [zone] = positionInputs(fixture);
    type(fixture, zone, '61');
    const alerts = Array.from(
      el(fixture).querySelectorAll('._ap-wpt-error[role="alert"]')
    ).map((a) => a.textContent ?? '');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toContain('UTM covers 80°S to 84°N only');
    expect(alerts[1]).toContain('Not a valid UTM position');
  });

  it('keeps telling the user to switch format while they edit a polar UTM', async () => {
    const { fixture } = await open([10, 85]);
    await choose(fixture, 'UTM');
    const [zone] = positionInputs(fixture);
    type(fixture, zone, '33');
    const alert = el(fixture).querySelector('._ap-wpt-error[role="alert"]');
    expect(alert?.textContent).toContain('UTM covers 80°S to 84°N only');
  });
});

/**
 * The waypoint's `type` may be a value Freeboard doesn't know, written by
 * another app (a Structured Resources template id such as `custom:marina`).
 * The dialog shows it under a category but saves it unchanged unless the user
 * picks a different category.
 */
describe('waypoint dialog type', () => {
  function saved(
    f: ComponentFixture<WaypointDialog>,
    close: Mock<(r: Closed) => void>
  ) {
    saveButton(f).click();
    const result = close.mock.calls.at(-1)?.[0] as Closed;
    expect(result.save).toBe(true);
    return result.waypoint;
  }

  async function rename(f: ComponentFixture<WaypointDialog>, name: string) {
    const input = nameInput(f);
    input.value = name;
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    await f.whenStable();
  }

  it.each(['custom:marina', 'MyApp:Dive-Site'])(
    'keeps an unrecognised type %s when only the name is edited',
    async (type) => {
      const { fixture, close } = await open([10, 20], 'XY', type);
      expect(selectedTemplate(fixture)).toBe('Waypoint (legacy)');
      await rename(fixture, 'Renamed');
      const w = saved(fixture, close);
      expect(w.name).toBe('Renamed');
      expect(w.type).toBe(type);
    }
  );

  it('shows a legacy pseudoAtoN as Pseudo AtoN and saves it unchanged', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'pseudoAtoN');
    expect(selectedTemplate(fixture)).toBe('Pseudo AtoN (legacy)');
    expect(saved(fixture, close).type).toBe('pseudoAtoN');
  });

  it('sets the type to the category the user picks', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'custom:marina');
    await pickTemplate(fixture, 'Sightings (legacy)');
    expect(saved(fixture, close).type).toBe('whale');
  });

  it('gives a waypoint with no type the category shown', async () => {
    const { fixture, close } = await open([10, 20], 'XY', '');
    expect(saved(fixture, close).type).toBe('waypoint');
  });
});

/**
 * Resource templates (SignalK/signalk-server#3407, waypoint profile #3077):
 * the template picker, its icon rules, and the Details section generated
 * from the template's schema.
 */
describe('waypoint dialog templates', () => {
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
          'x-sk-category': 'depth',
          minimum: 0
        },
        pumpOut: { type: 'boolean', title: 'Pump out' },
        score: { type: 'number', title: 'Score', readOnly: true },
        address: { type: 'object' }
      },
      required: ['fuel']
    },
    icon: 'marina',
    icons: ['marina', 'fuel']
  };

  const withIcons = (
    id: string,
    icon: string,
    icons?: string[]
  ): ResourceTemplate => ({
    resourceType: 'waypoints',
    id,
    name: id,
    schema: { type: 'object', properties: {} },
    icon,
    ...(icons ? { icons } : {})
  });

  const detailLabels = (f: ComponentFixture<WaypointDialog>) =>
    Array.from(el(f).querySelectorAll('._ap-wpt-details mat-label')).map((l) =>
      l.textContent?.trim()
    );

  const field = (f: ComponentFixture<WaypointDialog>, key: string) =>
    el(f).querySelector(`input[data-field="${key}"]`) as HTMLInputElement;

  const iconSelect = (f: ComponentFixture<WaypointDialog>) =>
    f.debugElement.query(By.css('mat-select[aria-label="Icon"]'));

  /** The icons the Icon dropdown offers, in order. */
  async function icons(f: ComponentFixture<WaypointDialog>) {
    const select = iconSelect(f).componentInstance as MatSelect;
    select.open();
    f.detectChanges();
    await f.whenStable();
    const refs = overlayOptions().map((o) => o.getAttribute('data-icon'));
    select.close();
    f.detectChanges();
    await f.whenStable();
    return refs;
  }

  /** The icon the closed Icon dropdown shows. */
  const selectedIcon = (f: ComponentFixture<WaypointDialog>) => {
    f.detectChanges();
    return (iconSelect(f).nativeElement as HTMLElement)
      .querySelector('[data-icon]')
      ?.getAttribute('data-icon');
  };

  async function clickIcon(f: ComponentFixture<WaypointDialog>, ref: string) {
    (iconSelect(f).componentInstance as MatSelect).open();
    f.detectChanges();
    await f.whenStable();
    overlayOptions()
      .find((o) => o.getAttribute('data-icon') === ref)
      ?.click();
    f.detectChanges();
    await f.whenStable();
  }

  function saved(
    f: ComponentFixture<WaypointDialog>,
    close: Mock<(r: Closed) => void>
  ) {
    saveButton(f).click();
    const result = close.mock.calls.at(-1)?.[0] as Closed;
    expect(result.save).toBe(true);
    return result.waypoint;
  }

  afterEach(() => setSymbolRegistry(null));

  it('offers only the built-ins, with no Details, when no provider is installed', async () => {
    const { fixture, templates } = await open([10, 20]);
    expect(templates.refresh).toHaveBeenCalled();
    expect(await templateNames(fixture)).toEqual([
      'Alarms (legacy)',
      'Pseudo AtoN (legacy)',
      'Sightings (legacy)',
      'Start Boat (legacy)',
      'Start Pin (legacy)',
      'Waypoint (legacy)'
    ]);
    expect(el(fixture).querySelector('._ap-wpt-details')).toBeNull();
  });

  it("offers a provider's template, and shows its fields once picked", async () => {
    const { fixture } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([marina])
    });
    // The legacy built-ins first, then the provider's, right after the
    // default "Waypoint (legacy)".
    expect((await templateNames(fixture)).slice(-2)).toEqual([
      'Waypoint (legacy)',
      'Marina'
    ]);
    await pickTemplate(fixture, 'Marina');
    expect(selectedTemplate(fixture)).toBe('Marina');
    expect(detailLabels(fixture)).toEqual(['Fuel', 'Minimum depth', 'Score']);
    expect(
      el(fixture).querySelector('._ap-wpt-details')?.textContent
    ).toContain('Pump out');
  });

  it('saves the template id, the fields flat, and the template icon', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([marina])
    });
    await pickTemplate(fixture, 'Marina');
    // Fuel is required.
    expect(saveButton(fixture).disabled).toBe(true);
    await pick(fixture, 4, 'diesel'); // after hemispheres, template and icon
    type(fixture, field(fixture, 'minDepth'), '10');
    expect(saveButton(fixture).disabled).toBe(false);

    const w = saved(fixture, close);
    expect(w.type).toBe('custom:marina');
    expect(w.feature.properties.fuel).toBe('diesel');
    expect(w.feature.properties.minDepth).toBeCloseTo(3.048, 9); // 10 ft
    expect(w.feature.properties.skIcon).toBe('marina');
  });

  it('shows a stored depth in the user unit and keeps every other key', async () => {
    const properties = {
      fuel: 'diesel',
      minDepth: 2.1,
      score: 4,
      skIcon: 'fuel',
      'ac:reviewScore': 4.5,
      address: { city: 'Marathon' }
    };
    const { fixture, close } = await open([10, 20], 'XY', 'custom:marina', {
      templates: templatesStub([marina]),
      properties: structuredClone(properties)
    });
    expect(selectedTemplate(fixture)).toBe('Marina');
    expect(field(fixture, 'minDepth').value).toBe('6.89');
    expect(
      field(fixture, 'minDepth').closest('mat-form-field')?.textContent
    ).toContain('ft');
    expect(field(fixture, 'score').readOnly).toBe(true);

    const w = saved(fixture, close);
    expect(w.type).toBe('custom:marina');
    expect(w.feature.properties).toEqual(properties);
  });

  it('picks up a template that arrives after the dialog opened', async () => {
    const templates = templatesStub();
    const { fixture, close } = await open([10, 20], 'XY', 'custom:marina', {
      templates,
      properties: { fuel: 'diesel' }
    });
    expect(selectedTemplate(fixture)).toBe('Waypoint (legacy)');
    templates.waypointTemplates.set(
      mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [marina])
    );
    fixture.detectChanges();
    await fixture.whenStable();
    expect(selectedTemplate(fixture)).toBe('Marina');
    expect(detailLabels(fixture)).toContain('Fuel');
    expect(saved(fixture, close).type).toBe('custom:marina');
  });

  it('keeps the old template values when the template changes', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'custom:marina', {
      templates: templatesStub([marina]),
      properties: { fuel: 'diesel', skIcon: 'marina' }
    });
    await pickTemplate(fixture, 'Sightings (legacy)');
    const w = saved(fixture, close);
    expect(w.type).toBe('whale');
    expect(w.feature.properties.fuel).toBe('diesel');
    expect(w.feature.properties.skIcon).toBe('whale');
  });

  it('fixes the icon of a single-icon template', async () => {
    const dive = withIcons('custom:dive', 'dive-site', ['dive-site']);
    const { fixture, close } = await open([10, 20], 'XY', 'custom:dive', {
      templates: templatesStub([dive]),
      properties: { skIcon: 'anchorage' }
    });
    // Shown, but there is nothing to pick.
    expect((iconSelect(fixture).componentInstance as MatSelect).disabled).toBe(
      true
    );
    expect(selectedIcon(fixture)).toBe('dive-site');
    expect(el(fixture).textContent).not.toContain('Show all symbols');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('dive-site');
  });

  it('offers only the icons a constrained template allows, globs included', async () => {
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({ svgIcon: ref }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => ['custom:poi_a', 'custom:other', 'acme:poi_b']
    });
    const poi = withIcons('custom:poi', 'marina', ['marina', 'poi_*']);
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([poi])
    });
    await pickTemplate(fixture, 'custom:poi');
    expect(await icons(fixture)).toEqual([
      'marina',
      'custom:poi_a',
      'acme:poi_b'
    ]);
    expect(selectedIcon(fixture)).toBe('marina');
    // A namespace Freeboard never offers is offered once a template lists it.
    await clickIcon(fixture, 'acme:poi_b');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('acme:poi_b');
  });

  it("offers the full picker when a template doesn't limit icons, its icon preselected", async () => {
    const free = withIcons('custom:free', 'anchorage');
    const { fixture } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([free])
    });
    await pickTemplate(fixture, 'custom:free');
    const row = el(fixture).querySelector('._ap-wpt-template-row');
    expect(
      row?.querySelector('mat-select[aria-label="Template"]')
    ).toBeTruthy();
    expect(row?.querySelector('mat-select[aria-label="Icon"]')).toBeTruthy();
    expect((await icons(fixture)).length).toBeGreaterThan(20);
    expect(selectedIcon(fixture)).toBe('anchorage');
    expect(el(fixture).textContent).toContain('Show all symbols');
  });

  describe('description', () => {
    const descriptionField = (f: ComponentFixture<WaypointDialog>) =>
      Array.from(el(f).querySelectorAll('mat-form-field'))
        .find(
          (m) =>
            m.querySelector('mat-label')?.textContent?.trim() === 'Description'
        )
        ?.querySelector('textarea') as HTMLTextAreaElement | undefined;

    const withDescription = { ...marina, includeDescription: true };

    it('is offered for the legacy templates, as before', async () => {
      const { fixture } = await open([10, 20]);
      expect(descriptionField(fixture)).toBeTruthy();
    });

    it('is offered for a plain waypoint of an unknown type', async () => {
      const { fixture } = await open([10, 20], 'XY', 'myapp:dive', {
        templates: templatesStub([marina])
      });
      expect(descriptionField(fixture)).toBeTruthy();
    });

    it("is not offered when the template doesn't include it", async () => {
      const { fixture } = await open([10, 20], 'XY', 'custom:marina', {
        templates: templatesStub([marina]),
        properties: { fuel: 'diesel' }
      });
      expect(descriptionField(fixture)).toBeUndefined();
    });

    it('is offered when the template includes it', async () => {
      const { fixture } = await open([10, 20], 'XY', 'custom:marina', {
        templates: templatesStub([withDescription]),
        properties: { fuel: 'diesel' }
      });
      expect(descriptionField(fixture)).toBeTruthy();
    });

    it('follows the template the user picks', async () => {
      const { fixture } = await open([10, 20], 'XY', 'waypoint', {
        templates: templatesStub([marina])
      });
      expect(descriptionField(fixture)).toBeTruthy();
      await pickTemplate(fixture, 'Marina');
      expect(descriptionField(fixture)).toBeUndefined();
    });

    it('stays shown, and is kept, when the waypoint already has one', async () => {
      const { fixture, close } = await open([10, 20], 'XY', 'custom:marina', {
        templates: templatesStub([marina]),
        properties: { fuel: 'diesel' },
        description: 'Fuel dock on the east side'
      });
      expect(descriptionField(fixture)?.value).toBe(
        'Fuel dock on the east side'
      );
      expect(saved(fixture, close).description).toBe(
        'Fuel dock on the east side'
      );
    });
  });

  it("preselects a free template's icon for a waypoint that has none", async () => {
    const free = withIcons('custom:free', 'anchorage');
    const { fixture, close } = await open([10, 20], 'XY', 'custom:free', {
      templates: templatesStub([free])
    });
    expect(selectedIcon(fixture)).toBe('anchorage');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('anchorage');
  });

  it("keeps a free template's icon that can't be drawn, never the placeholder", async () => {
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({
        svgIcon: ref === 'custom:orca' ? 'no-such-symbol' : ref
      }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => []
    });
    const orca = withIcons('custom:orcas', 'custom:orca');
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([orca])
    });
    await pickTemplate(fixture, 'custom:orcas');
    expect(selectedIcon(fixture)).toBe('custom:orca');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('custom:orca');
  });

  it('fixes a bare icon entry to the symbol of that id', async () => {
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({ svgIcon: ref }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => ['custom:orca']
    });
    const orca = withIcons('custom:orcas', 'orca', ['orca']);
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([orca])
    });
    await pickTemplate(fixture, 'custom:orcas');
    expect((iconSelect(fixture).componentInstance as MatSelect).disabled).toBe(
      true
    );
    expect(selectedIcon(fixture)).toBe('custom:orca');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('custom:orca');
  });

  it('shows the selected icon even when the picker list lacks it', async () => {
    // `whale` is not among the full picker's waypoint icons.
    const sightings = withIcons('custom:sightings', 'whale');
    const { fixture } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([sightings])
    });
    await pickTemplate(fixture, 'custom:sightings');
    expect(selectedIcon(fixture)).toBe('whale');
    expect(await icons(fixture)).toContain('whale');
  });

  it("keeps a stored icon that can't be drawn just now", async () => {
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({
        svgIcon: ref === 'custom:orca' ? 'no-such-symbol' : ref
      }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => []
    });
    const free = withIcons('custom:free', 'anchorage');
    const { fixture, close } = await open([10, 20], 'XY', 'custom:free', {
      templates: templatesStub([free]),
      properties: { skIcon: 'custom:orca' }
    });
    expect(saved(fixture, close).feature.properties.skIcon).toBe('custom:orca');
  });

  it("saves a provider template's icon as the template names it", async () => {
    // `marina` is drawn through an override, and still stored as `marina`.
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({
        svgIcon: ref === 'marina' ? 'fsk:marina' : ref
      }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: (id: string) => id === 'marina',
      getGpxMapping: () => null,
      getExternalRefs: () => []
    });
    const free = withIcons('custom:free', 'marina');
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates: templatesStub([free])
    });
    await pickTemplate(fixture, 'custom:free');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('marina');
  });

  it('drops a pick the refreshed template no longer allows', async () => {
    const poi = withIcons('custom:poi', 'marina', ['marina', 'fuel']);
    const templates = templatesStub([poi]);
    const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
      templates
    });
    await pickTemplate(fixture, 'custom:poi');
    await clickIcon(fixture, 'fuel');
    expect(selectedIcon(fixture)).toBe('fuel');
    templates.waypointTemplates.set(
      mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
        withIcons('custom:poi', 'marina', ['marina'])
      ])
    );
    fixture.detectChanges();
    await fixture.whenStable();
    expect(selectedIcon(fixture)).toBe('marina');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('marina');
  });

  it('offers symbols that load after the dialog opened', async () => {
    const poi = withIcons('custom:poi', 'marina', ['marina', 'poi_*']);
    const { fixture } = await open([10, 20], 'XY', 'custom:poi', {
      templates: templatesStub([poi])
    });
    expect(await icons(fixture)).toEqual(['marina']);
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({ svgIcon: ref }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => ['custom:poi_a'],
      revision: signal(1)
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(await icons(fixture)).toEqual(['marina', 'custom:poi_a']);
  });

  it("draws a provider template waypoint's stored symbol", async () => {
    // A provider template replacing the built-in `whale`, with any icon.
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({ svgIcon: ref }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: () => null,
      getExternalRefs: () => ['custom:orca']
    });
    const whale = withIcons('whale', 'whale');
    const { fixture, close } = await open([10, 20], 'XY', 'whale', {
      templates: templatesStub([whale]),
      properties: { skIcon: 'custom:orca' }
    });
    const shown = (
      fixture.componentInstance as unknown as {
        wptIcon: () => { svgIcon: string };
      }
    ).wptIcon();
    expect(shown.svgIcon).toBe('custom:orca');
    expect(saved(fixture, close).feature.properties.skIcon).toBe('custom:orca');
  });

  describe('a template that is not user creatable (#1450)', () => {
    const managed: ResourceTemplate = {
      ...marina,
      id: 'actcapt:marina',
      name: 'AC Marina',
      userCreatable: false
    };

    it('is not offered for a new waypoint', async () => {
      const { fixture } = await open([10, 20], 'XY', 'waypoint', {
        templates: templatesStub([marina, managed])
      });
      const names = await templateNames(fixture);
      expect(names).toContain('Marina');
      expect(names).not.toContain('AC Marina');
    });

    it('is not offered on a waypoint that has another template', async () => {
      const { fixture } = await open([10, 20], 'XY', 'custom:marina', {
        templates: templatesStub([marina, managed])
      });
      expect(await templateNames(fixture)).not.toContain('AC Marina');
    });

    it('stays the selected entry when a refresh withdraws the one picked', async () => {
      const templates = templatesStub([marina]);
      const { fixture } = await open([10, 20], 'XY', 'waypoint', { templates });
      await pickTemplate(fixture, 'Marina');
      templates.waypointTemplates.set(
        mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
          { ...marina, userCreatable: false }
        ])
      );
      fixture.detectChanges();
      await fixture.whenStable();
      expect(selectedTemplate(fixture)).toBe('Marina');
    });

    it('stays selected, with its fields, on a waypoint that has it', async () => {
      const { fixture, close } = await open([10, 20], 'XY', 'actcapt:marina', {
        templates: templatesStub([marina, managed]),
        properties: { fuel: 'diesel', skIcon: 'fuel' }
      });
      expect(selectedTemplate(fixture)).toBe('AC Marina');
      expect(detailLabels(fixture)).toEqual(['Fuel', 'Minimum depth', 'Score']);
      expect(selectedIcon(fixture)).toBe('fuel');
      // It can be picked again after picking another.
      await pickTemplate(fixture, 'Marina');
      await pickTemplate(fixture, 'AC Marina');
      const w = saved(fixture, close);
      expect(w.type).toBe('actcapt:marina');
      expect(w.feature.properties.skIcon).toBe('fuel');
    });
  });

  describe('a template that overrides a built-in (#1430)', () => {
    /** custom:orca is a provider symbol; fsk:whale overrides the whale
     *  artwork, which a bare `whale` resolves to outside the built-in
     *  types. */
    const symbols = () =>
      setSymbolRegistry({
        resolveDisplayIcon: (ref: string) => ({
          svgIcon: ref === 'whale' ? 'fsk:whale' : ref
        }),
        getExternalNoteIcons: () => [],
        getExternalWaypointIcons: () => [],
        hasExternalVersion: (id: string) => id === 'whale',
        getGpxMapping: () => null,
        getExternalRefs: () => ['custom:orca', 'fsk:whale']
      });

    const shownOptions = (f: ComponentFixture<WaypointDialog>) =>
      (
        f.componentInstance as unknown as {
          iconOptions: () => Array<{ ref?: string; svgIcon: string }>;
        }
      ).iconOptions();

    it("gives a sighting the override's icon, and keeps its type", async () => {
      symbols();
      const whale = withIcons('whale', 'custom:orca', ['custom:orca']);
      const { fixture, close } = await open([10, 20], 'XY', 'whale', {
        templates: templatesStub([whale]),
        properties: { skIcon: 'whale' }
      });
      expect(selectedIcon(fixture)).toBe('custom:orca');
      const w = saved(fixture, close);
      expect(w.type).toBe('whale');
      expect(w.feature.properties.skIcon).toBe('custom:orca');
    });

    it('draws its options the way the map draws the type', async () => {
      symbols();
      const whale = withIcons('whale', 'whale', ['whale', 'custom:orca']);
      const { fixture } = await open([10, 20], 'XY', 'whale', {
        templates: templatesStub([whale])
      });
      // A bare `whale` on a whale is the built-in artwork, as on the map;
      // the provider symbols, the whale override among them, as themselves.
      expect(shownOptions(fixture)).toEqual([
        { ref: 'whale', svgIcon: 'whale' },
        { ref: 'fsk:whale', svgIcon: 'fsk:whale' },
        { ref: 'custom:orca', svgIcon: 'custom:orca' }
      ]);
    });

    describe('with no icon of its own', () => {
      const whale: ResourceTemplate = {
        resourceType: 'waypoints',
        id: 'whale',
        name: 'Whale',
        schema: {
          type: 'object',
          properties: { species: { type: 'string', title: 'Species' } }
        }
      };
      const shown = (f: ComponentFixture<WaypointDialog>) =>
        (
          f.componentInstance as unknown as {
            wptIcon: () => { svgIcon: string };
          }
        ).wptIcon().svgIcon;

      it("gives a new waypoint the built-in's icon", async () => {
        symbols();
        const { fixture, close } = await open([10, 20], 'XY', 'waypoint', {
          templates: templatesStub([whale])
        });
        await pickTemplate(fixture, 'Whale');
        // Drawn as the map draws a whale: the built-in artwork, not the
        // fsk:whale a bare `whale` resolves to elsewhere.
        expect(shown(fixture)).toBe('whale');
        const w = saved(fixture, close);
        expect(w.type).toBe('whale');
        expect(w.feature.properties.skIcon).toBe('whale');
      });

      it('keeps a sighting with no icon a whale when it is renamed', async () => {
        const { fixture, close } = await open([10, 20], 'XY', 'whale', {
          templates: templatesStub([whale])
        });
        expect(shown(fixture)).toBe('whale');
        expect(saved(fixture, close).feature.properties.skIcon).toBe('whale');
      });
    });

    describe('of `waypoint`, with a required field', () => {
      const waypoint: ResourceTemplate = {
        resourceType: 'waypoints',
        id: 'waypoint',
        name: 'Waypoint',
        schema: {
          type: 'object',
          properties: { depth: { type: 'number', title: 'Depth' } },
          required: ['depth']
        }
      };

      for (const [label, type] of [
        ['with no type', ''],
        ['of type waypoint', 'waypoint'],
        ['of a type no template matches', 'custom:gone']
      ]) {
        it(`shows its fields, all optional, on a waypoint ${label}`, async () => {
          const { fixture, close } = await open([10, 20], 'XY', type, {
            templates: templatesStub([waypoint])
          });
          expect(selectedTemplate(fixture)).toBe('Waypoint');
          expect(detailLabels(fixture)).toEqual(['Depth']);
          expect(saveButton(fixture).disabled).toBe(false);
          const w = saved(fixture, close);
          expect(w.type).toBe(type || 'waypoint');
          expect(w.feature.properties.depth).toBeUndefined();
        });
      }
    });
  });

  it('keeps a read-only waypoint read-only', async () => {
    const { fixture } = await open([10, 20], 'XY', 'custom:marina', {
      templates: templatesStub([marina]),
      properties: { readOnly: true, fuel: 'diesel', minDepth: 2 }
    });
    expect(saveButton(fixture)).toBeUndefined();
    expect(field(fixture, 'minDepth').readOnly).toBe(true);
  });
});

/**
 * Position entry sits in a group at the top that starts collapsed, so the
 * name, description and template details read as one form. The group's
 * header still says where the waypoint is, or that the entry is invalid.
 */
describe('waypoint dialog position group', () => {
  const group = (f: ComponentFixture<WaypointDialog>) =>
    el(f).querySelector('mat-expansion-panel._ap-wpt-position-group');

  it('comes first, closed, and shows the position in its header', async () => {
    const { fixture } = await open([-81.09, 24.7]);
    const panel = group(fixture);
    expect(
      el(fixture).querySelector('mat-dialog-content mat-expansion-panel')
    ).toBe(panel);
    expect(panel?.classList).not.toContain('mat-expanded');
    const header =
      panel?.querySelector('mat-panel-description')?.textContent ?? '';
    expect(header).toMatch(/24\.7/);
    expect(header).toMatch(/-?81\.09/);
  });

  it('says so in its header when the entry is not a valid position', async () => {
    const { fixture } = await open([10, 20]);
    const [lat] = positionInputs(fixture);
    type(fixture, lat, '95');
    expect(
      group(fixture)?.querySelector('mat-panel-description')?.textContent
    ).toContain('Not a valid position');
    expect(saveButton(fixture).disabled).toBe(true);
  });
});

/**
 * A whole position copied elsewhere fills both fields at once: pasted into
 * either field, or read from the clipboard by the button where the browser
 * allows it.
 */
describe('waypoint dialog pasted position', () => {
  const pasteButton = (f: ComponentFixture<WaypointDialog>) =>
    Array.from(el(f).querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Paste from clipboard')
    ) as HTMLButtonElement | undefined;

  function clipboardHolds(readText: () => Promise<string>) {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText }
    });
  }

  async function clickPaste(f: ComponentFixture<WaypointDialog>) {
    (pasteButton(f) as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r));
    f.detectChanges();
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('fills both fields from a whole position pasted into the latitude', async () => {
    const { fixture, close } = await open([0, 0], 'DMdH');
    const [lat, lon] = positionInputs(fixture);
    paste(fixture, lat, `47°38.250'N 3°30.000'W`);
    expect(lat.value).toBe(`47° 38.250'`);
    expect(lon.value).toBe(`3° 30.000'`);
    expect(hemispheres(fixture)).toEqual(['N', 'W']);
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(47.6375, 9);
    expect(x).toBeCloseTo(-3.5, 9);
  });

  it('fills both fields from a whole position pasted into the longitude', async () => {
    const { fixture, close } = await open([0, 0]);
    const [lat, lon] = positionInputs(fixture);
    paste(fixture, lon, '-47.6375, 3.5');
    expect(lat.value).toBe('47.6375°');
    expect(lon.value).toBe('3.5°');
    expect(hemispheres(fixture)).toEqual(['S', 'E']);
    expect(save(fixture, close)).toEqual([3.5, -47.6375]);
  });

  it('still reads a single value pasted into one field as that axis', async () => {
    const { fixture, close } = await open([-3.5, 0], 'DMdH');
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, '47 38.25');
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(47.6375, 9);
    expect(x).toBe(-3.5);
  });

  it('offers no button where the browser cannot read the clipboard', async () => {
    const { fixture } = await open([0, 0]);
    expect(pasteButton(fixture)).toBeUndefined();
  });

  it('takes the position from the clipboard with the button', async () => {
    clipboardHolds(() => Promise.resolve(`47°38'15"S 3°30'00"E`));
    const { fixture, close } = await open([0, 0], 'DMdH');
    await clickPaste(fixture);
    const [lat, lon] = positionInputs(fixture);
    expect(lat.value).toBe(`47° 38.250'`);
    expect(lon.value).toBe(`3° 30.000'`);
    expect(hemispheres(fixture)).toEqual(['S', 'E']);
    const [x, y] = save(fixture, close);
    expect(y).toBeCloseTo(-47.6375, 9);
    expect(x).toBeCloseTo(3.5, 9);
  });

  it('fills in a UTM entry from the clipboard', async () => {
    clipboardHolds(() => Promise.resolve('47.6375, -3.5'));
    const { fixture, close } = await open([0, 0]);
    await choose(fixture, 'UTM');
    await clickPaste(fixture);
    const [zone] = positionInputs(fixture);
    expect(zone.value).toBe('30');
    expect(save(fixture, close)).toEqual([-3.5, 47.6375]);
  });

  it('keeps a position typed while the clipboard read was pending', async () => {
    let answer: (text: string) => void = () => undefined;
    clipboardHolds(() => new Promise<string>((r) => (answer = r)));
    const { fixture, close } = await open([0, 0]);
    (pasteButton(fixture) as HTMLButtonElement).click();
    const [lat, lon] = positionInputs(fixture);
    type(fixture, lat, '12');
    type(fixture, lon, '34');
    answer('47.6375, -3.5');
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(save(fixture, close)).toEqual([34, 12]);
  });

  it('keeps a field cleared while the clipboard read was pending', async () => {
    let answer: (text: string) => void = () => undefined;
    clipboardHolds(() => new Promise<string>((r) => (answer = r)));
    const { fixture } = await open([0, 0]);
    (pasteButton(fixture) as HTMLButtonElement).click();
    const [lat, lon] = positionInputs(fixture);
    type(fixture, lat, '');
    answer('47.6375, -3.5');
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(lat.value).toBe('');
    expect(lon.value).toBe('0°');
  });

  it('keeps a position pasted into a field while the clipboard read was pending', async () => {
    let answer: (text: string) => void = () => undefined;
    clipboardHolds(() => new Promise<string>((r) => (answer = r)));
    const { fixture, close } = await open([0, 0]);
    (pasteButton(fixture) as HTMLButtonElement).click();
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, '12, 34');
    answer('47.6375, -3.5');
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(save(fixture, close)).toEqual([34, 12]);
  });

  it('says so when the clipboard holds no position', async () => {
    clipboardHolds(() => Promise.resolve('a shopping list'));
    const { fixture, close } = await open([-3.5, 47.6375]);
    await clickPaste(fixture);
    expect(el(fixture).textContent).toContain(
      'No latitude and longitude found in the clipboard.'
    );
    expect(save(fixture, close)).toEqual([-3.5, 47.6375]);
  });

  describe('drops an earlier paste message once the position is edited', () => {
    const MESSAGE = 'No latitude and longitude found in the clipboard.';

    it('by typing a value', async () => {
      clipboardHolds(() => Promise.resolve('a shopping list'));
      const { fixture } = await open([0, 0]);
      await clickPaste(fixture);
      const [lat] = positionInputs(fixture);
      type(fixture, lat, '12');
      expect(el(fixture).textContent).not.toContain(MESSAGE);
    });

    it('by choosing a hemisphere', async () => {
      clipboardHolds(() => Promise.resolve('a shopping list'));
      const { fixture } = await open([0, 10]);
      await clickPaste(fixture);
      await pick(fixture, 0, 'S');
      expect(el(fixture).textContent).not.toContain(MESSAGE);
    });

    it('by typing a UTM value', async () => {
      clipboardHolds(() => Promise.resolve('a shopping list'));
      const { fixture } = await open([0, 0]);
      await choose(fixture, 'UTM');
      await clickPaste(fixture);
      const [zone] = positionInputs(fixture);
      type(fixture, zone, '31');
      expect(el(fixture).textContent).not.toContain(MESSAGE);
    });
  });

  it('refuses O as a hemisphere, which means east or west by language', async () => {
    clipboardHolds(() => Promise.resolve(`47°38.250'N 3°30.000'O`));
    const { fixture, close } = await open([-3.5, 47.6375]);
    await clickPaste(fixture);
    expect(el(fixture).textContent).toContain('Give the longitude as E or W');
    expect(save(fixture, close)).toEqual([-3.5, 47.6375]);
  });

  it('says so when the browser refuses to read the clipboard', async () => {
    clipboardHolds(() =>
      Promise.reject(new DOMException('', 'NotAllowedError'))
    );
    const { fixture } = await open([0, 0]);
    await clickPaste(fixture);
    expect(el(fixture).textContent).toContain(
      'The browser did not allow reading the clipboard.'
    );
  });

  it('leaves the field as it was when a position with O is pasted into it', async () => {
    const { fixture, close } = await open([-3.5, 10.123456789], 'DMdH');
    const [lat] = positionInputs(fixture);
    const before = lat.value;
    paste(fixture, lat, `47°38.250'N 3°30.000'O`);
    expect(el(fixture).textContent).toContain('Give the longitude as E or W');
    expect(lat.value).toBe(before);
    expect(save(fixture, close)).toEqual([-3.5, 10.123456789]);
  });

  it('drops a clipboard refusal that comes after a newer entry', async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    clipboardHolds(() => new Promise<string>((_, r) => (refuse = r)));
    const { fixture, close } = await open([0, 0]);
    (pasteButton(fixture) as HTMLButtonElement).click();
    const [lat] = positionInputs(fixture);
    paste(fixture, lat, '12, 34');
    refuse(new DOMException('', 'NotAllowedError'));
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(el(fixture).textContent).not.toContain(
      'The browser did not allow reading the clipboard.'
    );
    expect(save(fixture, close)).toEqual([34, 12]);
  });
});
