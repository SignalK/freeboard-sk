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
 */

import { TemplateField } from './resource-templates';
import { FieldUnit, entryText, parseEntryNumber } from './template-units';

type Bag = Record<string, unknown>;

interface FieldState {
  /** text, choice and number fields */
  text: string;
  initialText: string;
  /** boolean fields */
  checked: boolean;
  initialChecked: boolean;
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
    return `${f.kind}|${f.category ?? ''}|${f.key}`;
  }

  private state(f: TemplateField): FieldState {
    const k = this.stateKey(f);
    let s = this.states.get(k);
    if (!s) {
      const text = this.initialText(f);
      const checked = this.bag[f.key] === true;
      s = { text, initialText: text, checked, initialChecked: checked };
      this.states.set(k, s);
    }
    return s;
  }

  private initialText(f: TemplateField): string {
    const v = this.bag[f.key];
    if (v === undefined || v === null) {
      return '';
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

  setChecked(f: TemplateField, checked: boolean) {
    this.state(f).checked = checked;
  }

  /** The unit symbol shown beside a number field, if it has one. */
  symbol(f: TemplateField): string {
    return this.unitOf(f)?.symbol ?? '';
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
    const text = s.text.trim();
    if (text === '') {
      return f.required ? 'Required' : null;
    }
    if (s.text === s.initialText) {
      // Not edited: a stored value is the provider's business.
      return null;
    }
    if (f.kind === 'text') {
      return f.maxLength !== undefined && s.text.length > f.maxLength
        ? `At most ${f.maxLength} characters`
        : null;
    }
    if (f.kind !== 'number' && f.kind !== 'integer') {
      return null;
    }
    const shown = parseEntryNumber(text);
    if (!Number.isFinite(shown)) {
      return 'Enter a number';
    }
    if (f.kind === 'integer' && !Number.isInteger(shown)) {
      return 'Enter a whole number';
    }
    // Compare where the user typed, against the limit as the user is shown
    // it: typing the rounded minimum back must be accepted.
    const unit = this.unitOf(f);
    const shownLimit = (limit: number) =>
      Number(entryText(unit ? unit.toDisplay(limit) : limit));
    if (f.minimum !== undefined && shown < shownLimit(f.minimum)) {
      return `At least ${this.limitText(f, f.minimum)}`;
    }
    if (f.maximum !== undefined && shown > shownLimit(f.maximum)) {
      return `At most ${this.limitText(f, f.maximum)}`;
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
      const text = f.kind === 'text' ? s.text : s.text.trim();
      if (text.trim() === '') {
        delete bag[f.key];
      } else if (f.kind === 'number' || f.kind === 'integer') {
        const unit = this.unitOf(f);
        const shown = parseEntryNumber(text);
        let stored = unit ? unit.toStored(shown) : shown;
        // Undo the rounding of a limit typed back as shown.
        if (f.minimum !== undefined) stored = Math.max(stored, f.minimum);
        if (f.maximum !== undefined) stored = Math.min(stored, f.maximum);
        bag[f.key] = stored;
      } else {
        bag[f.key] = text;
      }
    }
  }
}
