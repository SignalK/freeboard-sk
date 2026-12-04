import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { SignalKClient } from 'signalk-client-angular';
import { GPXExportDialog, GPXExportData } from './gpxsave-dialog';
import { GPXSaveFacade } from './gpxsave-dialog.facade';
import { AppFacade } from '../../app.facade';
import { SKResourceService } from '../skresources/resources.service';
import { TrackHistoryService } from '../skstream/track-history.service';
import type { GpxTrackData, TrackExportChoice } from './track-export';
import type { FBWaypoint, Position } from '../../types';
import { MatDialog } from '@angular/material/dialog';
import { ResourceTemplatesService } from 'src/app/modules/skresources/templates/resource-templates.service';
import {
  BUILTIN_WAYPOINT_TEMPLATES,
  mergeTemplates
} from '../skresources/templates/resource-templates';

const CTX = 'vessels.urn:mrn:imo:mmsi:366000012';
const displayedLine: Position[] = [
  [-80.1, 25.7],
  [-80.2, 25.8]
];

/** The dialog's members these tests drive. */
interface DialogUnderTest {
  trackChoice: TrackExportChoice;
  customFrom: string;
  customTo: string;
  canSave: boolean;
  save(): Promise<void>;
  wptShown(): number[];
  wptSel(): { count: number; all: boolean; some: boolean };
  wptFilter(): string[];
  checkWpt(checked: boolean, idx?: number): void;
  addWptFilter(): Promise<void>;
  removeWptFilter(id: string): void;
}

/** A single-context Track API response. */
const trackResponse = (coords: Position[][], times: string[][]) => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: coords },
      properties: {
        context: CTX,
        providerId: 'tracks',
        from: '2026-09-01T00:00:00Z',
        coordTimes: times
      }
    }
  ]
});

function setup(opts: {
  tracksApi?: boolean;
  historyShown?: boolean;
  initialChoice?: TrackExportChoice;
  get?: ReturnType<typeof vi.fn>;
  templatesReady?: Promise<void>;
  /** Opens the dialog on these waypoints (and no tracks). */
  waypoints?: FBWaypoint[];
  /** What the Add filter dialog returns. */
  pick?: { id: string };
}) {
  const saveToFile = vi.fn();
  const showAlert = vi.fn();
  const get = opts.get ?? vi.fn();
  const data: GPXExportData = {
    routes: [],
    tracks: [
      {
        context: CTX,
        label: 'FERRY ONE (366000012)',
        displayed: { lines: [displayedLine], times: [[undefined, undefined]] }
      }
    ],
    tracksOnly: true,
    initialChoice: opts.initialChoice
  };
  if (opts.waypoints) {
    data.tracks = [];
    data.tracksOnly = false;
  }
  // MatDialogModule in the component's imports provides its own MatDialog,
  // so a root provider would never be used.
  const waypointTemplates = signal(
    mergeTemplates(BUILTIN_WAYPOINT_TEMPLATES, [
      {
        resourceType: 'waypoints',
        id: 'marina',
        name: 'Marina',
        schema: { type: 'object', properties: {} }
      }
    ])
  );
  const openDialog = vi
    .spyOn(MatDialog.prototype, 'open')
    .mockImplementation(
      () =>
        ({ afterClosed: () => of(opts.pick) }) as unknown as ReturnType<
          MatDialog['open']
        >
    );
  TestBed.configureTestingModule({
    imports: [GPXExportDialog],
    providers: [
      {
        provide: AppFacade,
        useValue: {
          featureFlags: signal({ tracksApi: opts.tracksApi ?? true }),
          trackSource: signal({ api: 'v2', provider: 'tracks' }),
          sIsFetching: signal(false),
          showAlert
        }
      },
      {
        provide: SKResourceService,
        useValue: {
          waypointsSettled: () => Promise.resolve(),
          waypoints: () => opts.waypoints ?? []
        }
      },
      {
        provide: ResourceTemplatesService,
        useValue: {
          waypointTemplates,
          refresh: () => Promise.resolve()
        }
      },
      {
        provide: GPXSaveFacade,
        useValue: {
          result$: new Subject<number>(),
          prepData: (d: GPXExportData) => ({
            routes: d.routes,
            waypoints: (d.waypoints ?? []).map((w) => w[1]),
            tracks: d.tracks
          }),
          saveToFile,
          templatesReady: () => opts.templatesReady ?? Promise.resolve(),
          clear: (): void => undefined
        }
      },
      { provide: MatDialogRef, useValue: { close: vi.fn() } },
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: SignalKClient, useValue: { api: { get } } },
      {
        provide: TrackHistoryService,
        useValue: {
          isShown: () => !!opts.historyShown,
          range: () => ({ from: 1000, to: 2000 })
        }
      }
    ]
  });
  // the wiring is under test, not the Material template
  TestBed.overrideComponent(GPXExportDialog, { set: { template: '' } });
  const fixture = TestBed.createComponent(GPXExportDialog);
  fixture.detectChanges();
  const dialog = fixture.componentInstance as unknown as DialogUnderTest;
  const savedTracks = (): GpxTrackData[] =>
    saveToFile.mock.calls[0]?.[1]?.trk?.tracks;
  const savedWaypoints = (): boolean[] =>
    saveToFile.mock.calls[0]?.[1]?.wpt?.selected;
  return {
    dialog,
    fixture,
    get,
    saveToFile,
    showAlert,
    savedTracks,
    savedWaypoints,
    openDialog,
    waypointTemplates
  };
}

