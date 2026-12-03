import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { AppFacade } from 'src/app/app.facade';
import { ResourceTemplatesService } from '../../templates/resource-templates.service';
import {
  TemplateField,
  templateFields
} from '../../templates/resource-templates';
import {
  FieldUnit,
  entryText,
  fieldUnit,
  parseEntryNumber
} from '../../templates/template-units';
import {
  FieldCriterion,
  SearchableWaypoint,
  WaypointSearch,
  templateCounts
} from '../../templates/waypoint-search';
import { WaypointSearchService } from '../../templates/waypoint-search.service';

export interface WaypointSearchDialogData {
  /** The loaded waypoints, to count per template. */
  waypoints: SearchableWaypoint[];
  /** Whether the waypoints are loaded by area, so not all are searched. */
  loadedByArea: boolean;
  /** How many waypoints are loaded in all. */
  total: number;
  /** Whether the vessel's position is known, to measure distance from. */
  hasFix: boolean;
}

/** What the dialog closes with when the user searches (null clears). */
export interface WaypointSearchDialogResult {
  search: WaypointSearch | null;
}

/** One field's row as typed. Blank means "any". */
interface FieldEntry {
  text: string;
  choice: string;
  yesNo: '' | 'yes' | 'no';
  min: string;
  max: string;
}

const BLANK: FieldEntry = { text: '', choice: '', yesNo: '', min: '', max: '' };

/**
 * The Waypoints list's search form: a distance from the vessel, a template
 * (or any), then one row per field of the template. No operators to pick:
 * text contains, a choice equals, yes/no, and a number lies between optional
 * limits entered in the user's units.
 */
@Component({
  selector: 'waypoint-search-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule
  ],
  template: `
    <h2 mat-dialog-title class="_ap-ws-title">
      <mat-icon>manage_search</mat-icon> Search waypoints
    </h2>
    <mat-dialog-content class="_ap-ws">
      @let du = distanceUnit();
      <mat-form-field floatLabel="always" style="width: 100%">
        <mat-label>Within distance of the vessel</mat-label>
        <input
          matInput
          type="text"
          inputmode="decimal"
          autocomplete="off"
          placeholder="Any"
          data-field="distance"
          [ngModel]="within()"
          (ngModelChange)="within.set($event)"
        />
        @if (du?.symbol) {
          <span matTextSuffix>{{ du?.symbol }}</span>
        }
        @if (withinError(); as err) {
          <mat-hint class="_ap-ws-error">{{ err }}</mat-hint>
        } @else if (!data.hasFix) {
          <mat-hint>No vessel position at the moment</mat-hint>
        }
      </mat-form-field>

      <mat-form-field floatLabel="always" style="width: 100%">
        <mat-label>Template</mat-label>
        <mat-select
          aria-label="Template"
          [placeholder]="'Any template (' + data.total + ')'"
          [value]="templateId()"
          (selectionChange)="selectTemplate($event.value)"
        >
          <mat-option value="">Any template ({{ data.total }})</mat-option>
          @for (t of templateList(); track t.id) {
            <mat-option [value]="t.id"
              >{{ t.name }} ({{ counts().get(t.id) ?? 0 }})</mat-option
            >
          }
        </mat-select>
        @if (data.loadedByArea) {
          <mat-hint>Searches the waypoints loaded so far</mat-hint>
        }
      </mat-form-field>

      @if (templateId() && !fields().length) {
        <p class="_ap-ws-note">
          This template has no fields: the search lists its waypoints.
        </p>
      }

      @for (f of fields(); track f.kind + f.key) {
        @let e = entry(f.key);
        @switch (f.kind) {
          @case ('boolean') {
            <div class="_ap-ws-flag" [attr.data-field]="f.key">
              <span class="_ap-ws-flag-title">{{ f.title }}</span>
              <mat-button-toggle-group
                hideSingleSelectionIndicator
                [attr.aria-label]="f.title"
                [value]="e.yesNo"
                (change)="update(f.key, { yesNo: $event.value })"
              >
                <mat-button-toggle value="">Any</mat-button-toggle>
                <mat-button-toggle value="yes">Yes</mat-button-toggle>
                <mat-button-toggle value="no">No</mat-button-toggle>
              </mat-button-toggle-group>
            </div>
          }
          @case ('choice') {
            <mat-form-field floatLabel="always" style="width: 100%">
              <mat-label>{{ f.title }}</mat-label>
              <mat-select
                [attr.data-field]="f.key"
                [value]="e.choice"
                (selectionChange)="update(f.key, { choice: $event.value })"
              >
                <mat-option value="">Any</mat-option>
                @for (c of f.choices; track c) {
                  <mat-option [value]="c">{{ c }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }
          @case ('text') {
            <mat-form-field floatLabel="always" style="width: 100%">
              <mat-label>{{ f.title }} contains</mat-label>
              <input
                matInput
                type="text"
                autocomplete="off"
                placeholder="Any"
                [attr.data-field]="f.key"
                [ngModel]="e.text"
                (ngModelChange)="update(f.key, { text: $event })"
              />
            </mat-form-field>
          }
          @default {
            @let unit = unitOf(f);
            <div class="_ap-ws-range-title">{{ f.title }}</div>
            <div class="_ap-ws-range" [attr.data-field]="f.key">
              <mat-form-field floatLabel="always">
                <mat-label>At least</mat-label>
                <input
                  matInput
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="Any"
                  data-limit="min"
                  [ngModel]="e.min"
                  (ngModelChange)="update(f.key, { min: $event })"
                />
                @if (unit?.symbol) {
                  <span matTextSuffix>{{ unit?.symbol }}</span>
                }
                @if (limitError(f, 'min'); as err) {
                  <mat-hint class="_ap-ws-error">{{ err }}</mat-hint>
                }
              </mat-form-field>
              <mat-form-field floatLabel="always">
                <mat-label>At most</mat-label>
                <input
                  matInput
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="Any"
                  data-limit="max"
                  [ngModel]="e.max"
                  (ngModelChange)="update(f.key, { max: $event })"
                />
                @if (unit?.symbol) {
                  <span matTextSuffix>{{ unit?.symbol }}</span>
                }
                @if (limitError(f, 'max'); as err) {
                  <mat-hint class="_ap-ws-error">{{ err }}</mat-hint>
                }
              </mat-form-field>
            </div>
          }
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions class="_ap-ws-actions">
      <button mat-button (click)="clearForm()">Clear</button>
      <span style="flex: 1 1 auto"></span>
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-flat-button (click)="search()">Search</button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      ._ap-ws {
        min-width: 260px;
        max-width: 420px;
      }
      ._ap-ws-title {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      ._ap-ws-note {
        font-size: 10pt;
      }
      ._ap-ws-flag {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 4px 8px;
        margin: 4px 0 16px;
      }
      ._ap-ws-flag-title {
        flex: 1 1 auto;
      }
      ._ap-ws-range-title {
        margin-bottom: 4px;
      }
      ._ap-ws-range {
        display: flex;
        gap: 8px;
      }
      ._ap-ws-range mat-form-field {
        flex: 1 1 0;
        min-width: 0;
      }
      ._ap-ws-error {
        color: var(--mat-form-field-error-text-color, #b3261e);
      }
    `
  ]
})
export class WaypointSearchDialog {
  protected readonly data = inject<WaypointSearchDialogData>(MAT_DIALOG_DATA);
  private dialogRef = inject(MatDialogRef<WaypointSearchDialog>);
  private app = inject(AppFacade);
  private templates = inject(ResourceTemplatesService);
  private searchSvc = inject(WaypointSearchService);

