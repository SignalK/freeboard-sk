/** Settings abstraction Facade
 * ************************************/
import { inject, Injectable } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { SK2GPX } from './sk2gpx';
import { SignalKClient } from 'signalk-client-angular';
import {
  GpxTrackData,
  gpxTrackResource,
  TrackExportSource
} from './track-export';
import {
  SKRoute,
  SKWaypoint
} from 'src/app/modules/skresources/resource-classes';
import { ResourceTemplatesService } from 'src/app/modules/skresources/templates/resource-templates.service';

/** Resources listed in the GPX save dialog. */
export interface GPXResourceData {
  routes: SKRoute[];
  waypoints: SKWaypoint[];
  tracks: TrackExportSource[];
}

@Injectable({ providedIn: 'root' })
export class GPXSaveFacade {
  // **************** ATTRIBUTES ***************************
  private resultSource: Subject<number>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public result$: Observable<any>;
  private sk2gpx: SK2GPX | null = null;
  public hasFSA: boolean;

  // *******************************************************

  private signalk = inject(SignalKClient);
  private templates = inject(ResourceTemplatesService);
  private templatesLoaded: Promise<void> = Promise.resolve();

  constructor() {
    this.resultSource = new Subject<number>();
    this.result$ = this.resultSource.asObservable();
    this.hasFSA = 'showOpenFilePicker' in window;
  }

  // ** delete GPX object data **
  clear() {
    this.sk2gpx = null;
  }

  // ** prepare resource data
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  prepData(data: { [key: string]: any }): GPXResourceData {
    // so a template added since startup has its fields written
    this.templatesLoaded = this.templates.refresh();
    const resData: GPXResourceData = {
      routes: [],
      waypoints: [],
      tracks: []
    };

    let idx = 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resData.routes = data.routes.map((r: any[]) => {
      const rte = r[1];
      rte.feature.id = r[0];
      return rte;
    });
    idx = 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resData.waypoints = data.waypoints.map((w: any[]) => {
      const wpt = w[1];
      wpt.feature.id = w[0];
      wpt.name = wpt.name ?? `Wpt: ${idx}`;
      idx++;
      return wpt;
    });
    resData.tracks = data.tracks;
    return resData;
  }

  /** Settles when the template refresh prepData() started is done (it
   * never rejects). Saving before then could write a new template's id
   * without its fields. */
  templatesReady(): Promise<void> {
    return this.templatesLoaded;
  }

  // ** save selected resources to GPX file **
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  saveToFile(res: any, selections: any) {
    const sk2gpx = new SK2GPX((type) => this.templates.waypointTemplate(type));
    this.sk2gpx = sk2gpx;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const skroutes: { [key: string]: any } = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const skwaypoints: { [key: string]: any } = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sktracks: { [key: string]: any } = {};

    for (let i = 0; i < selections.rte.selected.length; i++) {
      if (selections.rte.selected[i]) {
        skroutes[res.routes[i].feature.id] = res.routes[i];
      }
    }
    sk2gpx.setRoutes(skroutes);

    for (let i = 0; i < selections.wpt.selected.length; i++) {
      if (selections.wpt.selected[i]) {
        skwaypoints[res.waypoints[i].feature.id] = res.waypoints[i];
      }
    }
    sk2gpx.setWaypoints(skwaypoints);

    // tracks arrive resolved: the selected ones, fetched and named
    (selections.trk.tracks ?? []).forEach((t: GpxTrackData) => {
      const uuid = this.signalk.uuid;
      sktracks[uuid] = gpxTrackResource(uuid, t);
    });
    sk2gpx.setTracks(sktracks);

    if (this.hasFSA) {
      this.fsaSaveFile();
    } else {
      this.legacySaveToFile();
    }
  }

  /** The export being saved; throws once clear() has dropped it. */
  private gpxXml(): string {
    if (!this.sk2gpx) {
      throw new Error('No GPX export to save');
    }
    return this.sk2gpx.toXML();
  }

  // Using legacy download
  legacySaveToFile() {
    const file = new Blob([this.gpxXml()], { type: 'text/xml' });

    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'fb_export.gpx';
    a.click();
    URL.revokeObjectURL(a.href);
    a.remove();
    this.resultSource.next(-1); //mimic cancelled as no result available
  }

  // Using fileSystem Access API (https)
  fsaSaveFile() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any)
      .showSaveFilePicker({
        types: [
          {
            description: 'GPX file',
            accept: { 'text/xml': ['.gpx'] }
          }
        ]
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then((h: any) => {
        h.createWritable()
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .then((writable: any) => {
            const blob = new Blob([this.gpxXml()]);
            writable.write(blob).then(() => {
              writable.close();
              this.resultSource.next(0); // ** success
            });
          })
          .catch((err: Error) => {
            // ** save error
            console.warn(err);
            this.resultSource.next(1);
          });
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === 'SecurityError') {
          // the picker needs a recent user gesture, which a range export
          // spends waiting for the server: download the file instead
          this.legacySaveToFile();
        } else {
          // save cancelled by user
          this.resultSource.next(-1);
        }
      });
  }
}
