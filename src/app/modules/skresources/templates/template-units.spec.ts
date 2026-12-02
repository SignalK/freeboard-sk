import { describe, expect, it } from 'vitest';
import {
  FALLBACK_BASE_UNITS,
  entryText,
  fieldUnit,
  parseEntryNumber
} from './template-units';

const settings = {
  speed: 'kn',
  temperature: 'C',
  distance: 'naut-mile',
  depth: 'foot',
  length: 'm'
};

const number = (category?: string) => ({ kind: 'number' as const, category });

describe('template field units', () => {
  it('shows a depth in the user unit and stores metres', () => {
    const u = fieldUnit(number('depth'), FALLBACK_BASE_UNITS, settings)!;
    expect(u.symbol).toBe('ft');
    expect(u.baseUnit).toBe('m');
    expect(u.toDisplay(3.048)).toBeCloseTo(10, 9);
    expect(u.toStored(10)).toBeCloseTo(3.048, 9);
  });

  it('converts temperature with its offset', () => {
    const u = fieldUnit(number('temperature'), FALLBACK_BASE_UNITS, settings)!;
    expect(u.toDisplay(293.15)).toBeCloseTo(20, 9);
    expect(u.toStored(20)).toBeCloseTo(293.15, 9);
  });

  it('shows angles in degrees and ratios as percent', () => {
    const angle = fieldUnit(number('angle'), FALLBACK_BASE_UNITS, settings)!;
    expect(angle.toStored(180)).toBeCloseTo(Math.PI, 9);
    const pct = fieldUnit(number('percentage'), FALLBACK_BASE_UNITS, settings)!;
    expect(pct.symbol).toBe('%');
    expect(pct.toStored(45)).toBeCloseTo(0.45, 9);
  });

  it('keeps a category Freeboard does not convert in its base unit', () => {
    const u = fieldUnit(number('pressure'), FALLBACK_BASE_UNITS, settings)!;
    expect(u.symbol).toBe('Pa');
    expect(u.toDisplay(101325)).toBe(101325);
    expect(u.toStored(101325)).toBe(101325);
  });

  it("takes a custom category's base unit from the server", () => {
    const units = { ...FALLBACK_BASE_UNITS, Memory: 'MB' };
    expect(fieldUnit(number('Memory'), units, settings)?.symbol).toBe('MB');
    expect(fieldUnit(number('rtmTest'), units, settings)?.symbol).toBe('');
  });

  it('treats a category named like an Object member as unknown', () => {
    for (const category of ['constructor', 'toString', '__proto__']) {
      const u = fieldUnit(number(category), FALLBACK_BASE_UNITS, settings)!;
      expect(u.symbol).toBe('');
      expect(u.toStored(3)).toBe(3);
    }
  });

  it('keeps whole numbers in the base unit', () => {
    const u = fieldUnit(
      { kind: 'integer', category: 'depth' },
      FALLBACK_BASE_UNITS,
      settings
    )!;
    expect(u.symbol).toBe('m');
    expect(u.toStored(10)).toBe(10);
  });

  it('has no unit for a plain number or a non-quantity category', () => {
    expect(fieldUnit(number(), FALLBACK_BASE_UNITS, settings)).toBeNull();
    expect(
      fieldUnit(number('boolean'), FALLBACK_BASE_UNITS, settings)
    ).toBeNull();
    expect(
      fieldUnit(
        { kind: 'text', category: 'depth' },
        FALLBACK_BASE_UNITS,
        settings
      )
    ).toBeNull();
  });

  it('falls back to the base unit for a setting Convert cannot reach', () => {
    const u = fieldUnit(number('depth'), FALLBACK_BASE_UNITS, {
      ...settings,
      depth: 'cubit'
    })!;
    expect(u.symbol).toBe('m');
    expect(u.toStored(2)).toBe(2);
  });

  it('reads a typed number, with a comma as the decimal mark too', () => {
    expect(parseEntryNumber('2.5')).toBe(2.5);
    expect(parseEntryNumber(' 2,5 ')).toBe(2.5);
    expect(parseEntryNumber('-3')).toBe(-3);
    expect(parseEntryNumber('.5')).toBe(0.5);
    expect(parseEntryNumber('1e3')).toBe(1000);
    expect(parseEntryNumber('0x1A')).toBeNaN();
    expect(parseEntryNumber('1,000.5')).toBeNaN();
    expect(parseEntryNumber('deep')).toBeNaN();
  });

  it('writes an entry with at most three decimals', () => {
    expect(entryText(6.889763779527559)).toBe('6.89');
    expect(entryText(2)).toBe('2');
    expect(entryText(0.00049)).toBe('0');
    expect(entryText(NaN)).toBe('');
  });
});
