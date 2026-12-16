import { computed, effect, inject, Injectable } from '@angular/core';
import ImageSource from 'ol/source/Image';
import { circular } from 'ol/geom/Polygon';
import { createLoader } from 'ol/source/static';
import { Coordinate } from 'ol/coordinate';
import {
  RadarAPIService,
  SKRadarLegendEntry
} from 'src/app/modules/radar/radar-api.service';
import { ShipState } from './ship-state.model';
import { Observable, Subscription } from 'rxjs';
import { AppFacade } from 'src/app/app.facade';
import { radarRange } from 'src/app/modules/radar/range-rings';
import { SpokeAdjustment } from 'src/app/modules/radar/radar-local-view';

// Radar Definition for rendering
export interface RadarRenderDef {
  id: string;
  name: string;
  spokesPerRevolution: number;
  maxSpokeLen: number;
  hasSparseSpokes: boolean;
  streamUrl: string;
  legend: Record<string, SKRadarLegendEntry>;
  /** spoke values from here up are not echoes (Doppler, trails) */
  pixelColors: number;
}

/** How this screen shows the radar's picture: its echoes reshaped, and drawn
 *  out to `clip`, a fraction of the range the radar sends. */
export interface RadarView {
  adjustment: SpokeAdjustment;
  clip: number;
}

@Injectable({
  providedIn: 'root'
})
export class RadarRenderService {
  public hasWebgl: boolean = false;
  private worker?: Worker;

  private app = inject(AppFacade);
  private radarApi = inject(RadarAPIService);

  private shipStateSubscription?: Subscription;

  private view = computed<RadarView>(
    () => {
      const sent = radarRange(this.radarApi.radar());
      const shown = this.radarApi.shownRange();
      return {
        adjustment: this.radarApi.spokeAdjustment(),
        clip: sent && shown && shown < sent ? shown / sent : 1
      };
    },
    {
      equal: (a, b) =>
        a.clip === b.clip &&
        a.adjustment.gain === b.adjustment.gain &&
        a.adjustment.sea === b.adjustment.sea
    }
  );

  constructor() {
    effect(() => {
      const view = this.view();
      this.worker?.postMessage({ view });
    });
    const gl = new OffscreenCanvas(10, 10).getContext('webgl2');
    if (gl !== null) {
      this.hasWebgl = true;
      this.app.debug('Radar using WebGL renderer');
    }
  }

  public async connect(): Promise<RadarRenderDef | undefined> {
    if (!this.hasWebgl) {
      this.app.showMessage('Web-GL is not available!');
      return;
    }
    const activeRadar = this.radarApi.radar();
    if (!activeRadar) {
      this.app.showMessage('No Radar speciified!');
      return;
    }
    // map legend for rendering
    const legend: Record<string, SKRadarLegendEntry> = {};
    let idx = 0;
    activeRadar.capabilities?.legend?.pixels?.forEach((i) => {
      legend[idx] = i;
      idx++;
    });

    // The session cookie authenticates the spoke stream. A token held for
    // this session can't go in a WebSocket header, so it goes on the URL, as
    // for the main stream: without read-only access the server refuses the
    // spoke stream otherwise.
    const token = this.app.getFBToken();

    return {
      id: activeRadar.device.id,
      name: activeRadar.device.name,
      // Spoke geometry comes from /capabilities (present on both old and new
      // servers). Radar API 3.4.0 streams binary spokes from …/{id}/spokes;
      // pre-3.4.0 servers (no version in the discovery envelope) use …/{id}/stream.
      spokesPerRevolution: activeRadar.capabilities.spokesPerRevolution,
      maxSpokeLen: activeRadar.capabilities.maxSpokeLength,
      hasSparseSpokes: activeRadar.capabilities.hasSparseSpokes,
      streamUrl: `${this.app.hostDef.ssl ? 'wss' : 'ws'}://${this.app.hostDef.name}:${
        this.app.hostDef.port
      }/signalk/v2/api/vessels/self/radars/${activeRadar.device.id}/${
        this.radarApi.apiVersion() ? 'spokes' : 'stream'
      }${token ? `?token=${encodeURIComponent(token)}` : ''}`,
      legend: legend,
      pixelColors:
        activeRadar.capabilities.legend?.pixelColors ??
        activeRadar.capabilities.pixelValues
    };
  }

  /** Closes the spoke stream. Freeboard closes it whenever the radar stops
   *  transmitting or is hidden, so this is no news to the user. */
  public async disconnect() {
    this.shipStateSubscription?.unsubscribe();
    this.worker?.terminate();
    this.worker = undefined;
  }

  /** Starts the radar picture and hands each new source to `setSource`. */
  public startRadar(
    radar: RadarRenderDef,
    shipState: Observable<ShipState>,
    setSource: (source: ImageSource) => void
  ) {
    let range = 0;
    let location: Coordinate = [0, 0];

    const radarCanvas = document.createElement('canvas');
    radarCanvas.width = 2 * radar.maxSpokeLen;
    radarCanvas.height = 2 * radar.maxSpokeLen;

    const offscreenRadarCanvas = radarCanvas.transferControlToOffscreen();

    let radarSource: ImageSource;

    // A static ImageSource keeps the resolution of its first load, so every
    // new extent gets a source of its own; OL keeps drawing the previous one
    // until it has loaded. The view's projection lets OL draw the canvas as
    // is instead of reprojecting it on every refresh.
    const showAt = () => {
      const radius = range > 0 ? range : 25465; // fallback for initial render
      const extent = circular(location, radius)
        .transform('EPSG:4326', 'EPSG:3857')
        .getExtent();
      radarSource = new ImageSource({
        projection: 'EPSG:3857',
        loader: createLoader({
          imageExtent: extent,
          url: '',
          load: () => Promise.resolve(radarCanvas)
        })
      });
      setSource(radarSource);
    };

    showAt();

    const worker = new Worker(new URL('./radar-gl.worker', import.meta.url));
    this.worker = worker;

    worker.postMessage({ canvas: offscreenRadarCanvas, radar: radar }, [
      offscreenRadarCanvas
    ]);
    worker.postMessage({ view: this.view() });

    let lastRedraw = 0;
    const REDRAW_INTERVAL_MS = 33;

    worker.onmessage = (event) => {
      if (event.data.redraw) {
        const now = Date.now();
        if (now - lastRedraw >= REDRAW_INTERVAL_MS) {
          radarSource.refresh();
          lastRedraw = now;
        }
      } else if (event.data.range) {
        range = event.data.range;
        showAt();
      }
      if (event.data.msg) {
        this.app.showMessage(event.data.msg);
      }
    };

    let lastHeading: number;

    this.shipStateSubscription = shipState.subscribe((state) => {
      const locationChanged =
        state.location[0] !== location[0] || state.location[1] !== location[1];

      location = state.location;

      if (locationChanged) {
        showAt();
      }
      if (
        lastHeading === undefined ||
        Math.abs(state.heading - lastHeading) > 0.5
      ) {
        worker.postMessage({
          heading: state.heading
        });
        lastHeading = state.heading;
      }
    });
  }
}