  protected readonly templateList = this.templates.waypointTemplates;
  /** Counted against the live templates: the list's refresh may still be
   *  bringing in a new one when the dialog opens. */
  protected readonly counts = computed(() =>
    templateCounts(this.templateList(), this.data.waypoints)
  );
  protected readonly templateId = signal('');
  protected readonly within = signal('');
  private readonly entries = signal<Record<string, FieldEntry>>({});
  /**
   * The limits the dialog opened with, by `<field>:min|max` or `distance`.
   * An input left as it opened keeps its stored value exactly: the shown
   * text is rounded, so re-reading it would change the search.
   */
  private readonly restored = new Map<
    string,
    { text: string; stored: number }
  >();

  protected readonly fields = computed(() =>
    templateFields(this.templateList().find((t) => t.id === this.templateId()))
  );

  constructor() {
    const current = this.searchSvc.active();
    if (current) {
      this.templateId.set(current.templateId ?? '');
      this.entries.set(this.entriesOf(current));
      if (current.withinMetres !== undefined) {
        const du = this.distanceUnit();
        const text = entryText(
          du ? du.toDisplay(current.withinMetres) : current.withinMetres
        );
        this.restored.set('distance', { text, stored: current.withinMetres });
        this.within.set(text);
      }
    }
  }

  /** The unit a distance is entered in: the user's distance unit. */
  protected distanceUnit(): FieldUnit | null {
    return fieldUnit(
      { kind: 'number', category: 'distance' },
      this.templates.baseUnits(),
      this.app.config.units
    );
  }

  /** The distance limit in metres: undefined when blank, NaN when bad. */
  private withinMetres(): number | undefined {
    const text = this.within().trim();
    if (!text) {
      return undefined;
    }
    const restored = this.restored.get('distance');
    if (restored && restored.text === text) {
      return restored.stored;
    }
    const shown = parseEntryNumber(text);
    if (!Number.isFinite(shown) || shown < 0) {
      return NaN;
    }
    const du = this.distanceUnit();
    return du ? du.toStored(shown) : shown;
  }

  protected withinError(): string | null {
    return Number.isNaN(this.withinMetres()) ? 'Enter a distance' : null;
  }

  protected unitOf(f: TemplateField): FieldUnit | null {
    return fieldUnit(f, this.templates.baseUnits(), this.app.config.units);
  }

