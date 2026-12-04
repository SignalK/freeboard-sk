/**
 * The state behind the waypoint dialog's Details section: what each template
 * field shows, whether the entry is valid, and what saving writes back.
 *
 * Values live flat in the waypoint's `feature.properties`. The bag is open,
 * so saving writes only fields the user changed and never removes a key the
 * form does not show (#3407 §1.9). A field left as it opened keeps its stored
 * value exactly, so a depth shown rounded in feet is not re-stored rounded.
 *
 * Numbers are shown and entered with Convert rather than the display funnel
 * (formatValueForDisplay): an entry needs one fixed unit and an exact inverse,
 * and the funnel switches units by size (metres below 1000 m for kilometres)
 * and rounds. Limits are worded in that same entry unit.
 *
 * A date-time field is entered with the browser's date-time picker, in local
 * time, and stored back in UTC. One the user cannot edit shows its local
 * date and time as text, like the waypoint panel.
 */

import { TemplateField } from './resource-templates';
import { FieldUnit, entryText, parseEntryNumber } from './template-units';
import {
  formatDateTime,
  fromLocalInput,
  parseDateTime,
  toLocalInput
} from './template-datetime';

type Bag = Record<string, unknown>;

interface FieldState {
  /** text, choice and number fields */
  text: string;
  initialText: string;
  /** boolean fields */
  checked: boolean;
  initialChecked: boolean;
  /** A date-time picker is part filled: it reports that as empty. */
  partial: boolean;
}

export class TemplateDetails {
  // Keyed by key and kind, so a field keeps its edit when the user switches
  // to another template and back, but a same-named field of another kind
  // starts from the stored value.
  private states = new Map<string, FieldState>();

  constructor(
    private bag: Bag,
    private unitOf: (field: TemplateField) => FieldUnit | null
  ) {}

  private stateKey(f: TemplateField) {
    return `${f.kind}|${f.category ?? ''}|${f.format ?? ''}|${f.key}`;
  }

  private state(f: TemplateField): FieldState {
    const k = this.stateKey(f);
    let s = this.states.get(k);
    if (!s) {
      const text = this.initialText(f);
      const checked = this.bag[f.key] === true;
      s = {
        text,
        initialText: text,
        checked,
        initialChecked: checked,
        partial: false
      };
      this.states.set(k, s);
    }
    return s;
  }

  /** Whether a field cannot be edited, on its own or as part of a
   *  read-only waypoint. */
  private locked(f: TemplateField): boolean {
    return f.readOnly || this.bag.readOnly === true;
  }

  /**
   * Whether a field is entered with the date-time picker. Not when its
   * stored value is no date-time: a picker cannot show that, so it stays
   * text the user can see and correct.
   */
  picker(f: TemplateField): boolean {
    if (f.format !== 'date-time' || this.locked(f)) {
      return false;
    }
    const v = this.bag[f.key];
    return (
      v === undefined ||
      v === null ||
      v === '' ||
      (typeof v === 'string' && parseDateTime(v) !== null)
    );
  }

  private initialText(f: TemplateField): string {
    const v = this.bag[f.key];
    if (v === undefined || v === null) {
      return '';
    }
    if (f.format === 'date-time' && typeof v === 'string') {
      const ms = parseDateTime(v);
      if (ms !== null) {
        return this.locked(f) ? formatDateTime(v) : toLocalInput(ms);
      }
    }
    if (
      (f.kind === 'number' || f.kind === 'integer') &&
      typeof v === 'number'
    ) {
      const unit = this.unitOf(f);
      return entryText(unit ? unit.toDisplay(v) : v);
    }
    return typeof v === 'object' ? '' : String(v);
  }

  /** What an input shows. */
  text(f: TemplateField): string {
    return this.state(f).text;
  }

  checked(f: TemplateField): boolean {
    return this.state(f).checked;
  }

  setText(f: TemplateField, text: string) {
    this.state(f).text = text;
  }

  /**
   * The input's `validity.badInput`. A date-time picker sets it while it
   * shows a part-entered value, which it reports as empty. Moving between
   * part-entered and empty fires no `input` event (the value stays empty),
   * so the dialog also reports it on `keyup`.
   */
  setPartial(f: TemplateField, partial: boolean) {
    this.state(f).partial = partial;
  }

  setChecked(f: TemplateField, checked: boolean) {
    this.state(f).checked = checked;
  }

