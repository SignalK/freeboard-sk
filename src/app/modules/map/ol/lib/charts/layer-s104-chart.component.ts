import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Circle, Fill, Stroke, Style, Text } from 'ol/style';

import type { WaterLevel } from '@dirkwa/s-100/s104';

import { AppFacade } from 'src/app/app.facade';
import { waterLevelText, type ForecastSeries } from './forecast.service';
import { ForecastChartLayer } from './layer-forecast-chart';
import { WaterLevelService } from './water-level.service';

/** S-104: the water level in black on white, in metres or the user's unit. */
const LABEL_TEXT = '#000000';
const LABEL_BACKGROUND = '#ffffff';
const LABEL_FONT = '12px sans-serif';
const LABEL_PADDING = [1, 3, 1, 3];
/**
 * A water level changes little from node to node: labels keep this far
 * apart (CSS pixels), through an invisible circle that decluttering keeps
 * clear of the others.
 */
const LABEL_SPACING = 160;
const LABEL_ROOM = new Circle({
  radius: LABEL_SPACING / 2,
  fill: new Fill({ color: 'rgba(0, 0, 0, 0)' })
});

// ** Freeboard S-104 Chart: water levels at the chart's time **
@Component({
  selector: 'ol-map > fb-s104-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S104ChartLayerComponent extends ForecastChartLayer<WaterLevel> {
  protected readonly product = 'S-104';
  protected readonly maxNodes = 400;
  private app = inject(AppFacade);
  private waterLevels = inject(WaterLevelService);
  private labels = new Map<string, Style>();

  /** S-102 charts draw their depths with the water level shown here. */
  protected override seriesShown(
    key: object,
    series: ForecastSeries,
    values: WaterLevel | undefined,
    verticalDatum: number | undefined
  ) {
    this.waterLevels.set(
      key,
      values && {
        bounds: series.bounds,
        geometry: series.geometry,
        height: values.height,
        verticalDatum
      }
    );
  }

  protected nodeStyle(values: WaterLevel, node: number): Style | undefined {
    const height = values.height[node];
    if (Number.isNaN(height)) {
      return undefined;
    }
    const text = waterLevelText(
      this.app.formatValueForDisplay(height, 'm', {
        category: 'depth',
        precision: 1
      }),
      values.trend[node]
    );
    let style = this.labels.get(text);
    if (!style) {
      style = new Style({
        image: LABEL_ROOM,
        text: new Text({
          text,
          font: LABEL_FONT,
          fill: new Fill({ color: LABEL_TEXT }),
          backgroundFill: new Fill({ color: LABEL_BACKGROUND }),
          backgroundStroke: new Stroke({ color: LABEL_TEXT, width: 1 }),
          padding: LABEL_PADDING
        })
      });
      this.labels.set(text, style);
    }
    return style;
  }
}
