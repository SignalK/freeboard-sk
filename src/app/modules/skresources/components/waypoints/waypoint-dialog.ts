import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

import {
  AbstractControl,
  FormsModule,
  FormControl,
  FormGroup,
  ValidationErrors,
  ValidatorFn,
  Validators,
  ReactiveFormsModule
} from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatChipsModule } from '@angular/material/chips';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatExpansionModule } from '@angular/material/expansion';
import {
  MatDialogModule,
  MatDialogRef,
  MAT_DIALOG_DATA
} from '@angular/material/dialog';
import { AppFacade } from 'src/app/app.facade';
import { CoordsPipe } from 'src/app/lib/pipes';
import { SKWaypoint } from '../../resource-classes';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  IconMode,
  PLAIN_WAYPOINT_TEMPLATE,
  allowedIcons,
  builtinWaypointIconIds,
  iconGlobMatch,
  iconMode as templateIconMode,
  offeredTemplates,
  overridesBuiltin,
  templateFields
} from '../../templates/resource-templates';
import { TemplateDetails } from '../../templates/template-details';
import { fieldUnit } from '../../templates/template-units';
import { merge } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FALLBACK_ICON,
  getExternalSymbolRefs,
  symbolRegistryRevision,
  getResourceIcon,
  persistSkIcon,
  resolveSkIcon,
  selListWaypointIcons
} from 'src/app/modules/icons';
import {
  COORD_ENTRY_FORMATS,
  CoordAxis,
  CoordEntryFormat,
  entryFormatFor,
  formatMagnitude,
  fromUtm,
  dropDigitBefore,
  hemisphereOf,
  HEMISPHERES,
  maskAngle,
  namesDirection,
  parseAngle,
  parsePosition,
  toUtm,
  usesLetterO,
  withoutDirection
} from 'src/app/lib/coord-entry';

const ENTRY_EXAMPLES: Record<
  Exclude<CoordEntryFormat, 'UTM'>,
  { lat: string; lon: string }
> = {
  DD: { lat: '47.6375°', lon: '3.5°' },
  DDM: { lat: `47° 38.250'`, lon: `3° 30.000'` },
  DMS: { lat: `47° 38' 15"`, lon: `3° 30' 00"` }
};

// Inputs that bring a whole position at once, read as one rather than typed.
const WHOLE_TEXT_INPUTS = [
  'insertFromPaste',
  'insertFromDrop',
  'insertReplacementText'
];

const LETTER_O_HINT =
  'Give the longitude as E or W: O means east in some languages and west in others.';

const angleValidator =
  (axis: CoordAxis): ValidatorFn =>
  (c: AbstractControl): ValidationErrors | null =>
    parseAngle(c.value, axis) === null ? { coord: true } : null;

interface UtmForm {
  zone: FormControl<number | null>;
  hemisphere: FormControl<'N' | 'S'>;
  easting: FormControl<number | null>;
  northing: FormControl<number | null>;
}

const utmOf = (g: FormGroup<UtmForm>) => {
  const v = g.getRawValue();
  return fromUtm({
    zone: v.zone ?? NaN,
    hemisphere: v.hemisphere,
    easting: v.easting ?? NaN,
    northing: v.northing ?? NaN
  });
};

const utmValidator: ValidatorFn = (c: AbstractControl) =>
  utmOf(c as FormGroup<UtmForm>) === null ? { utm: true } : null;

/** A tile in the icon picker. `ref` is what is saved when the icon comes
 *  from a template's list; the full picker saves from `svgIcon`. */
interface IconOption {
  svgIcon: string;
  ref?: string;
}

interface DialogData {
  title: string; // title text,
  addMode: boolean; // Add vs update waypoint,
  waypoint: SKWaypoint; // Waypoint resource
}

