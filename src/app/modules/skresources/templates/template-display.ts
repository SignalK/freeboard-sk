/**
 * How a templated resource's fields read where users look at them: the
 * waypoint list's summary line and the waypoint panel (#3077 §2.1 step 5).
 */

import {
  Formatters,
  NumberFormatRequest,
  Position,
  Resource,
  ResourceTemplate as ViewTemplate,
  getView,
  renderSummary,
  renderView,
  usesDescription
} from 'signalk-template-views';
import { Convert, SI_BASE_UNIT, TARGET_UNIT } from 'src/app/lib/convert';
import { CoordsPipe } from 'src/app/lib/pipes';
import { markdownProcessor } from 'src/app/lib/markdown';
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
  options?: {
    category?: string;
    noSymbol?: boolean;
    unit?: SI_BASE_UNIT | TARGET_UNIT;
  }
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
  funnel: DisplayFunnel,
  symbol = true
): string => {
  const category = field.category;
  const funnelled = funnelledAs(category);
  if (funnelled) {
    const options = {
      ...(funnelled.category ? { category: funnelled.category } : {}),
      ...(symbol ? {} : { noSymbol: true })
    };
    return funnel(
      value,
      funnelled.unit,
      Object.keys(options).length ? options : undefined
    );
  }
  const unit =
    symbol &&
    category &&
    !NON_QUANTITY_CATEGORIES.has(category) &&
    Object.hasOwn(baseUnits, category)
      ? baseUnits[category]
      : '';
  return `${entryText(value)}${unit}`;
};

// Own properties only: a category named `constructor` must not reach
// Object.prototype.
const funnelledAs = (category: string | undefined) =>
  category && Object.hasOwn(FUNNELLED, category)
    ? FUNNELLED[category]
    : undefined;

/**
 * Common abbreviations a view may use for a unit. Checked after the unit
 * names and the symbols Freeboard shows, because the server's Unit
 * Preferences can replace those symbols (`foot` for `ft`).
 */
const UNIT_ABBREVIATIONS: Readonly<Record<string, TARGET_UNIT>> = {
  ft: 'foot',
  fm: 'fathom',
  yd: 'yard',
  mi: 'mile',
  km: 'kilometer',
  nmi: 'naut-mile',
  NM: 'naut-mile',
  kt: 'kn',
  kts: 'kn',
  kph: 'km/h',
  '°C': 'C',
  '°F': 'F',
  '°': 'degree',
  deg: 'degree',
  '%': 'percent'
};

/**
 * The unit a view's `{{depth|<unit>}}` names, if Freeboard can show the
 * base unit in it: a Unit Preferences unit name (`foot`, `kn`,
 * `naut-mile`), the symbol Freeboard shows, or a common abbreviation
 * (`ft`, `nmi`).
 */
export const viewUnit = (
  baseUnit: SI_BASE_UNIT,
  unit: string
): SI_BASE_UNIT | TARGET_UNIT | undefined => {
  if (unit === baseUnit || (baseUnit === 'm' && unit === 'meter')) {
    // A ratio has no symbol to show: the user's display (a percentage)
    // says more than "0.9ratio".
    return baseUnit === 'ratio' ? undefined : baseUnit;
  }
  const targets = Convert.targetUnits(baseUnit);
  const abbreviated = Object.hasOwn(UNIT_ABBREVIATIONS, unit)
    ? UNIT_ABBREVIATIONS[unit]
    : undefined;
  return (
    targets.find((u) => u === unit) ??
    targets.find((u) => Convert.getSymbol(u) === unit) ??
    targets.find((u) => u === abbreviated)
  );
};

/**
 * The views' number formatter (signalk-template-views): the funnel, so a
 * view follows the same unit settings as the rest of Freeboard. Null for a
 * unit Freeboard can't convert to: the view then shows the usual value.
 */
export const formatViewNumber = (
  value: number,
  request: NumberFormatRequest,
  baseUnits: Readonly<Record<string, string>>,
  funnel: DisplayFunnel
): string | null => {
  if (request.unit === undefined) {
    return formatTemplateNumber(
      value,
      { kind: 'number', category: request.category },
      baseUnits,
      funnel,
      request.symbol
    );
  }
  const funnelled = funnelledAs(request.category);
  const unit = funnelled && viewUnit(funnelled.unit, request.unit);
  if (!funnelled || !unit) {
    return null;
  }
  return funnel(value, funnelled.unit, {
    unit,
    ...(request.symbol ? {} : { noSymbol: true })
  });
};

