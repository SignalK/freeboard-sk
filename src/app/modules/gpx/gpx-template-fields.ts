/**
 * A waypoint's template and its fields in GPX (SignalK/signalk-server#3077
 * §1.6). The root `type` travels as `<extensions><signalk><template>` and
 * each template field as a flat child of `<signalk>`, named by its key, with
 * its value in the stored base unit. Pure functions; the GPX classes write
 * and read the elements.
 */

import {
  FieldKind,
  ResourceTemplate,
  isReservedName,
  templateFields
} from 'src/app/modules/skresources/templates/resource-templates';

/** The template a waypoint's `type` names, or undefined when not known. */
export type TemplateLookup = (
  type: string | undefined
) => ResourceTemplate | undefined;

export type TemplateFieldValue = string | number | boolean;

/** The `<signalk>` children Freeboard writes for itself, which a field of
 *  the same name cannot share. */
const SIGNALK_KEYS = new Set(['uuid', 'template', 'skIcon']);

/** Whether a key can name an XML element: no namespace prefix, and not one
 *  of the names XML reserves. Letters may be any script's, so a key such as
 *  `profundidad_mínima` is kept; the classes are a subset of XML's name
 *  characters. */
const isElementName = (key: string) =>
  /^[\p{L}_][\p{L}\p{M}\p{Nd}_.-]*$/u.test(key) && !/^xml/i.test(key);

/** Names xml2js cannot read back as an element: `_` is where it keeps an
 *  element's text, so a child of that name fails the whole file, and it
 *  tests names with `in`, so one inherited from Object (`constructor`,
 *  `toString`) parses as that function rather than the value. */
const isParserName = (key: string) => key === '_' || key in Object.prototype;

const isFieldName = (key: string) =>
  !SIGNALK_KEYS.has(key) &&
  isElementName(key) &&
  !isParserName(key) &&
  !isReservedName(key);

/**
 * The `<signalk>` children for a waypoint: `template` when it has a root
 * `type`, then each field of that template it holds a value for. Only the
 * fields a template declares are written, since nothing else in the bag is
 * known to be one; with the template unknown, only `template` is written.
 */
export const templateExtensions = (
  type: unknown,
  properties: Record<string, unknown> | undefined,
  template: ResourceTemplate | undefined
): Record<string, string> => {
  const ext: Record<string, string> = {};
  if (typeof type !== 'string' || type === '') {
    return ext;
  }
  ext['template'] = type;
  for (const f of templateFields(template)) {
    const v = properties?.[f.key];
    if (!isFieldName(f.key)) {
      continue;
    }
    if (
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v))
    ) {
      // String() of a number reads back as the same number.
      ext[f.key] = String(v);
    }
  }
  return ext;
};

/** A field's text as the JSON type its schema declares; text that does not
 *  parse as that type is kept as written. An integer field holding a
 *  fraction stays a number, as it was stored: the form validates it. */
const typedValue = (
  text: string,
  kind: FieldKind | undefined
): TemplateFieldValue => {
  switch (kind) {
    case 'number':
    case 'integer': {
      const n = text.trim() === '' ? NaN : Number(text);
      return Number.isFinite(n) ? n : text;
    }
    case 'boolean': {
      // xsd:boolean spellings
      const t = text.trim();
      if (t === 'true' || t === '1') return true;
      if (t === 'false' || t === '0') return false;
      return text;
    }
    default:
      return text;
  }
};

/**
 * What a waypoint's `<signalk>` extension restores: the root `type` from
 * `template`, and the other children as fields, typed by the template's
 * schema when the template is known and kept as strings when it is not.
 * Without a `template` nothing is restored, so a file that predates
 * templates imports as before.
 */
export const readTemplateExtensions = (
  signalk: Record<string, unknown> | undefined,
  templateOf: TemplateLookup
): { type?: string; fields: Record<string, TemplateFieldValue> } => {
  const fields: Record<string, TemplateFieldValue> = {};
  const raw = signalk?.['template'];
  // a hand-edited or pretty-printed file may pad the id
  const type = typeof raw === 'string' ? raw.trim() : '';
  if (!signalk || type === '') {
    return { fields };
  }
  const kinds = new Map(
    templateFields(templateOf(type)).map((f) => [f.key, f.kind])
  );
  for (const [key, raw] of Object.entries(signalk)) {
    // An element with attributes or children parses to an object: not a
    // value this mapping writes.
    if (typeof raw === 'string' && isFieldName(key)) {
      fields[key] = typedValue(raw, kinds.get(key));
    }
  }
  return { type, fields };
};

/**
 * A waypoint's icon in GPX: `skIcon` travels as `<extensions><signalk><skIcon>`,
 * whether or not the waypoint has a template. `<sym>` reaches only the
 * symbols with a GPX mapping, so this is what brings back a custom or
 * provider symbol.
 */
export const iconExtension = (skIcon: unknown): Record<string, string> => {
  // trimmed as import trims it, so the round trip returns the same value
  const icon = typeof skIcon === 'string' ? skIcon.trim() : '';
  return icon === '' ? {} : { skIcon: icon };
};

/** The icon a waypoint's `<signalk>` extension restores, or undefined when
 *  it has none, so a file without one imports as before. */
export const readIconExtension = (
  signalk: Record<string, unknown> | undefined
): string | undefined => {
  const raw = signalk?.['skIcon'];
  // a hand-edited or pretty-printed file may pad the reference
  const icon = typeof raw === 'string' ? raw.trim() : '';
  return icon === '' ? undefined : icon;
};
