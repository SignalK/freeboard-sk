import { Component, OnInit, Inject, inject } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';

import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialogModule } from '@angular/material/dialog';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { AppFacade } from 'src/app/app.facade';
import { SignalKClient } from 'signalk-client-angular';
import { SKResourceService } from 'src/app/modules';
import { coordTimesOf } from 'src/app/modules/skresources/track-store';
import { SymbolService } from 'src/app/modules/icons';
import { ResourceTemplatesService } from 'src/app/modules/skresources/templates/resource-templates.service';
import {
  readIconExtension,
  readTemplateExtensions
} from './gpx-template-fields';
import {
  GPX,
  GPXRoute,
  GPXWaypoint,
  GPXTrack,
  GPXTrackSegment
} from './gpxlib';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ErrorList,
  MultiLineStringFeature,
  Position,
  SKApiResponse
} from 'src/app/types';

interface GPXImportItem {
  name: string;
  description: string;
  wptcount?: number;
}

interface GPXImportData {
  name: string;
  routes: GPXImportItem[];
  waypoints: GPXImportItem[];
  tracks: GPXImportItem[];
}

interface GPXImportSelection {
  rte: { selected: boolean[] };
  wpt: { selected: boolean[] };
  trk: { selected: boolean[] };
}

//** GPXLoad dialog **
@Component({
  selector: 'gpxload-dialog',
  imports: [
    MatToolbarModule,
    MatProgressBarModule,
    MatDialogModule,
    MatIconModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatDividerModule,
    MatExpansionModule,
    MatCheckboxModule,
    MatTooltipModule,
    FormsModule
  ],
  templateUrl: './gpxload-dialog.html',
  styleUrls: ['./gpxload-dialog.css']
})
export class GPXImportDialog implements OnInit {
  public gpxData: GPXImportData = {
    name: '',
    routes: [],
    waypoints: [],
    tracks: []
  };

  public selRoutes: boolean[] = [];
  public selWaypoints: boolean[] = [];
  public selTracks: boolean[] = [];

  public display = {
    notValid: false,
    allRoutesChecked: false,
    allWaypointsChecked: false,
    allTracksChecked: false,
    someWptChecked: false,
    someRteChecked: false,
    someTrkChecked: false,
    loadRoutesOK: false,
    loadWaypointsOK: false,
    loadTracksOK: false,
    routeViewer: false,
    selCount: { routes: 0, waypoints: 0, tracks: 0 },
    expand: { routes: false, waypoints: false, tracks: false }
  };

  private errorCount = 0;
  private subCount = 0;
  private gpx = new GPX();

  protected app = inject(AppFacade);
  protected dialogRef = inject(MatDialogRef<GPXImportDialog>);
  private skres = inject(SKResourceService);
  private signalk = inject(SignalKClient);
  private symbols = inject(SymbolService);
  private templates = inject(ResourceTemplatesService);

