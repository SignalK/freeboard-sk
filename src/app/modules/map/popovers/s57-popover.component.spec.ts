import { describe, expect, it } from 'vitest';
import { decodeValue } from './s57-popover.component';

describe('decodeValue LITCHR', () => {
  it.each([
    ['10', 'Interrupted very quick'],
    ['11', 'Interrupted ultra quick'],
    ['12', 'Morse code'],
    ['13', 'Fixed/flashing'],
    ['14', 'Flashing/long flashing'],
    ['15', 'Occulting/flashing'],
    ['16', 'Fixed/long flashing'],
    ['17', 'Alternating occulting'],
    ['18', 'Alternating long flashing'],
    ['19', 'Alternating flashing'],
    ['20', 'Alternating group'],
    ['25', 'Quick + long flash']
  ])('names code %s %s', (code, name) => {
    expect(decodeValue('LITCHR', code)).toBe(name);
  });

  it('accepts a numeric code', () => {
    expect(decodeValue('LITCHR', 13)).toBe('Fixed/flashing');
  });
});
