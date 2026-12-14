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
import { LineString, Polygon } from 'ol/geom';
import { Style } from 'ol/style';

import { DefaultOptions, S57Service } from './s57.service';
import { S57Style } from './s57Style';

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

const style = () => {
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
  return new S57Style(service);
};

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

  it('give an overhead cable without a clearance no label', () => {
    const styles = style().getStyle(overheadCable({}), 1);

    expect(texts(styles)).toEqual([]);
  });
});