@Component({
  selector: 'ap-waypointdialog',
  imports: [
    CommonModule,
    FormsModule,
    MatInputModule,
    MatSelectModule,
    MatIconModule,
    MatCardModule,
    MatButtonModule,
    MatToolbarModule,
    MatCheckboxModule,
    MatDialogModule,
    CoordsPipe,
    ReactiveFormsModule,
    MatTooltip,
    MatChipsModule,
    MatSlideToggleModule,
    MatExpansionModule
  ],
  template: `
    <div class="_ap-waypoint">
      <mat-toolbar style="background-color: transparent">
        <div>
          <mat-icon class="icon-waypoint">{{ dialogIcon }}</mat-icon>
        </div>
        <span style="flex: 1 1 auto; text-align: center;">{{
          data.title
        }}</span>
        <div style="width: 50px;text-align:right;">
          <button mat-icon-button (click)="handleClose(false)">
            <mat-icon>close</mat-icon>
          </button>
        </div>
      </mat-toolbar>
      <mat-dialog-content>
        <div style="display: flex">
          <div style="flex: 1 1 auto">
            <mat-expansion-panel
              class="_ap-wpt-position-group"
              [expanded]="positionOpen()"
              (opened)="positionOpen.set(true)"
              (closed)="positionOpen.set(false)"
            >
              <mat-expansion-panel-header>
                <mat-panel-title>Position</mat-panel-title>
                <mat-panel-description>
                  @if (positionInvalid()) {
                    <span class="_ap-wpt-error">Not a valid position</span>
                  } @else {
                    <span>{{
                      wptLat | coords: app.config.units.positionFormat : true
                    }}</span>
                    <span
                      >&nbsp;&nbsp;{{
                        wptLon | coords: app.config.units.positionFormat
                      }}</span
                    >
                  }
                </mat-panel-description>
              </mat-expansion-panel-header>
              @if (wptReadOnly) {
                <div style="font-size: 10pt;display:flex;flex-wrap:wrap">
                  <div style="display:flex;">
                    <div style="width:45px;font-weight:bold;">Lat:</div>
                    <div
                      style="flex: 1 1 auto;"
                      [innerText]="
                        wptLat | coords: app.config.units.positionFormat : true
                      "
                    ></div>
                  </div>
                  <div style="display:flex;padding-left: 5px;">
                    <div style="width:45px;font-weight:bold;">Lon:</div>
                    <div
                      style="flex: 1 1 auto;"
                      [innerText]="
                        wptLon | coords: app.config.units.positionFormat
                      "
                    ></div>
                  </div>
                </div>
              } @else {
                <div class="_ap-wpt-position">
                  <mat-chip-listbox
                    aria-label="Position format"
                    (change)="setEntryFormat($event.value)"
                  >
                    @for (f of entryFormats; track f.id) {
                      <!-- The active chip is not selectable, so clicking it
                        again cannot leave the dialog with no format. -->
                      <mat-chip-option
                        [value]="f.id"
                        [selected]="entryFormat() === f.id"
                        [selectable]="entryFormat() !== f.id"
                        [matTooltip]="f.description"
                        >{{ f.label }}</mat-chip-option
                      >
                    }
                  </mat-chip-listbox>

                  @if (canReadClipboard) {
                    <button
                      mat-button
                      type="button"
                      matTooltip="Take the latitude and longitude of a position copied elsewhere"
                      (click)="pastePosition()"
                    >
                      <mat-icon>content_paste</mat-icon>
                      Paste from clipboard
                    </button>
                  }
                  @if (pasteError()) {
                    <div class="_ap-wpt-error" role="alert">
                      {{ pasteError() }}
                    </div>
                  }

                  @if (entryFormat() === 'UTM') {
                    <div class="_ap-wpt-coords" [formGroup]="inpUtm">
                      <mat-form-field floatLabel="always" style="width:80px;">
                        <mat-label>Zone</mat-label>
                        <input
                          matInput
                          type="number"
                          min="1"
                          max="60"
                          step="1"
                          required
                          formControlName="zone"
                        />
                      </mat-form-field>
                      <mat-form-field floatLabel="always" style="width:80px;">
                        <mat-label>N/S</mat-label>
                        <mat-select formControlName="hemisphere">
                          <mat-option value="N">N</mat-option>
                          <mat-option value="S">S</mat-option>
                        </mat-select>
                      </mat-form-field>
                      <mat-form-field floatLabel="always">
                        <mat-label>Easting (m)</mat-label>
                        <input
                          matInput
                          type="number"
                          required
                          formControlName="easting"
                        />
                      </mat-form-field>
                      <mat-form-field floatLabel="always">
                        <mat-label>Northing (m)</mat-label>
                        <input
                          matInput
                          type="number"
                          required
                          formControlName="northing"
                        />
                      </mat-form-field>
                    </div>
                    @if (utmUnavailable()) {
                      <div class="_ap-wpt-error" role="alert">
                        UTM covers 80°S to 84°N only. Use another format for
                        this position.
                      </div>
                    }
                    @if (inpUtm.invalid && (inpUtm.dirty || inpUtm.touched)) {
                      <div class="_ap-wpt-error" role="alert">
                        Not a valid UTM position (zone 1-60, between 80°S and
                        84°N).
                      </div>
                    }
                  } @else {
                    <div class="_ap-wpt-coords">
                      <div class="_ap-wpt-axis">
                        <mat-form-field floatLabel="always">
                          <mat-label>Latitude</mat-label>
                          <input
                            matInput
                            type="text"
                            inputmode="decimal"
                            autocomplete="off"
                            required
                            [placeholder]="example().lat"
                            [formControl]="inpLat"
                            (input)="onAngleInput($event, 'lat')"
                            (blur)="tidyAngle('lat')"
                          />
                          <mat-hint>e.g. {{ example().lat }}</mat-hint>
                          @if (inpLat.invalid) {
                            <mat-error>Not a valid latitude.</mat-error>
                          }
                        </mat-form-field>
                        <mat-form-field floatLabel="always" class="_ap-wpt-hem">
                          <mat-label>N/S</mat-label>
                          <mat-select
                            aria-label="Latitude hemisphere"
                            [formControl]="inpLatHem"
                          >
                            <mat-option value="N">N</mat-option>
                            <mat-option value="S">S</mat-option>
                          </mat-select>
                        </mat-form-field>
                      </div>
                      <div class="_ap-wpt-axis">
                        <mat-form-field floatLabel="always">
                          <mat-label>Longitude</mat-label>
                          <input
                            matInput
                            type="text"
                            inputmode="decimal"
                            autocomplete="off"
                            required
                            [placeholder]="example().lon"
                            [formControl]="inpLon"
                            (input)="onAngleInput($event, 'lon')"
                            (blur)="tidyAngle('lon')"
                          />
                          <mat-hint>e.g. {{ example().lon }}</mat-hint>
                          @if (inpLon.invalid) {
                            <mat-error>Not a valid longitude.</mat-error>
                          }
                        </mat-form-field>
                        <mat-form-field floatLabel="always" class="_ap-wpt-hem">
                          <mat-label>E/W</mat-label>
                          <mat-select
                            aria-label="Longitude hemisphere"
                            [formControl]="inpLonHem"
                          >
                            <mat-option value="E">E</mat-option>
                            <mat-option value="W">W</mat-option>
                          </mat-select>
                        </mat-form-field>
                      </div>
                    </div>
                  }
                </div>
              }
            </mat-expansion-panel>

            <div>
              <mat-form-field floatLabel="always" style="width:100%;">
                <mat-label>Name</mat-label>
                <input
                  matInput
                  type="text"
                  required
                  [readonly]="wptReadOnly"
                  [formControl]="inpName"
                  (blur)="updateErrorMessage()"
                />
                @if (inpName.invalid && (inpName.dirty || inpName.touched)) {
                  <mat-error>{{ errorMessage() }}</mat-error>
                }
              </mat-form-field>
            </div>
            @if (showDescription()) {
              <div>
                <mat-form-field floatLabel="always" style="width:100%;">
                  <mat-label>Description</mat-label>
                  <textarea
                    matInput
                    rows="3"
                    #inpcmt="ngModel"
                    [readonly]="wptReadOnly"
                    [(ngModel)]="wptDescription"
                  >
                  </textarea>
                </mat-form-field>
              </div>
            }

            <div class="_ap-wpt-template-row">
              <mat-form-field
                floatLabel="always"
                class="_ap-wpt-template-field"
              >
                <mat-label>Template</mat-label>
                <mat-select
                  aria-label="Template"
                  [value]="templateId()"
                  [disabled]="wptReadOnly"
                  (selectionChange)="handleTemplateChange($event.value)"
                >
                  @for (t of templateOptions(); track t.id) {
                    <mat-option [value]="t.id">{{ t.name }}</mat-option>
                  }
                </mat-select>
                @if (template().description; as d) {
                  <mat-hint>{{ d }}</mat-hint>
                }
              </mat-form-field>
              <!-- The same picker as the note dialog's icon. A fixed icon is
              shown in it, disabled, rather than hidden. -->
              <mat-form-field floatLabel="always" class="_ap-wpt-icon-field">
                <mat-label>Icon</mat-label>
                <mat-select
                  aria-label="Icon"
                  [value]="iconKey(wptIcon())"
                  [disabled]="wptReadOnly || iconMode() === 'fixed'"
                  (selectionChange)="handleIconSelected($event.value)"
                >
                  <mat-select-trigger>
                    <mat-icon
                      [svgIcon]="wptIcon().svgIcon"
                      [attr.data-icon]="wptIcon().ref ?? wptIcon().svgIcon"
                    ></mat-icon>
                  </mat-select-trigger>
                  @for (i of pickerOptions(); track iconKey(i)) {
                    <!-- Touch gestures off: on a touch platform MatTooltip sets
                    inline touch-action:none on its trigger to reserve the long
                    press, and every row of this panel is a trigger — so a
                    finger has nowhere to land that scrolls the list (#651). -->
                    <mat-option
                      [value]="iconKey(i)"
                      [attr.data-icon]="i.ref ?? i.svgIcon"
                      [matTooltip]="i.ref ?? i.svgIcon"
                      matTooltipTouchGestures="off"
                      ><mat-icon [svgIcon]="i.svgIcon"></mat-icon>
                    </mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (iconMode() === 'free' && !wptReadOnly) {
                <mat-slide-toggle
                  labelPosition="before"
                  [hideIcon]="true"
                  [checked]="showAllIcons()"
                  (change)="showAllIcons.set($event.checked)"
                  style="font-size:10pt;"
                >
                  Show all symbols
                </mat-slide-toggle>
              }
            </div>

            @if (fields().length) {
              <div class="_ap-wpt-details">
                <div class="_ap-wpt-details-title">Details</div>
                @for (f of fields(); track f.kind + f.key) {
                  @switch (f.kind) {
                    @case ('boolean') {
                      <div class="_ap-wpt-flag">
                        <mat-checkbox
                          [checked]="details.checked(f)"
                          [disabled]="wptReadOnly || f.readOnly"
                          (change)="details.setChecked(f, $event.checked)"
                          >{{ f.title }}</mat-checkbox
                        >
                        @if (f.description) {
                          <div class="_ap-wpt-hint">{{ f.description }}</div>
                        }
                      </div>
                    }
                    @case ('choice') {
                      <mat-form-field floatLabel="always" style="width:100%;">
                        <mat-label>{{ f.title }}</mat-label>
                        <mat-select
                          [required]="f.required"
                          [disabled]="wptReadOnly || f.readOnly"
                          [ngModel]="details.text(f)"
                          (ngModelChange)="details.setText(f, $event)"
                        >
                          @if (!f.required) {
                            <mat-option value="">—</mat-option>
                          }
                          @for (c of f.choices; track c) {
                            <mat-option [value]="c">{{ c }}</mat-option>
                          }
                        </mat-select>
                        @if (details.error(f); as err) {
                          <mat-hint class="_ap-wpt-field-error">{{
                            err
                          }}</mat-hint>
                        } @else if (f.description) {
                          <mat-hint>{{ f.description }}</mat-hint>
                        }
                      </mat-form-field>
                    }
                    @default {
                      <mat-form-field floatLabel="always" style="width:100%;">
                        <mat-label>{{ f.title }}</mat-label>
                        <input
                          #entry
                          matInput
                          [type]="details.picker(f) ? 'datetime-local' : 'text'"
                          [attr.step]="details.picker(f) ? 1 : null"
                          autocomplete="off"
                          [attr.inputmode]="
                            f.kind === 'text' ? null : 'decimal'
                          "
                          [attr.maxlength]="f.maxLength ?? null"
                          [attr.data-field]="f.key"
                          [required]="f.required"
                          [readonly]="wptReadOnly || f.readOnly"
                          [ngModel]="details.text(f)"
                          (ngModelChange)="details.setText(f, $event)"
                          (input)="
                            details.setPartial(f, entry.validity.badInput)
                          "
                          (keyup)="
                            details.setPartial(f, entry.validity.badInput)
                          "
                        />
                        @if (details.symbol(f); as sym) {
                          <span matTextSuffix>{{ sym }}</span>
                        }
                        @if (details.error(f); as err) {
                          <mat-hint class="_ap-wpt-field-error">{{
                            err
                          }}</mat-hint>
                        } @else if (f.description) {
                          <mat-hint>{{ f.description }}</mat-hint>
                        }
                      </mat-form-field>
                    }
                  }
                }
              </div>
            }
          </div>
        </div>
      </mat-dialog-content>
      @if (!wptReadOnly) {
        <mat-dialog-actions align="end">
          <button
            mat-flat-button
            [disabled]="
              positionInvalid() ||
              inpName.invalid ||
              wptReadOnly ||
              !details.valid(fields())
            "
            (click)="handleClose(true)"
          >
            SAVE
          </button>
        </mat-dialog-actions>
      }
    </div>
  `,
  styles: [
    `
      ._ap-waypoint {
        min-width: 300px;
      }

      ._ap-wpt-position {
        padding-bottom: 10px;
      }

      ._ap-wpt-position-group {
        margin-bottom: 16px;
      }

      ._ap-wpt-template-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 8px;
      }

      ._ap-wpt-template-field {
        flex: 1 1 180px;
      }

      ._ap-wpt-icon-field {
        width: 80px;
      }

      ._ap-wpt-coords {
        display: flex;
        flex-wrap: wrap;
        gap: 0 8px;
        padding-top: 10px;
      }

      ._ap-wpt-axis {
        display: flex;
        gap: 0 8px;
        /* Room under the "e.g." hint, which otherwise touches what follows. */
        padding-bottom: 12px;
      }

      ._ap-wpt-hem {
        width: 100px;
      }

      ._ap-wpt-error {
        color: var(--mat-sys-error);
        font-size: 9pt;
      }

      ._ap-wpt-details {
        padding-top: 4px;
      }

      ._ap-wpt-details-title {
        font-weight: bold;
        padding-bottom: 8px;
      }

      ._ap-wpt-flag {
        padding-bottom: 12px;
      }

      ._ap-wpt-hint {
        font-size: 9pt;
        opacity: 0.7;
        padding-left: 40px;
      }

      ._ap-wpt-field-error {
        color: var(--mat-sys-error);
      }
    `
  ]
})
export class WaypointDialog {
  protected dialogIcon: string; // dialog add / edit icon

