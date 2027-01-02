import { describe, it, expect } from 'vitest';
import {
  SKSensorTarget,
  SKVessel
} from 'src/app/modules/skresources/resource-classes';
import {
  aisReportInterval,
  fusedVessels,
  isAisCurrent,
  isRadarTarget,
  isSilent,
  isStale,
  linkedContexts,
  linkingTargets,
  locateTarget,
  processSensorTarget,
  unlinkedTargets
} from './sensor-targets';

const RADAR = 'targets.radar:nav1-17';
const CAMERA = 'targets.camera:bow-7';
const VESSEL = 'vessels.urn:mrn:imo:mmsi:244060000';
const COG_LINE = 10;

function vessel(id: string): SKVessel {
  const v = new SKVessel();
  v.id = id;
  v.position = [4.21, 52.11];
  v.positionReceived = true;
  return v;
}

function target(
  targets: Map<string, SKSensorTarget>,
  id: string,
  sameAs: string | null = null
) {
  processSensorTarget(
    targets,
    id,
    {
      path: 'navigation.position',
      value: { latitude: 52.1, longitude: 4.2 }
    },
    COG_LINE
  );
  processSensorTarget(targets, id, { path: 'sameAs', value: sameAs }, COG_LINE);
}

describe('processSensorTarget', () => {
  it('wraps a position reported past the antimeridian', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.position',
        value: { latitude: -17.5, longitude: 180.03 }
      },
      COG_LINE
    );
    const [lon, lat] = targets.get(RADAR)!.position!;
    expect(lon).toBeCloseTo(-179.97);
    expect(lat).toBe(-17.5);
  });

  it('does not bring back a removed target from its course or speed', () => {
    const targets = new Map<string, SKSensorTarget>();
    expect(
      processSensorTarget(
        targets,
        RADAR,
        { path: 'navigation.speedOverGround', value: 3 },
        COG_LINE
      )
    ).toBe(true);
    expect(targets.has(RADAR)).toBe(false);
  });

  it('builds a target from its navigation and identity values', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.position',
        value: { latitude: 52.1, longitude: 4.2 }
      },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.courseOverGroundTrue',
        value: 1.5
      },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.speedOverGround',
        value: 4
      },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      {
        path: '',
        value: { name: 'Nordic Star', mmsi: '244060000' }
      },
      COG_LINE
    );

    const t = targets.get(RADAR)!;
    expect(t.position).toEqual([4.2, 52.1]);
    expect(t.cog).toBe(1.5);
    expect(t.orientation).toBe(1.5);
    expect(t.sog).toBe(4);
    expect(t.name).toBe('Nordic Star');
    expect(t.mmsi).toBe('244060000');
    expect(t.type?.name).toBe('Radar target');
    expect(t.sameAs).toBeNull();
  });

  it('draws a course line as long as AIS vessels have', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.position', value: { latitude: 0, longitude: 0 } },
      COG_LINE
    );
    expect(targets.get(RADAR)!.vectors.cog).toBeNull();
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.speedOverGround', value: 5 },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.courseOverGroundTrue', value: Math.PI / 2 },
      COG_LINE
    );
    const [start, end] = targets.get(RADAR)!.vectors.cog!;
    expect(start).toEqual([0, 0]);
    // 5 m/s for 10 minutes due east: 3000 m, about 0.027 degrees at the equator
    expect(end[0]).toBeCloseTo(0.02698, 4);
    expect(end[1]).toBeCloseTo(0, 6);
  });

  it('drops the course and its line when the sensor stops reporting one', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.position', value: { latitude: 0, longitude: 0 } },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.courseOverGroundTrue', value: 1 },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.courseOverGroundTrue', value: null },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.speedOverGround', value: 'fast' },
      COG_LINE
    );
    const t = targets.get(RADAR)!;
    expect(t.cog).toBeUndefined();
    expect(t.orientation).toBe(0);
    expect(t.vectors.cog).toBeNull();
    expect(t.sog).toBeUndefined();
  });

  it('leaves the course unset until the sensor reports one', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR);
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.speedOverGround',
        value: 4
      },
      COG_LINE
    );
    expect(targets.get(RADAR)!.cog).toBeUndefined();
  });

  it('records and withdraws the link to another context', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    expect(targets.get(RADAR)!.sameAs).toBe(VESSEL);
    processSensorTarget(
      targets,
      RADAR,
      { path: 'sameAs', value: null },
      COG_LINE
    );
    expect(targets.get(RADAR)!.sameAs).toBeNull();
  });

  it('keeps a lost target dropped while its remaining null values arrive', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    for (const path of [
      'navigation.position',
      'navigation.courseOverGroundTrue',
      'navigation.speedOverGround',
      'sameAs'
    ]) {
      expect(
        processSensorTarget(targets, RADAR, { path, value: null }, COG_LINE)
      ).toBe(false);
    }
    expect(targets.has(RADAR)).toBe(false);
  });

  it('drops a target whose track was lost or has no usable position', () => {
    for (const value of [
      null,
      { latitude: 91, longitude: 4.2 },
      { latitude: 52.1, longitude: Infinity },
      { latitude: 'x', longitude: 4.2 }
    ]) {
      const targets = new Map<string, SKSensorTarget>();
      target(targets, RADAR);
      expect(
        processSensorTarget(
          targets,
          RADAR,
          {
            path: 'navigation.position',
            value
          },
          COG_LINE
        )
      ).toBe(false);
      expect(targets.has(RADAR)).toBe(false);
    }
  });
});

