import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  fromLocalInput,
  parseDateTime,
  toLocalInput
} from './template-datetime';

describe('template date-times', () => {
  it('reads RFC 3339 date-times', () => {
    expect(parseDateTime('2026-04-17T11:34:10.679Z')).toBe(
      Date.UTC(2026, 3, 17, 11, 34, 10, 679)
    );
    expect(parseDateTime('2026-04-17T11:34:10+02:00')).toBe(
      Date.UTC(2026, 3, 17, 9, 34, 10)
    );
    expect(parseDateTime('2026-04-17t11:34:10z')).toBe(
      Date.UTC(2026, 3, 17, 11, 34, 10)
    );
  });

  it('rejects what Date.parse would misread', () => {
    for (const value of [
      '1',
      'April 17, 2026',
      '2026-04-17',
      '2026-04-17T11:34:10',
      '2026-02-30T00:00:00Z',
      '2026-04-17T24:00:00Z',
      '2026-13-01T00:00:00Z',
      ''
    ]) {
      expect(parseDateTime(value), value).toBeNull();
    }
  });

  it('shows a date-time locally, and anything else as it is', () => {
    const iso = '2026-04-17T11:34:10.679Z';
    expect(formatDateTime(iso)).toBe(new Date(iso).toLocaleString());
    expect(formatDateTime('2026-02-30T00:00:00Z')).toBe('2026-02-30T00:00:00Z');
    expect(formatDateTime('soon')).toBe('soon');
  });

  it('round-trips the picker value in local time', () => {
    const ms = Date.UTC(2026, 3, 17, 11, 34, 10);
    const text = toLocalInput(ms);
    expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(fromLocalInput(text)).toBe('2026-04-17T11:34:10Z');
  });

  it('reads a picker value without seconds', () => {
    expect(fromLocalInput('2026-06-01T09:30')).toBe(
      new Date(2026, 5, 1, 9, 30).toISOString().replace('.000Z', 'Z')
    );
  });

  it('rejects a picker value that is not one', () => {
    for (const text of ['', '2026-06-01', 'soon', '2026-06-01T09:30Z']) {
      expect(fromLocalInput(text), text).toBeNull();
    }
  });
});