describe('GPXExportDialog track export', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('saves the displayed track without asking the server', async () => {
    const { dialog, get, savedTracks } = setup({});
    expect(dialog.trackChoice).toBe('displayed');
    await dialog.save();
    expect(get).not.toHaveBeenCalled();
    expect(savedTracks()).toHaveLength(1);
    expect(savedTracks()[0].lines).toEqual([displayedLine]);
  });

  it('waits for the template refresh before writing the file', async () => {
    let loaded!: () => void;
    const templatesReady = new Promise<void>((r) => (loaded = r));
    const { dialog, saveToFile } = setup({ templatesReady });
    const saving = dialog.save();
    await Promise.resolve();
    expect(saveToFile).not.toHaveBeenCalled();
    loaded();
    await saving;
    expect(saveToFile).toHaveBeenCalledTimes(1);
  });

  it('fetches a range and saves what the server recorded', async () => {
    const recorded: Position[] = [
      [-81, 24],
      [-81.1, 24.1],
      [-81.2, 24.2]
    ];
    const times = [
      '2026-09-20T10:00:00.000Z',
      '2026-09-20T10:01:00.000Z',
      '2026-09-20T10:02:00.000Z'
    ];
    const get = vi.fn(() => of(trackResponse([recorded], [times])));
    const { dialog, savedTracks } = setup({ get });
    dialog.trackChoice = '7d';
    await dialog.save();

    expect(get).toHaveBeenCalledTimes(1);
    const [version, path] = get.mock.calls[0] as unknown as [number, string];
    expect(version).toBe(2);
    const q = new URLSearchParams(path.split('?')[1]);
    expect(q.get('context')).toBe(CTX);
    expect(q.has('from')).toBe(true);
    expect(q.get('times')).toBe('true');
    expect(q.has('maxPoints')).toBe(false);

    expect(savedTracks()[0].lines).toEqual([recorded]);
    expect(savedTracks()[0].times).toEqual([times]);
    expect(savedTracks()[0].name).toMatch(/^FERRY ONE \(366000012\) /);
  });

  it('says so and saves nothing when the fetch fails', async () => {
    const get = vi.fn(() => throwError(() => new Error('503')));
    const { dialog, saveToFile, showAlert } = setup({ get });
    dialog.trackChoice = 'all';
    await dialog.save();
    expect(showAlert).toHaveBeenCalledWith(
      'GPX Save',
      expect.stringMatching(/Unable to fetch/)
    );
    expect(saveToFile).not.toHaveBeenCalled();
  });

  it('saves nothing when the range holds no track', async () => {
    const get = vi.fn(() => of({ type: 'FeatureCollection', features: [] }));
    const { dialog, saveToFile, showAlert } = setup({ get });
    dialog.trackChoice = '30d';
    await dialog.save();
    expect(showAlert).toHaveBeenCalledWith(
      'GPX Save',
      expect.stringMatching(/No track is recorded/)
    );
    expect(saveToFile).not.toHaveBeenCalled();
  });

  it('abandons the save when the dialog is closed during the fetch', async () => {
    const response = new Subject<unknown>();
    const get = vi.fn(() => response);
    const { dialog, fixture, saveToFile, showAlert } = setup({ get });
    dialog.trackChoice = 'all';
    const saving = dialog.save();
    fixture.destroy();
    response.next(
      trackResponse(
        [displayedLine],
        [['2026-09-20T10:00:00Z', '2026-09-20T10:01:00Z']]
      )
    );
    response.complete();
    await saving;
    expect(saveToFile).not.toHaveBeenCalled();
    expect(showAlert).not.toHaveBeenCalled();
  });

  it('cannot save a range it cannot resolve', () => {
    const { dialog } = setup({});
    expect(dialog.canSave).toBe(true);
    dialog.trackChoice = 'custom';
    dialog.customFrom = '2026-09-25T10:00';
    dialog.customTo = '2026-09-24T10:00';
    expect(dialog.canSave).toBe(false);
    dialog.customTo = '2026-09-26T10:00';
    expect(dialog.canSave).toBe(true);
    // the Track history range while that history is not shown
    dialog.trackChoice = 'history';
    expect(dialog.canSave).toBe(false);
  });

  it('starts on the Track history range only while it is shown', () => {
    expect(
      setup({ initialChoice: 'history', historyShown: true }).dialog.trackChoice
    ).toBe('history');
    TestBed.resetTestingModule();
    expect(
      setup({ initialChoice: 'history', historyShown: false }).dialog
        .trackChoice
    ).toBe('displayed');
    TestBed.resetTestingModule();
    // without a v2 provider there are no ranges at all
    expect(
      setup({ initialChoice: 'history', historyShown: true, tracksApi: false })
        .dialog.trackChoice
    ).toBe('displayed');
  });
});

