import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { of } from 'rxjs';
import { parseStringPromise } from 'xml2js';
import { SignalKClient } from 'signalk-client-angular';
import { AppFacade } from 'src/app/app.facade';
import { SKResourceService } from 'src/app/modules';
import { SymbolService, setSymbolRegistry } from 'src/app/modules/icons';
import { SKWaypoint } from 'src/app/modules/skresources/resource-classes';
import { ResourceTemplate } from 'src/app/modules/skresources/templates/resource-templates';
import { ResourceTemplatesService } from 'src/app/modules/skresources/templates/resource-templates.service';
import { GPX } from './gpxlib';
import { GPXImportDialog } from './gpxload-dialog';
import { SK2GPX } from './sk2gpx';

/**
 * GPX.parse() hands the XML to a web worker, which does not load under
 * vitest. This stand-in runs the worker's own parser, xml2js with its default
 * options, so the file really goes through XML and back.
 */
class Xml2jsWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage(msg: { value: string }) {
    parseStringPromise(msg.value).then(
      (data) => this.onmessage?.({ data }),
      () => this.onmessage?.({ data: null })
    );
  }
  terminate() {
    /* nothing to release */
  }
}

const MOORING: ResourceTemplate = {
  resourceType: 'waypoints',
  id: 'mooring',
  name: 'Mooring',
  schema: {
    type: 'object',
    properties: {
      depth: { type: 'number', 'x-sk-category': 'depth' },
      buoys: { type: 'integer' },
      free: { type: 'boolean' },
      holding: { type: 'string', enum: ['good', 'poor'] },
      notes: { type: 'string' }
    }
  }
};

const lookup = (type: string | undefined) =>
  type === 'mooring' ? MOORING : undefined;

const FIELDS = {
  depth: 0.1 + 0.2, // a value whose shortest text is long
  buoys: 3,
  free: false,
  holding: 'good',
  notes: 'Dinghy dock & fuel <24h>'
};

/** An SK waypoint as the resource cache holds it. */
const waypoint = (
  type: string | undefined,
  properties: Record<string, unknown>
) => ({
  name: 'Dinner Key',
  description: 'Mooring field',
  type,
  feature: {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-80.23, 25.72] },
    properties
  }
});

const exportGpx = (wpts: Record<string, unknown>) => {
  const sk2gpx = new SK2GPX(lookup);
  sk2gpx.setWaypoints(wpts);
  return sk2gpx.toXML();
};

beforeEach(() => vi.stubGlobal('Worker', Xml2jsWorker));
afterEach(() => vi.unstubAllGlobals());

describe('GPX export of a templated waypoint', () => {
  it('writes the template and its fields under <extensions><signalk>', () => {
    const xml = exportGpx({ 'wpt-1': waypoint('mooring', { ...FIELDS }) });
    expect(xml).toContain('<uuid>wpt-1</uuid>');
    expect(xml).toContain('<template>mooring</template>');
    expect(xml).toContain('<depth>0.30000000000000004</depth>');
    expect(xml).toContain('<buoys>3</buoys>');
    expect(xml).toContain('<free>false</free>');
    expect(xml).toContain('<notes>Dinghy dock &amp; fuel &lt;24h&gt;</notes>');
    // the GPX core mappings are unchanged
    expect(xml).toContain('<name>Dinner Key</name>');
    expect(xml).toContain('<desc>Mooring field</desc>');
  });

  it('writes no template for a waypoint without a root type', () => {
    const xml = exportGpx({ 'wpt-1': waypoint(undefined, { ...FIELDS }) });
    expect(xml).toContain('<uuid>wpt-1</uuid>');
    expect(xml).not.toContain('<template>');
    expect(xml).not.toContain('<depth>');
  });

  it('writes the icon with or without a template', () => {
    const withTemplate = exportGpx({
      'wpt-1': waypoint('mooring', { ...FIELDS, skIcon: 'custom:buoy' })
    });
    expect(withTemplate).toContain('<skIcon>custom:buoy</skIcon>');
    expect(withTemplate).not.toContain('<sym>');
    const plain = exportGpx({
      'wpt-1': waypoint(undefined, { skIcon: 'custom:buoy' })
    });
    expect(plain).toContain('<skIcon>custom:buoy</skIcon>');
    expect(plain).not.toContain('<template>');
  });

  it('writes no icon for a waypoint without one', () => {
    const xml = exportGpx({ 'wpt-1': waypoint('mooring', { ...FIELDS }) });
    expect(xml).not.toContain('<skIcon>');
  });
});

