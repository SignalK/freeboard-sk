import type { AttrNode, S101Dataset } from '@dirkwa/s-100/s101';

/** The feature catalogue's names, as the chart provider packs them. */
export interface S101Names {
  /** Feature and information types by code. */
  types: Record<string, string>;
  /** Simple and complex attributes by code. */
  attributes: Record<string, string>;
  /** Listed value labels: attribute code, then value code. */
  values: Record<string, Record<string, string>>;
}

/** The property an S-101 chart's features carry their details in, for a click. */
export const S101_DETAILS = 's101';

/** What a click on an S-101 feature shows: the feature and the information it links to. */
export interface S101Details {
  code: string;
  attrs: AttrNode[];
  information: { code: string; attrs: AttrNode[] }[];
  /** Missing where the catalogue was packed without names: codes show instead. */
  names?: S101Names;
}

export interface S101DetailRow {
  label: string;
  value: string;
}

export interface S101DetailSection {
  title: string;
  rows: S101DetailRow[];
}

/**
 * Feature types that cover the chart, or the land, rather than mark something
 * for the mariner: a click would list them almost everywhere, so it leaves
 * them out.
 */
export const S101_BACKGROUND_TYPES = new Set([
  'AdministrationArea',
  'BuiltUpArea',
  'Building',
  'Canal',
  'Coastline',
  'ContiguousZone',
  'ContinentalShelfArea',
  'DataCoverage',
  'DepthArea',
  'DepthContour',
  'DredgedArea',
  'ExclusiveEconomicZone',
  'HarbourAreaAdministrative',
  'Lake',
  'LandArea',
  'LandElevation',
  'LandRegion',
  'MagneticVariation',
  'NavigationalSystemOfMarks',
  'QualityOfBathymetricData',
  'QualityOfNonBathymetricData',
  'QualityOfSurvey',
  'Railway',
  'River',
  'Road',
  'SeaAreaNamedWaterArea',
  'SeabedArea',
  'SlopeTopline',
  'SlopingGround',
  'SoundingDatum',
  'Sounding',
  'StraightTerritorialSeaBaseline',
  'TerritorialSeaArea',
  'UnsurveyedArea',
  'Vegetation',
  'VerticalDatumOfData'
]);

/**
 * The same feature in two cells of different scales, as both may be drawn:
 * a click lists it once. The cells may give it different scale minimums.
 * Two features that would show the same details also share one entry; the
 * information they link to is part of what they show.
 */
export function sameFeatureKey(details: S101Details): string {
  return JSON.stringify([
    details.code,
    detailRows(details.attrs, undefined),
    details.information.map((i) => [i.code, detailRows(i.attrs, undefined)])
  ]);
}

/** Attributes that say nothing about the object itself to a mariner. */
const HIDDEN_ATTRIBUTES = new Set([
  'scaleMinimum',
  'scaleMaximum',
  'language',
  'nameUsage'
]);

export function s101Details(
  ds: S101Dataset,
  featureId: number,
  names: S101Names | undefined
): S101Details | undefined {
  const feature = ds.features.get(featureId);
  if (!feature) {
    return undefined;
  }
  const information = feature.inas.flatMap((a) => {
    const info = ds.information.get(a.rrid);
    return info ? [{ code: info.code, attrs: info.attrs }] : [];
  });
  return { code: feature.code, attrs: feature.attrs, information, names };
}

export function typeName(details: S101Details): string {
  return details.names?.types[details.code] ?? details.code;
}

/** The feature's own name, from its first `featureName`. */
export function featureName(details: S101Details): string | undefined {
  const name = details.attrs
    .find((a) => a.code === 'featureName')
    ?.children.find((c) => c.code === 'name')?.value;
  return name || undefined;
}

/**
 * Rows of attributes with readable names and values. A complex attribute's
 * parts are named after it ("Rhythm of Light, Light Characteristic"), or by
 * it alone where one part is shown ("Feature Name"); a repeated attribute
 * shows its values on one row.
 */
export function detailRows(
  attrs: AttrNode[],
  names: S101Names | undefined,
  format: (code: string, value: string) => string = (_, v) => v
): S101DetailRow[] {
  const rows: S101DetailRow[] = [];
  const values = new Map<string, Set<string>>();
  const add = (label: string, value: string) => {
    const seen = values.get(label);
    if (!seen) {
      values.set(label, new Set([value]));
      rows.push({ label, value });
    } else if (!seen.has(value)) {
      seen.add(value);
      const row = rows.find((r) => r.label === label);
      if (row) {
        row.value += `, ${value}`;
      }
    }
  };
  const walk = (nodes: AttrNode[], prefix: string, alone = false) => {
    const shown = nodes.filter((n) => !HIDDEN_ATTRIBUTES.has(n.code));
    for (const node of shown) {
      const name = names?.attributes[node.code] ?? node.code;
      // A complex attribute with one part left is labelled by itself alone.
      const label =
        alone && shown.length === 1
          ? prefix
          : prefix
            ? `${prefix}, ${name}`
            : name;
      if (node.children.length) {
        walk(node.children, label, true);
      } else if (node.value !== '') {
        const listed = names?.values[node.code]?.[node.value];
        add(label, listed ?? format(node.code, node.value));
      }
    }
  };
  walk(attrs, '');
  return rows;
}

/**
 * A complex attribute given several times with more than one part shown
 * (S-122's `textContent`): each one apart, so a headline stays beside its
 * text instead of every part's values joining on one row.
 */
function repeatedGroups(attrs: AttrNode[]): Set<string> {
  const shownValues = (n: AttrNode): number =>
    n.children
      .filter((c) => !HIDDEN_ATTRIBUTES.has(c.code))
      .reduce(
        (sum, c) =>
          sum + (c.children.length ? shownValues(c) : c.value !== '' ? 1 : 0),
        0
      );
  const multiPart = (n: AttrNode) => shownValues(n) > 1;
  const counts = new Map<string, number>();
  for (const n of attrs) {
    if (multiPart(n)) {
      counts.set(n.code, (counts.get(n.code) ?? 0) + 1);
    }
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([code]) => code));
}

function groupedSections(
  attrs: AttrNode[],
  names: S101Names | undefined,
  format: ((code: string, value: string) => string) | undefined
): { rows: S101DetailRow[]; groups: S101DetailSection[] } {
  const grouped = repeatedGroups(attrs);
  return {
    rows: detailRows(
      attrs.filter((a) => !grouped.has(a.code)),
      names,
      format
    ),
    groups: attrs
      .filter((a) => grouped.has(a.code))
      .map((a) => ({
        title: names?.attributes[a.code] ?? a.code,
        rows: detailRows(a.children, names, format)
      }))
      .filter((g) => g.rows.length > 0)
  };
}

/** The feature's rows, then a section for each information type it links to. */
export function detailSections(
  details: S101Details,
  format?: (code: string, value: string) => string
): { rows: S101DetailRow[]; sections: S101DetailSection[] } {
  const own = groupedSections(details.attrs, details.names, format);
  return {
    rows: own.rows,
    sections: [
      ...own.groups,
      ...details.information.flatMap((info) => {
        const shown = groupedSections(info.attrs, details.names, format);
        return [
          {
            title: details.names?.types[info.code] ?? info.code,
            rows: shown.rows
          },
          ...shown.groups
        ];
      })
    ]
  };
}