  constructor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    @Inject(MAT_DIALOG_DATA) public data: any
  ) {}

  ngOnInit() {
    this.data.fileData = this.data.fileData || null;
    this.parseGPXData(this.data.fileData);
  }

  ngOnDestroy() {
    this.clear();
  }

  // ** load selected resources **
  load() {
    this.uploadToServer({
      rte: { selected: this.selRoutes },
      wpt: { selected: this.selWaypoints },
      trk: { selected: this.selTracks }
    });
  }

  async parseGPXData(data: string) {
    this.display.allRoutesChecked = false;
    this.display.loadRoutesOK = false;
    this.selRoutes = [];
    this.display.allWaypointsChecked = false;
    this.display.loadWaypointsOK = false;
    this.selWaypoints = [];
    this.display.allTracksChecked = false;
    this.display.loadTracksOK = false;
    this.selTracks = [];
    this.display.selCount = { routes: 0, waypoints: 0, tracks: 0 };
    this.display.expand = { routes: false, waypoints: false, tracks: false };
    this.display.notValid = false;

    const gpxData = await this.parseFileData(data);
    if (!gpxData) {
      console.warn(
        'Selected file does not contain GPX data or\ndoes not correctly implement namespaced <extensions> attributes',
        'Invalid GPX Data:'
      );
      this.display.notValid = true;
      return;
    }
    this.gpxData = gpxData;

    this.gpxData.routes.forEach(() => {
      this.selRoutes.push(false);
    });
    if (this.selRoutes.length === 1) {
      this.selRoutes[0] = true;
      this.display.allRoutesChecked = true;
      this.display.expand.routes = true;
      this.display.loadRoutesOK = true;
      this.display.selCount.routes = 1;
    }

    this.gpxData.waypoints.forEach(() => {
      this.selWaypoints.push(false);
    });
    if (this.selWaypoints.length === 1) {
      this.selWaypoints[0] = true;
      this.display.allWaypointsChecked = true;
      this.display.expand.waypoints = true;
      this.display.loadWaypointsOK = true;
      this.display.selCount.waypoints = 1;
    }

    this.gpxData.tracks.forEach(() => {
      this.selTracks.push(false);
    });
    if (this.selTracks.length === 1) {
      this.selTracks[0] = true;
      this.display.allTracksChecked = true;
      this.display.expand.tracks = true;
      this.display.loadTracksOK = true;
      this.display.selCount.tracks = 1;
    }
  }

  // ** select Route idx=-1 -> check all
  checkRte(checked: boolean, idx = -1) {
    let selcount = 0;
    if (idx !== -1) {
      this.selRoutes[idx] = checked;
      this.display.loadRoutesOK = checked;
      for (const c of this.selRoutes) {
        if (c) {
          selcount++;
        }
      }
      this.display.loadRoutesOK = selcount !== 0 ? true : false;
      this.display.selCount.routes = selcount;
      this.display.allRoutesChecked = selcount === this.selRoutes.length;
    } else {
      for (let i = 0; i < this.selRoutes.length; i++) {
        this.selRoutes[i] = checked;
        this.display.loadRoutesOK = checked;
        this.display.allRoutesChecked = checked;
      }
      this.display.selCount.routes = checked ? this.selRoutes.length : 0;
    }
    this.display.someRteChecked =
      this.display.allRoutesChecked || selcount === 0 ? false : true;
  }

  // ** select Waypoint idx=-1 -> check all
  checkWpt(checked: boolean, idx = -1) {
    let selcount = 0;
    if (idx !== -1) {
      this.selWaypoints[idx] = checked;
      this.display.loadWaypointsOK = checked;
      for (const c of this.selWaypoints) {
        if (c) {
          selcount++;
        }
      }
      this.display.loadWaypointsOK = selcount !== 0 ? true : false;
      this.display.selCount.waypoints = selcount;
      this.display.allWaypointsChecked = selcount === this.selWaypoints.length;
    } else {
      for (let i = 0; i < this.selWaypoints.length; i++) {
        this.selWaypoints[i] = checked;
        this.display.loadWaypointsOK = checked;
        this.display.allWaypointsChecked = checked;
      }
      this.display.selCount.waypoints = checked ? this.selWaypoints.length : 0;
    }
    this.display.someWptChecked =
      this.display.allWaypointsChecked || selcount === 0 ? false : true;
  }

  // ** select Track idx=-1 -> check all
  checkTrk(checked: boolean, idx = -1) {
    let selcount = 0;
    if (idx !== -1) {
      this.selTracks[idx] = checked;
      this.display.loadTracksOK = checked;
      for (const c of this.selTracks) {
        if (c) {
          selcount++;
        }
      }
      this.display.loadTracksOK = selcount !== 0 ? true : false;
      this.display.selCount.tracks = selcount;
      this.display.allTracksChecked = selcount === this.selTracks.length;
    } else {
      for (let i = 0; i < this.selTracks.length; i++) {
        this.selTracks[i] = checked;
        this.display.loadTracksOK = checked;
        this.display.allTracksChecked = checked;
      }
      this.display.selCount.tracks = checked ? this.selTracks.length : 0;
    }
    this.display.someTrkChecked =
      this.display.allTracksChecked || selcount === 0 ? false : true;
  }

  // ** delete GPX object data **
  public clear() {
    this.gpx = new GPX();
  }

  // ** parse GPX file
  public async parseFileData(data: string) {
    const gpxData: GPXImportData = {
      name: '',
      routes: [],
      waypoints: [],
      tracks: []
    };
    this.gpx = new GPX();

    this.app.sIsFetching.set(true);
    if (!(await this.gpx.parse(data))) {
      this.app.sIsFetching.set(false);
      return null;
    }

    let idx = 1;
    this.gpx.rte.forEach((r) => {
      gpxData.routes.push({
        name: r['name'] !== '' ? r['name'] : `Rte: ${idx}`,
        description: r['desc'] ? r['desc'] : r['cmt'] ? r['cmt'] : '',
        wptcount: r['rtept'].length
      });
      idx++;
    });
    idx = 1;
    this.gpx.wpt.forEach((w) => {
      gpxData.waypoints.push({
        name: w['name'] ? w['name'] : `Wpt: ${idx}`,
        description: w['desc'] ? w['desc'] : w['cmt'] ? w['cmt'] : ''
      });
      idx++;
    });
    idx = 1;
    this.gpx.trk.forEach((t) => {
      gpxData.tracks.push({
        name: t['name'] ? t['name'] : `Trk: ${idx}`,
        description: t['desc'] ? t['desc'] : t['cmt'] ? t['cmt'] : ''
      });
      idx++;
    });
    this.app.sIsFetching.set(false);
    return gpxData;
  }

  // ** upload selected resources to Signal K server **
  public async uploadToServer(res: GPXImportSelection) {
    this.app.sIsFetching.set(true);
    this.errorCount = 0;
    this.subCount = 0;
    // the templates that type the imported waypoints' fields
    await this.templates.refresh();

    for (let i = 0; i < res.rte.selected.length; i++) {
      if (res.rte.selected[i]) {
        this.transformRoute(this.gpx.rte[i]);
      }
    }

    for (let i = 0; i < res.wpt.selected.length; i++) {
      if (res.wpt.selected[i]) {
        this.transformWaypoint(this.gpx.wpt[i]);
      }
    }

    const trkIds = [];
    for (let i = 0; i < res.trk.selected.length; i++) {
      if (res.trk.selected[i]) {
        const gpxtrk = this.gpx.trk[i];
        const trk = this.transformTrack(gpxtrk);
        this.subCount++;
        try {
          const id = await this.skres.importTrack(
            trk.feature,
            coordTimesOf((gpxtrk.trkseg ?? []).map((seg) => seg.trkpt))
          );
          this.subCount--;
          trkIds.push(id);
          this.app.debug('SUCCESS: Track added.');
          this.checkComplete();
        } catch (err) {
          this.errorCount++;
          this.subCount--;
          this.logError(err);
          this.checkComplete();
        }
      }
    }
    if (trkIds.length !== 0) {
      this.skres.trackAddFromServer(trkIds);
    }
  }

  private errorList: ErrorList = [];

  private logError(err: unknown) {
    if (err instanceof HttpErrorResponse) {
      const msg = err.error ? err.error.message : err.message;
      this.errorList.push({ status: err.status, message: msg });
    } else {
      this.errorList.push({
        status: undefined,
        message: err instanceof Error ? err.message : String(err)
      });
    }
  }

  // ** check all submissions are resolved and emit result$
  private checkComplete() {
    if (this.subCount === 0) {
      this.app.sIsFetching.set(false);
      this.app.saveConfig();
      this.dialogRef.close({
        errCount: this.errorCount,
        errList: this.errorList
      });
      this.app.debug(`GPXLoad: complete: ${this.errorCount}`);
    }
  }

  // ** transform and upload route
  private transformRoute(r: GPXRoute) {
    const skObj = this.skres.buildRoute(
      r.rtept.map((pt) => {
        return [pt.lon, pt.lat];
      })
    );
    const rte = skObj[1];

    rte.name = r.name ?? '';
    rte.description = r.desc ?? '';
    // ** route properties **
    const properties = (rte.feature.properties ??= {});
    if (r.cmt) {
      properties['cmt'] = r.cmt;
    }
    if (r.src) {
      properties['src'] = r.src;
    }
    if (r.number) {
      properties['number'] = r.number;
    }
    if (r.type) {
      properties['type'] = r.type;
    }
    properties['coordinatesMeta'] = [];
    properties['coordinatesMeta'] = r.rtept.map((pt) => {
      const ptMeta: { name: string; description?: string } = {
        name: pt.name ?? ''
      };
      if (pt.cmt) {
        ptMeta['description'] = pt.cmt;
      }
      return ptMeta;
    });

    this.subCount++;
    this.signalk.api
      .put(this.app.skApiVersion, `/resources/routes/${skObj[0]}`, skObj[1])
      .subscribe(
        (r: SKApiResponse) => {
          this.subCount--;
          if (Math.floor(r['statusCode'] / 100) === 2) {
            this.app.debug('SUCCESS: Route added.');
            this.skres.selectionAdd('routes', skObj[0]);
          } else {
            this.errorCount++;
          }
          this.checkComplete();
        },
        (err: HttpErrorResponse) => {
          this.errorCount++;
          this.subCount--;
          this.logError(err);
          this.checkComplete();
        }
      );
  }

  // ** transform and upload waypoint
  private transformWaypoint(pt: GPXWaypoint) {
    const wptObj = this.skres.buildWaypoint([pt.lon, pt.lat]);
    const wpt = wptObj[1];
    const properties = (wpt.feature.properties ??= {});
    if (pt.ele) {
      wpt.feature.geometry.coordinates.push(pt.ele);
    }
    if (pt.name && pt.name.length !== 0) {
      wpt.name = pt.name;
    }
    if (pt.desc && pt.desc.length !== 0) {
      wpt.description = pt.desc;
    }
    if (pt.type) {
      wpt.type = pt.type;
      // Preserve the imported GPX <type> for export; a symbol match below may
      // override the internal type to 'waypoint', but the file's type must
      // still round-trip via feature.properties['type'] (see sk2gpx).
      properties['type'] = pt.type;
    }
    if (pt.cmt) {
      properties['cmt'] = pt.cmt;
    }
    if (pt.src) {
      properties['src'] = pt.src;
    }
    if (pt.sym) {
      properties['sym'] = pt.sym;
      // Match the GPX <sym> to a symbol (by gpxSym, then local id). On a match,
      // use that symbol as the icon — as a 'waypoint' type so the override
      // resolves on the map. No match → leave the default (rule 3).
      const ref = this.symbols.resolveGpxSym(pt.sym);
      if (ref) {
        wpt.type = 'waypoint';
        properties['skIcon'] = ref;
      }
    }
    // A template written by a Freeboard export restores the root `type`
    // over the GPX <type> and a symbol match. Its fields go in last, so a
    // field sharing a GPX core name keeps its JSON type.
    const restored = readTemplateExtensions(pt.extensions?.['signalk'], (t) =>
      this.templates.waypointTemplate(t)
    );
    if (restored.type) {
      wpt.type = restored.type;
      Object.assign(properties, restored.fields);
    }
    // An icon written by a Freeboard export wins over the symbol matched
    // from <sym>, which covers only symbols with a GPX mapping.
    const icon = readIconExtension(pt.extensions?.['signalk']);
    if (icon) {
      properties['skIcon'] = icon;
    }

    this.subCount++;
    this.signalk.api
      .put(
        this.app.skApiVersion,
        `/resources/waypoints/${wptObj[0]}`,
        wptObj[1]
      )
      .subscribe(
        (r: SKApiResponse) => {
          this.subCount--;
          if (Math.floor(r['statusCode'] / 100) === 2) {
            this.app.debug('SUCCESS: Waypoint added.');
            this.skres.setWaypointsShown([wptObj[0]], true);
          } else {
            this.errorCount++;
          }
          this.checkComplete();
        },
        (err: HttpErrorResponse) => {
          this.errorCount++;
          this.subCount--;
          this.logError(err);
          this.checkComplete();
        }
      );
  }

  // ** transform and upload track
  private transformTrack(gpxtrk: GPXTrack): {
    feature: MultiLineStringFeature;
  } {
    const properties: Record<string, unknown> = {};
    const trk: { feature: MultiLineStringFeature } = {
      feature: {
        type: 'Feature',
        geometry: { type: 'MultiLineString', coordinates: [] as Position[][] },
        properties,
        id: ''
      }
    };
    if (gpxtrk.trkseg) {
      gpxtrk.trkseg.forEach((tseg: GPXTrackSegment) => {
        const line: Position[] = [];
        tseg.trkpt.forEach((pt: GPXWaypoint) => {
          line.push([pt.lon, pt.lat]);
        });
        trk.feature.geometry.coordinates.push(line);
      });
    }
    if (gpxtrk.name && gpxtrk.name.length !== 0) {
      properties['name'] = gpxtrk.name;
    } else {
      properties['name'] = `gpxtrk #${Math.random().toString().slice(-5)}`;
    }
    if (gpxtrk.desc && gpxtrk.desc.length !== 0) {
      properties['description'] = gpxtrk.desc;
    }
    if (gpxtrk.cmt) {
      properties['cmt'] = gpxtrk.cmt;
    }
    if (gpxtrk.src) {
      properties['src'] = gpxtrk.src;
    }
    if (gpxtrk.type) {
      properties['type'] = gpxtrk.type;
    }
    return trk;
  }
}
