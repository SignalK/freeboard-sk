import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import type { ChartPlacement } from '../../../split-view/pane-charts';
import type { WaterLevelSurface } from './water-level-depths';

export { adjustedDepths, type WaterLevelSurface } from './water-level-depths';

/**
 * The water levels the S-104 charts on the map show, for the S-102 charts
 * to draw their depths as the water stands.
 */
@Injectable({ providedIn: 'root' })
export class WaterLevelService {
  private placement?: ChartPlacement;
  private surfaces = new Map<object, WaterLevelSurface>();
  /** Counts the changes, so a drawing can tell it is out of date. */
  public version = 0;
  /** Counts the surfaces dropped, whose levels no drawing may show any more. */
  public withdrawals = 0;
  public readonly changed = new Subject<void>();

  /** Sets (or, with none, drops) the surface a chart shows for one of its series. */
  set(key: object, surface: WaterLevelSurface | undefined) {
    if (!surface && !this.surfaces.has(key)) {
      return;
    }
    if (surface) {
      this.surfaces.set(key, surface);
    } else {
      this.surfaces.delete(key);
      this.withdrawals++;
    }
    this.notify();
  }

  /** A pane can change charts without a new forecast frame arriving. */
  setPlacement(placement: ChartPlacement) {
    this.placement = placement;
    if (this.surfaces.size) this.notify();
  }

  private notify() {
    this.version++;
    this.changed.next();
  }

  /** Shared depths may use only levels visible everywhere the depth chart is shown. */
  *list(depthId?: string): Iterable<WaterLevelSurface> {
    for (const surface of this.surfaces.values()) {
      if (this.placement && depthId !== undefined) {
        const { main, secondary } = this.placement;
        const left = main.has(depthId);
        const right = secondary?.has(depthId);
        if (
          (!left && !right) ||
          (left && !main.has(surface.chartId)) ||
          (right && !secondary?.has(surface.chartId))
        ) {
          continue;
        }
      }
      yield surface;
    }
  }
}