// A template overriding a built-in keeps the type's GPX behaviour (#1430):
// a waypoint's symbol mapping is written for the `waypoint` type only. A
// symbol on any type travels as <signalk><skIcon> (#1452).
describe('GPX export under a template that overrides a built-in', () => {
  const override = (id: string): ResourceTemplate => ({
    resourceType: 'waypoints',
    id,
    name: id,
    schema: { type: 'object', properties: { notes: { type: 'string' } } }
  });
  const overrides = (type: string | undefined) =>
    type === 'waypoint' || type === 'whale' ? override(type) : undefined;

  beforeEach(() =>
    setSymbolRegistry({
      resolveDisplayIcon: (ref: string) => ({ svgIcon: ref }),
      getExternalNoteIcons: () => [],
      getExternalWaypointIcons: () => [],
      hasExternalVersion: () => false,
      getGpxMapping: (ref: string) =>
        ref === 'custom:orca' ? { gpxSym: 'Orca' } : null,
      getExternalRefs: () => ['custom:orca']
    })
  );
  afterEach(() => setSymbolRegistry(null));

  const exportWith = (type: string) => {
    const sk2gpx = new SK2GPX(overrides);
    sk2gpx.setWaypoints({
      'wpt-1': waypoint(type, { skIcon: 'custom:orca', notes: 'pod' })
    });
    return sk2gpx.toXML();
  };

  it("writes the symbol's mapping for a waypoint under a `waypoint` override", () => {
    const xml = exportWith('waypoint');
    expect(xml).toContain('<sym>Orca</sym>');
    expect(xml).toContain('<template>waypoint</template>');
    expect(xml).toContain('<notes>pod</notes>');
  });

  it('writes none for another built-in type', () => {
    const xml = exportWith('whale');
    expect(xml).not.toContain('<sym>');
    expect(xml).toContain('<template>whale</template>');
  });

  it('writes the icon itself for either type', () => {
    expect(exportWith('waypoint')).toContain('<skIcon>custom:orca</skIcon>');
    expect(exportWith('whale')).toContain('<skIcon>custom:orca</skIcon>');
  });
});

describe('GPX round trip of a templated waypoint', () => {
  it('still imports a file whose template has fields xml2js cannot name', async () => {
    const awkward: ResourceTemplate = {
      ...MOORING,
      schema: {
        type: 'object',
        properties: {
          ...MOORING.schema.properties,
          _: { type: 'string' },
          constructor: { type: 'string' }
        }
      }
    };
    const sk2gpx = new SK2GPX(() => awkward);
    sk2gpx.setWaypoints({
      'wpt-1': waypoint('mooring', { ...FIELDS, _: 'x', constructor: 'y' })
    });
    const gpx = new GPX();
    expect(await gpx.parse(sk2gpx.toXML())).toBe(true);
    expect(gpx.wpt[0].extensions['signalk']['buoys']).toBe('3');
  });

  it('reads back the template and fields as written', async () => {
    const gpx = new GPX();
    expect(
      await gpx.parse(
        exportGpx({ 'wpt-1': waypoint('mooring', { ...FIELDS }) })
      )
    ).toBe(true);
    expect(gpx.wpt).toHaveLength(1);
    expect(gpx.wpt[0].extensions['signalk']).toEqual({
      uuid: 'wpt-1',
      template: 'mooring',
      depth: '0.30000000000000004',
      buoys: '3',
      free: 'false',
      holding: 'good',
      notes: 'Dinghy dock & fuel <24h>'
    });
  });
});

/** The import dialog with its server and services stood in for. */
function importDialog(
  resolveGpxSym: (sym: string) => string | null = () => null
) {
  const put = vi.fn(() => of({ statusCode: 200 }));
  TestBed.configureTestingModule({
    imports: [GPXImportDialog],
    providers: [
      {
        provide: AppFacade,
        useValue: {
          sIsFetching: signal(false),
          skApiVersion: 2,
          debug: () => undefined,
          saveConfig: () => undefined
        }
      },
      {
        provide: SKResourceService,
        useValue: {
          buildWaypoint: (c: [number, number]) => {
            const w = new SKWaypoint();
            w.feature.geometry.coordinates = c;
            return ['new-id', w, true];
          },
          setWaypointsShown: () => undefined
        }
      },
      { provide: SignalKClient, useValue: { api: { put } } },
      { provide: SymbolService, useValue: { resolveGpxSym } },
      {
        provide: ResourceTemplatesService,
        useValue: {
          refresh: () => Promise.resolve(),
          waypointTemplate: lookup
        }
      },
      { provide: MatDialogRef, useValue: { close: vi.fn() } },
      { provide: MAT_DIALOG_DATA, useValue: { fileData: null } }
    ]
  });
  // the import is under test, not the Material template
  TestBed.overrideComponent(GPXImportDialog, { set: { template: '' } });
  const dialog = TestBed.createComponent(GPXImportDialog).componentInstance;
  /** Import every waypoint in `xml`; the bodies PUT to the server. */
  const importAll = async (xml: string) => {
    const parsed = await dialog.parseFileData(xml);
    expect(parsed).not.toBeNull();
    await dialog.uploadToServer({
      rte: { selected: [] },
      wpt: { selected: parsed!.waypoints.map(() => true) },
      trk: { selected: [] }
    });
    return (put.mock.calls as unknown as [number, string, SKWaypoint][]).map(
      (c) => c[2]
    );
  };
  return { importAll };
}

