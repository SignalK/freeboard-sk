import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { AppFacade } from 'src/app/app.facade';
import { WaypointDialog } from './waypoint-dialog';
import { fromUtm } from 'src/app/lib/coord-entry';

/**
 * The waypoint dialog takes a position in DD, DDM, DMS or UTM, and always
 * saves it as WGS84 decimal degrees.
 */

type Closed = {
  save: boolean;
  waypoint: {
    name: string;
    type: string;
    feature: { geometry: { coordinates: number[] } };
  };
};

async function open(
  coordinates: [number, number],
  positionFormat = 'XY',
  type = 'waypoint'
) {
  const close = vi.fn<(r: Closed) => void>();
  TestBed.configureTestingModule({
    imports: [WaypointDialog],
    providers: [
      provideNoopAnimations(),
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: AppFacade,
        useValue: { config: { units: { positionFormat } } }
      },
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          title: 'Waypoint',
          addMode: true,
          waypoint: {
            name: 'a waypoint',
            description: '',
            type,
            feature: {
              geometry: { type: 'Point', coordinates },
              properties: {}
            }
          }
        }
      }
    ]
  });
  const fixture = TestBed.createComponent(WaypointDialog);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, close };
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
  const chip = (f: ComponentFixture<WaypointDialog>, group: string) =>
    Array.from(el(f).querySelectorAll('mat-chip-option')).find(
      (c) => c.textContent?.trim() === group
    ) as HTMLElement;

  // The position-format chips sit beside the category chips.
  const selectedChips = (f: ComponentFixture<WaypointDialog>) =>
    Array.from(
      el(f).querySelectorAll('mat-chip-option.mat-mdc-chip-selected')
    ).map((c) => c.textContent?.trim());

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
    const input = el(f).querySelector('input[type="text"]') as HTMLInputElement;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    await f.whenStable();
  }

  it.each(['custom:marina', 'MyApp:Dive-Site'])(
    'keeps an unrecognised type %s when only the name is edited',
    async (type) => {
      const { fixture, close } = await open([10, 20], 'XY', type);
      expect(selectedChips(fixture)).toContain('Waypoints');
      await rename(fixture, 'Renamed');
      const w = saved(fixture, close);
      expect(w.name).toBe('Renamed');
      expect(w.type).toBe(type);
    }
  );

  it('shows a legacy pseudoAtoN as Pseudo AtoN and saves it unchanged', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'pseudoAtoN');
    expect(selectedChips(fixture)).toContain('Pseudo AtoN');
    expect(saved(fixture, close).type).toBe('pseudoAtoN');
  });

  it('sets the type to the category the user picks', async () => {
    const { fixture, close } = await open([10, 20], 'XY', 'custom:marina');
    (
      chip(fixture, 'Sightings').querySelector(
        '.mat-mdc-chip-action'
      ) as HTMLElement
    ).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(saved(fixture, close).type).toBe('whale');
  });

  it('gives a waypoint with no type the category shown', async () => {
    const { fixture, close } = await open([10, 20], 'XY', '');
    expect(saved(fixture, close).type).toBe('waypoint');
  });
});