  // Own properties only: a field named `constructor` or `toString` must not
  // read Object.prototype.
  protected entry(key: string): FieldEntry {
    const all = this.entries();
    return Object.hasOwn(all, key) ? all[key] : BLANK;
  }

  protected update(key: string, change: Partial<FieldEntry>) {
    this.entries.update((all) => ({
      ...all,
      [key]: { ...(Object.hasOwn(all, key) ? all[key] : BLANK), ...change }
    }));
  }

  protected selectTemplate(id: string) {
    this.templateId.set(id);
    this.entries.set({});
    // Another template's field may share a key but not a unit.
    [...this.restored.keys()]
      .filter((k) => k !== 'distance')
      .forEach((k) => this.restored.delete(k));
  }

  protected clearForm() {
    this.templateId.set('');
    this.within.set('');
    this.entries.set({});
    this.restored.clear();
  }

  /** A limit in the stored unit: undefined when blank, NaN when not a number. */
  private storedLimit(
    f: TemplateField,
    which: 'min' | 'max'
  ): number | undefined {
    const e = this.entry(f.key);
    const text = which === 'min' ? e.min : e.max;
    if (!text.trim()) {
      return undefined;
    }
    const restored = this.restored.get(`${f.key}:${which}`);
    if (restored && restored.text === text) {
      return restored.stored;
    }
    const shown = parseEntryNumber(text);
    if (!Number.isFinite(shown)) {
      return NaN;
    }
    const unit = this.unitOf(f);
    return unit ? unit.toStored(shown) : shown;
  }

  protected limitError(f: TemplateField, which: 'min' | 'max'): string | null {
    if (f.kind !== 'number' && f.kind !== 'integer') {
      return null;
    }
    const value = this.storedLimit(f, which);
    if (value === undefined) {
      return null;
    }
    if (Number.isNaN(value)) {
      return 'Enter a number';
    }
    if (f.kind === 'integer' && !Number.isInteger(value)) {
      return 'Enter a whole number';
    }
    if (which === 'max') {
      const min = this.storedLimit(f, 'min');
      if (min !== undefined && !Number.isNaN(min) && value < min) {
        return 'Less than the lowest';
      }
    }
    return null;
  }

  private criterionOf(f: TemplateField): FieldCriterion | null {
    const e = this.entry(f.key);
    switch (f.kind) {
      case 'text':
        return e.text.trim()
          ? { key: f.key, kind: 'text', contains: e.text.trim() }
          : null;
      case 'choice':
        return e.choice
          ? { key: f.key, kind: 'choice', equals: e.choice }
          : null;
      case 'boolean':
        return e.yesNo
          ? { key: f.key, kind: 'boolean', equals: e.yesNo === 'yes' }
          : null;
      default: {
        const atLeast = this.storedLimit(f, 'min');
        const atMost = this.storedLimit(f, 'max');
        if (atLeast === undefined && atMost === undefined) {
          return null;
        }
        return {
          key: f.key,
          kind: f.kind,
          ...(atLeast !== undefined ? { atLeast } : {}),
          ...(atMost !== undefined ? { atMost } : {})
        };
      }
    }
  }

  /** The form as a search, or null when it asks for nothing. */
  private build(): WaypointSearch | null {
    const templateId = this.templateId() || null;
    const withinMetres = this.withinMetres();
    if (templateId === null && withinMetres === undefined) {
      return null;
    }
    return {
      templateId,
      criteria: this.fields()
        .map((f) => this.criterionOf(f))
        .filter((c): c is FieldCriterion => c !== null),
      ...(withinMetres !== undefined ? { withinMetres } : {})
    };
  }

  /** Search, or clear the search when the form asks for nothing. */
  protected search() {
    const invalid =
      !!this.withinError() ||
      this.fields().some(
        (f) => this.limitError(f, 'min') || this.limitError(f, 'max')
      );
    if (invalid) {
      return;
    }
    const result: WaypointSearchDialogResult = { search: this.build() };
    this.dialogRef.close(result);
  }

  /** The rows of a search, as it was typed: limits in the entry unit. */
  private entriesOf(search: WaypointSearch): Record<string, FieldEntry> {
    const fields = new Map(this.fields().map((f) => [f.key, f]));
    const all: Record<string, FieldEntry> = {};
    for (const c of search.criteria) {
      const f = fields.get(c.key);
      if (!f) {
        continue;
      }
      const e = { ...BLANK };
      if (c.kind === 'text') {
        e.text = c.contains;
      } else if (c.kind === 'choice') {
        e.choice = c.equals;
      } else if (c.kind === 'boolean') {
        e.yesNo = c.equals ? 'yes' : 'no';
      } else {
        const unit = this.unitOf(f);
        const shown = (which: 'min' | 'max', v?: number) => {
          if (v === undefined) {
            return '';
          }
          const text = entryText(unit ? unit.toDisplay(v) : v);
          this.restored.set(`${c.key}:${which}`, { text, stored: v });
          return text;
        };
        e.min = shown('min', c.atLeast);
        e.max = shown('max', c.atMost);
      }
      all[c.key] = e;
    }
    return all;
  }
}