  /** The unit symbol shown beside a number field, if it has one. */
  symbol(f: TemplateField): string {
    return this.unitOf(f)?.symbol ?? '';
  }

  /** A field's limits. A whole number's round inward, so a valid entry is
   *  never clamped to a fraction. */
  private limits(f: TemplateField): { min?: number; max?: number } {
    const whole = f.kind === 'integer';
    return {
      min: f.minimum !== undefined && whole ? Math.ceil(f.minimum) : f.minimum,
      max: f.maximum !== undefined && whole ? Math.floor(f.maximum) : f.maximum
    };
  }

  private limitText(f: TemplateField, limit: number): string {
    const unit = this.unitOf(f);
    const shown = entryText(unit ? unit.toDisplay(limit) : limit);
    return unit?.symbol ? `${shown} ${unit.symbol}` : shown;
  }

  /** The message for an invalid entry, or null. */
  error(f: TemplateField): string | null {
    if (f.readOnly || f.kind === 'boolean') {
      return null;
    }
    const s = this.state(f);
    if (s.partial && this.picker(f)) {
      // Saving would remove the stored value the user only half changed.
      return 'Enter a date and time';
    }
    const text = s.text.trim();
    if (text === '') {
      return f.required ? 'Required' : null;
    }
    if (s.text === s.initialText) {
      // Not edited: a stored value is the provider's business.
      return null;
    }
    if (f.format === 'date-time') {
      if (this.picker(f)) {
        return fromLocalInput(text) !== null ? null : 'Enter a date and time';
      }
      return parseDateTime(text) !== null
        ? null
        : 'Enter a date and time like 2026-04-17T11:34:10Z';
    }
    if (f.kind === 'text') {
      return f.maxLength !== undefined && s.text.length > f.maxLength
        ? `At most ${f.maxLength} characters`
        : null;
    }
    if (f.kind === 'choice') {
      // An edit kept from another template's same-named field may not be
      // one of this template's choices.
      return f.choices?.includes(s.text) ? null : 'Choose one of the values';
    }
    const shown = parseEntryNumber(text);
    if (!Number.isFinite(shown)) {
      return 'Enter a number';
    }
    if (f.kind === 'integer' && !Number.isInteger(shown)) {
      return 'Enter a whole number';
    }
    const unit = this.unitOf(f);
    if (!Number.isFinite(unit ? unit.toStored(shown) : shown)) {
      return 'Too large';
    }
    // Compare where the user typed, against the limit as the user is shown
    // it: typing the rounded minimum back must be accepted.
    const shownLimit = (limit: number) =>
      Number(entryText(unit ? unit.toDisplay(limit) : limit));
    const { min, max } = this.limits(f);
    if (min !== undefined && shown < shownLimit(min)) {
      return `At least ${this.limitText(f, min)}`;
    }
    if (max !== undefined && shown > shownLimit(max)) {
      return `At most ${this.limitText(f, max)}`;
    }
    return null;
  }

  valid(fields: readonly TemplateField[]): boolean {
    return fields.every((f) => this.error(f) === null);
  }

  /** Write the changed fields into the bag. Assumes valid(fields). */
  apply(fields: readonly TemplateField[], bag: Bag = this.bag) {
    for (const f of fields) {
      if (f.readOnly) {
        continue;
      }
      const s = this.state(f);
      if (f.kind === 'boolean') {
        if (s.checked !== s.initialChecked) {
          bag[f.key] = s.checked;
        } else if (f.required && bag[f.key] === undefined) {
          bag[f.key] = false;
        }
        continue;
      }
      if (s.text === s.initialText) {
        continue;
      }
      if (s.text.trim() === '') {
        delete bag[f.key];
      } else if (f.format === 'date-time') {
        bag[f.key] = this.picker(f)
          ? (fromLocalInput(s.text.trim()) ?? s.text)
          : s.text.trim();
      } else if (f.kind === 'number' || f.kind === 'integer') {
        const unit = this.unitOf(f);
        const shown = parseEntryNumber(s.text);
        let stored = unit ? unit.toStored(shown) : shown;
        // Undo the rounding of a limit typed back as shown.
        const { min, max } = this.limits(f);
        if (min !== undefined) stored = Math.max(stored, min);
        if (max !== undefined) stored = Math.min(stored, max);
        bag[f.key] = stored;
      } else {
        // Text and choices are stored exactly as typed or listed.
        bag[f.key] = s.text;
      }
    }
  }
}
