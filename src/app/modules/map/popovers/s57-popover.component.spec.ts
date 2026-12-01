import { describe, expect, it } from 'vitest';
import { decodeValue } from './s57-popover.component';

describe('decodeValue LITCHR', () => {
  it('names the light characteristics by their S-57 codes', () => {
    expect(decodeValue('LITCHR', '10')).toBe('Interrupted very quick');
    expect(decodeValue('LITCHR', '11')).toBe('Interrupted ultra quick');
    expect(decodeValue('LITCHR', '12')).toBe('Morse code');
    expect(decodeValue('LITCHR', 13)).toBe('Fixed/flashing');
    expect(decodeValue('LITCHR', '19')).toBe('Alternating flashing');
    expect(decodeValue('LITCHR', '25')).toBe('Quick + long flash');
  });
});