describe('unlinkedTargets', () => {
  it('leaves out a target linked to a vessel on the chart', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    const shown = unlinkedTargets(targets, new Map([[VESSEL, vessel(VESSEL)]]));
    expect([...shown.keys()]).toEqual([]);
  });

  it('draws a target whose linked vessel is no longer on the chart', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    expect([...unlinkedTargets(targets, new Map()).keys()]).toEqual([RADAR]);
  });

  it('draws targets linked to each other once', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR);
    target(targets, CAMERA, RADAR);
    expect([...unlinkedTargets(targets, new Map()).keys()]).toEqual([RADAR]);
  });

  it('places linked targets at the one that reported last', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR);
    target(targets, CAMERA, RADAR);
    targets.get(RADAR)!.positionUpdatedAt = 1000;
    targets.get(CAMERA)!.positionUpdatedAt = 2000;
    targets.get(CAMERA)!.position = [4.3, 52.2];
    const shown = unlinkedTargets(targets, new Map()).get(RADAR)!;
    expect(shown.position).toEqual([4.3, 52.2]);
    expect(shown).toBeInstanceOf(SKSensorTarget);
    expect(targets.get(RADAR)!.position).toEqual([4.2, 52.1]);
  });

  it('keeps a target that reported after the targets linked to it', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR);
    target(targets, CAMERA, RADAR);
    targets.get(RADAR)!.positionUpdatedAt = 3000;
    targets.get(CAMERA)!.positionUpdatedAt = 2000;
    const shown = unlinkedTargets(targets, new Map());
    expect(shown.get(RADAR)).toBe(targets.get(RADAR));
  });

  it('follows a chain of links to the vessel at its end', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    target(targets, CAMERA, RADAR);
    const shown = unlinkedTargets(targets, new Map([[VESSEL, vessel(VESSEL)]]));
    expect([...shown.keys()]).toEqual([]);
  });

  it('leaves out a target linked to own vessel', () => {
    const self = vessel('vessels.urn:mrn:imo:mmsi:211000000');
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, self.id);
    target(targets, CAMERA, 'vessels.self');
    expect([...unlinkedTargets(targets, new Map(), self).keys()]).toEqual([]);
  });

  it('draws a vessel without a position yet at the target linked to it', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    const unplaced = new SKVessel();
    unplaced.id = VESSEL;
    unplaced.position = null;
    const vessels = new Map([[VESSEL, unplaced]]);
    expect([...unlinkedTargets(targets, vessels).keys()]).toEqual([]);
    expect(fusedVessels(vessels, targets).get(VESSEL)!.position).toEqual([
      4.2, 52.1
    ]);
  });

  it('shows a linked group with the course and speed it is drawn with', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, CAMERA);
    target(targets, RADAR, CAMERA);
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.courseOverGroundTrue', value: 1.5 },
      COG_LINE
    );
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.speedOverGround', value: 3 },
      COG_LINE
    );
    targets.get(CAMERA)!.positionUpdatedAt = 1000;
    targets.get(RADAR)!.positionUpdatedAt = 2000;
    const shown = unlinkedTargets(targets, new Map()).get(CAMERA)!;
    expect(shown).toBeInstanceOf(SKSensorTarget);
    expect(shown.cog).toBe(1.5);
    expect(shown.sog).toBe(3);
    expect(shown.vectors.cog).toEqual(targets.get(RADAR)!.vectors.cog);
  });

  it('draws a target whose linked target has no position', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      RADAR,
      { path: 'name', value: 'echo' },
      COG_LINE
    );
    target(targets, CAMERA, RADAR);
    expect([...unlinkedTargets(targets, new Map()).keys()]).toContain(CAMERA);
  });

  it('draws one of the targets whose links form a loop', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, CAMERA);
    target(targets, CAMERA, RADAR);
    expect([...unlinkedTargets(targets, new Map()).keys()]).toEqual([CAMERA]);
  });
});

