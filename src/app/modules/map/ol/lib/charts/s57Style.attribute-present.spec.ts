import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { Feature } from 'ol';
import { LineString, Point, Polygon } from 'ol/geom';
import { Style } from 'ol/style';

import { DefaultOptions, S57Service } from './s57.service';
import { S57Style, formatS52Text, symbolInstruction } from './s57Style';

const chartSymbolsXml = readFileSync(
  resolve(process.cwd(), 'src/assets/s57/chartsymbols.xml'),
  'utf8'
);

// A lookup attribute written as a bare acronym (NATSUR, VERCLR) matches a
// feature that has the attribute, whatever its value.
const area = (layer: string, props: Record<string, unknown>) =>
  new Feature({
    geometry: new Polygon([
      [
        [0, 0],
        [0, 1],
        [1, 1],
        [0, 0]
      ]
    ]),
    layer,
    ...props
  });
const overheadCable = (props: Record<string, unknown>) =>
  new Feature({
    geometry: new LineString([
      [0, 0],
      [1, 1]
    ]),
    layer: 'CBLOHD',
    ...props
  });

const hasStroke = (styles?: Style[]) => !!styles?.some((s) => s.getStroke());
const texts = (styles?: Style[]) =>
  (styles ?? [])
    .map((s) => s.getText()?.getText())
    .filter((t) => t !== undefined && t !== null && t !== '')
    .map(String);

const service = () => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()]
  });
  const service = TestBed.inject(S57Service);
  service.init({
    ...DefaultOptions,
    otherLayers: [...DefaultOptions.otherLayers, 'SBDARE']
  });
  service.fetchSymbols();
  TestBed.inject(HttpTestingController)
    .expectOne('assets/s57/chartsymbols.xml')
    .flush(chartSymbolsXml);
  return service;
};
const style = () => new S57Style(service());

describe('S-57 lookups asking for an attribute to be present', () => {
  it('draw a seabed area under water that has a nature of surface', () => {
    // SBDARE area WATLEV3 NATSUR: TX(NATSUR,...);LS(DASH,1,CHGRD)
    const styles = style().getStyle(
      area('SBDARE', { WATLEV: 3, NATSUR: '4' }),
      1
    );

    expect(hasStroke(styles)).toBe(true);
  });

  it('leave a seabed area without a nature of surface to the plain lookup', () => {
    const styles = style().getStyle(area('SBDARE', { WATLEV: 3 }), 1);

    expect(hasStroke(styles)).toBe(false);
  });

  it('label an overhead cable with its clearance', () => {
    // CBLOHD line VERCLR: LS(DASH,4,CHGRD);TE('... %4.1lf','VERCLR',...)
    const styles = style().getStyle(overheadCable({ VERCLR: 12 }), 1);

    expect(texts(styles).join()).toContain('12');
  });

  it('label an overhead cable with a clearance of 0', () => {
    const styles = style().getStyle(overheadCable({ VERCLR: 0 }), 1);

    expect(texts(styles).join()).toContain('0');
  });

  it('give an overhead cable without a clearance no label', () => {
    const styles = style().getStyle(overheadCable({}), 1);

    expect(texts(styles)).toEqual([]);
  });
});

describe('S-57 lookups with a text the attribute pattern drops', () => {
  it('do not take any value of the attribute as a match', () => {
    // Paper TOPMAR COLOUR3 is SY(TOPMAR91); COLOUR3 with
    // "INFORMtriangle, point up|TR" is SY(TOPSHP20).
    const s57 = service();
    const lookup = s57.getLookup(
      s57.selectLookup(
        new Feature({
          geometry: new Point([0, 0]),
          layer: 'TOPMAR',
          COLOUR: '3',
          INFORM: 'unrelated note'
        })
      )
    );

    expect(lookup.instruction).toBe('SY(TOPMAR91)');
  });
});

describe('S-57 new objects with their own symbol instructions', () => {
  it('fall back to a known symbol at a point whose own symbol is unknown', () => {
    // The symbol sprite is not loaded here, so the chosen instruction is
    // checked rather than the drawn image.
    const instructions = style()['GetCSSYMINS01'](
      new Feature({
        geometry: new Point([0, 0]),
        layer: 'NEWOBJ',
        SYMINS: 'SY(UNKNOWN1)'
      })
    );

    expect(instructions).toEqual(['SY(UNKNOWN1)', 'SY(QUESMRK1)']);
    expect(chartSymbolsXml).toContain('<name>QUESMRK1</name>');
  });

  it('draw a line whose own line style is unknown', () => {
    const styles = style().getStyle(
      new Feature({
        geometry: new LineString([
          [0, 0],
          [1, 1]
        ]),
        layer: 'NEWOBJ',
        SYMINS: 'LC(UNKNOWN1)'
      }),
      1
    );

    expect(hasStroke(styles)).toBe(true);
  });

  it('keep an outline on an area whose own line names its colour with spaces', () => {
    const instructions = style()['GetCSSYMINS01'](
      area('NEWOBJ', { SYMINS: 'LS(DASH,2, CHMGD)' })
    );

    expect(instructions).toEqual(['LS(DASH,2, CHMGD)', 'LS(DASH,2,CHMGD)']);
  });

  it('keep an outline on an area whose own line style is unknown', () => {
    const styles = style().getStyle(
      area('NEWOBJ', { SYMINS: 'LC(UNKNOWN1)' }),
      1
    );

    expect(hasStroke(styles)).toBe(true);
  });

  it('keep an outline on an area', () => {
    const styles = style().getStyle(
      area('NEWOBJ', { SYMINS: 'SY(UNKNOWN1)' }),
      1
    );

    expect(hasStroke(styles)).toBe(true);
  });
});

describe('symbolInstruction()', () => {
  it('reads a symbol alone', () => {
    expect(symbolInstruction('CURENT01', {})).toEqual({ name: 'CURENT01' });
  });

  it('turns a symbol by the attribute it names', () => {
    expect(symbolInstruction('FLDSTR01,ORIENT', { ORIENT: 90.4 })).toEqual({
      name: 'FLDSTR01',
      rotation: 90
    });
  });

  it('leaves a symbol unturned without the attribute', () => {
    expect(symbolInstruction('FLDSTR01,ORIENT', {})).toEqual({
      name: 'FLDSTR01'
    });
  });
});

describe('formatS52Text()', () => {
  it('applies the precision of a number', () => {
    expect(formatS52Text('clr %4.1lf', 12)).toBe('clr 12.0');
    expect(formatS52Text('%4.1lf kn', 2.345)).toBe('2.3 kn');
  });

  it('pads with zeros where the format asks for them', () => {
    expect(formatS52Text('%03.0lf deg', 5)).toBe('005 deg');
    expect(formatS52Text('%03.0lf deg', 0)).toBe('000 deg');
  });

  it('prints the value as it is where the format asks for too many digits', () => {
    expect(formatS52Text('%4.101lf', 2.5)).toBe('2.5');
    expect(formatS52Text('%0101.1lf', 2.5)).toBe('2.5');
  });

  it('prints text as it is', () => {
    expect(formatS52Text('ch %s', '16')).toBe('ch 16');
    expect(formatS52Text('%s', 0)).toBe('0');
  });
});
