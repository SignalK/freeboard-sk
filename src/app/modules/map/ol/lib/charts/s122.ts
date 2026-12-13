import type { GmlAttributes, GmlDataset, GmlFeature } from '@dirkwa/s-100/gml';
import type { AttrNode } from '@dirkwa/s-100/s101';

import type { S101Details, S101Names } from './s101-details';

/** A GML feature's attributes as the S-101 details show them. */
export function attrNodes(attrs: GmlAttributes): AttrNode[] {
  return Object.entries(attrs).flatMap(([code, values]) =>
    (values ?? []).map((value) =>
      typeof value === 'string'
        ? { code, value, children: [] }
        : { code, value: '', children: attrNodes(value) }
    )
  );
}

/**
 * What a click on an S-122 feature shows: its attributes and those of the
 * information types it links to (its authority, regulations), as for S-101.
 */
export function gmlDetails(
  feature: GmlFeature,
  dataset: GmlDataset,
  names: S101Names | undefined
): S101Details {
  const information = feature.references.flatMap((reference) => {
    const info = dataset.information.find((i) => i.id === reference.ref);
    return info ? [{ code: info.code, attrs: attrNodes(info.attributes) }] : [];
  });
  return {
    code: feature.code,
    attrs: attrNodes(feature.attributes),
    information,
    names
  };
}

/**
 * The features of a dataset not drawn yet. A neighbouring dataset can carry
 * the same feature whole (Open Data Charts puts a protected area in every
 * unit it reaches), under the same `gml:id`: it is drawn once.
 */
export function featuresToDraw(
  dataset: GmlDataset,
  drawn: ReadonlySet<string>
): GmlFeature[] {
  return dataset.features.filter((f) => f.geometry && !drawn.has(f.id));
}
