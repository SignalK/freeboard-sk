/**
 * How a templated resource's fields read where users look at them: the
 * waypoint list's summary line and the waypoint panel (#3077 §2.1 step 5).
 */

import { SI_BASE_UNIT } from 'src/app/lib/convert';
import {
  ResourceTemplate,
  TemplateField,
  templateFields
} from './resource-templates';
import { NON_QUANTITY_CATEGORIES, entryText } from './template-units';
import { formatDateTime } from './template-datetime';

/** AppFacade.formatValueForDisplay(), the display funnel. */
export type DisplayFunnel = (
  value: number,
  sourceUnit: SI_BASE_UNIT,
  options?: { category?: string }
) => string;

/**
 * Categories the funnel formats in the user's units. `distance` passes no
 * category: the funnel reads a metre value with none as a distance. `time`
 * is left out: the funnel shows seconds as an elapsed time rounded down to
 * whole minutes, so 30 s would read "0 min", and the dialog enters it in
 * seconds.
 */
const FUNNELLED: Record<string, { unit: SI_BASE_UNIT; category?: string }> = {
  speed: { unit: 'm/s' },
  temperature: { unit: 'K' },
  distance: { unit: 'm' },
  depth: { unit: 'm', category: 'depth' },
  length: { unit: 'm', category: 'length' },
  angle: { unit: 'rad' },
  angleDegrees: { unit: 'deg' },
  percentage: { unit: 'ratio' }
};

/**
 * A number field's value as shown. A quantity the funnel knows goes through
 * it, so it follows the user's unit settings everywhere else in Freeboard,
 * whole numbers included: the dialog keeps those in the base unit only so
 * that an entry stays whole when stored, which display doesn't need. The
 * funnel takes only the units it converts, so any other category shows in
 * its base unit, written the way the funnel writes one. A category that is
 * not a quantity has no unit to show.
 */
export const formatTemplateNumber = (
  value: number,
  field: Pick<TemplateField, 'kind' | 'category'>,
  baseUnits: Readonly<Record<string, string>>,
  funnel: DisplayFunnel
): string => {
  const category = field.category;
  // Own properties only: a category named `constructor` must not reach
  // Object.prototype.
  const funnelled =
    category && Object.hasOwn(FUNNELLED, category)
      ? FUNNELLED[category]
      : undefined;
  if (funnelled) {
    return funnel(
      value,
      funnelled.unit,
      funnelled.category ? { category: funnelled.category } : undefined
    );
  }
  const unit =
    category &&
    !NON_QUANTITY_CATEGORIES.has(category) &&
    Object.hasOwn(baseUnits, category)
      ? baseUnits[category]
      : '';
  return `${entryText(value)}${unit}`;
};

export type NumberFormatter = (value: number, field: TemplateField) => string;

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';

/** A field's value as text, or null when there is nothing to show. */
const valueText = (
  field: TemplateField,
  value: unknown,
  formatNumber: NumberFormatter
): string | null => {
  if (isEmpty(value)) {
    return null;
  }
  if (field.kind === 'boolean') {
    return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : null;
  }
  if (field.kind === 'number' || field.kind === 'integer') {
    return typeof value === 'number' && Number.isFinite(value)
      ? formatNumber(value, field)
      : null;
  }
  if (field.format === 'date-time' && typeof value === 'string') {
    return formatDateTime(value);
  }
  // Text and choice values show as stored.
  return typeof value === 'object' ? null : String(value);
};

/** Every template field with a value, labelled, in schema order. */
export const displayFields = (
  template: ResourceTemplate | undefined,
  bag: Readonly<Record<string, unknown>> | undefined,
  formatNumber: NumberFormatter
): Array<{ key: string; title: string; value: string }> =>
  templateFields(template).flatMap((f) => {
    const value = valueText(f, bag?.[f.key], formatNumber);
    return value === null ? [] : [{ key: f.key, title: f.title, value }];
  });

/**
 * The template's `summary` fields as one compact line, e.g.
 * `Diesel · 2.1m`. A yes/no field shows its title when it is yes and is left
 * out when it is no: a bare "Yes" in a list row would not say what it means.
 */
export const summaryLine = (
  template: ResourceTemplate | undefined,
  bag: Readonly<Record<string, unknown>> | undefined,
  formatNumber: NumberFormatter
): string => {
  const summary = Array.isArray(template?.summary) ? template.summary : [];
  const fields = new Map(templateFields(template).map((f) => [f.key, f]));
  return summary
    .flatMap((key) => {
      const f = fields.get(key);
      const value = bag?.[key];
      if (!f) {
        return [];
      }
      if (f.kind === 'boolean') {
        return value === true ? [f.title] : [];
      }
      const text = valueText(f, value, formatNumber);
      return text === null ? [] : [text];
    })
    .join(' · ');
};