/** A view's `@position`, `@latitude` or `@longitude`, in the user's format. */
export const formatViewPosition = (
  position: Position,
  part: 'position' | 'latitude' | 'longitude',
  positionFormat: string
): string => {
  const coords = new CoordsPipe();
  const lat = coords.transform(position.latitude, positionFormat, true);
  const lon = coords.transform(position.longitude, positionFormat, false);
  return part === 'latitude'
    ? lat
    : part === 'longitude'
      ? lon
      : `${lat}, ${lon}`;
};

/** The view formatters Freeboard supplies, from the user's settings. */
export const viewFormatters = (settings: {
  baseUnits: () => Readonly<Record<string, string>>;
  funnel: DisplayFunnel;
  positionFormat: () => string;
}): Formatters => ({
  number: (value, request) =>
    formatViewNumber(value, request, settings.baseUnits(), settings.funnel),
  dateTime: (value) => formatDateTime(value),
  position: (position, part) =>
    formatViewPosition(position, part, settings.positionFormat())
});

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

/** A templated resource's `detail` view, rendered as Markdown. */
export interface DetailView {
  markdown: string;
  /** The view prints the description, so the panel doesn't show it again. */
  placesDescription: boolean;
}

/**
 * The template's `detail` view for a resource, or null when the panel
 * shows its own field display instead: no view, a format other than
 * Markdown, or text that doesn't render (#3407 §1.7).
 */
export const detailView = (
  template: ResourceTemplate | undefined,
  resource: object,
  formatters: Formatters
): DetailView | null => {
  const viewTemplate = template as ViewTemplate | undefined;
  const result = renderView(viewTemplate, resource as Resource, 'detail', {
    formatters
  });
  return result.ok
    ? {
        markdown: result.markdown,
        placesDescription: usesDescription(getView(viewTemplate, 'detail'))
      }
    : null;
};

/** Longest summary a list row keeps; the row itself shows far less. */
const SUMMARY_MAX = 200;

const plainCache = new Map<string, string>();

interface MdNode {
  type: string;
  value?: string;
  alt?: string;
  children?: MdNode[];
}

/** Nodes whose children run on in one line of text. */
const PHRASING = new Set([
  'paragraph',
  'heading',
  'emphasis',
  'strong',
  'delete',
  'link',
  'linkReference',
  'tableCell'
]);

const nodeText = (node: MdNode): string => {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'code':
      return node.value ?? '';
    case 'image':
    case 'imageReference':
      return node.alt ?? '';
    case 'html':
      // Raw HTML is markup, not words.
      return '';
    case 'break':
      return ' ';
    default:
      return (node.children ?? [])
        .map(nodeText)
        .join(PHRASING.has(node.type) ? '' : ' ');
  }
};

/**
 * Markdown as one line of plain text, cut off with "…" past SUMMARY_MAX.
 * Rows redraw often and their summaries rarely change, so answers are
 * cached.
 */
export const markdownLine = (markdown: string): string => {
  const cached = plainCache.get(markdown);
  if (cached !== undefined) {
    return cached;
  }
  const tree = markdownProcessor.parse(markdown) as unknown as MdNode;
  let text = nodeText(tree).replace(/\s+/g, ' ').trim();
  if (text.length > SUMMARY_MAX) {
    text = `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
  }
  if (plainCache.size >= 1000) {
    plainCache.clear();
  }
  plainCache.set(markdown, text);
  return text;
};

/**
 * A templated resource's one-line summary for a list row, as plain text:
 * the template's `summary` view, or else its `summary` field list, e.g.
 * `Diesel · 2.1m` (#3407 §1.7).
 */
export const summaryText = (
  template: ResourceTemplate | undefined,
  resource: object,
  formatters: Formatters
): string =>
  markdownLine(
    renderSummary(template as ViewTemplate | undefined, resource as Resource, {
      formatters
    }).markdown
  );
