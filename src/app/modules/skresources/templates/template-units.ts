/**
 * Units for template fields that declare `x-sk-category`.
 *
 * The value is stored in the category's base unit and shown in the user's
 * preferred unit (#3407 §1.5). Freeboard converts the categories its own unit
 * settings cover — the server's `speed`, `temperature`, `distance`, `depth`
 * and `length` share those names and base units — plus `angle` (shown in
 * degrees) and `percentage`. Any other category, including a server's
 * custom ones, is shown and entered in its base unit.
 */

import { Convert, SI_BASE_UNIT, TARGET_UNIT } from 'src/app/lib/convert';
import { FieldKind } from './resource-templates';

/** Server categories whose values are not numeric quantities. */
export const NON_QUANTITY_CATEGORIES: ReadonlySet<string> = new Set([
  'dateTime',
  'epoch',
  'unitless',
  'boolean'
]);

/**
 * The server's core categories and their base units, used until (or when)
 * `GET /signalk/v1/unitpreferences/categories` cannot be read.
 */
export const FALLBACK_BASE_UNITS: Readonly<Record<string, string>> = {
  speed: 'm/s',
  temperature: 'K',
  pressure: 'Pa',
  distance: 'm',
  depth: 'm',
  angle: 'rad',
  angleDegrees: 'deg',
  angularVelocity: 'rad/s',
  volume: 'm3',
  voltage: 'V',
  current: 'A',
  power: 'W',
  percentage: 'ratio',
  frequency: 'Hz',
  time: 's',
  charge: 'C',
  volumeRate: 'm3/s',
  length: 'm',
  energy: 'J',
  mass: 'kg',
  area: 'm2',
  dataSize: 'B'
};

/** Freeboard's unit settings for the categories it converts. */
export interface UnitSettings {
  speed: string;
  temperature: string;
  distance: string;
  depth: string;
  length: string;
}

/** A conversion between a field's stored value and what the user sees. */
export interface FieldUnit {
  /** The category, as Freeboard's display funnel takes it. */
  category: string;
  /** The stored (base) unit. */
  baseUnit: string;
  /** The unit shown, as a symbol; empty when unknown. */
  symbol: string;
  toDisplay(stored: number): number;
  toStored(shown: number): number;
}

type Converted = { base: SI_BASE_UNIT; target: (u: UnitSettings) => string };

const CONVERTED: Record<string, Converted> = {
  speed: { base: 'm/s', target: (u) => u.speed },
  temperature: { base: 'K', target: (u) => u.temperature },
  distance: { base: 'm', target: (u) => u.distance },
  depth: { base: 'm', target: (u) => u.depth },
  length: { base: 'm', target: (u) => u.length },
  angle: { base: 'rad', target: () => 'degree' },
  percentage: { base: 'ratio', target: () => 'percent' }
};

const identity = (
  category: string,
  baseUnit: string,
  symbol: string
): FieldUnit => ({
  category,
  baseUnit,
  symbol,
  toDisplay: (v) => v,
  toStored: (v) => v
});

/**
 * The unit of a template field, or null for a plain number. Whole numbers
 * stay in the base unit: the "whole" constraint is on the stored value, and
 * a converted entry (10 ft) would store a fraction (3.048 m).
 */
export const fieldUnit = (
  field: { kind: FieldKind; category?: string },
  baseUnits: Readonly<Record<string, string>>,
  settings: UnitSettings
): FieldUnit | null => {
  const category = field.category;
  if (
    !category ||
    NON_QUANTITY_CATEGORIES.has(category) ||
    (field.kind !== 'number' && field.kind !== 'integer')
  ) {
    return null;
  }
  // Own properties only: a category named `constructor` or `toString`
  // must not reach Object.prototype.
  const converted = Object.hasOwn(CONVERTED, category)
    ? CONVERTED[category]
    : undefined;
  const baseUnit =
    converted?.base ??
    (Object.hasOwn(baseUnits, category) ? baseUnits[category] : '');
  if (!converted || field.kind === 'integer') {
    return identity(category, baseUnit, baseUnit);
  }
  const target = converted.target(settings) as TARGET_UNIT;
  const base = converted.base;
  try {
    // Probe once, so a unit setting Convert has no table for falls back to
    // the base unit instead of failing on every keystroke.
    Convert.transform(1, base, target);
    Convert.untransform(1, base, target);
  } catch {
    return identity(category, baseUnit, Convert.getSymbol(base));
  }
  return {
    category,
    baseUnit,
    symbol: Convert.getSymbol(target),
    toDisplay: (v) => Convert.transform(v, base, target) ?? v,
    toStored: (v) => Convert.untransform(v, base, target) ?? v
  };
};

/**
 * A number as typed, or NaN. A comma works as the decimal mark, as in
 * Freeboard's position entry, and only decimal notation is accepted (so
 * not `0x1A`).
 */
export const parseEntryNumber = (text: string): number => {
  const t = text.trim();
  return /^[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?$/.test(t)
    ? Number(t.replace(',', '.'))
    : NaN;
};

/**
 * A number as it is put into an input: three decimals at most, and no
 * trailing zeros. Keeps `6.889763…` ft from reading as noise.
 */
export const entryText = (value: number): string =>
  Number.isFinite(value) ? String(Number(value.toFixed(3))) : '';
