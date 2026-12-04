/**
 * Resource templates (Structured Resources, SignalK/signalk-server#3407) and
 * the waypoint profile (SignalK/signalk-server#3077).
 *
 * A template declares, as a JSON Schema, the typed fields a resource carries
 * flat in its properties bag. A resource names its template in its root
 * `type`. Pure functions only: the service fetches, this module decides.
 */

import { AtoNsType1 } from '../../icons/atons';
import { PoiIcons } from '../../icons/poi';
import { WaypointIcons } from '../../icons/waypoints';

/** The unit keyword: a Unit Preferences category, value in its base unit. */
export const CATEGORY_KEYWORD = 'x-sk-category';

/** One property of a template schema. Unknown keywords are kept. */
export interface TemplateFieldSchema {
  type?: string | string[];
  title?: string;
  description?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  readOnly?: boolean;
  [CATEGORY_KEYWORD]?: string;
  [keyword: string]: unknown;
}

export interface ResourceTemplate {
  resourceType: string;
  id: string;
  name: string;
  description?: string;
  schema: {
    type: 'object';
    properties?: Record<string, TemplateFieldSchema>;
    required?: string[];
    [keyword: string]: unknown;
  };
  summary?: string[];
  /** Rendered displays by name, `detail` and `summary` (#3407 §1.7).
   *  Rendered by signalk-template-views, which tolerates malformed ones. */
  views?: Record<string, { text: string; format?: string }>;
  /** Whether data entry offers the resource's root `description`
   *  (#3407 §1.5). Only `true` offers it. */
  includeDescription?: boolean;
  /** Whether a client offers the template when the user picks one
   *  (#3407 §1.5). Only `false` withholds it. */
  userCreatable?: boolean;
  icon?: string;
  icons?: string[];
  $source?: string;
  /** Set on the templates Freeboard ships; never on a provider's. */
  builtin?: boolean;
}

const iconIds = (files: string[]) =>
  files.map((f) => f.slice(0, f.lastIndexOf('.')));

const builtin = (
  id: string,
  name: string,
  icons?: string[]
): ResourceTemplate => ({
  resourceType: 'waypoints',
  id,
  name,
  schema: { type: 'object', properties: {} },
  // The built-ins stand for Freeboard's waypoints as they always were, and
  // those always had a description.
  includeDescription: true,
  icon: id,
  ...(icons ? { icons } : {}),
  builtin: true
});

/**
 * The `type` values Freeboard has always written, as templates with no
 * fields (#3077 §1.2), so an existing waypoint needs no migration. Their
 * icons are the dialog's former categories; their names are marked
 * "(legacy)" to set them apart from templates with fields. Only the id is
 * ever stored.
 */
export const BUILTIN_WAYPOINT_TEMPLATES: readonly ResourceTemplate[] = [
  builtin('waypoint', 'Waypoint (legacy)'),
  builtin('pseudoaton', 'Pseudo AtoN (legacy)', [
    'pseudoaton',
    ...iconIds(AtoNsType1.files)
  ]),
  builtin('whale', 'Sightings (legacy)', ['whale']),
  builtin('pob', 'Alarms (legacy)', ['pob']),
  builtin('start-boat', 'Start Boat (legacy)', ['start-boat']),
  builtin('start-pin', 'Start Pin (legacy)', ['start-pin'])
];

const BUILTIN_IDS = new Set(BUILTIN_WAYPOINT_TEMPLATES.map((t) => t.id));

/**
 * Whether a provider's template overrides one of Freeboard's built-ins: it
 * has a built-in's bare id (#3407 §1.5). Waypoints with that `type`, and
 * every plain waypoint for an override of `waypoint`, show under it.
 */
export const overridesBuiltin = (
  template: ResourceTemplate | undefined
): boolean =>
  !!template &&
  !template.builtin &&
  template.resourceType === 'waypoints' &&
  BUILTIN_IDS.has(template.id);

/**
 * The fields an override of a built-in marks `required`. Freeboard treats
 * them as optional: the waypoints it shows under the built-in were never
 * made to fill them in, and none of them may become unsaveable.
 */
export const ignoredRequiredFields = (
  template: ResourceTemplate | undefined
): string[] => {
  if (
    !overridesBuiltin(template) ||
    !Array.isArray(template?.schema?.required)
  ) {
    return [];
  }
  const required = new Set(template.schema.required);
  // Only the fields the form shows: a name it never asks for isn't news.
  return templateFields(template)
    .map((f) => f.key)
    .filter((k) => required.has(k));
};

