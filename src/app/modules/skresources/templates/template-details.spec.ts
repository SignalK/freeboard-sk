import { describe, expect, it } from 'vitest';
import { TemplateField } from './resource-templates';
import { TemplateDetails } from './template-details';
import { FALLBACK_BASE_UNITS, fieldUnit } from './template-units';

const settings = {
  speed: 'kn',
  temperature: 'C',
  distance: 'naut-mile',
  depth: 'foot',
  length: 'm'
};

const field = (
  key: string,
  kind: TemplateField['kind'],
  extra: Partial<TemplateField> = {}
): TemplateField => ({
  key,
  kind,
  title: key,
  required: false,
  readOnly: false,
  ...extra
});

const depth = field('minDepth', 'number', {
  category: 'depth',
  minimum: 2,
  maximum: 30
});

const details = (bag: Record<string, unknown>) =>
  new TemplateDetails(bag, (f) => fieldUnit(f, FALLBACK_BASE_UNITS, settings));

describe('template details', () => {
  it('shows a stored depth in the user unit', () => {
    const d = details({ minDepth: 2.1 });
    expect(d.text(depth)).toBe('6.89');
    expect(d.symbol(depth)).toBe('ft');
  });

  it('stores a typed depth in metres', () => {
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.setText(depth, '10');
    expect(d.valid([depth])).toBe(true);
    d.apply([depth]);
    expect(bag.minDepth).toBeCloseTo(3.048, 9);
  });

  it('takes a comma as the decimal mark', () => {
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.setText(depth, '10,5');
    expect(d.error(depth)).toBeNull();
    d.apply([depth]);
    expect(bag.minDepth).toBeCloseTo(3.2004, 9);
  });

  it('keeps a value the user did not change exactly as stored', () => {
    const bag: Record<string, unknown> = { minDepth: 2.1 };
    const d = details(bag);
    d.setText(depth, '7');
    d.setText(depth, '6.89'); // back to what it showed
    d.apply([depth]);
    expect(bag.minDepth).toBe(2.1);
  });

  it('never removes keys that are not template fields', () => {
    const bag: Record<string, unknown> = {
      skIcon: 'marina',
      'ac:reviewScore': 4.5,
      address: { city: 'Marathon' },
      fuel: 'diesel'
    };
    const fuel = field('fuel', 'choice', { choices: ['none', 'diesel'] });
    const d = details(bag);
    d.setText(fuel, 'none');
    d.apply([fuel, depth]);
    expect(bag).toEqual({
      skIcon: 'marina',
      'ac:reviewScore': 4.5,
      address: { city: 'Marathon' },
      fuel: 'none'
    });
  });

  it('removes a field the user clears', () => {
    const bag: Record<string, unknown> = { vhf: '16' };
    const vhf = field('vhf', 'text');
    const d = details(bag);
    d.setText(vhf, '');
    d.apply([vhf]);
    expect('vhf' in bag).toBe(false);
  });

  it('requires a required field', () => {
    const vhf = field('vhf', 'text', { required: true });
    const d = details({});
    expect(d.error(vhf)).toBe('Required');
    d.setText(vhf, '16');
    expect(d.valid([vhf])).toBe(true);
  });

  it('checks limits in the unit the user sees', () => {
    const d = details({});
    d.setText(depth, '5');
    expect(d.error(depth)).toBe('At least 6.562 ft');
    d.setText(depth, '120');
    expect(d.error(depth)).toBe('At most 98.425 ft');
  });

  it('accepts a limit typed back as shown, and stores the limit', () => {
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.setText(depth, '6.562');
    expect(d.error(depth)).toBeNull();
    d.apply([depth]);
    expect(bag.minDepth).toBeGreaterThanOrEqual(2);
    expect(bag.minDepth).toBeCloseTo(2, 3);
  });

  it('refuses text in a number and fractions in a whole number', () => {
    const slips = field('slips', 'integer', { minimum: 0 });
    const d = details({});
    d.setText(depth, 'deep');
    expect(d.error(depth)).toBe('Enter a number');
    d.setText(slips, '2.5');
    expect(d.error(slips)).toBe('Enter a whole number');
    d.setText(slips, '-1');
    expect(d.error(slips)).toBe('At least 0');
  });

  it('refuses a choice kept from another template that this one lacks', () => {
    const a = field('fuel', 'choice', { choices: ['none', 'gas'] });
    const b = field('fuel', 'choice', { choices: ['none', 'electric'] });
    const d = details({});
    d.setText(a, 'gas');
    expect(d.error(a)).toBeNull();
    expect(d.error(b)).toBe('Choose one of the values');
  });

  it('stores a choice exactly as listed', () => {
    const vhf = field('vhf', 'choice', { choices: [' VHF 16 ', 'VHF 9'] });
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.setText(vhf, ' VHF 16 ');
    expect(d.error(vhf)).toBeNull();
    d.apply([vhf]);
    expect(bag.vhf).toBe(' VHF 16 ');
  });

  it('refuses an entry too large to store', () => {
    const range = field('range', 'number', { category: 'distance' });
    const d = details({});
    d.setText(range, '1e308');
    expect(d.error(range)).toBe('Too large');
  });

  it('keeps a whole number within whole limits', () => {
    const slips = field('slips', 'integer', { maximum: 1.9999, minimum: 0.5 });
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.setText(slips, '2');
    expect(d.error(slips)).toBe('At most 1');
    d.setText(slips, '0');
    expect(d.error(slips)).toBe('At least 1');
    d.setText(slips, '1');
    expect(d.error(slips)).toBeNull();
    d.apply([slips]);
    expect(bag.slips).toBe(1);
  });

  it('limits the length of text', () => {
    const notes = field('notes', 'text', { maxLength: 3 });
    const d = details({});
    d.setText(notes, 'abcd');
    expect(d.error(notes)).toBe('At most 3 characters');
  });

  it('does not judge a stored value the user left alone', () => {
    const d = details({ minDepth: 0.5 });
    expect(d.error(depth)).toBeNull();
  });

  it('writes a boolean only when changed, or when required and unset', () => {
    const pump = field('pumpOut', 'boolean');
    const lit = field('lit', 'boolean', { required: true });
    const bag: Record<string, unknown> = {};
    const d = details(bag);
    d.apply([pump, lit]);
    expect(bag).toEqual({ lit: false });
    d.setChecked(pump, true);
    d.apply([pump]);
    expect(bag.pumpOut).toBe(true);
  });

  it('never writes a read-only field', () => {
    const score = field('score', 'number', { readOnly: true });
    const bag: Record<string, unknown> = { score: 3 };
    const d = details(bag);
    d.setText(score, '5');
    expect(d.error(score)).toBeNull();
    d.apply([score]);
    expect(bag.score).toBe(3);
  });

  it('keeps an edit across a switch to another template and back', () => {
    const d = details({});
    d.setText(depth, '10');
    const other = field('minDepth', 'text');
    expect(d.text(other)).toBe('');
    expect(d.text(depth)).toBe('10');
  });
});
