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
import { Polygon } from 'ol/geom';
import { Style } from 'ol/style';

import { DefaultOptions, S57Service } from './s57.service';
import { S57Style, natureOfSurfaceText } from './s57Style';

const chartSymbolsXml = readFileSync(
  resolve(process.cwd(), 'src/assets/s57/chartsymbols.xml'),
  'utf8'
);

const seabed = (props: Record<string, unknown>) =>
  new Feature({
    geometry: new Polygon([
      [
        [0, 0],
        [0, 1],
        [1, 1],
        [0, 0]
      ]
    ]),
    layer: 'SBDARE',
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

describe('S-57 seabed areas', () => {
  // chartsymbols.xml: SBDARE area, WATLEV 3 and NATSUR present:
  // TX(NATSUR,...);LS(DASH,1,CHGRD)
  it('under water show their nature of surface in a dashed outline', () => {
    const styles = style().getStyle(seabed({ WATLEV: 3, NATSUR: '4' }), 1);

    expect(hasStroke(styles)).toBe(true);
    expect(texts(styles)).toEqual(['S']);
  });

  it('list every nature of surface they have', () => {
    const styles = style().getStyle(seabed({ WATLEV: 3, NATSUR: '4,17' }), 1);

    expect(texts(styles)).toEqual(['S Sh']);
  });

  it('without a nature of surface draw nothing', () => {
    const styles = style().getStyle(seabed({ WATLEV: 3 }), 1);

    expect(hasStroke(styles)).toBe(false);
    expect(texts(styles)).toEqual([]);
  });
});

describe('natureOfSurfaceText', () => {
  it('abbreviates the chart way', () => {
    expect(natureOfSurfaceText('1')).toBe('M');
    expect(natureOfSurfaceText('9')).toBe('R');
    expect(natureOfSurfaceText('14')).toBe('Co');
    expect(natureOfSurfaceText(4)).toBe('S');
  });

  it('leaves out values it has no abbreviation for', () => {
    expect(natureOfSurfaceText('4,99')).toBe('S');
    expect(natureOfSurfaceText(undefined)).toBe('');
  });
});
