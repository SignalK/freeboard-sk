import { describe, expect, it } from 'vitest';
import { getDistance } from 'geolib';

import { rangeToSelf } from './range-to-self';
import { SKVessel } from 'src/app/modules/skresources/resource-classes';
import { SELF_POSITION_STALE_AGE } from 'src/app/modules/skstream/skstream.facade';
import { Position } from 'src/app/types';

const NOW = 1_000_000;

const at = (position: Position | null, updatedAt = NOW) => {
  const v = new SKVessel();
  v.position = position;
  v.positionReceived = position !== null;
  v.positionUpdatedAt = position !== null ? updatedAt : 0;
  return v;
};

const own = (vessel: SKVessel, fixedLocation = false) => ({
  vessel,
  fixedLocation
});

const SELF: Position = [24.95, 60.15];
const OTHER: Position = [24.97, 60.16];

describe('rangeToSelf', () => {
  it('measures the range between the two positions', () => {
    expect(rangeToSelf(at(OTHER), own(at(SELF)), NOW)).toBe(
      getDistance(SELF, OTHER)
    );
  });

  it('measures over a reported distanceToSelf', () => {
    const other = at(OTHER);
    other.distanceToSelf = 5;
    expect(rangeToSelf(other, own(at(SELF)), NOW)).toBe(
      getDistance(SELF, OTHER)
    );
  });

  it('reports a range of 0 for a vessel alongside', () => {
    expect(rangeToSelf(at(SELF), own(at(SELF)), NOW)).toBe(0);
  });

  it('is unknown while the own position is not received', () => {
    const self = new SKVessel();
    expect(rangeToSelf(at(OTHER), own(self), NOW)).toBeUndefined();
  });

  it('is unknown once the own position is stale', () => {
    const self = at(SELF, NOW - SELF_POSITION_STALE_AGE - 1);
    expect(rangeToSelf(at(OTHER), own(self), NOW)).toBeUndefined();
  });

  it('measures from a fixed own position', () => {
    const self = new SKVessel();
    self.position = SELF;
    expect(rangeToSelf(at(OTHER), own(self, true), NOW)).toBe(
      getDistance(SELF, OTHER)
    );
  });

  it('is unknown while the vessel has no position', () => {
    expect(rangeToSelf(at(null), own(at(SELF)), NOW)).toBeUndefined();
  });

  it('falls back to a reported distanceToSelf', () => {
    const other = at(null);
    other.distanceToSelf = 1234;
    expect(rangeToSelf(other, own(new SKVessel()), NOW)).toBe(1234);
  });
});
