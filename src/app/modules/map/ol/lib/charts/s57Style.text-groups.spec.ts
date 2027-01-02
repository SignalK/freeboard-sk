import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import RenderFeature from 'ol/render/Feature';

import { DefaultOptions, S57Service } from './s57.service';
import { S57Style } from './s57Style';

const chartSymbolsXml = readFileSync(
  resolve(process.cwd(), 'src/assets/s57/chartsymbols.xml'),
  'utf8'
);

const allText = DefaultOptions.s101Text;
const without = (setting: string) => allText.filter((t) => t !== setting);

const styleWith = (s101Text: string[]) => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()]
  });
  const service = TestBed.inject(S57Service);
  service.init({
    ...DefaultOptions,
    otherLayers: [...DefaultOptions.otherLayers, 'CURENT'],
    s101Text
  });
  service.fetchSymbols();
  TestBed.inject(HttpTestingController)
    .expectOne('assets/s57/chartsymbols.xml')
    .flush(chartSymbolsXml);
  return new S57Style(service);
};

// A tile feature, as charts are drawn from: soundings keep their depth on it.
const drawn = (
  s101Text: string[],
  properties: Record<string, unknown>,
  type: 'Point' | 'Polygon' = 'Point'
) => {
  const flat = type === 'Point' ? [0, 0] : [0, 0, 0, 1, 1, 1, 0, 0];
  const feature = new RenderFeature(
    type,
    flat,
    [flat.length],
    2,
    properties,
    1
  );
  return styleWith(s101Text).getStyle(feature, 10) ?? [];
};
const texts = (s101Text: string[], properties: Record<string, unknown>) =>
  drawn(s101Text, properties)
    .map((s) => s.getText()?.getText())
    .filter((t) => t !== undefined && t !== null && t !== '')
    .map(String);

describe('text of S-57 charts', () => {
  it.each([
    ['names', { layer: 'BOYLAT', BOYSHP: 1, OBJNAM: 'Spit' }, 'Spit'],
    [
      'lights',
      { layer: 'LIGHTS', COLOUR: '3', LITCHR: 2, SIGPER: 6 },
      'Fl R 6s'
    ],
    ['seabed', { layer: 'SBDARE', NATSUR: '4' }, 'S'],
    ['geographic', { layer: 'LNDRGN', OBJNAM: 'Aegna' }, 'Aegna'],
    ['geographic', { layer: '_texto', _texta: 'SPITHEAD' }, 'SPITHEAD'],
    ['heights', { layer: 'LNDELV', ELEVAT: 772, OBJNAM: 'Dore' }, '772'],
    ['currents', { layer: 'CURENT', ORIENT: 90, CURVEL: 2.5 }, '2.5 kn']
  ])('%s covers %o', (setting, properties, text) => {
    const shown = texts(allText, properties).join(' ');
    expect(shown).toContain(text);
    expect(texts(without(setting), properties).join(' ')).not.toContain(text);
    expect(texts([setting], properties).join(' ')).toContain(text);
  });

  it('keeps drawing a feature whose text is off', () => {
    const island = { layer: 'LNDARE', OBJNAM: 'Aegna' };
    const fills = drawn([], island, 'Polygon').filter((s) => s.getFill());
    expect(fills).toHaveLength(1);
  });

  it('writes the depth of a sounding whatever text is off', () => {
    expect(texts([], { layer: 'SOUNDG', DEPTH: 12 })).toEqual(['12']);
  });
});