  // waypoint properties
  protected wptDescription: string;
  protected wptReadOnly = false;
  // Last valid position entered, in any format. The text controls show it
  // rounded to their notation; this keeps full precision, so switching format
  // without editing never moves the waypoint.
  protected wptLat: number;
  protected wptLon: number;

  /** The position group starts closed: a waypoint is usually placed on the
   *  map, so its position rarely needs typing. */
  protected positionOpen = signal(false);

  protected readonly entryFormats = COORD_ENTRY_FORMATS;
  protected entryFormat = signal<CoordEntryFormat>('DD');
  protected example = computed(() => {
    const f = this.entryFormat();
    return ENTRY_EXAMPLES[f === 'UTM' ? 'DD' : f];
  });
  /** The current position lies outside the UTM latitude band. */
  protected utmUnavailable = signal(false);
  // Browsers offer clipboard reading only to a secure context (HTTPS or
  // localhost). Over plain HTTP the button is left out; pasting a whole
  // position into either field still works there.
  protected readonly canReadClipboard =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.readText === 'function';
  protected pasteError = signal('');

  protected inpLat = new FormControl('', {
    nonNullable: true,
    validators: [angleValidator('lat')]
  });
  protected inpLon = new FormControl('', {
    nonNullable: true,
    validators: [angleValidator('lon')]
  });
  // The hemisphere of each axis, picked from a list as for UTM. The text
  // fields then hold the unsigned value; a sign or letter typed (or pasted)
  // into them still counts, and moves the list to match.
  protected inpLatHem = new FormControl('N', { nonNullable: true });
  protected inpLonHem = new FormControl('E', { nonNullable: true });
  protected inpUtm = new FormGroup<UtmForm>(
    {
      zone: new FormControl<number | null>(null),
      hemisphere: new FormControl<'N' | 'S'>('N', { nonNullable: true }),
      easting: new FormControl<number | null>(null),
      northing: new FormControl<number | null>(null)
    },
    { validators: utmValidator }
  );
  protected inpName: FormControl;