describe('locateTarget', () => {
  it('locates an AIS vessel, then a sensor target', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR);
    const vessels = new Map([[VESSEL, vessel(VESSEL)]]);
    expect(locateTarget(VESSEL, vessels, targets)).toEqual([4.21, 52.11]);
    expect(locateTarget(RADAR, vessels, targets)).toEqual([4.2, 52.1]);
  });

  it('locates a vessel no longer on the chart through a target linked to it', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    expect(locateTarget(VESSEL, new Map(), targets)).toEqual([4.2, 52.1]);
  });

  it('locates a vessel without a position through a target linked to it', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    const unplaced = new SKVessel();
    unplaced.id = VESSEL;
    expect(
      locateTarget(VESSEL, new Map([[VESSEL, unplaced]]), targets)
    ).toEqual([4.2, 52.1]);
  });

  it('locates a vessel through a chain whose middle target has no position', () => {
    const targets = new Map<string, SKSensorTarget>();
    processSensorTarget(
      targets,
      CAMERA,
      { path: 'sameAs', value: VESSEL },
      COG_LINE
    );
    target(targets, RADAR, CAMERA);
    expect(locateTarget(VESSEL, new Map(), targets)).toEqual([4.2, 52.1]);
  });

  it('returns undefined for a context it does not know', () => {
    expect(locateTarget(VESSEL, new Map(), new Map())).toBeUndefined();
  });
});

describe('fusedVessels', () => {
  it('places a vessel at a linked target that reported after its AIS', () => {
    const v = vessel(VESSEL);
    v.positionUpdatedAt = 1000;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    targets.get(RADAR)!.positionUpdatedAt = 2000;
    const vessels = new Map([[VESSEL, v]]);
    const fused = fusedVessels(vessels, targets).get(VESSEL)!;
    expect(fused.position).toEqual(targets.get(RADAR)!.position);
    expect(fused).toBeInstanceOf(SKVessel);
    expect(v.position).toEqual([4.21, 52.11]);
  });

  it("gives a vessel with no AIS position the linked target's", () => {
    const v = new SKVessel();
    v.id = VESSEL;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    const fused = fusedVessels(new Map([[VESSEL, v]]), targets).get(VESSEL)!;
    expect(fused.position).toEqual(targets.get(RADAR)!.position);
    expect(fused.positionReceived).toBe(true);
    expect(v.positionReceived).toBe(false);
  });

  it('marks a vessel the linked target still tracks as recently updated', () => {
    const v = vessel(VESSEL);
    v.positionUpdatedAt = 1000;
    v.lastUpdated = new Date(1000);
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    targets.get(RADAR)!.positionUpdatedAt = 2000;
    const fused = fusedVessels(new Map([[VESSEL, v]]), targets).get(VESSEL)!;
    expect(fused.lastUpdated).toBe(targets.get(RADAR)!.lastUpdated);
  });

  it('keeps a vessel whose AIS reported after the linked target', () => {
    const v = vessel(VESSEL);
    v.positionUpdatedAt = 3000;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    targets.get(RADAR)!.positionUpdatedAt = 2000;
    const vessels = new Map([[VESSEL, v]]);
    expect(fusedVessels(vessels, targets)).toBe(vessels);
  });

  it('keeps a vessel at its AIS position while that is current', () => {
    const v = vessel(VESSEL);
    v.aisClass = 'B';
    v.sog = 3;
    v.positionUpdatedAt = 100_000;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    targets.get(RADAR)!.positionUpdatedAt = 125_000;
    const vessels = new Map([[VESSEL, v]]);
    expect(fusedVessels(vessels, targets, 130_000)).toBe(vessels);
  });

  it('places a vessel at a target linked to it through another target', () => {
    const v = vessel(VESSEL);
    v.positionUpdatedAt = 1000;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, CAMERA, VESSEL);
    target(targets, RADAR, CAMERA);
    processSensorTarget(
      targets,
      RADAR,
      {
        path: 'navigation.position',
        value: { latitude: 52.3, longitude: 4.3 }
      },
      COG_LINE
    );
    targets.get(CAMERA)!.positionUpdatedAt = 2000;
    targets.get(RADAR)!.positionUpdatedAt = 3000;
    const fused = fusedVessels(new Map([[VESSEL, v]]), targets).get(VESSEL)!;
    expect(fused.position).toEqual(targets.get(RADAR)!.position);
  });

  it('follows the radar with its course once AIS misses two reports', () => {
    const v = vessel(VESSEL);
    v.aisClass = 'B';
    v.sog = 3;
    v.orientation = 0.2;
    v.positionUpdatedAt = 100_000;
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, VESSEL);
    processSensorTarget(
      targets,
      RADAR,
      { path: 'navigation.courseOverGroundTrue', value: 1.5 },
      COG_LINE
    );
    targets.get(RADAR)!.positionUpdatedAt = 165_000;
    const fused = fusedVessels(new Map([[VESSEL, v]]), targets, 165_000).get(
      VESSEL
    )!;
    expect(fused.position).toEqual(targets.get(RADAR)!.position);
    expect(fused.orientation).toBe(1.5);
    expect(fused.cog).toBe(1.5);
  });
});

