import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges
} from '@angular/core';
import { Feature } from 'ol';
import { Style, Fill, Stroke, Circle } from 'ol/style';
import { Point, LineString } from 'ol/geom';
import { Coordinate } from 'ol/coordinate';
import { MapComponent } from '../map.component';
import {
  SKAircraft,
  SKAtoN,
  SKSaR,
  SKVessel,
  SKMeteo,
  SKSensorTarget
} from 'src/app/modules';
import { FBFeatureLayerComponent } from '../sk-feature.component';
import { aisTargetShown } from 'src/app/lib/ais-filter';
import { fromLonLatArray } from '../util';
import { Position } from 'src/app/types';

export type SKTarget =
  SKVessel | SKAircraft | SKAtoN | SKSaR | SKMeteo | SKSensorTarget;

// ** Signal K AIS Target Base Compnent  **
/** A ship type's styles, one per vessel state (e.g. `moored`) plus `default`. */
export type AISStateStyles = Record<string, Style>;

/**
 * Styles for AIS targets: the named styles below, and per ship type (keyed by
 * type id) or per vessel state either a single style or a style per state.
 */
export interface AISTargetStyles {
  focus?: Style;
  inactive?: Style;
  default?: Style;
  buddy?: Style;
  [key: string]: Style | AISStateStyles | undefined;
}