  protected errorMessage = signal('');

  protected app = inject(AppFacade);
  protected dialogRef = inject(MatDialogRef<WaypointDialog>);
  protected data = inject<DialogData>(MAT_DIALOG_DATA);

  private templates = inject(ResourceTemplatesService);

  // ---- Template ----
  protected templateList = this.templates.waypointTemplates;
  /**
   * The template the waypoint opened with. A `type` no template matches is
   * shown as a plain waypoint but saved unchanged; it is rewritten only when
   * the user picks a template. Recomputed when the registry refreshes, so a
   * template that arrives after the dialog opened is picked up.
   */
  private openedTemplate = computed(
    () =>
      this.templates.waypointTemplate(this.data.waypoint.type)?.id ??
      PLAIN_WAYPOINT_TEMPLATE
  );
  private pickedTemplate = signal<string | null>(null);
  protected templateId = computed(
    () => this.pickedTemplate() ?? this.openedTemplate()
  );
  /** The picker's entries: a provider-managed template is offered only
   * as the one the waypoint has, or the one picked should a registry
   * refresh withdraw it while the dialog is open (#1450). Without it the
   * select would show blank. */
  protected templateOptions = computed(() =>
    offeredTemplates(
      this.templateList(),
      this.openedTemplate(),
      this.templateId()
    )
  );
  protected template = computed(
    () =>
      this.templateList().find((t) => t.id === this.templateId()) ??
      BUILTIN_WAYPOINT_TEMPLATES[0]
  );
  protected fields = computed(() => templateFields(this.template()));
  /**
   * The template decides whether data entry asks for a description
   * (`includeDescription`, #3407 §1.5), but a description the waypoint
   * already has is never hidden. Hidden or not, it is saved back unchanged.
   */
  protected showDescription = computed(
    () =>
      this.template().includeDescription === true ||
      !!this.data.waypoint.description?.trim()
  );
  protected details: TemplateDetails;

