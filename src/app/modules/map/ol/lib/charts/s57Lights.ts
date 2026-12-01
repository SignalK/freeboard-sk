/**
 * S-52 presentation of S-57 LIGHTS beyond the flare symbol: the sector of a
 * sector light (two legs and a coloured arc) and the light description text
 * shown beside the light, e.g. `Fl(2) R 6s` (S-52 PresLib 4.0, Part I,
 * 10.6.3 "Light Description Text Strings").
 *
 * Attribute values arrive as tile properties: list attributes (COLOUR,
 * CATLIT, LITVIS, STATUS) as comma-separated strings, the rest as numbers,
 * or as numeric strings from older tiles.
 */

// S-52 draws the arc 20 mm and the legs 25 mm from the light, in screen
// millimetres, on its nominal 0.32 mm display pixel.
const S52_PIXEL_MM = 0.32;
const SECTOR_ARC_MM = 20;
const SECTOR_LEG_MM = 25;
export const SECTOR_ARC_PX = SECTOR_ARC_MM / S52_PIXEL_MM;
export const SECTOR_LEG_PX = SECTOR_LEG_MM / S52_PIXEL_MM;

const ARC_STEP_DEGREES = 5;

// LITVIS: 7 obscured, 8 partially obscured.
const OBSCURED = new Set([7, 8]);

const LITCHR: Record<number, string> = {
  1: 'F',
  2: 'Fl',
  3: 'LFl',
  4: 'Q',
  5: 'VQ',
  6: 'UQ',
  7: 'Iso',
  8: 'Oc',
  9: 'IQ',
  10: 'IVQ',
  11: 'IUQ',
  12: 'Mo',
  13: 'FFl',
  14: 'Fl+LFl',
  15: 'OcFl',
  16: 'FLFl',
  17: 'AlOc',
  18: 'AlLFl',
  19: 'AlFl',
  20: 'Al',
  25: 'Q+LFl',
  26: 'VQ+LFl',
  27: 'UQ+LFl',
  28: 'Al',
  29: 'AlFFl'
};

// Only these categories have an abbreviation in S-52.
const CATLIT: Record<number, string> = {
  1: 'Dir',
  5: 'Aero',
  7: 'Fog Det Lt'
};

// Light colours as charted (INT 1 IP 11); black, grey, brown, magenta and
// pink are not light colours.
const COLOUR: Record<number, string> = {
  1: 'W',
  3: 'R',
  4: 'G',
  5: 'Bu',
  6: 'Y',
  9: 'Am',
  10: 'Vi',
  11: 'Or'
};

const STATUS: Record<number, string> = {
  2: 'occas',
  7: 'temp',
  8: 'priv',
  11: 'exting',
  17: 'U'
};

type Properties = Record<string, unknown>;

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function codes(value: unknown): number[] {
  if (value === undefined || value === null) {
    return [];
  }
  return String(value)
    .split(',')
    .map((c) => numberOf(c))
    .filter((c): c is number => c !== undefined);
}

function abbreviations(
  value: unknown,
  table: Record<number, string>,
  separator: string
): string {
  return codes(value)
    .map((c) => table[c])
    .filter((a) => a !== undefined)
    .join(separator);
}

/** At most one decimal, none for whole numbers, as S-52 asks. */
function formatNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** A signal group of `()` or `(1)` is a single signal and is not charted. */
function chartedGroup(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/\(\)|\(1\)/g, '').trim() === '' ? '' : value.trim();
}

/** The bearings from the light, in degrees clockwise from north, of a sector. */
export interface LightSector {
  from: number;
  to: number;
  obscured: boolean;
}

/**
 * The sector of a sector light, or null for an all-round light. S-57 gives
 * SECTR1 and SECTR2 as bearings towards the light from seaward, clockwise
 * from the first to the second; the sector seen from the light is the
 * opposite way.
 */