describe('GPX import of a templated waypoint', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('restores the same type and field values, with the same JSON types', async () => {
    const [saved] = await importDialog().importAll(
      exportGpx({ 'wpt-1': waypoint('mooring', { ...FIELDS }) })
    );
    expect(saved.type).toBe('mooring');
    expect(saved.name).toBe('Dinner Key');
    expect(saved.description).toBe('Mooring field');
    expect(saved.feature.properties).toStrictEqual(FIELDS);
  });

  it('keeps the fields of an unknown template as strings', async () => {
    const xml = exportGpx({
      'wpt-1': waypoint('mooring', { ...FIELDS })
    }).replace('<template>mooring</template>', '<template>acme</template>');
    const [saved] = await importDialog().importAll(xml);
    expect(saved.type).toBe('acme');
    expect(saved.feature.properties).toStrictEqual({
      depth: '0.30000000000000004',
      buoys: '3',
      free: 'false',
      holding: 'good',
      notes: 'Dinghy dock & fuel <24h>'
    });
  });

  it('imports a GPX file without <signalk> extensions as before', async () => {
    const xml =
      '<?xml version="1.0"?>' +
      '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">' +
      '<wpt lat="25.72" lon="-80.23"><name>Buoy</name><desc>Red</desc>' +
      '<cmt>Note</cmt><type>Anchorage</type></wpt>' +
      '</gpx>';
    const [saved] = await importDialog().importAll(xml);
    expect(saved.name).toBe('Buoy');
    expect(saved.description).toBe('Red');
    // GPX <type> sets the root type, as it always has
    expect(saved.type).toBe('Anchorage');
    expect(saved.feature.properties).toStrictEqual({
      type: 'Anchorage',
      cmt: 'Note'
    });
  });
});

describe('GPX import of a waypoint icon', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** A waypoint as another GPX writer, or a Freeboard export, gives it. */
  const file = (signalk = '') =>
    '<?xml version="1.0"?>' +
    '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">' +
    '<wpt lat="25.72" lon="-80.23"><name>Buoy</name><sym>Anchor</sym>' +
    (signalk ? `<extensions><signalk>${signalk}</signalk></extensions>` : '') +
    '</wpt></gpx>';
  const matchAnchor = (sym: string) => (sym === 'Anchor' ? 'anchorage' : null);

  it('restores the icon of a templated waypoint', async () => {
    const [saved] = await importDialog().importAll(
      exportGpx({
        'wpt-1': waypoint('mooring', { ...FIELDS, skIcon: 'custom:buoy' })
      })
    );
    expect(saved.type).toBe('mooring');
    expect(saved.feature.properties).toStrictEqual({
      ...FIELDS,
      skIcon: 'custom:buoy'
    });
  });

  it('restores the icon of a waypoint without a template', async () => {
    const [saved] = await importDialog().importAll(
      exportGpx({ 'wpt-1': waypoint(undefined, { skIcon: 'custom:buoy' }) })
    );
    expect(saved.feature.properties).toStrictEqual({ skIcon: 'custom:buoy' });
  });

  it('restores a provider symbol on a built-in type, which writes no <sym>', async () => {
    const [saved] = await importDialog().importAll(
      exportGpx({ 'wpt-1': waypoint('whale', { skIcon: 'custom:orca' }) })
    );
    expect(saved.type).toBe('whale');
    expect(saved.feature.properties).toStrictEqual({ skIcon: 'custom:orca' });
  });

  it('prefers <skIcon> over the symbol matched from <sym>', async () => {
    const [saved] = await importDialog(matchAnchor).importAll(
      file('<skIcon>custom:buoy</skIcon>')
    );
    expect(saved.feature.properties?.['skIcon']).toBe('custom:buoy');
    // <sym> is kept for export, and its match still sets the type
    expect(saved.feature.properties?.['sym']).toBe('Anchor');
    expect(saved.type).toBe('waypoint');
  });

  it('uses the <sym> match as before when there is no <skIcon>', async () => {
    const [saved] = await importDialog(matchAnchor).importAll(file());
    expect(saved.type).toBe('waypoint');
    expect(saved.feature.properties).toStrictEqual({
      sym: 'Anchor',
      skIcon: 'anchorage'
    });
  });

  it('ignores a blank <skIcon>', async () => {
    const [saved] = await importDialog(matchAnchor).importAll(
      file('<skIcon>  </skIcon>')
    );
    expect(saved.feature.properties?.['skIcon']).toBe('anchorage');
  });
});