  // ---- Icon ----
  protected showAllIcons = signal(false);
  /** The icons the template allows, when it limits them. */
  private allowedRefs = computed(() => {
    symbolRegistryRevision();
    return templateIconMode(this.template()) === 'free'
      ? []
      : allowedIcons(this.template(), [
          ...builtinWaypointIconIds(),
          ...getExternalSymbolRefs()
        ]);
  });
  /** One allowed icon is fixed only when the template names one; a glob or
   * a bare id matching a single symbol today may match more tomorrow. */
  protected iconMode = computed<IconMode>(() => {
    const allowed = this.allowedRefs().length;
    if (!allowed) {
      return 'free';
    }
    return allowed === 1 && templateIconMode(this.template()) === 'fixed'
      ? 'fixed'
      : 'constrained';
  });
  protected iconOptions = computed<IconOption[]>(() => {
    symbolRegistryRevision();
    if (this.iconMode() === 'free') {
      return selListWaypointIcons(this.showAllIcons()).waypoint.icons.map(
        (i) => ({ svgIcon: i.svgIcon ?? '' })
      );
    }
    return this.allowedRefs().map((ref) => this.refOption(ref));
  });
  /** The options, plus the selected icon when the list lacks it, so the
   * Icon field never shows blank for an icon the save will write. */
  protected pickerOptions = computed<IconOption[]>(() => {
    const options = this.iconOptions();
    const selected = this.wptIcon();
    const key = this.iconKey(selected);
    return options.some((o) => this.iconKey(o) === key)
      ? options
      : [selected, ...options];
  });
  private pickedIcon = signal<IconOption | null>(null);
  /** The selected icon: the user's pick while the template allows it,
   * else the waypoint's own while it keeps its template, else the
   * template's default. A registry refresh can narrow what is allowed. */
  protected wptIcon = computed<IconOption>(() => {
    const pick = this.pickedIcon();
    if (
      pick &&
      (this.iconMode() === 'free' ||
        (!!pick.ref && this.allowedRefs().includes(pick.ref)))
    ) {
      return pick;
    }
    return this.templateId() === this.openedTemplate()
      ? this.openedIcon()
      : this.templateIcon();
  });