@Component({
  selector: 'ol-map > sk-ais-target-base',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class AISBaseLayerComponent
  extends FBFeatureLayerComponent
  implements OnInit, OnDestroy, OnChanges
{
  @Input() targets: Map<string, SKTarget> = new Map();
  @Input({ required: true }) targetContext!: string; // e.g. 'vessels', 'atons', 'aircraft', 'meteo'
  @Input() targetStyles?: AISTargetStyles;
  @Input() focusId?: string | null;
  @Input() inactiveTime = 180000; // in ms (3 mins)
  @Input() filterByShipType?: boolean;
  @Input() filterShipTypes?: Array<number>;
  @Input() filterIds?: Array<string> | null;
  @Input() updateIds: Array<string> = [];
  @Input() staleIds: Array<string> = [];
  @Input() removeIds: Array<string> = [];
  // course line length in minutes of travel; 0 hides course lines
  @Input() cogLineLength = 0;

  constructor(
    protected override mapComponent: MapComponent,
    protected override changeDetectorRef: ChangeDetectorRef
  ) {
    super(mapComponent, changeDetectorRef);
    this.labelPrefixes = [];
  }

  override ngOnInit() {
    super.ngOnInit();
    this.reloadTargets();
  }

  override ngOnChanges(changes: SimpleChanges) {
    super.ngOnChanges(changes);
    if ('cogLineLength' in changes) {
      this.cogLineLength = changes['cogLineLength'].currentValue ?? 0;
    }
    if (this.layer) {
      const keys = Object.keys(changes);
      if (
        (keys.includes('targets') &&
          changes['targets'].previousValue.size === 0) ||
        keys.includes('filterShipTypes') ||
        keys.includes('filterByShipType')
      ) {
        this.reloadTargets();
      } else {
        if (keys.includes('targets')) {
          // `removeIds` lists an expired target in a single update, which this
          // layer may never see, and never lists one lost in a reconnect
          this.removeTargetIds(
            this.extractKeys(changes['targets'].previousValue).filter(
              (id) => !this.targets.has(id)
            )
          );
        }
        if (keys.includes('removeIds')) {
          this.removeTargetIds(changes['removeIds'].currentValue);
        }
        if (keys.includes('updateIds')) {
          this.updateTargetIds(changes['updateIds'].currentValue);
        }
        if (keys.includes('staleIds')) {
          this.updateTargetIds(changes['staleIds'].currentValue, true);
        }
        if (
          (keys.includes('targetStyles') &&
            !changes['targetStyles'].firstChange) ||
          keys.some((k) =>
            ['focusId', 'filterIds', 'inactiveTime', 'cogLineLength'].includes(
              k
            )
          )
        ) {
          this.updateTargetIds(this.extractKeys(this.targets));
        }
      }
    }
  }

  /** Extract target ids
   * @param m Map object containing AIS targets of targetContext
   * @returns array of target ids
   */
  protected extractKeys(m: Map<string, SKTarget>): Array<string> {
    const keys: string[] = [];
    m.forEach((v, k) => {
      if (k.includes(this.targetContext)) {
        keys.push(k);
      }
    });
    return keys;
  }

  /** Determine if target with id should be rendered
   * @params id target identifier
   * @returns true if target should be rendered
   */
  protected okToRenderTarget(id: string): boolean {
    return aisTargetShown(id, this.targets.get(id), {
      filterIds: this.filterIds,
      filterByShipType: this.filterByShipType,
      filterShipTypes: this.filterShipTypes
    });
  }

  /** Determine if target is stale
   * @params target AIS target
   * @returns true if target is stale
   */
  protected isStale(target: SKTarget): boolean {
    if (isNaN(this.inactiveTime)) {
      return false;
    }
    const now = new Date().valueOf();

    return target.lastUpdated.valueOf() < now - this.inactiveTime;
  }

  /** Return a feature label */
  protected buildLabel(target: SKTarget) {
    return (
      target.name ??
      target.callsignVhf ??
      target.callsignHf ??
      target.mmsi ??
      ''
    );
  }

  // reload all Features from this.targets
  private reloadTargets() {
    if (!this.targets || !this.source) {
      return;
    }
    this.source.clear();
    this.onReloadTargets();
  }

  protected onReloadTargets() {
    // overloadable
  }

  // update Features with supplied ids
  private updateTargetIds(ids: Array<string>, areStale = false) {
    if (!this.source || !Array.isArray(ids)) {
      return;
    }
    this.onUpdateTargets(ids, areStale);
  }

  protected onUpdateTargets(_ids: Array<string>, _areStale: boolean) {
    // overloadable
  }

  // remove target features
  private removeTargetIds(ids: Array<string>) {
    if (!this.source || !Array.isArray(ids)) {
      return;
    }
    this.onRemoveTargets(ids);
  }

  protected onRemoveTargets(_ids: Array<string>) {
    // overloadable
  }

  // label zoom threshold crossed
  override onLabelZoomThreshold(entered: boolean) {
    super.updateLabels();
    this.toggleCogLines(entered);
  }

  // add update COG vector
  protected parseCogLine(id: string, target: SKTarget) {
    const vector = cogVector(target);
    if (!this.source) {
      return;
    }

    let cf = this.source.getFeatureById('cog-' + id) as Feature;
    if (
      !vector ||
      !this.okToRenderCogLines() ||
      !this.okToRenderTarget(id) ||
      !target.position
    ) {
      if (cf) {
        this.source.removeFeature(cf);
      }
      return;
    }

    if (cf) {
      // update vector
      cf.setGeometry(new LineString(fromLonLatArray(vector)));
      cf.setStyle(this.buildCogLineStyle(id, cf));
    } else {
      // create vector
      cf = new Feature(new LineString(fromLonLatArray(vector)));
      cf.setId('cog-' + id);
      cf.setStyle(this.buildCogLineStyle(id, cf));
      this.source.addFeature(cf);
    }
  }

  protected removeCogLine(id: string) {
    const f = this.source?.getFeatureById('cog-' + id) as Feature;
    if (f) {
      this.source?.removeFeature(f);
    }
  }

  // show / hide cog vector
  protected toggleCogLines(show: boolean) {
    if (show) {
      this.targets.forEach((v: SKTarget, k) => {
        this.parseCogLine(k, v);
      });
    } else {
      const source = this.source;
      if (!source) {
        return;
      }
      source.forEachFeature((cl) => {
        if ((cl.getId() as string).startsWith('cog-')) {
          source.removeFeature(cl);
        }
      });
    }
  }

  // build COG vector style
  protected buildCogLineStyle(id: string, feature: Feature) {
    const opacity =
      this.okToRenderTarget(id) && this.okToRenderCogLines() ? 0.7 : 0;
    const geometry = feature.getGeometry() as LineString;
    const color = `rgba(0,0,0, ${opacity})`;
    const styles = [];
    styles.push(
      new Style({
        stroke: new Stroke({
          color: color,
          width: 1,
          lineDash: [5, 5]
        })
      })
    );
    geometry.forEachSegment((start: Coordinate, end: Coordinate) => {
      styles.push(
        new Style({
          geometry: new Point(end),
          image: new Circle({
            radius: 2,
            stroke: new Stroke({
              color: color,
              width: 1
            }),
            fill: new Fill({ color: 'transparent' })
          })
        })
      );
    });
    return styles;
  }

  // ok to show cog lines
  protected okToRenderCogLines() {
    return this.cogLineLength !== 0 && this.mapZoom >= this.labelMinZoom;
  }
}

/** The course line of a target that reports one: AIS vessels and sensor
 * targets. */
function cogVector(target: SKTarget): Position[] | undefined {
  return 'vectors' in target ? (target.vectors.cog ?? undefined) : undefined;
}