/** The id of the template a waypoint with no matching `type` shows as. */
export const PLAIN_WAYPOINT_TEMPLATE = 'waypoint';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The templates of one resource type in a `GET /resources/templates`
 * listing. Entries without the members every template must have are skipped;
 * they cannot be used, and a bad entry must not hide the good ones.
 */
export const parseTemplateListing = (
  listing: unknown,
  resourceType: string
): ResourceTemplate[] => {
  if (!isObject(listing)) {
    return [];
  }
  const result: ResourceTemplate[] = [];
  for (const raw of Object.values(listing)) {
    if (
      !isObject(raw) ||
      raw.resourceType !== resourceType ||
      typeof raw.id !== 'string' ||
      raw.id === '' ||
      typeof raw.name !== 'string' ||
      !isObject(raw.schema)
    ) {
      continue;
    }
    // A provider's template must not pass itself off as a built-in, and
    // the optional members are dropped when malformed rather than trusted:
    // they reach string and list operations.
    const t = { ...raw } as unknown as ResourceTemplate;
    delete t.builtin;
    if (typeof raw.icon !== 'string' || raw.icon === '') delete t.icon;
    if (!Array.isArray(raw.icons)) delete t.icons;
    if (!Array.isArray(raw.summary)) delete t.summary;
    if (typeof raw.includeDescription !== 'boolean') {
      delete t.includeDescription;
    }
    if (typeof raw.userCreatable !== 'boolean') delete t.userCreatable;
    if (typeof raw.description !== 'string') delete t.description;
    result.push(t);
  }
  return result;
};

const byName = (a: ResourceTemplate, b: ResourceTemplate) =>
  a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/**
 * The remaining built-ins by name, then the provider's templates by name.
 * The default, "Waypoint (legacy)", is the last built-in, so a dropdown
 * opened on it shows the provider's templates right below. A provider
 * template with a built-in's id replaces that built-in (#3407 §1.5) and is
 * listed with the provider's templates.
 */
export const mergeTemplates = (
  builtins: readonly ResourceTemplate[],
  provided: readonly ResourceTemplate[]
): ResourceTemplate[] => {
  const providedIds = new Set(provided.map((t) => t.id));
  return [
    ...builtins.filter((b) => !providedIds.has(b.id)).sort(byName),
    ...[...provided].sort(byName)
  ];
};

/**
 * The templates a template picker offers. One with `userCreatable: false`
 * describes provider-managed data and is left out (#3407 §1.5), except
 * those named in `keep`: a resource's current template stays selectable.
 */
export const offeredTemplates = (
  templates: readonly ResourceTemplate[],
  ...keep: string[]
): ResourceTemplate[] =>
  templates.filter((t) => t.userCreatable !== false || keep.includes(t.id));

/**
 * The template a resource's `type` names. Matching is exact and
 * case-sensitive (#3407 §1.3); the one exception is a legacy mixed-case
 * spelling of a built-in (`pseudoAtoN`), which Freeboard has always read as
 * the built-in. Undefined means a plain waypoint.
 */
export const findTemplate = (
  templates: readonly ResourceTemplate[],
  type: string | undefined
): ResourceTemplate | undefined => {
  if (!type) {
    return undefined;
  }
  const exact = templates.find((t) => t.id === type);
  if (exact) {
    return exact;
  }
  const legacy = type.toLowerCase();
  return BUILTIN_IDS.has(legacy)
    ? templates.find((t) => t.id === legacy)
    : undefined;
};

/** Names in the bag no template may define (#3407 §1.6). */
export const isReservedName = (name: string, resourceType = 'waypoints') =>
  /^sk[A-Z]/.test(name) ||
  name === 'readOnly' ||
  (resourceType === 'routes' && name === 'coordinatesMeta');

export type FieldKind = 'text' | 'choice' | 'number' | 'integer' | 'boolean';

/** A template field the Details form shows. */
export interface TemplateField {
  key: string;
  kind: FieldKind;
  title: string;
  description?: string;
  required: boolean;
  readOnly: boolean;
  choices?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  /** The Unit Preferences category of a number (`x-sk-category`). */
  category?: string;
  /** A text field holding an RFC 3339 timestamp (`format: date-time`). */
  format?: 'date-time';
}

const finite = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

const fieldKind = (p: TemplateFieldSchema): FieldKind | null => {
  switch (p.type) {
    case 'string':
      return Array.isArray(p.enum) &&
        p.enum.length > 0 &&
        p.enum.every((c) => typeof c === 'string')
        ? 'choice'
        : 'text';
    case 'number':
      return 'number';
    case 'integer':
      return 'integer';
    case 'boolean':
      return 'boolean';
    default:
      // Nested objects, arrays, type lists: neither shown nor edited, and
      // their values stay in the bag.
      return null;
  }
};