const wpt = (id: string, name: string, type?: string): FBWaypoint =>
  [
    id,
    {
      name,
      type,
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-80, 25] },
        properties: {}
      }
    },
    false
  ] as unknown as FBWaypoint;

describe('GPXExportDialog waypoint template filter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  // sorted by name on load: Alpha, Bravo, Charlie, Delta
  const waypoints = () => [
    wpt('a', 'Alpha'),
    wpt('b', 'Bravo', 'marina'),
    wpt('c', 'Charlie', 'gpx-thing'),
    wpt('d', 'Delta', 'marina')
  ];

  async function opened(opts: { pick?: { id: string } } = {}) {
    const s = setup({ waypoints: waypoints(), ...opts });
    await s.fixture.whenStable();
    return s;
  }

  it('opens on the Waypoint chip, listing plain and unmatched waypoints', async () => {
    const { dialog } = await opened();
    expect(dialog.wptFilter()).toEqual(['waypoint']);
    expect(dialog.wptShown()).toEqual([0, 2]);
  });

  it('adds the template picked in the Add filter dialog', async () => {
    const { dialog, openDialog } = await opened({ pick: { id: 'marina' } });
    await dialog.addWptFilter();
    const offered = (
      openDialog.mock.calls[0] as unknown as [
        unknown,
        { data: { items: { id: string; name: string }[] } }
      ]
    )[1].data.items;
    expect(offered).toContainEqual({ id: 'marina', name: 'Marina (2)' });
    expect(offered.map((o) => o.id)).not.toContain('waypoint');
    expect(dialog.wptFilter()).toEqual(['waypoint', 'marina']);
    expect(dialog.wptShown()).toEqual([0, 1, 2, 3]);
  });

  it('Select shown ticks only the listed waypoints', async () => {
    const { dialog, savedWaypoints } = await opened();
    dialog.checkWpt(true, -1);
    expect(dialog.wptSel()).toEqual({ count: 2, all: true, some: false });
    await dialog.save();
    expect(savedWaypoints()).toEqual([true, false, true, false]);
  });

  it('exports only waypoints both ticked and shown, and keeps hidden ticks', async () => {
    const { dialog, savedWaypoints } = await opened({
      pick: { id: 'marina' }
    });
    await dialog.addWptFilter();
    dialog.checkWpt(true, 1);
    dialog.checkWpt(true, 2);
    expect(dialog.wptSel().count).toBe(2);

    dialog.removeWptFilter('marina');
    expect(dialog.wptShown()).toEqual([0, 2]);
    expect(dialog.wptSel()).toEqual({ count: 1, all: false, some: true });

    await dialog.addWptFilter();
    expect(dialog.wptSel().count).toBe(2);
    dialog.removeWptFilter('marina');
    await dialog.save();
    expect(savedWaypoints()).toEqual([false, false, true, false]);
  });

  it('exports the selection made when Save was chosen, though a template arrives meanwhile', async () => {
    let loaded!: () => void;
    const templatesReady = new Promise<void>((r) => (loaded = r));
    const { dialog, fixture, savedWaypoints, waypointTemplates } = setup({
      waypoints: waypoints(),
      templatesReady
    });
    await fixture.whenStable();
    dialog.checkWpt(true, 2);
    const saving = dialog.save();
    // Charlie's type gets a template while the save waits, so it leaves the
    // Waypoint list
    waypointTemplates.update((t) => [
      ...t,
      {
        resourceType: 'waypoints',
        id: 'gpx-thing',
        name: 'GPX thing',
        schema: { type: 'object', properties: {} }
      }
    ]);
    expect(dialog.wptShown()).toEqual([0]);
    loaded();
    await saving;
    expect(savedWaypoints()).toEqual([false, false, true, false]);
  });

  it('lists nothing and cannot save waypoints once the last chip is removed', async () => {
    const { dialog } = await opened();
    dialog.checkWpt(true, -1);
    dialog.removeWptFilter('waypoint');
    expect(dialog.wptShown()).toEqual([]);
    expect(dialog.wptSel().count).toBe(0);
    expect(dialog.canSave).toBe(false);
  });
});