describe('linkedContexts', () => {
  it('follows a chain of links and stops at a loop', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, CAMERA);
    target(targets, CAMERA, VESSEL);
    expect(linkedContexts(RADAR, targets)).toEqual([CAMERA, VESSEL]);
    targets.get(CAMERA)!.sameAs = RADAR;
    expect(linkedContexts(RADAR, targets)).toEqual([CAMERA]);
  });
});

describe('linkingTargets', () => {
  it('finds the targets that lead to a context, directly or not', () => {
    const targets = new Map<string, SKSensorTarget>();
    target(targets, RADAR, CAMERA);
    target(targets, CAMERA, VESSEL);
    expect(linkingTargets(VESSEL, targets).sort()).toEqual(
      [CAMERA, RADAR].sort()
    );
    expect(linkingTargets(RADAR, targets)).toEqual([]);
  });
});

describe('aisReportInterval', () => {
  it('follows the class A rates by speed and status', () => {
    const v = vessel(VESSEL);
    v.aisClass = 'A';
    v.sog = 5;
    expect(aisReportInterval(v)).toBe(10_000);
    v.sog = 8;
    expect(aisReportInterval(v)).toBe(6_000);
    v.sog = 12;
    expect(aisReportInterval(v)).toBe(2_000);
    v.state = 'anchored';
    expect(aisReportInterval(v)).toBe(2_000);
    v.sog = 1;
    expect(aisReportInterval(v)).toBe(180_000);
    v.sog = (3 * 1852) / 3600;
    expect(aisReportInterval(v)).toBe(180_000);
  });

  it('follows the class B rates, and takes an unknown class as B', () => {
    const v = vessel(VESSEL);
    v.sog = 3;
    expect(aisReportInterval(v)).toBe(30_000);
    v.aisClass = 'B';
    v.sog = 0.5;
    expect(aisReportInterval(v)).toBe(180_000);
  });
});

describe('isAisCurrent', () => {
  it('allows twice the reporting interval', () => {
    const v = vessel(VESSEL);
    v.aisClass = 'B';
    v.sog = 3;
    v.positionUpdatedAt = 1000;
    expect(isAisCurrent(v, 1000 + 60_000)).toBe(true);
    expect(isAisCurrent(v, 1001 + 60_000)).toBe(false);
  });

  it('allows at least half a minute for a fast class A', () => {
    const v = vessel(VESSEL);
    v.aisClass = 'A';
    v.sog = 12;
    v.positionUpdatedAt = 1000;
    expect(isAisCurrent(v, 1000 + 30_000)).toBe(true);
    expect(isAisCurrent(v, 1001 + 30_000)).toBe(false);
  });

  it('does not count a vessel without a position', () => {
    expect(isAisCurrent(vessel(VESSEL), Date.now())).toBe(false);
  });
});

describe('isStale', () => {
  it('greys a target after twenty seconds without an update', () => {
    const t = new SKSensorTarget();
    t.lastUpdated = new Date(1000);
    expect(isStale(t, 1000 + 20_000)).toBe(false);
    expect(isStale(t, 1001 + 20_000)).toBe(true);
  });
});

describe('isRadarTarget', () => {
  it('tells radar targets from camera targets', () => {
    expect(isRadarTarget(RADAR)).toBe(true);
    expect(isRadarTarget(CAMERA)).toBe(false);
  });
});

describe('isSilent', () => {
  it('drops a target a minute after its last position', () => {
    const t = new SKSensorTarget();
    t.positionUpdatedAt = 1000;
    expect(isSilent(t, 1000 + 60_000)).toBe(false);
    expect(isSilent(t, 1001 + 60_000)).toBe(true);
  });

  it('times a target without a position from its last value', () => {
    const t = new SKSensorTarget();
    t.lastUpdated = new Date(5000);
    expect(isSilent(t, 5000 + 60_000)).toBe(false);
    expect(isSilent(t, 5001 + 60_000)).toBe(true);
  });
});
