import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject
} from '@angular/core';
import { Circle, Fill, Style } from 'ol/style';

import type { DrawItem } from '@dirkwa/s-100/instructions';
import type { WaterLevel } from '@dirkwa/s-100/s104';

import { AppFacade } from 'src/app/app.facade';
import type { ForecastSeries } from './forecast.service';
import {
  ForecastChartLayer,
  type ForecastCatalogue
} from './layer-forecast-chart';
import { WaterLevelService } from './water-level.service';

/**
 * The S-52 black the S-104 catalogue's labels name (CHBLK), which its own
 * colour profile (1.0.0) leaves out.
 */
const CHBLK = '#000000';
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

// ** Freeboard S-104 Chart: water levels at the chart's time, as the S-104 catalogue labels them **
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
  /** Each time step's labels by node, as the catalogue's rules wrote them. */
  private texts = new WeakMap<WaterLevel, globalThis.Map<number, DrawItem>>();
  /**
   * The label the rules give a height as shown, per catalogue: the rules see
   * nothing of a node but its height, so each height text runs them once.
   */
  private labelOf = {
    key: '',
    base: '',
    items: new globalThis.Map<string, DrawItem | null>()
  };
  private labels = new Map<string, Style>();
  /** A height as the labels show it, to see when the user's depth unit changes. */
  private unitSample = '';

  constructor() {
    super();
    effect(() => {
      this.app.uiConfig();
      this.app.serverConfig.unitPreferences();
      const sample = this.heightText(1);
      if (this.unitSample && sample !== this.unitSample) {
        this.prepareAgain();
      }
      this.unitSample = sample;
    });
  }

  /** The labels depend on the heights alone: the rules run per time step. */
  protected prepare() {
    return Promise.resolve(() => undefined);
  }

  private heightText(metres: number): string {
    return this.app.formatValueForDisplay(metres, 'm', {
      category: 'depth',
      precision: 1
    });
  }

  /**
   * The catalogue labels each node with its height, here in the user's
   * unit, so the rules run on the heights as they are shown.
   */
  protected override async prepareValues(
    catalogue: ForecastCatalogue,
    values: WaterLevel,
    nodes: number[]
  ) {
    if (
      this.labelOf.key !== catalogue.key ||
      this.labelOf.base !== catalogue.lib.base
    ) {
      this.labelOf = {
        key: catalogue.key,
        base: catalogue.lib.base,
        items: new globalThis.Map()
      };
    }
    const known = this.labelOf.items;
    const shown = new globalThis.Map<number, string>();
    for (const node of nodes) {
      const height = values.height[node];
      if (!Number.isNaN(height)) {
        shown.set(node, this.heightText(height));
      }
    }
    const fresh = [...new Set(shown.values())].filter((t) => !known.has(t));
    if (fresh.length) {
      const items = await this.forecasts.portray(
        catalogue.lib.base,
        catalogue.key,
        catalogue.cat.rules,
        catalogue.lib.xslt.xsltDataset(
          fresh.map((text, i) => ({
            id: String(i),
            code: 'WaterLevel',
            primitive: 'Point' as const,
            attributes: { waterLevelHeight: text }
          }))
        )
      );
      fresh.forEach((text, i) => {
        const drawn = items.get(String(i)) ?? [];
        known.set(text, drawn.find((item) => item.kind === 'text') ?? null);
      });
    }
    const texts =
      this.texts.get(values) ?? new globalThis.Map<number, DrawItem>();
    for (const [node, text] of shown) {
      const item = known.get(text);
      if (item) {
        texts.set(node, item);
      }
    }
    this.texts.set(values, texts);
  }

  protected override paletteChanged() {
    this.labels.clear();
  }

  /** S-102 charts draw their depths with the water level shown here. */
  protected override seriesShown(
    key: object,
    series: ForecastSeries,
    values: WaterLevel | undefined,
    frame: number
  ) {
    this.waterLevels.set(
      key,
      values && {
        chartId: this.chart()[0],
        bounds: series.bounds,
        geometry: series.geometry,
        height: values.height,
        verticalDatum: series.verticalDatum,
        time: series.times[frame]
      }
    );
  }

  protected nodeStyle(values: WaterLevel, node: number): Style | undefined {
    const text = this.texts.get(values)?.get(node);
    const catalogue = this.catalogue;
    if (!text || !catalogue) {
      return undefined;
    }
    const key = JSON.stringify(text);
    let style = this.labels.get(key);
    if (!style) {
      const [drawn] = this.stylist(catalogue).style(text);
      const label = drawn.getText();
      const token = text.fontColor ?? '';
      const known = Object.values(catalogue.cat.palettes).some(
        (p) => p?.[token]
      );
      if (label && !known) {
        label.setFill(new Fill({ color: CHBLK }));
      }
      style = new Style({ image: LABEL_ROOM, text: label ?? undefined });
      this.labels.set(key, style);
    }
    return style;
  }
}
