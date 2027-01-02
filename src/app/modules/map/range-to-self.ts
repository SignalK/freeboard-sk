/**
 * The range from the own vessel to another one, for the vessel popover.
 *
 * Freeboard has both positions, so it measures the range itself rather than
 * relying on a plugin publishing `navigation.distanceToSelf` for every vessel.
 * A measured range also matches where the two vessels are drawn.
 */
import { GeoUtils } from 'src/app/lib/geoutils';
import { isPositionStale } from 'src/app/modules/skstream/skstream.facade';
import { SKVessel } from 'src/app/modules/skresources/resource-classes';

export interface OwnVessel {
  vessel: SKVessel;
  /** The position is set by hand in the settings, not received. */
  fixedLocation: boolean;
}

/**
 * Range in metres, or undefined when it is not known. Measured while both
 * positions are known and the own one is current; otherwise the
 * `navigation.distanceToSelf` the vessel reports, if any.
 */
export function rangeToSelf(
  vessel: SKVessel,
  own: OwnVessel,
  now = Date.now()
): number | undefined {
  const ownPosition =
    own.fixedLocation ||
    (own.vessel.positionReceived &&
      !isPositionStale(own.vessel.positionUpdatedAt, now))
      ? own.vessel.position
      : null;
  if (ownPosition && vessel.positionReceived && vessel.position) {
    return GeoUtils.distanceTo(ownPosition, vessel.position);
  }
  return typeof vessel.distanceToSelf === 'number'
    ? vessel.distanceToSelf
    : undefined;
}
