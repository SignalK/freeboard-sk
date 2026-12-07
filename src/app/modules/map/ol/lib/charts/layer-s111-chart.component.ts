import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon, Style } from 'ol/style';

import { coverageSymbol } from '@dirkwa/s-100/coverage-fill';
import type { DrawItem } from '@dirkwa/s-100/instructions';
import type { SurfaceCurrent } from '@dirkwa/s-100/s111';
import { xsltDataset } from '@dirkwa/s-100/xslt';

import {
  ForecastChartLayer,
  type ForecastCatalogue
} from './layer-forecast-chart';

/** The S-111 catalogue's coverage feature, as its rules match it. */
const SURFACE_CURRENT = xsltDataset([
  { id: '1', code: 'SurfaceCurrent', primitive: 'Coverage' }
]);
/** Arrow scales are kept to this step, so a few styles serve every arrow. */
const SCALE_STEP = 0.05;

// ** Freeboard S-111 Chart: surface current arrows at the chart's time, as the S-111 catalogue draws them **
@Component({
  selector: 'ol-map > fb-s111-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S111ChartLayerComponent extends ForecastChartLayer<SurfaceCurrent> {
  protected readonly product = 'S-111';
  protected readonly maxNodes = 2500;
  /** The catalogue's coverage instruction: which arrow for which speed. */
  private coverage?: DrawItem;
  private arrows = new Map<string, Style>();

  protected async prepare(catalogue: ForecastCatalogue) {
    const items = await this.forecasts.portray(
      catalogue.key,
      catalogue.cat.rules,
      SURFACE_CURRENT
    );
    const coverage = items.get('1')?.find((item) => item.kind === 'coverage');
    if (!coverage) {
      throw new Error('the S-111 catalogue gives no surface current arrows');
    }
    return () => {
      this.coverage = coverage;
    };
  }

  protected override paletteChanged() {
    this.arrows.clear();
  }

  protected nodeStyle(values: SurfaceCurrent, node: number): Style | undefined {
    const coverage = this.coverage;
    const catalogue = this.catalogue;
    if (!coverage?.attribute || !coverage.lookups || !catalogue) {
      return undefined;
    }
    const symbol = coverageSymbol(
      {
        surfaceCurrentSpeed: values.speed[node],
        surfaceCurrentDirection: values.direction[node]
      },
      coverage.attribute,
      coverage.lookups
    );
    if (!symbol) {
      return undefined;
    }
    const scale = Math.max(
      SCALE_STEP,
      Math.round(symbol.scale / SCALE_STEP) * SCALE_STEP
    );
    const key = `${symbol.reference}|${scale}`;
    let style = this.arrows.get(key);
    if (!style) {
      const icon = this.stylist(catalogue).icon(symbol.reference);
      if (!icon) {
        return undefined;
      }
      style = new Style({
        zIndex: coverage.priority,
        image: new Icon({
          src: icon.src,
          anchor: icon.anchor,
          width: icon.size[0] * scale,
          height: icon.size[1] * scale,
          rotateWithView: true
        })
      });
      this.arrows.set(key, style);
    }
    // Drawn at once, so one style per arrow and size serves every direction.
    style.getImage()?.setRotation((symbol.rotation * Math.PI) / 180);
    return style;
  }
}
