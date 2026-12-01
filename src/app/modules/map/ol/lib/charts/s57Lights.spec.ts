import { describe, expect, it } from 'vitest';
import {
  lightDescription,
  lightSector,
  sectorArc,
  sectorColourToken,
  sectorLegs
} from './s57Lights';

describe('lightDescription', () => {
  it('writes the characteristic, group, colour and period', () => {
    expect(
      lightDescription(
        { LITCHR: 2, SIGGRP: '(2)', COLOUR: '3', SIGPER: 6 },
        true
      )
    ).toBe('Fl(2) R 6s');
  });

  it('reads tiles that hold enumerated values as strings', () => {
    expect(
      lightDescription({ LITCHR: '8', COLOUR: '1', SIGPER: '4' }, true)
    ).toBe('Oc W 4s');
  });

  it('leaves out a single-signal group and a whole period of one decimal', () => {
    expect(
      lightDescription(
        { LITCHR: 2, SIGGRP: '()', COLOUR: '4', SIGPER: 2.5 },
        true
      )
    ).toBe('Fl G 2.5s');
    expect(
      lightDescription({ LITCHR: 4, SIGGRP: '(1)', COLOUR: '1' }, true)
    ).toBe('Q W');
  });

  it('lists every light colour in order and the category and status', () => {
    expect(
      lightDescription(
        {
          CATLIT: '1',
          LITCHR: 7,
          COLOUR: '1,3,4',
          SIGPER: 4,
          STATUS: '7'
        },
        true
      )
    ).toBe('Dir Iso WRG 4s temp');
  });

  it('leaves the colour to the arcs of a sector light', () => {
    expect(
      lightDescription(
        { LITCHR: 2, SIGGRP: '(3)', COLOUR: '3', SIGPER: 10 },
        false
      )
    ).toBe('Fl(3) 10s');
  });

  it('writes each group of a compound characteristic after its own part', () => {
    expect(
      lightDescription(
        { LITCHR: 25, SIGGRP: '(6)(1)', COLOUR: '1', SIGPER: 15 },
        true
      )
    ).toBe('Q(6)+LFl W 15s');
    expect(lightDescription({ LITCHR: 14, SIGGRP: '(2)(1)' }, true)).toBe(
      'Fl(2)+LFl'
    );
  });

  it('has no description without a known characteristic', () => {
    expect(lightDescription({ COLOUR: '1', SIGPER: 4 }, true)).toBeNull();
    expect(lightDescription({ LITCHR: 99 }, true)).toBeNull();
  });
});

describe('lightSector', () => {
  it('turns the bearings from seaward into bearings from the light', () => {
    expect(lightSector({ SECTR1: 90, SECTR2: 180 })).toEqual({
      from: 270,
      to: 360,
      obscured: false
    });
  });

  it('keeps a sector across north clockwise', () => {
    expect(lightSector({ SECTR1: 160, SECTR2: 200 })).toEqual({
      from: 340,
      to: 380,
      obscured: false
    });
  });

  it('reads bearings held as strings', () => {
    expect(lightSector({ SECTR1: '10', SECTR2: '20.5' })).toEqual({
      from: 190,
      to: 200.5,
      obscured: false
    });
  });

  it('is null for an all-round light', () => {
    expect(lightSector({})).toBeNull();
    expect(lightSector({ SECTR1: 0, SECTR2: 360 })).toBeNull();
    expect(lightSector({ SECTR1: 45, SECTR2: 45 })).toBeNull();
  });

  it('marks an obscured sector', () => {
    expect(lightSector({ SECTR1: 0, SECTR2: 90, LITVIS: '7' })?.obscured).toBe(
      true
    );
    expect(lightSector({ SECTR1: 0, SECTR2: 90, LITVIS: '1' })?.obscured).toBe(
      false
    );
  });
});

describe('sectorColourToken', () => {
  it('draws red and green in their colour, white and yellow yellow', () => {
    expect(sectorColourToken({ COLOUR: '3' })).toBe('LITRD');
    expect(sectorColourToken({ COLOUR: '4' })).toBe('LITGN');
    expect(sectorColourToken({ COLOUR: '1' })).toBe('LITYW');
    expect(sectorColourToken({ COLOUR: '6' })).toBe('LITYW');
    expect(sectorColourToken({ COLOUR: '11' })).toBe('LITYW');
  });

  it('draws white and red red, white and green green, in either order', () => {
    expect(sectorColourToken({ COLOUR: '1,3' })).toBe('LITRD');
    expect(sectorColourToken({ COLOUR: '3,1' })).toBe('LITRD');
    expect(sectorColourToken({ COLOUR: '1,4' })).toBe('LITGN');
    expect(sectorColourToken({ COLOUR: '4,1' })).toBe('LITGN');
  });

  it('draws other colours and none in magenta', () => {
    expect(sectorColourToken({ COLOUR: '5' })).toBe('CHMGD');
    expect(sectorColourToken({ COLOUR: '3,4' })).toBe('CHMGD');
    expect(sectorColourToken({})).toBe('CHMGD');
  });
});

describe('sector geometry', () => {
  const sector = { from: 0, to: 90, obscured: false };

  it('draws the arc at the radius from the first bearing to the second', () => {
    const arc = sectorArc([100, 200], 10, sector);
    expect(arc[0][0]).toBeCloseTo(100);
    expect(arc[0][1]).toBeCloseTo(210);
    expect(arc[arc.length - 1][0]).toBeCloseTo(110);
    expect(arc[arc.length - 1][1]).toBeCloseTo(200);
    for (const [x, y] of arc) {
      expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(10);
    }
  });

  it('runs both legs from the light outwards', () => {
    const [first, second] = sectorLegs([0, 0], 5, sector);
    expect(first[0]).toEqual([0, 0]);
    expect(first[1][0]).toBeCloseTo(0);
    expect(first[1][1]).toBeCloseTo(5);
    expect(second[1][0]).toBeCloseTo(5);
    expect(second[1][1]).toBeCloseTo(0);
  });
});
