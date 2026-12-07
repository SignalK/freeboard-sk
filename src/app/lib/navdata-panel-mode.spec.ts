import { afterEach, describe, expect, it } from 'vitest';
import {
  NAVDATA_MODE_KEY,
  loadNavPanelMode,
  nextNavPanelMode,
  saveNavPanelMode
} from './navdata-panel-mode';

describe('nav data panel mode', () => {
  afterEach(() => localStorage.removeItem(NAVDATA_MODE_KEY));

  it('steps full, simple, hidden and back to full', () => {
    expect(nextNavPanelMode('full')).toBe('simple');
    expect(nextNavPanelMode('simple')).toBe('hidden');
    expect(nextNavPanelMode('hidden')).toBe('full');
  });

  it('remembers the mode on this device', () => {
    expect(loadNavPanelMode()).toBeNull();
    saveNavPanelMode('hidden');
    expect(loadNavPanelMode()).toBe('hidden');
  });

  it('ignores a stored value that is not a mode', () => {
    localStorage.setItem(NAVDATA_MODE_KEY, 'tiny');
    expect(loadNavPanelMode()).toBeNull();
  });
});