/** The fields of a template the Details form shows, in schema order. */
export const templateFields = (
  template: ResourceTemplate | undefined
): TemplateField[] => {
  const properties = template?.schema?.properties;
  if (!isObject(properties)) {
    return [];
  }
  const required = new Set(
    Array.isArray(template?.schema.required) && !overridesBuiltin(template)
      ? template.schema.required
      : []
  );
  const fields: TemplateField[] = [];
  for (const [key, raw] of Object.entries(properties)) {
    if (!isObject(raw) || isReservedName(key, template?.resourceType)) {
      continue;
    }
    const p = raw as TemplateFieldSchema;
    const kind = fieldKind(p);
    if (!kind) {
      continue;
    }
    const category = p[CATEGORY_KEYWORD];
    fields.push({
      key,
      kind,
      title: typeof p.title === 'string' && p.title ? p.title : key,
      description:
        typeof p.description === 'string' ? p.description : undefined,
      required: required.has(key),
      readOnly: p.readOnly === true,
      choices: kind === 'choice' ? (p.enum as string[]) : undefined,
      minimum: finite(p.minimum),
      maximum: finite(p.maximum),
      maxLength: finite(p.maxLength),
      category:
        (kind === 'number' || kind === 'integer') &&
        typeof category === 'string' &&
        category
          ? category
          : undefined,
      format:
        kind === 'text' && p.format === 'date-time' ? 'date-time' : undefined
    });
  }
  return fields;
};

// ---- Icons (#3077 §1.3) ----

const globRegExp = (glob: string) =>
  new RegExp(
    `^${glob
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`
  );

const idPart = (ref: string) => {
  const i = ref.indexOf(':');
  return i < 0 ? ref : ref.slice(i + 1);
};

/**
 * Whether an `icons` entry allows a symbol reference. `*` is the only
 * wildcard. An entry containing `:` matches the full `namespace:id`; one
 * without matches the id in any namespace, including a bare built-in id.
 */
export const iconGlobMatch = (entry: string, ref: string): boolean => {
  const re = globRegExp(entry);
  return entry.includes(':') ? re.test(ref) : re.test(idPart(ref));
};

export const isIconPattern = (entry: string) => entry.includes('*');

/** free: the full picker · fixed: one icon, no picker · constrained: a list */
export type IconMode = 'free' | 'fixed' | 'constrained';

const iconEntries = (template: ResourceTemplate | undefined): string[] =>
  Array.isArray(template?.icons)
    ? template.icons.filter((i): i is string => typeof i === 'string' && !!i)
    : [];

/**
 * The icons a template allows, given the symbols there are to choose from
 * (built-in ids first, then provider refs). Every entry is a glob: a bare
 * `marina` allows the built-in and `custom:marina` alike. Concrete entries
 * come first, in their listed order; one that matches nothing is still
 * offered as written, since listing a symbol adopts it. Patterns add every
 * matching candidate after them.
 */
export const allowedIcons = (
  template: ResourceTemplate | undefined,
  candidates: readonly string[]
): string[] => {
  const entries = iconEntries(template);
  const result: string[] = [];
  const add = (ref: string) => {
    if (!result.includes(ref)) {
      result.push(ref);
    }
  };
  for (const entry of entries.filter((e) => !isIconPattern(e))) {
    const matches = entry.includes(':')
      ? []
      : candidates.filter((c) => iconGlobMatch(entry, c));
    (matches.length ? matches : [entry]).forEach(add);
  }
  const patterns = entries.filter(isIconPattern);
  if (patterns.length) {
    candidates
      .filter((c) => patterns.some((p) => iconGlobMatch(p, c)))
      .forEach(add);
  }
  return result;
};

/**
 * How locked a template's icon is. A pattern counts as a list even when it
 * matches one symbol today, since a new symbol can match it tomorrow.
 */
export const iconMode = (template: ResourceTemplate | undefined): IconMode => {
  const entries = iconEntries(template);
  if (entries.length === 0) {
    return 'free';
  }
  return entries.length === 1 && !isIconPattern(entries[0])
    ? 'fixed'
    : 'constrained';
};

/**
 * The built-in icons a waypoint can be drawn with, as bare ids: the
 * candidates an `icons` pattern is matched against, with the provider's
 * symbols.
 */
export const builtinWaypointIconIds = (): string[] => [
  ...iconIds(WaypointIcons.files),
  ...iconIds(PoiIcons.files),
  ...iconIds(AtoNsType1.files)
];
