import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon, Style } from 'ol/style';

import { arrowLength, speedColour } from '@dirkwa/s-100/currents';
import type { SurfaceCurrent } from '@dirkwa/s-100/s111';

import { arrowPixels } from './forecast.service';
import { ForecastChartLayer } from './layer-forecast-chart';

const ARROW_OUTLINE = '#000000';

// ** Freeboard S-111 Chart: surface current arrows at the chart's time **
@Component({
  selector: 'ol-map > fb-s111-chart',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false
})
export class S111ChartLayerComponent extends ForecastChartLayer<SurfaceCurrent> {
  protected readonly product = 'S-111';
  protected readonly maxNodes = 2500;
  private arrows = new Map<string, Style>();

  protected nodeStyle(values: SurfaceCurrent, node: number): Style | undefined {
    const speed = values.speed[node];
    const direction = values.direction[node];
    if (Number.isNaN(speed) || Number.isNaN(direction)) {
      return undefined;
    }
    const style = this.arrow(
      speedColour(speed),
      arrowPixels(arrowLength(speed))
    );
    // Drawn at once, so one style per arrow size serves every direction.
    style.getImage()?.setRotation((direction * Math.PI) / 180);
    return style;
  }

  /** The arrow of a colour and length (CSS pixels), pointing north. */
  private arrow(colour: string, length: number): Style {
    const key = `${colour}|${length}`;
    let style = this.arrows.get(key);
    if (!style) {
      style = new Style({
        image: new Icon({
          img: arrowCanvas(colour, length),
          rotateWithView: true,
          scale: 1 / ARROW_PIXEL_RATIO
        })
      });
      this.arrows.set(key, style);
    }
    return style;
  }
}

/** The arrows are drawn this many times finer than CSS pixels, for sharp screens. */
const ARROW_PIXEL_RATIO = 2;
/** Arrow width as a share of its length: the S-111 arrow scales as a whole. */
const ARROW_WIDTH = 0.4;
const HEAD_LENGTH = 0.45;
const SHAFT_WIDTH = 0.35;

function arrowCanvas(colour: string, length: number): HTMLCanvasElement {
  const l = length * ARROW_PIXEL_RATIO;
  const w = Math.max(l * ARROW_WIDTH, 3 * ARROW_PIXEL_RATIO);
  const pad = ARROW_PIXEL_RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w + 2 * pad);
  canvas.height = Math.ceil(l + 2 * pad);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }
  const cx = canvas.width / 2;
  const head = pad + l * HEAD_LENGTH;
  const shaft = (w * SHAFT_WIDTH) / 2;
  ctx.beginPath();
  ctx.moveTo(cx, pad);
  ctx.lineTo(cx + w / 2, head);
  ctx.lineTo(cx + shaft, head);
  ctx.lineTo(cx + shaft, pad + l);
  ctx.lineTo(cx - shaft, pad + l);
  ctx.lineTo(cx - shaft, head);
  ctx.lineTo(cx - w / 2, head);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = ARROW_PIXEL_RATIO / 2;
  ctx.strokeStyle = ARROW_OUTLINE;
  ctx.stroke();
  return canvas;
}