  constructor() {
    this.dialogIcon = this.data.addMode ? 'add_location' : 'edit_location';
    this.templates.refresh();

    const properties = this.data.waypoint.feature.properties ?? {};
    this.details = new TemplateDetails(properties, (f) =>
      fieldUnit(f, this.templates.baseUnits(), this.app.config.units)
    );

    // If the current icon isn't visible in the Waypoints list (e.g. a
    // 'default:' pin or a non-waypoint-role symbol, both shown only under
    // "Show all symbols"), start with the slider on so the selection is shown.
    if (this.iconMode() === 'free') {
      const sel = this.wptIcon().svgIcon;
      if (sel && !this.iconOptions().some((i) => i.svgIcon === sel)) {
        this.showAllIcons.set(true);
      }
    }

    this.wptDescription = this.data.waypoint.description ?? '';
    this.wptReadOnly = this.data.waypoint.feature.properties?.readOnly ?? false;
    const coords = this.data.waypoint.feature.geometry.coordinates ?? [0, 0];
    this.wptLat = coords[1];
    this.wptLon = coords[0];

    this.inpName = new FormControl(this.data.waypoint.name ?? '', [
      Validators.required
    ]);

    this.setEntryFormat(entryFormatFor(this.app.config.units.positionFormat));

    this.inpLat.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.positionEdits++;
      this.wptLat = this.readAxis('lat') ?? this.wptLat;
    });
    this.inpLon.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.positionEdits++;
      this.wptLon = this.readAxis('lon') ?? this.wptLon;
    });
    this.inpLatHem.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.positionEdits++;
      this.pasteError.set('');
      this.wptLat = this.withHemisphere('lat', this.wptLat);
    });
    this.inpLonHem.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.positionEdits++;
      this.pasteError.set('');
      this.wptLon = this.withHemisphere('lon', this.wptLon);
    });
    this.inpUtm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.positionEdits++;
      this.pasteError.set('');
      const pos = utmOf(this.inpUtm);
      if (pos) {
        [this.wptLon, this.wptLat] = pos;
        this.utmUnavailable.set(false);
      }
    });

    merge(this.inpName.statusChanges, this.inpName.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.updateErrorMessage());
  }

  /**
   * Show the position in another notation. The controls are written without
   * emitting, so the rounded text does not overwrite the precise position.
   */
  protected setEntryFormat(format: CoordEntryFormat) {
    this.entryFormat.set(format);
    if (format === 'UTM') {
      const utm = toUtm(this.wptLon, this.wptLat);
      this.utmUnavailable.set(utm === null);
      this.inpUtm.setValue(
        {
          zone: utm?.zone ?? null,
          hemisphere: utm?.hemisphere ?? (this.wptLat < 0 ? 'S' : 'N'),
          easting: utm ? Math.round(utm.easting) : null,
          northing: utm ? Math.round(utm.northing) : null
        },
        { emitEvent: false }
      );
    } else {
      const quiet = { emitEvent: false };
      this.shownText.lat = formatMagnitude(this.wptLat, format);
      this.shownText.lon = formatMagnitude(this.wptLon, format);
      this.inpLat.setValue(this.shownText.lat, quiet);
      this.inpLatHem.setValue(hemisphereOf(this.wptLat, 'lat'), quiet);
      this.inpLon.setValue(this.shownText.lon, quiet);
      this.inpLonHem.setValue(hemisphereOf(this.wptLon, 'lon'), quiet);
    }
  }

  /**
   * The signed value of an axis from its text and hemisphere list. A sign or
   * letter in the text wins, and the list is moved to match it.
   */
  private readAxis(axis: CoordAxis): number | null {
    const text = axis === 'lat' ? this.inpLat.value : this.inpLon.value;
    const hem = axis === 'lat' ? this.inpLatHem : this.inpLonHem;
    const value = parseAngle(text, axis);
    if (value === null) {
      return null;
    }
    if (namesDirection(text)) {
      hem.setValue(hemisphereOf(value, axis), { emitEvent: false });
      return value;
    }
    return hem.value === HEMISPHERES[axis].neg
      ? -Math.abs(value)
      : Math.abs(value);
  }

  /**
   * The value of an axis once its hemisphere list has changed. While the text
   * still shows the retained value, only its sign changes, so the precision
   * the rounded text lacks is kept.
   */
  private withHemisphere(axis: CoordAxis, retained: number): number {
    const control = axis === 'lat' ? this.inpLat : this.inpLon;
    this.dropTypedDirection(control);
    const format = this.entryFormat();
    if (
      format !== 'UTM' &&
      control.value === formatMagnitude(retained, format)
    ) {
      const negative =
        (axis === 'lat' ? this.inpLatHem : this.inpLonHem).value ===
        HEMISPHERES[axis].neg;
      return negative ? -Math.abs(retained) : Math.abs(retained);
    }
    return this.readAxis(axis) ?? retained;
  }

  /** Once the list is used, it alone says the hemisphere: take any sign or
   *  letter out of the text, which would otherwise override it. */
  private dropTypedDirection(control: FormControl<string>) {
    if (namesDirection(control.value)) {
      control.setValue(withoutDirection(control.value), { emitEvent: false });
    }
  }

  // The text each field showed before the current keystroke, to spot a
  // deletion that only hit a mark the layout puts straight back.
  private shownText: Record<CoordAxis, string> = { lat: '', lon: '' };

  /**
   * Lay the value out in the notation as it is typed, so only digits are
   * needed: the degree, minute and second marks and the spaces come by
   * themselves (see maskAngle). A pasted position in any notation is
   * converted whole.
   */
  protected onAngleInput(event: Event, axis: CoordAxis) {
    const format = this.entryFormat();
    if (format === 'UTM') {
      return;
    }
    const input = event.target as HTMLInputElement;
    const control = axis === 'lat' ? this.inpLat : this.inpLon;
    const hem = axis === 'lat' ? this.inpLatHem : this.inpLonHem;
    const kind = (event as InputEvent).inputType ?? '';
    const raw = input.value;

    let text: string;
    let caret: number;
    const whole = WHOLE_TEXT_INPUTS.includes(kind);
    const pasted = whole ? parseAngle(raw, axis) : null;
    // Any new entry makes an earlier paste message stale; a paste refused
    // just now sets its own below.
    this.pasteError.set('');
    if (whole && pasted === null) {
      // A whole position pasted into one field fills both.
      const position = parsePosition(raw);
      if (position) {
        this.applyPosition(position);
        input.value = this.shownText[axis];
        return;
      }
      if (usesLetterO(raw)) {
        // Refused: the field shows what it did before the paste, quietly, so
        // the precise retained value is not replaced by its rounded text.
        this.pasteError.set(LETTER_O_HINT);
        control.setValue(this.shownText[axis], { emitEvent: false });
        input.value = this.shownText[axis];
        return;
      }
    }
    if (pasted !== null) {
      // The letter or sign as typed: the value alone loses it for 0 ("0 S").
      const named = maskAngle(raw, raw.length, format, axis).negative;
      if (named !== null) {
        const { pos, neg } = HEMISPHERES[axis];
        hem.setValue(named ? neg : pos, { emitEvent: false });
      }
      text = formatMagnitude(pasted, format);
      caret = text.length;
    } else {
      const deleting = kind.startsWith('delete');
      let masked = maskAngle(
        raw,
        input.selectionStart ?? raw.length,
        format,
        axis,
        deleting
      );
      // A Backspace that only hit a mark takes the digit before it. A forward
      // Delete on a mark leaves the text as it is.
      if (kind.includes('Backward') && masked.text === this.shownText[axis]) {
        const dropped = dropDigitBefore(masked.text, masked.caret);
        masked = maskAngle(dropped.text, dropped.caret, format, axis, true);
      }
      if (masked.negative !== null) {
        const { pos, neg } = HEMISPHERES[axis];
        hem.setValue(masked.negative ? neg : pos, { emitEvent: false });
      }
      text = masked.text;
      caret = masked.caret;
    }

    this.shownText[axis] = text;
    control.setValue(text);
    input.value = text;
    input.setSelectionRange(caret, caret);
  }

  /** Fill in a position read from the clipboard, in the selected notation. */
  protected async pastePosition() {
    const edits = this.positionEdits;
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Refused by the user or the browser's permission settings. An entry
      // made meanwhile makes the refusal moot.
      if (this.positionEdits === edits) {
        this.pasteError.set('The browser did not allow reading the clipboard.');
      }
      return;
    }
    // The read may wait on a browser prompt; an entry made meanwhile is the
    // newer one and stays, even while it is still incomplete or cleared.
    if (this.positionEdits !== edits) {
      return;
    }
    const position = parsePosition(text);
    if (position) {
      this.applyPosition(position);
    } else {
      this.pasteError.set(
        usesLetterO(text)
          ? LETTER_O_HINT
          : 'No latitude and longitude found in the clipboard.'
      );
    }
  }

  // Counts edits of the position, including ones that leave it unreadable.
  // Showing it in another notation writes the fields quietly and is no edit.
  private positionEdits = 0;

  private applyPosition([lon, lat]: [number, number]) {
    this.positionEdits++;
    this.wptLon = lon;
    this.wptLat = lat;
    this.pasteError.set('');
    this.setEntryFormat(this.entryFormat());
  }

  /** On leaving a field, write a valid value out in full: `55°` becomes
   *  `55° 00.000'` in DD° MM.MMM'. */
  protected tidyAngle(axis: CoordAxis) {
    const format = this.entryFormat();
    const control = axis === 'lat' ? this.inpLat : this.inpLon;
    const value = parseAngle(control.value, axis);
    if (format === 'UTM' || value === null) {
      return;
    }
    const text = formatMagnitude(value, format);
    this.shownText[axis] = text;
    control.setValue(text, { emitEvent: false });
  }

  protected positionInvalid(): boolean {
    return this.entryFormat() === 'UTM'
      ? this.inpUtm.invalid
      : this.inpLat.invalid || this.inpLon.invalid;
  }

  protected updateErrorMessage() {
    this.errorMessage.set(
      this.inpName.hasError('required') ? 'Please enter a waypoint name.' : ''
    );
  }

  protected handleClose(save: boolean) {
    if (save) {
      this.data.waypoint.name = this.inpName.value;
      this.data.waypoint.description = this.wptDescription;
      if (
        !this.data.waypoint.type ||
        this.templateId() !== this.openedTemplate()
      ) {
        this.data.waypoint.type = this.templateId();
      }
      this.data.waypoint.feature.geometry.coordinates = [
        this.wptLon,
        this.wptLat
      ];
      const properties = (this.data.waypoint.feature.properties ??= {});
      this.details.apply(this.fields(), properties);
      // An icon the template names is saved as the template names it. One
      // picked from the full picker gets the bare-vs-default: treatment that
      // keeps a later symbol override from replacing the user's choice.
      const icon = this.wptIcon();
      properties.skIcon = icon.ref ?? persistSkIcon(icon.svgIcon);
    }
    this.dialogRef.close({ save: save, waypoint: this.data.waypoint });
  }

  /** Whether the template is a built-in or overrides one: its waypoints
   * keep the built-in's type, and are drawn the way that type draws. */
  private drawsAsBuiltin = computed(
    () => !!this.template().builtin || overridesBuiltin(this.template())
  );

  /** An icon as a waypoint of the template's type draws it. A built-in
   * type draws a bare id with its own artwork, as its former category did,
   * and a provider symbol named in full as that symbol, on the map and in
   * the list alike. */
  private drawnAsType(ref: string): string {
    return (
      getResourceIcon('waypoints', {
        type: this.templateId(),
        feature: { properties: { skIcon: ref } }
      } as unknown as SKWaypoint).svgIcon ?? ref
    );
  }

  /** An icon a template names, as stored and as drawn. */
  private refOption(ref: string): IconOption {
    const svgIcon = this.drawsAsBuiltin()
      ? this.drawnAsType(ref)
      : resolveSkIcon(ref);
    return { ref, svgIcon };
  }

  /** The waypoint's own icon, if its template allows it; else the
   * template's default. The stored reference is kept as it is, so an edit
   * never rewrites the icon, even one that can't be drawn just now. */
  private openedIcon(): IconOption {
    const skIcon = this.data.waypoint.feature.properties?.skIcon;
    if (this.iconMode() === 'free') {
      if (!skIcon) {
        return this.templateIcon();
      }
      // A provider template's icon is drawn through the symbols; a
      // built-in's, or an override's, as its type is drawn (getResourceIcon
      // keeps the AtoN, whale … artwork).
      const generic =
        getResourceIcon('waypoints', this.data.waypoint).svgIcon ?? 'waypoint';
      const resolved = resolveSkIcon(skIcon);
      return {
        svgIcon:
          this.drawsAsBuiltin() || resolved === FALLBACK_ICON
            ? generic
            : resolved,
        ref: skIcon
      };
    }
    return skIcon && this.allowedRefs().includes(skIcon)
      ? this.refOption(skIcon)
      : this.templateIcon();
  }

  /** The template's default icon. A provider template's is saved as the
   * template names it, so a symbol override follows it. An override of a
   * built-in with no icon of its own keeps the built-in's. */
  private templateIcon(): IconOption {
    const t = this.template();
    if (this.iconMode() === 'free') {
      const override = overridesBuiltin(t);
      const icon = t.icon || (override ? t.id : PLAIN_WAYPOINT_TEMPLATE);
      const svgIcon = override ? this.drawnAsType(icon) : resolveSkIcon(icon);
      return t.builtin && svgIcon !== FALLBACK_ICON
        ? { svgIcon }
        : { svgIcon, ref: icon };
    }
    const allowed = this.allowedRefs();
    const icon = t.icon;
    return this.refOption(
      (icon &&
        (allowed.includes(icon)
          ? icon
          : allowed.find((r) => iconGlobMatch(icon, r)))) ||
        allowed[0]
    );
  }

  /** What tells two icons apart. In the full picker that is the drawing,
   * since a selection may carry a stored reference the list writes another
   * way (`marina` drawn as an `fsk:marina` override). */
  protected iconKey(i: IconOption): string {
    return this.iconMode() === 'free' ? i.svgIcon : (i.ref ?? i.svgIcon);
  }

  protected handleTemplateChange(id: string | undefined) {
    if (!id) {
      return;
    }
    this.pickedIcon.set(null);
    this.pickedTemplate.set(id);
  }

  protected handleIconSelected(key: string) {
    const icon = this.pickerOptions().find((i) => this.iconKey(i) === key);
    if (icon && this.iconMode() !== 'fixed') {
      this.pickedIcon.set(icon);
    }
  }
}
