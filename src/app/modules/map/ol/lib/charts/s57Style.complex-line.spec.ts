import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Feature } from 'ol';
import { LineString, MultiLineString } from 'ol/geom';
import { Stroke } from 'ol/style';

import { DefaultOptions, S57Service } from './s57.service';
import { S57Style } from './s57Style';

const chartSymbolsXml = readFileSync(
  resolve(process.cwd(), 'src/assets/s57/chartsymbols.xml'),
  'utf8'
);

const line = (layer: string) =>
  new Feature({
    geometry: new LineString([
      [0, 0],
      [1, 1],
      [2, 1]
    ]),
    layer
  });

const splitLine = (layer: string) =>
  new Feature({
    geometry: new MultiLineString([
      [
        [0, 0],
        [1, 1]
      ],
      [
        [1.5, 1],
        [2, 1]
      ]
    ]),
    layer
  });

describe('S57 complex line styles (LC)', () => {
  let service: S57Service;
  let style: S57Style;

  const strokes = (feature: Feature): Stroke[] =>
    (style.getStyle(feature, 10) ?? [])
      .map((s) => s.getStroke())
      .filter((s): s is Stroke => !!s);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(S57Service);
    service.init({ ...DefaultOptions });
    service.fetchSymbols();
    TestBed.inject(HttpTestingController)
      .expectOne('assets/s57/chartsymbols.xml')
      .flush(chartSymbolsXml);
    style = new S57Style(service);
  });

  it('reads the colour and pen width of a line style', () => {
    expect(service.getLineStyle('NAVARE51')).toEqual({
      colorName: 'CHGRD',
      width: 1
    });
    expect(service.getLineStyle('ESSARE01')).toEqual({
      colorName: 'CHMGD',
      width: 2
    });
  });

  // RECTRC's rule without attributes is LC(RECDEF02) plus a bearing label
  it('draws a recommended track, whose rule is LC(...)', () => {
    const lineStyles = strokes(line('RECTRC'));

    expect(lineStyles.length).toBe(1);
    expect(lineStyles[0].getColor()).toBe(service.getColor('CHGRD'));
    expect(lineStyles[0].getWidth()).toBe(1);
    expect(lineStyles[0].getLineDash()?.length).toBeGreaterThan(0);
  });

  it('draws a ferry route in the colour of its line style', () => {
    const lineStyles = strokes(line('FERYRT'));

    expect(lineStyles.length).toBe(1);
    expect(lineStyles[0].getColor()).toBe(service.getColor('CHBLK'));
  });

  it('draws a recommended track split at a tile edge', () => {
    expect(strokes(splitLine('RECTRC'))).toEqual(strokes(line('RECTRC')));
  });

  // COALNE's rule is CS(QUAPOS01), which gives LC(LOWACC21) for a
  // coastline of low positional accuracy
  it('draws a low-accuracy coastline', () => {
    const coastline = line('COALNE');
    coastline.set('QUAPOS', '4');

    const lineStyles = strokes(coastline);

    expect(lineStyles.length).toBe(1);
    expect(lineStyles[0].getColor()).toBe(service.getColor('CSTLN'));
  });

  // NEWOBJ01 is referenced by a lookup but not defined in chartsymbols.xml
  it('draws nothing for a line style chartsymbols.xml does not define', () => {
    expect(strokes(line('NEWOBJ'))).toEqual([]);
  });
});