export function lightSector(props: Properties): LightSector | null {
  const sectr1 = numberOf(props['SECTR1']);
  const sectr2 = numberOf(props['SECTR2']);
  if (sectr1 === undefined || sectr2 === undefined) {
    return null;
  }
  const from = (((sectr1 + 180) % 360) + 360) % 360;
  let to = (((sectr2 + 180) % 360) + 360) % 360;
  if (to <= from) {
    to += 360;
  }
  if (to - from >= 360) {
    return null;
  }
  const obscured = codes(props['LITVIS']).some((c) => OBSCURED.has(c));
  return { from, to, obscured };
}

/**
 * The S-52 colour token a sector arc is drawn in (LIGHTS06): red for red or
 * white and red, green for green or white and green, yellow for white,
 * yellow or orange, magenta for anything else.
 */
export function sectorColourToken(props: Properties): string {
  const colours = codes(props['COLOUR']);
  const only = (...set: number[]) =>
    colours.length > 0 && colours.every((c) => set.includes(c));
  if (only(3) || (only(1, 3) && colours.includes(3))) {
    return 'LITRD';
  }
  if (only(4) || (only(1, 4) && colours.includes(4))) {
    return 'LITGN';
  }
  if (colours.length === 1 && [1, 6, 11].includes(colours[0])) {
    return 'LITYW';
  }
  return 'CHMGD';
}

/**
 * The characteristic with its signal group. A compound characteristic
 * (`Q+LFl`) carries one group per part (`(6)(1)`), each written after its
 * own part: `Q(6)+LFl`.
 */
function characteristicWithGroup(
  characteristic: string,
  siggrp: unknown
): string {
  const parts = characteristic.split('+');
  const groups =
    typeof siggrp === 'string' ? (siggrp.match(/\([^)]*\)/g) ?? []) : [];
  if (parts.length > 1 && groups.length === parts.length) {
    return parts.map((part, i) => part + chartedGroup(groups[i])).join('+');
  }
  return characteristic + chartedGroup(siggrp);
}

/**
 * The light description text, e.g. `Fl(2) R 6s`, or null for a light
 * without a known characteristic. The sectors of one light are separate
 * features at the same position, so with `withColour` false every sector
 * gives the same text and the layer's decluttering shows it once; the arcs
 * show the colours. Height and range are left to the feature popup, which
 * shows them in the user's units.
 */
export function lightDescription(
  props: Properties,
  withColour: boolean
): string | null {
  const litchr = numberOf(props['LITCHR']);
  const characteristic = litchr === undefined ? undefined : LITCHR[litchr];
  if (characteristic === undefined) {
    return null;
  }
  const sigper = numberOf(props['SIGPER']);
  const parts = [
    abbreviations(props['CATLIT'], CATLIT, ' '),
    characteristicWithGroup(characteristic, props['SIGGRP']),
    withColour ? abbreviations(props['COLOUR'], COLOUR, '') : '',
    sigper !== undefined && sigper > 0 ? `${formatNumber(sigper)}s` : '',
    abbreviations(props['STATUS'], STATUS, ' ')
  ];
  return parts.filter((p) => p !== '').join(' ');
}

/** The point `distance` map units from `center` on `bearing` degrees. */
function along(
  center: [number, number],
  distance: number,
  bearing: number
): [number, number] {
  const radians = (bearing * Math.PI) / 180;
  return [
    center[0] + distance * Math.sin(radians),
    center[1] + distance * Math.cos(radians)
  ];
}

/**
 * The arc of a sector around `center`, `radius` map units out, as line
 * coordinates. Web Mercator is conformal, so bearings hold on screen.
 */
export function sectorArc(
  center: [number, number],
  radius: number,
  sector: LightSector
): [number, number][] {
  const steps = Math.max(
    1,
    Math.ceil((sector.to - sector.from) / ARC_STEP_DEGREES)
  );
  const step = (sector.to - sector.from) / steps;
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    points.push(along(center, radius, sector.from + i * step));
  }
  return points;
}

/** The two legs of a sector, from the light outwards. */
export function sectorLegs(
  center: [number, number],
  length: number,
  sector: LightSector
): [[number, number], [number, number]][] {
  return [
    [center, along(center, length, sector.from)],
    [center, along(center, length, sector.to)]
  ];
}
