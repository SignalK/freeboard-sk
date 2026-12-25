import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  SimpleChanges
} from '@angular/core';
import { Feature } from 'ol';
import { Style, Stroke } from 'ol/style';
import { MultiLineString } from 'ol/geom';
import { Coordinate } from '../models';
import { MapComponent } from '../map.component';
import { fromLonLatArray, mapifyCoords } from '../util';
import { AISBaseLayerComponent } from './ais-base.component';
import { shouldRenderTrack } from 'src/app/lib/vessel-track';

// ** Signal K AIS targets track  **
@Component({
  selector: 'ol-map > ais-targets-track',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class AISTargetsTrackLayerComponent extends AISBaseLayerComponent {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  @Input() tracks: Map<string, any> = new Map();
  @Input() tracksMinZoom = 10;
  @Input() override mapZoom = 10;
  @Input() showTracks = true;
  @Input() showAll = true; // render tracks for all targets (global aisShowTrack)
  @Input() selectedIds: string[] = []; // targets to render individually when !showAll

  constructor(
    protected override mapComponent: MapComponent,
    protected override changeDetectorRef: ChangeDetectorRef
  ) {
    super(mapComponent, changeDetectorRef);
  }

  override ngOnChanges(changes: SimpleChanges) {
    super.ngOnChanges(changes);
    if (this.layer) {
      const keys = Object.keys(changes);
      if (keys.includes('showAll') || keys.includes('selectedIds')) {
        this.reloadTracks();
      }
      if (
        keys.includes('tracks') &&
        changes['tracks'].previousValue.size === 0
      ) {
        this.reloadTracks();
      } else {
        if (keys.includes('tracksMinZoom')) {
          if (typeof this.mapZoom !== 'undefined') {
            this.reloadTracks();
          }
        }
        // only "Show Track" is gated by zoom; picked vessels draw at any zoom
        if (keys.includes('mapZoom') && this.showAll) {
          if (typeof this.tracksMinZoom !== 'undefined') {
            if (
              changes['mapZoom'].currentValue >= this.tracksMinZoom &&
              changes['mapZoom'].previousValue < this.tracksMinZoom
            ) {
              this.reloadTracks();
            } else if (
              changes['mapZoom'].currentValue < this.tracksMinZoom &&
              changes['mapZoom'].previousValue >= this.tracksMinZoom
            ) {
              this.source?.clear();
            }
          }
        }
      }
    }
  }

  okToRenderTracks() {
    return !this.showAll || this.mapZoom >= this.tracksMinZoom;
  }

  // render every target's track when showAll, else only the individually selected ones
  protected override okToRenderTarget(id: string): boolean {
    return shouldRenderTrack(id, this.showAll, this.selectedIds);
  }

  // reload the tracks of this.targets
  override onReloadTargets() {
    this.reloadTracks();
  }

  reloadTracks() {
    if (!this.tracks || !this.source) {
      return;
    }
    this.source.clear();
    if (this.okToRenderTracks()) {
      // `tracks` can still hold the track of a target lost in a reconnect
      this.onUpdateTargets(this.extractKeys(this.targets));
    }
  }

  // update track features
  override onUpdateTargets(ids: Array<string>) {
    const source = this.source;
    if (!source) {
      return;
    }
    if (this.okToRenderTracks()) {
      ids.forEach((id: string) => {
        if (id.includes(this.targetContext)) {
          const f = source.getFeatureById('track-' + id) as Feature;
          if (this.okToRenderTarget(id)) {
            if (this.tracks.has(id)) {
              const track = this.tracks.get(id);
              if (f) {
                f.setGeometry(
                  new MultiLineString(this.parseCoordinates(track))
                );
                f.setStyle(this.buildStyle(id));
              } else {
                this.addTrackWithId(id);
              }
            }
          } else if (f) {
            source.removeFeature(f);
          }
        }
      });
    }
  }

  // remove track features
  override onRemoveTargets(ids: Array<string>) {
    const source = this.source;
    if (!source) {
      return;
    }
    ids.forEach((w) => {
      const f = source.getFeatureById('track-' + w) as Feature;
      if (f) {
        source.removeFeature(f);
      }
    });
  }

  // add new track feature
  addTrackWithId(id: string) {
    if (!id.includes(this.targetContext) || !this.tracks.has(id)) {
      return;
    }
    const track = this.tracks.get(id);
    const f = new Feature({
      geometry: new MultiLineString(this.parseCoordinates(track))
    });
    f.setId('track-' + id);
    f.setStyle(this.buildStyle(id));
    this.source?.addFeature(f);
  }

  // build track style
  buildStyle(id: string): Style {
    const rgb = id.indexOf('aircraft') !== -1 ? '0, 0, 255' : '255, 0, 255';
    const color = this.showTracks ? `rgba(${rgb},1)` : `rgba(${rgb},0)`;
    if (this.layerProperties && this.layerProperties.style) {
      const cs = this.layerProperties.style.clone();
      const ls = cs.getStroke();
      ls.setColor(color);
      cs.setStroke(ls);
      return cs;
    } else {
      return new Style({
        stroke: new Stroke({
          width: 2,
          color: color,
          lineDash: [4, 4]
        })
      });
    }
  }

  // ** mapify and transform MultiLineString coordinates
  // A track is a MultiLineString's coordinates (Array<Position[]>), so each
  // element is a line — not a MultiLineString — and is unwrapped as a whole.
  parseCoordinates(trk: Array<Array<Coordinate>>) {
    // ** handle dateline crossing **
    const lines = trk.map((line) => mapifyCoords(line));
    return fromLonLatArray(lines);
  }
}
