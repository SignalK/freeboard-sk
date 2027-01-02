import {
  S57Service,
  Lookup,
  DisplayCategory,
  GeometryType,
  hasValue,
  s52GeometryType
} from './s57.service';
import { FeatureLike } from 'ol/Feature';
import { Style, Fill, Stroke, Icon, Text } from 'ol/style';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import MultiPoint from 'ol/geom/MultiPoint';
import Polygon from 'ol/geom/Polygon';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Geometry from 'ol/geom/Geometry';
import RenderFeature from 'ol/render/Feature';
import {
  lightDescription,
  lightSector,
  sectorArc,
  sectorColourToken,
  sectorLegs,
  SECTOR_ARC_PX,
  SECTOR_LEG_PX
} from './s57Lights';
import { s57TextShown } from './text-groups';
import { Convert, TARGET_UNIT } from 'src/app/lib/convert';

const DRGARE = 46; // Dredged area
const DEPARE = 42; // Depth Area
const DEPCNT = 43; // Depth contour

/**
 * Where an area's symbol is drawn: a point inside each of its polygons,
 * taken from the feature being drawn, since the style is shared.
 */
export const areaSymbolPoints = (
  feature: FeatureLike
): Geometry | undefined => {
  if (feature instanceof RenderFeature) {
    if (feature.getType() !== 'Polygon') {
      return undefined;
    }
    // A tile's 'Polygon' may hold several outer rings; each gets a symbol.
    const flat = feature.getFlatInteriorPoints();
    const points: number[][] = [];
    for (let i = 0; i < flat.length; i += 3) {
      points.push([flat[i], flat[i + 1]]);
    }
    return new MultiPoint(points);
  }
  const geometry = feature.getGeometry();
  if (geometry instanceof Polygon) {
    return new Point(geometry.getInteriorPoint().getCoordinates().slice(0, 2));
  }
  if (geometry instanceof MultiPolygon) {
    return new MultiPoint(
      geometry
        .getInteriorPoints()
        .getCoordinates()
        .map((c) => c.slice(0, 2))
    );
  }
  return geometry;
};

const LOOKUPINDEXKEY = '$lupIndex';
const LOOKUPREVISIONKEY = '$lupRevision';

// the selected lookup is cached on the feature object itself, with the
// service's lookup revision it was chosen under
type LookupCachedFeature = FeatureLike & {
  [LOOKUPINDEXKEY]?: number;
  [LOOKUPREVISIONKEY]?: number;
};

type TextStyleConfig = {
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  offsetX: number;
  offsetY: number;
};

// The chart abbreviations of NATSUR values, as the S-101 portrayal
// catalogue (SeabedArea) prints them: 4 sand reads S, 9 rock R.
const NATURE_OF_SURFACE: Record<string, string> = {
  '1': 'M',
  '2': 'Cy',
  '3': 'Si',
  '4': 'S',
  '5': 'St',
  '6': 'G',
  '7': 'P',
  '8': 'Cb',
  '9': 'R',
  '11': 'R',
  '14': 'Co',
  '17': 'Sh',
  '18': 'R'
};

/** A NATSUR list such as "4,17" as its chart abbreviations, "S Sh". */
export function natureOfSurfaceText(value: unknown): string {
  return String(value ?? '')
    .split(',')
    .map((v) => NATURE_OF_SURFACE[v.trim()])
    .filter((t) => t !== undefined)
    .join(' ');
}

// A TE format's one conversion (%s, %4.1lf, %03.0lf) filled with the value.
// Precision and a 0 flag apply; a width without one pads with spaces, which
// would only push a label off its anchor, so it is left out.
const MAX_FORMAT_DIGITS = 100;

export function formatS52Text(format: string, value: unknown): string {
  return format.replace(
    /%(0?)(\d*)(?:\.(\d+))?l?([sfd])/,
    (_m, zero: string, width: string, precision: string, conversion) => {
      const number = Number(value);
      // toFixed takes 0 to 100 digits; a width past that is no chart label
      if (
        conversion === 's' ||
        !Number.isFinite(number) ||
        Number(precision ?? 0) > MAX_FORMAT_DIGITS ||
        Number(width || 0) > MAX_FORMAT_DIGITS
      ) {
        return String(value);
      }
      const text =
        conversion === 'd'
          ? Math.round(number).toFixed(0)
          : number.toFixed(precision === undefined ? 6 : Number(precision));
      if (zero === '' || width === '') {
        return text;
      }
      const sign = text.startsWith('-') ? '-' : '';
      return (
        sign +
        text.slice(sign.length).padStart(Number(width) - sign.length, '0')
      );
    }
  );
}

// SY(name) or SY(name,ATTRIB), where the attribute (ORIENT) turns the
// symbol; a feature without it shows the symbol unturned. Whole degrees, so
// cached styles stay few.
export function symbolInstruction(
  params: string,
  properties: Record<string, unknown>
): { name: string; rotation?: number } {
  const [name, attribute] = params.split(',').map((p) => p.trim());
  if (!attribute) {
    return { name };
  }
  const value = Number(properties[attribute]);
  return Number.isFinite(value) && properties[attribute] !== ''
    ? { name, rotation: Math.round(value) % 360 }
    : { name };
}

// A depth attribute's value, 0 included; undefined where the feature has none.
function depthAttribute(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const depth = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isNaN(depth) ? undefined : depth;
}

// The next safe contour starts deeper than any chart's and moves up to the
// shallowest contour at or below the safety depth among the features drawn.
const NO_SAFE_CONTOUR = Infinity;

export class S57Style {
  private s57Service: S57Service;
  private selectedSafeContour = NO_SAFE_CONTOUR;
  private safeContourDepth = NaN;
  private safeContourChangePending = false;
  /**
   * Called once the next safe contour has moved. OpenLayers sorts, styles and
   * keeps each tile on its own, so a tile styled before another tile moved
   * the contour must be styled again.
   */
  public onSafeContourChange?: () => void;
  private currentResolution = 0;
  private instructionMatch = new RegExp('([A-Z][A-Z])\\((.*)\\)');
  private textStyleConfigCache = new Map<string, TextStyleConfig>();

  constructor(s57Service: S57Service) {
    this.s57Service = s57Service;
  }

  // rotation in degrees clockwise from true north, as S-57 ORIENT is
  private getSymbolStyle(
    symbolName: string,
    onArea = false,
    rotation?: number
  ): Style | null {
    const symbol = this.s57Service.getSymbol(symbolName);
    if (symbol) {
      return new Style({
        // An image is drawn only on points: an area's symbol goes inside it.
        geometry: onArea ? areaSymbolPoints : undefined,
        image: new Icon({
          width: symbol.width,
          height: symbol.height,
          img: symbol.image ?? undefined,
          opacity: 1,
          anchorXUnits: 'pixels',
          anchorYUnits: 'pixels',
          anchor: [symbol.pivotX, symbol.pivotY],
          declutterMode: 'none',
          rotation:
            rotation === undefined ? undefined : (rotation * Math.PI) / 180,
          rotateWithView: rotation !== undefined
        })
      });
    }
    return null;
  }

  //TODO implement more parameters
  private getTextStyle(params: string[]): Style {
    const configKey = (params[0] ?? '') + '|' + (params[1] ?? '');
    let config = this.textStyleConfigCache.get(configKey);
    if (!config) {
      let textBaseline: CanvasTextBaseline = 'middle';
      let offsetY = 0;
      if (params[1] === '3') {
        textBaseline = 'top';
        offsetY = 15;
      } else if (params[1] === '1') {
        textBaseline = 'bottom';
        offsetY = -15;
      }
      let textAlign: CanvasTextAlign = 'left';
      let offsetX = 15;
      if (params[0] === '2') {
        textAlign = 'right';
        offsetX = -15;
      } else if (params[0] === '1') {
        textAlign = 'center';
        offsetX = 0;
      }
      config = { textAlign, textBaseline, offsetX, offsetY };
      this.textStyleConfigCache.set(configKey, config);
    }
    const style = new Style({
      text: new Text({
        textAlign: config.textAlign,
        textBaseline: config.textBaseline,
        scale: 1.5,
        offsetX: config.offsetX,
        offsetY: config.offsetY
      })
    });
    style.setZIndex(99); // text always on top
    return style;
  }

  private getTextStyleTXStyle(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    featureProperties: any,
    parameters: string
  ): Style {
    const params = parameters.split(',');
    return this.getTextStyle(params.slice(1));
  }

  private getTextStyleTXText(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    featureProperties: any,
    parameters: string
  ): string {
    const params = parameters.split(',');
    const text = featureProperties[params[0]];
    if (params[0] === 'NATSUR') {
      return natureOfSurfaceText(text);
    }
    return text;
  }

  private stripQuotes(text: string): string {
    return text.substring(1).substring(0, text.length - 2);
  }

  private getTextStyleTEText(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    featureProperties: any,
    parameters: string
  ): string | null {
    const params = parameters.split(',');
    const text = featureProperties[this.stripQuotes(params[1])];
    const format = this.stripQuotes(params[0]);
    if (!hasValue(text) || !format) {
      return null;
    }
    return formatS52Text(format, text);
  }

  private getTextStyleTEStyle(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    featureProperties: any,
    parameters: string
  ): Style {
    const params = parameters.split(',');
    return this.getTextStyle(params.slice(2));
  }

  private getDefaultStyle(): Style {
    return new Style({
      fill: new Fill({
        color: 'rgba(#224, 209, 14, 0.8)'
      }),
      stroke: new Stroke({
        color: '#444',
        width: 1
      })
    });
  }

  private getAreaStyle(colorName: string): Style | null {
    const color = this.s57Service.getColor(colorName);
    if (color) {
      return new Style({
        fill: new Fill({
          color: color
        })
      });
    }
    return null;
  }

  private getLineStyle(params: string): Style {
    const parts = params.split(',');
    const color = this.s57Service.getColor(parts[2]);
    const width = parseInt(parts[1]);
    const lineStyle = parts[0];
    let lineDash: number[] | undefined;
    switch (lineStyle) {
      case 'DASH':
        lineDash = [4, 4];
        break;
      case 'DOTT':
        lineDash = [2, 4];
        break;
      case 'SOLD':
        lineDash = undefined;
        break;
      default:
        console.debug('Unsupported linestyle:', lineStyle);
    }
    return new Style({
      stroke: new Stroke({
        color: color,
        width: width,
        lineDash: lineDash
      })
    });
  }

  // A complex line repeats a vector symbol along the line. Until those
  // symbols are drawn, a dashed line in the symbol's colour and pen width
  // shows where the boundary, track or cable runs.
  private getComplexLineStyle(lineStyleName: string): Style | null {
    const lineStyle = this.s57Service.getLineStyle(lineStyleName);
    const color = lineStyle
      ? this.s57Service.getColor(lineStyle.colorName)
      : undefined;
    if (!lineStyle || !color) {
      console.debug('Unsupported complex linestyle:', lineStyleName);
      return null;
    }
    return new Style({
      stroke: new Stroke({
        color: color,
        width: lineStyle.width,
        lineDash: [4, 4]
      })
    });
  }

  //https://github.com/OpenCPN/OpenCPN/blob/20a781ecc507443e5aaa1d33d0cb91852feb07ee/libs/s52plib/src/s52cnsy.cpp#L2121
  private GetCSQQUALIN01(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const featureProperties = feature.getProperties();

    let quapos = 0;
    let bquapos = false;
    if (featureProperties['QUAPOS']) {
      quapos = parseFloat(featureProperties['QUAPOS']);
      bquapos = true;
    }
    if (bquapos) {
      if (2 <= quapos && quapos < 10) {
        retval.push('LC(LOWACC21)');
      }
    } else {
      if (featureProperties['layer'] === 'COALNE') {
        let conrad = 0;
        let bconrad = false;
        if (featureProperties['CONRAD']) {
          conrad = parseFloat(featureProperties['CONRAD']);
          bconrad = true;
        }
        if (bconrad) {
          if (conrad === 1) {
            retval.push('LS(SOLD,3,CHMGF)');
            retval.push('LS(SOLD,1,CSTLN)');
          } else {
            retval.push('LS(SOLD,1,CSTLN)');
          }
        } else {
          retval.push('LS(SOLD,1,CSTLN)');
        }
      } else {
        retval.push('LS(SOLD,1,CSTLN)');
      }
    }

    return retval;
  }

  // https://github.com/OpenCPN/OpenCPN/blob/20a781ecc507443e5aaa1d33d0cb91852feb07ee/libs/s52plib/src/s52cnsy.cpp#L2185
  private GetCSQQUAPNT01(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const featureProperties = feature.getProperties();

    let accurate = true;
    let quapos = 0;
    let bquapos = false;
    if (featureProperties['QUAPOS']) {
      quapos = parseInt(featureProperties['QUAPOS']);
      bquapos = true;
    }
    if (bquapos) {
      if (2 <= quapos && quapos < 10) {
        accurate = false;
      }
      if (accurate) {
        switch (quapos) {
          case 4:
            retval.push('SY(QUAPOS01)');
            break;
          case 5:
            retval.push('SY(QUAPOS02)');
            break;
          case 7:
          case 8:
            retval.push('SY(QUAPOS03)');
            break;
          default:
            retval.push('SY(LOWACC03)');
            break;
        }
      }
    }
    return retval;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/20a781ecc507443e5aaa1d33d0cb91852feb07ee/libs/s52plib/src/s52cnsy.cpp#L2072
  private GetCSQUAPOS01(feature: FeatureLike): string[] {
    if (
      s52GeometryType(feature.getGeometry()?.getType()) === GeometryType.LINES
    ) {
      return this.GetCSQQUALIN01(feature);
    } else {
      return this.GetCSQQUAPNT01(feature);
    }
  }

  //https://github.com/OpenCPN/OpenCPN/blob/20a781ecc507443e5aaa1d33d0cb91852feb07ee/libs/s52plib/src/s52cnsy.cpp#L2232
  private GetCSSLCONS03(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const featureProperties = feature.getProperties();
    const geomType = s52GeometryType(feature.getGeometry()?.getType());

    let quapos = 0;
    let bquapos = false;
    if (featureProperties['QUAPOS']) {
      quapos = parseFloat(featureProperties['QUAPOS']);
      bquapos = true;
    }

    if (geomType === GeometryType.POINT) {
      if (bquapos) {
        if (2 <= quapos && quapos < 10) {
          retval.push('SY(LOWACC01)');
        }
      }
    } else {
      if (geomType === GeometryType.AREA) {
        retval.push('AP(CROSSX01)');
      }
      if (bquapos) {
        if (2 <= quapos && quapos < 10) {
          retval.push('LC(LOWACC01)');
        }
      } else {
        let bcondtn = false;
        let condtn = 0;
        if (featureProperties['QUAPOS']) {
          condtn = parseInt(featureProperties['CONDTN']);
          bcondtn = true;
        }
        if (bcondtn && (condtn === 1 || condtn === 2)) {
          retval.push('LS(DASH,1,CSTLN)');
        } else {
          let bcatslc = false;
          let catslc = 0;
          if (featureProperties['CATSLC']) {
            catslc = parseInt(featureProperties['CATSLC']);
            bcatslc = true;
          }
          if (bcatslc && (catslc === 6 || catslc === 15 || catslc === 16)) {
            retval.push('LS(SOLD,4,CSTLN)');
          } else {
            let bwatlev = false;
            let watlev = 0;
            if (featureProperties['WATLEV']) {
              watlev = parseInt(featureProperties['WATLEV']);
              bwatlev = true;
            }
            if (bwatlev && watlev === 2) {
              retval.push('LS(SOLD,2,CSTLN)');
            } else if (bwatlev && (watlev === 3 || watlev === 4)) {
              retval.push('LS(DASH,2,CSTLN)');
            } else {
              retval.push('LS(SOLD,2,CSTLN)');
            }
          }
        }
      }
    }

    return retval;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/20a781ecc507443e5aaa1d33d0cb91852feb07ee/libs/s52plib/src/s52cnsy.cpp#L5809
  private GetCSTOPMAR01(feature: FeatureLike): string[] {
    let rulestring: string;
    const featureProperties = feature.getProperties();
    if (!featureProperties['TOPSHP']) {
      rulestring = 'SY(QUESMRK1)';
    } else {
      let floating = false;
      const layer = featureProperties['layer'];
      if (layer === 'LITFLT' || layer === 'LITVES' || layer.startsWith('BOY')) {
        floating = true;
      }
      const topshp = featureProperties['TOPSHP'];
      if (floating) {
        switch (topshp) {
          case 1:
            rulestring = 'SY(TOPMAR02)';
            break;
          case 2:
            rulestring = 'SY(TOPMAR04)';
            break;
          case 3:
            rulestring = 'SY(TOPMAR10)';
            break;
          case 4:
            rulestring = 'SY(TOPMAR12)';
            break;

          case 5:
            rulestring = 'SY(TOPMAR13)';
            break;
          case 6:
            rulestring = 'SY(TOPMAR14)';
            break;
          case 7:
            rulestring = 'SY(TOPMAR65)';
            break;
          case 8:
            rulestring = 'SY(TOPMAR17)';
            break;

          case 9:
            rulestring = 'SY(TOPMAR16)';
            break;
          case 10:
            rulestring = 'SY(TOPMAR08)';
            break;
          case 11:
            rulestring = 'SY(TOPMAR07)';
            break;
          case 12:
            rulestring = 'SY(TOPMAR14)';
            break;

          case 13:
            rulestring = 'SY(TOPMAR05)';
            break;
          case 14:
            rulestring = 'SY(TOPMAR06)';
            break;
          case 17:
            rulestring = 'SY(TMARDEF2)';
            break;
          case 18:
            rulestring = 'SY(TOPMAR10)';
            break;

          case 19:
            rulestring = 'SY(TOPMAR13)';
            break;
          case 20:
            rulestring = 'SY(TOPMAR14)';
            break;
          case 21:
            rulestring = 'SY(TOPMAR13)';
            break;
          case 22:
            rulestring = 'SY(TOPMAR14)';
            break;

          case 23:
            rulestring = 'SY(TOPMAR14)';
            break;
          case 24:
            rulestring = 'SY(TOPMAR02)';
            break;
          case 25:
            rulestring = 'SY(TOPMAR04)';
            break;
          case 26:
            rulestring = 'SY(TOPMAR10)';
            break;

          case 27:
            rulestring = 'SY(TOPMAR17)';
            break;
          case 28:
            rulestring = 'SY(TOPMAR18)';
            break;
          case 29:
            rulestring = 'SY(TOPMAR02)';
            break;
          case 30:
            rulestring = 'SY(TOPMAR17)';
            break;

          case 31:
            rulestring = 'SY(TOPMAR14)';
            break;
          case 32:
            rulestring = 'SY(TOPMAR10)';
            break;
          case 33:
            rulestring = 'SY(TMARDEF2)';
            break;
          default:
            rulestring = 'SY(TMARDEF2)';
            break;
        }
      } else {
        switch (topshp) {
          case 1:
            rulestring = 'SY(TOPMAR22)';
            break;
          case 2:
            rulestring = 'SY(TOPMAR24)';
            break;
          case 3:
            rulestring = 'SY(TOPMAR30)';
            break;
          case 4:
            rulestring = 'SY(TOPMAR32)';
            break;

          case 5:
            rulestring = 'SY(TOPMAR33)';
            break;
          case 6:
            rulestring = 'SY(TOPMAR34)';
            break;
          case 7:
            rulestring = 'SY(TOPMAR85)';
            break;
          case 8:
            rulestring = 'SY(TOPMAR86)';
            break;

          case 9:
            rulestring = 'SY(TOPMAR36)';
            break;
          case 10:
            rulestring = 'SY(TOPMAR28)';
            break;
          case 11:
            rulestring = 'SY(TOPMAR27)';
            break;
          case 12:
            rulestring = 'SY(TOPMAR14)';
            break;

          case 13:
            rulestring = 'SY(TOPMAR25)';
            break;
          case 14:
            rulestring = 'SY(TOPMAR26)';
            break;
          case 15:
            rulestring = 'SY(TOPMAR88)';
            break;
          case 16:
            rulestring = 'SY(TOPMAR87)';
            break;

          case 17:
            rulestring = 'SY(TMARDEF1)';
            break;
          case 18:
            rulestring = 'SY(TOPMAR30)';
            break;
          case 19:
            rulestring = 'SY(TOPMAR33)';
            break;
          case 20:
            rulestring = 'SY(TOPMAR34)';
            break;

          case 21:
            rulestring = 'SY(TOPMAR33)';
            break;
          case 22:
            rulestring = 'SY(TOPMAR34)';
            break;
          case 23:
            rulestring = 'SY(TOPMAR34)';
            break;
          case 24:
            rulestring = 'SY(TOPMAR22)';
            break;

          case 25:
            rulestring = 'SY(TOPMAR24)';
            break;
          case 26:
            rulestring = 'SY(TOPMAR30)';
            break;
          case 27:
            rulestring = 'SY(TOPMAR86)';
            break;
          case 28:
            rulestring = 'SY(TOPMAR89)';
            break;

          case 29:
            rulestring = 'SY(TOPMAR22)';
            break;
          case 30:
            rulestring = 'SY(TOPMAR86)';
            break;
          case 31:
            rulestring = 'SY(TOPMAR14)';
            break;
          case 32:
            rulestring = 'SY(TOPMAR30)';
            break;
          case 33:
            rulestring = 'SY(TMARDEF1)';
            break;
          default:
            rulestring = 'SY(TMARDEF1)';
            break;
        }
      }
    }

    return rulestring ? [rulestring] : [];
  }

  //https://github.com/OpenCPN/OpenCPN/blob/c2ffb36ebca8c3777f03ea4d42e24f897aa62609/libs/s52plib/src/s52cnsy.cpp#L4494C40-L4494C40
  private GetCSLIGHTS05(feature: FeatureLike): string[] {
    let rulestring: string | null = null;
    const featureProperties = feature.getProperties();

    if (featureProperties['COLOUR']) {
      const colVals = featureProperties['COLOUR'].split(',') as string[];
      if (colVals.length === 1) {
        if (colVals[0] === '3') {
          rulestring = 'SY(LIGHTS11)';
        } else if (colVals[0] === '4') {
          rulestring = 'SY(LIGHTS12)';
        } else if (
          colVals[0] === '1' ||
          colVals[0] === '6' ||
          colVals[0] === '13'
        ) {
          rulestring = 'SY(LIGHTS13)';
        }
      } else if (colVals.length === 2) {
        if (colVals.includes('1') && colVals.includes('3')) {
          rulestring = 'SY(LIGHTS11)';
        } else if (colVals.includes('1') && colVals.includes('4')) {
          rulestring = 'SY(LIGHTS12)';
        }
      }
    }
    return rulestring ? [rulestring] : [];
  }

  //https://github.com/OpenCPN/OpenCPN/blob/c2ffb36ebca8c3777f03ea4d42e24f897aa62609/libs/s52plib/src/s52cnsy.cpp#L5597
  private GetSeabed01(drval1: number, drval2: number): string[] {
    let retval: string[] = ['AC(DEPIT)'];

    if (drval1 >= 0 && drval2 > 0) {
      retval = ['AC(DEPVS)'];
    }
    if (this.s57Service.options.colors === 2) {
      if (
        drval1 >= this.s57Service.options.safetyDepth &&
        drval2 > this.s57Service.options.safetyDepth
      ) {
        retval = ['AC(DEPDW)'];
      }
    } else {
      if (
        drval1 >= this.s57Service.options.shallowDepth &&
        drval2 > this.s57Service.options.shallowDepth
      ) {
        retval = ['AC(DEPMS)'];
      }
      if (
        drval1 >= this.s57Service.options.safetyDepth &&
        drval2 > this.s57Service.options.safetyDepth
      ) {
        retval = ['AC(DEPMD)'];
      }
      if (
        drval1 >= this.s57Service.options.deepDepth &&
        drval2 > this.s57Service.options.deepDepth
      ) {
        retval = ['AC(DEPDW)'];
      }
    }
    // debug
    // retval.push("LS(DASH,1,DEPSC)")

    return retval;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/c2ffb36ebca8c3777f03ea4d42e24f897aa62609/libs/s52plib/src/s52cnsy.cpp#L4295
  private GetCSDEPCNT02(feature: FeatureLike): string[] {
    const featureProperties = feature.getProperties();
    const safe = this.isSafeContour(feature);
    const quapos = featureProperties['QUAPOS']
      ? parseFloat(featureProperties['QUAPOS'])
      : undefined;
    // QUAPOS 2 to 9: a position unsurveyed or not reliable.
    const approximate = quapos !== undefined && quapos >= 2 && quapos < 10;
    if (safe) {
      return [approximate ? 'LS(DASH,2,DEPSC)' : 'LS(SOLD,2,DEPSC)'];
    }
    return [approximate ? 'LS(DASH,1,DEPCN)' : 'LS(SOLD,1,DEPCN)'];
  }

  private isSafeContour(feature: FeatureLike): boolean {
    const featureProperties = feature.getProperties();
    const safeContour = this.nextSafeContour();
    const objl = featureProperties['OBJL']
      ? parseInt(featureProperties['OBJL'])
      : 0;

    if (
      DEPARE === objl &&
      s52GeometryType(feature.getGeometry()?.getType()) === GeometryType.LINES
    ) {
      // An edge between two depth areas, DRVAL1 the shallow side's depth and
      // DRVAL2 the deep side's: the safety contour runs along it when it lies
      // between them. Unlike DEPCNT02's DRVAL1 <= safety contour, DRVAL1 must
      // be shallower: an edge whose shallow side is already at the safety
      // contour (a 20 m ring in a 10 to 20 m area, for a 10 m contour) is the
      // contour of its deep side. An edge with a single depth is the safety
      // contour at that depth.
      const drval1 = depthAttribute(featureProperties['DRVAL1']) ?? 0;
      const drval2 = depthAttribute(featureProperties['DRVAL2']) ?? drval1;
      return drval2 === drval1
        ? drval1 === safeContour
        : drval1 < safeContour && drval2 >= safeContour;
    }

    return depthAttribute(featureProperties['VALDCO']) === safeContour;
  }

  private safeContourChanged() {
    if (this.safeContourChangePending || !this.onSafeContourChange) {
      return;
    }
    this.safeContourChangePending = true;
    setTimeout(() => {
      this.safeContourChangePending = false;
      this.onSafeContourChange?.();
    });
  }

  // A changed safety depth has its own next safe contour, found again from
  // the features drawn after the change.
  private nextSafeContour(): number {
    const safetyDepth = this.s57Service.options.safetyDepth;
    if (safetyDepth !== this.safeContourDepth) {
      this.safeContourDepth = safetyDepth;
      this.selectedSafeContour = NO_SAFE_CONTOUR;
    }
    return this.selectedSafeContour;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/c2ffb36ebca8c3777f03ea4d42e24f897aa62609/libs/s52plib/src/s52cnsy.cpp#L4247
  private getCSDEPARE01(feature: FeatureLike): string[] {
    const featureProperties = feature.getProperties();

    let drval1 = -1;

    const dv1 = parseFloat(featureProperties['DRVAL1']);
    if (!Number.isNaN(dv1)) {
      drval1 = dv1;
    }

    let drval2: number = drval1 + 0.01;
    const dv2 = parseFloat(featureProperties['DRVAL2']);
    if (!Number.isNaN(dv2)) {
      drval2 = dv2;
    }

    const retval = this.GetSeabed01(drval1, drval2);

    const objl = featureProperties['OBJL'];
    if (parseInt(objl) === DRGARE) {
      retval.push('AP(DRGARE01)');
      retval.push('LS(DASH,1,CHGRF)');

      //  if (featureProperties["RESTRN"]) {

      //  }
    }

    return retval;
  }

  private GetCSSOUNDG02(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const featureProperties = feature.getProperties();

    let depth = NaN;
    if (featureProperties['DEPTH'] !== undefined) {
      depth = parseFloat(featureProperties['DEPTH']);
    } else if (featureProperties['VALSOU'] !== undefined) {
      depth = parseFloat(featureProperties['VALSOU']);
    }

    // Convert to user's preferred depth unit
    const unitDepth = Convert.transform(
      depth,
      'm',
      this.s57Service.options.depthUnit as TARGET_UNIT
    );
    if (unitDepth === null) {
      return retval;
    }

    // Format: whole numbers for feet; other units show tenths only when zoomed in
    const sign = unitDepth < 0 ? '-' : '';
    const absDepth = Math.abs(unitDepth);
    let str: string;
    if (this.s57Service.options.depthUnit === 'foot') {
      str = sign + Math.round(absDepth).toString();
    } else {
      // Show tenths when zoomed in (resolution < 5 ≈ zoom 15+), whole numbers when zoomed out
      const showTenths = this.currentResolution < 5;
      if (showTenths) {
        const rounded = Math.round(absDepth * 10) / 10;
        str =
          sign + (rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1));
      } else {
        str = sign + Math.round(absDepth).toString();
      }
    }

    // Write synthetic property directly (RenderFeature has no .set())
    featureProperties['_SOUNDG_WHOLE'] = str;
    retval.push('TX(_SOUNDG_WHOLE,1,2,2)');

    return retval;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/master/libs/s52plib/src/s52cnsy.cpp
  private GetCSOBSTRN04(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const props = feature.getProperties();
    const geomType = s52GeometryType(feature.getGeometry()?.getType());
    const layer = props['layer'];

    const valsou =
      props['VALSOU'] !== undefined ? parseFloat(props['VALSOU']) : NaN;
    const watlev = props['WATLEV'] ? parseInt(props['WATLEV']) : 0;

    if (geomType === GeometryType.POINT) {
      if (!isNaN(valsou)) {
        if (valsou <= 0) {
          retval.push(layer === 'UWTROC' ? 'SY(UWTROC04)' : 'SY(OBSTRN11)');
        } else if (valsou <= this.s57Service.options.safetyDepth) {
          retval.push('SY(DANGER51)');
        } else {
          retval.push(layer === 'UWTROC' ? 'SY(UWTROC03)' : 'SY(OBSTRN01)');
        }
      } else {
        if (watlev === 1 || watlev === 2) {
          retval.push(layer === 'UWTROC' ? 'SY(UWTROC04)' : 'SY(OBSTRN11)');
        } else if (watlev === 4 || watlev === 5) {
          retval.push(layer === 'UWTROC' ? 'SY(UWTROC03)' : 'SY(OBSTRN03)');
        } else {
          retval.push(layer === 'UWTROC' ? 'SY(UWTROC03)' : 'SY(OBSTRN01)');
        }
      }
    } else if (geomType === GeometryType.LINES) {
      if (!isNaN(valsou) && valsou <= this.s57Service.options.safetyDepth) {
        retval.push('LS(DOTT,2,CHBLK)');
      } else {
        retval.push('LS(DASH,2,CHBLK)');
      }
    } else {
      // Polygon/Area
      if (watlev === 1 || watlev === 2) {
        retval.push('AC(CHBRN)');
        retval.push('LS(SOLD,2,CSTLN)');
      } else if (watlev === 4) {
        retval.push('AC(DEPIT)');
        retval.push('LS(DASH,2,CSTLN)');
      } else {
        retval.push('AC(DEPVS)');
        retval.push('LS(DOTT,2,CHBLK)');
      }
    }

    return retval;
  }

  //https://github.com/OpenCPN/OpenCPN/blob/master/libs/s52plib/src/s52cnsy.cpp
  private GetCSWRECKS02(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const props = feature.getProperties();
    const geomType = s52GeometryType(feature.getGeometry()?.getType());

    const valsou =
      props['VALSOU'] !== undefined ? parseFloat(props['VALSOU']) : NaN;
    const watlev = props['WATLEV'] ? parseInt(props['WATLEV']) : 0;
    const catwrk = props['CATWRK'] ? parseInt(props['CATWRK']) : 0;

    if (geomType === GeometryType.POINT) {
      if (!isNaN(valsou)) {
        if (valsou <= 0) {
          retval.push('SY(WRECKS01)');
        } else if (valsou <= this.s57Service.options.safetyDepth) {
          retval.push('SY(DANGER51)');
        } else {
          retval.push('SY(WRECKS05)');
        }
      } else {
        if (catwrk === 1) {
          retval.push('SY(WRECKS05)');
        } else if (catwrk === 2) {
          retval.push('SY(WRECKS01)');
        } else if (watlev === 1 || watlev === 2 || watlev === 3) {
          retval.push('SY(WRECKS01)');
        } else if (watlev === 4 || watlev === 5) {
          retval.push('SY(WRECKS05)');
        } else {
          retval.push('SY(WRECKS01)');
        }
      }
    } else {
      // Polygon/Area
      if (watlev === 1 || watlev === 2) {
        retval.push('AC(CHBRN)');
        retval.push('LS(SOLD,2,CSTLN)');
      } else if (watlev === 4) {
        retval.push('AC(DEPIT)');
        retval.push('LS(DASH,2,CSTLN)');
      } else {
        retval.push('AC(DEPVS)');
        retval.push('LS(DOTT,2,CSTLN)');
      }
    }

    return retval;
  }

  private GetCSRESTRN01(feature: FeatureLike): string[] {
    const retval: string[] = [];
    const props = feature.getProperties();

    if (!props['RESTRN']) {
      return retval;
    }

    const restrns = props['RESTRN']
      .toString()
      .split(',')
      .map((v: string) => parseInt(v));

    if (restrns.includes(1) || restrns.includes(2)) {
      retval.push('SY(ACHRES51)');
    }
    if (restrns.includes(3) || restrns.includes(4)) {
      retval.push('SY(FSHRES51)');
    }
    if (restrns.includes(5) || restrns.includes(6)) {
      retval.push('SY(FSHRES71)');
    }
    if (restrns.includes(7) || restrns.includes(8) || restrns.includes(14)) {
      retval.push('SY(ENTRES51)');
    }
    if (restrns.includes(9) || restrns.includes(10)) {
      retval.push('SY(DRGARE51)');
    }
    if (restrns.includes(11) || restrns.includes(12)) {
      retval.push('SY(DIVPRO51)');
    }
    if (restrns.includes(13)) {
      retval.push('SY(ENTRES61)');
    }
    if (restrns.includes(27)) {
      retval.push('SY(ENTRES71)');
    }

    if (retval.length === 0) {
      retval.push('SY(ENTRES61)');
    }

    return retval;
  }

  private GetCSRESARE02(feature: FeatureLike): string[] {
    const retval: string[] = [];
    retval.push('LS(DASH,2,CHMGD)');
    retval.push(...this.GetCSRESTRN01(feature));
    return retval;
  }

  // Whether an instruction names a line style or colour this chart knows,
  // so it draws a line. Read as getLineStyle and getComplexLineStyle read
  // it, untrimmed, so a name only trimming would find counts as unknown.
  private drawsLine(instruction: string): boolean {
    const parts = this.instructionMatch.exec(instruction);
    if (parts?.[1] === 'LS') {
      return !!this.s57Service.getColor(parts[2].split(',')[2] ?? '');
    }
    if (parts?.[1] === 'LC') {
      const lineStyle = this.s57Service.getLineStyle(parts[2]);
      return !!lineStyle && !!this.s57Service.getColor(lineStyle.colorName);
    }
    return false;
  }

  private drawsSymbol(instruction: string): boolean {
    const parts = this.instructionMatch.exec(instruction);
    return (
      parts?.[1] === 'SY' &&
      !!this.s57Service.getSymbol(symbolInstruction(parts[2], {}).name)
    );
  }

  // A new object's own instructions (SYMINS), with a new object's outline
  // or symbol when they draw none.
  private GetCSSYMINS01(feature: FeatureLike): string[] {
    const symins = feature.getProperties()['SYMINS'];
    const retval =
      typeof symins === 'string'
        ? symins
            .split(';')
            .map((i) => i.trim())
            .filter((i) => this.instructionMatch.test(i) && !i.startsWith('CS'))
        : [];
    // NEWOBJ01, S-52's new-object symbol and line, is not in this symbol
    // set, so the question mark and the magenta dashed line stand in.
    const type = feature.getGeometry()?.getType();
    if (type === 'Point' || type === 'MultiPoint') {
      if (!retval.some((i) => this.drawsSymbol(i))) {
        retval.push('SY(QUESMRK1)');
      }
    } else if (!retval.some((i) => this.drawsLine(i))) {
      retval.push('LS(DASH,2,CHMGD)');
    }
    return retval;
  }

  private evalCS(feature: FeatureLike, instruction: string): string[] {
    let retval: string[] = [];
    const instrParts = this.instructionMatch.exec(instruction);
    if (instrParts && instrParts.length > 1) {
      switch (instrParts[2]) {
        case 'LIGHTS05':
          retval = this.GetCSLIGHTS05(feature);
          break;
        case 'DEPCNT02':
          retval = this.GetCSDEPCNT02(feature);
          break;
        case 'DEPARE01':
        case 'DEPARE02':
          retval = this.getCSDEPARE01(feature);
          break;
        case 'TOPMAR01':
          retval = this.GetCSTOPMAR01(feature);
          break;
        case 'SLCONS03':
          retval = this.GetCSSLCONS03(feature);
          break;
        case 'QUAPOS01':
          retval = this.GetCSQUAPOS01(feature);
          break;
        case 'SOUNDG02':
          retval = this.GetCSSOUNDG02(feature);
          break;
        case 'OBSTRN04':
          retval = this.GetCSOBSTRN04(feature);
          break;
        case 'WRECKS02':
          retval = this.GetCSWRECKS02(feature);
          break;
        case 'RESTRN01':
          retval = this.GetCSRESTRN01(feature);
          break;
        case 'RESARE01':
        case 'RESARE02':
          retval = this.GetCSRESARE02(feature);
          break;
        case 'SYMINS01':
          retval = this.GetCSSYMINS01(feature);
          break;
        default:
          console.debug('Unsupported CS:' + instruction);
      }
    }
    return retval;
  }

  private getStylesFromRules(lup: Lookup, feature: FeatureLike): Style[] {
    const styles: Style[] = [];
    if (lup) {
      const properties = feature.getProperties();

      const instructions = lup.instruction.split(';');

      //PreProcess CS
      for (let i = 0; i < instructions.length; i++) {
        if (instructions[i].startsWith('CS')) {
          const conditionals = this.evalCS(feature, instructions[i]);
          instructions.splice(i, 1, ...conditionals);
        }
      }
      instructions.forEach((instruction) => {
        const instrParts = this.instructionMatch.exec(instruction);
        if (instrParts && instrParts.length > 1) {
          let style: Style | null | undefined = null;
          const onArea =
            instrParts[1] === 'SY' && lup.geometryType === GeometryType.AREA;
          const symbol =
            instrParts[1] === 'SY'
              ? symbolInstruction(instrParts[2], properties)
              : undefined;
          const cacheKey =
            instrParts[1] +
            '_' +
            (symbol
              ? symbol.name +
                (symbol.rotation === undefined ? '' : '@' + symbol.rotation)
              : instrParts[2]) +
            (onArea ? '_area' : '');
          const isText = instrParts[1] === 'TX' || instrParts[1] === 'TE';
          if (
            isText &&
            !s57TextShown(
              lup.name,
              instrParts[2],
              this.s57Service.options.s101Text
            )
          ) {
            return;
          }
          if (!isText) {
            style = this.s57Service.getStyle(cacheKey);
          }
          if (!style) {
            switch (instrParts[1]) {
              case 'SY':
                style = this.getSymbolStyle(
                  symbol?.name ?? instrParts[2],
                  onArea,
                  symbol?.rotation
                );
                break;
              case 'AC':
                style = this.getAreaStyle(instrParts[2]);
                break;
              case 'TX':
                style = this.getTextStyleTXStyle(properties, instrParts[2]);
                break;
              case 'TE':
                style = this.getTextStyleTEStyle(properties, instrParts[2]);
                break;
              case 'LS':
                style = this.getLineStyle(instrParts[2]);
                break;
              case 'LC':
                style = this.getComplexLineStyle(instrParts[2]);
                break;
              default:
                //debugger
                console.debug('Unsupported instruction:' + instruction);
            }
            if (!isText && style) {
              this.s57Service.setStyle(cacheKey, style);
            }
          }

          if (style) {
            if (instrParts[1] === 'TE') {
              style
                .getText()
                ?.setText(
                  this.getTextStyleTEText(properties, instrParts[2]) ??
                    undefined
                );
            }
            if (instrParts[1] === 'TX') {
              style
                .getText()
                ?.setText(this.getTextStyleTXText(properties, instrParts[2]));
            }
            styles.push(style);
          }
        }
      });
    }

    return styles;
  }

  private layerOrder(feature: FeatureLike): number {
    const properties = feature.getProperties();

    const layer = properties['layer'];
    switch (layer) {
      case 'SEAARE':
        return 2;
      case 'DEPARE': {
        // S-52 assigns DEPARE and LNDARE the same display priority ('Area 1' = 2),
        // so the spec doesn't mandate which paints on top. We split DEPARE into
        // two cases:
        //   • DRVAL2 > 0 (real water at chart datum): draw above LNDARE so
        //     constructed marina basins, lagoons and dredged channels that
        //     producers encode as "land + water-on-top" render as water in
        //     the renderer. Without this the basin appears as land even
        //     though the chart contains correct depth data.
        //   • Otherwise (drying flats, intertidal zones with DRVAL2 ≤ 0):
        //     keep below LNDARE so they render as land at chart datum, which
        //     is correct per S-52 convention for such areas.
        const drval2 = properties['DRVAL2'];
        return typeof drval2 === 'number' && drval2 > 0 ? 5.5 : 3;
      }
      case 'DEPCNT':
        return 4;
      case 'LNDARE':
        return 5;
      case 'BUAARE':
        return 6;
      case 'SOUNDG':
        return 7;
      default:
        return 99;
    }
  }

  // Only contours and depth areas draw a line at their depth; a dredged or
  // swept area's DRVAL1 is a depth no line may run along.
  private updateSafeContour(feature: FeatureLike): void {
    const properties = feature.getProperties();
    const objl = parseInt(properties['OBJL']);
    const layer = properties['layer'];
    if (
      objl !== DEPARE &&
      objl !== DEPCNT &&
      layer !== 'DEPARE' &&
      layer !== 'DEPCNT'
    ) {
      return;
    }
    const depth =
      depthAttribute(properties['DRVAL1']) ??
      depthAttribute(properties['VALDCO']);
    if (
      depth !== undefined &&
      depth >= this.s57Service.options.safetyDepth &&
      depth < this.nextSafeContour()
    ) {
      this.selectedSafeContour = depth;
      this.safeContourChanged();
    }
  }

  private depthOrder(feature: FeatureLike): number {
    const properties = feature.getProperties();
    return properties['DRVAL1'] || properties['VALDCO'] || 0;
  }

  public renderOrder = (
    feature1: FeatureLike,
    feature2: FeatureLike
  ): number => {
    const l1 = this.layerOrder(feature1);
    const l2 = this.layerOrder(feature2);
    const o1 = this.depthOrder(feature1);
    const o2 = this.depthOrder(feature2);
    const lupIndex1 = this.lookupIndex(feature1);
    const lupIndex2 = this.lookupIndex(feature2);

    if (l1 !== l2) {
      return l1 - l2;
    }

    if (lupIndex1 >= 0 && lupIndex2 >= 0) {
      const c1 = this.s57Service.getLookup(lupIndex1).displayPriority;
      const c2 = this.s57Service.getLookup(lupIndex2).displayPriority;
      if (c1 !== c2) {
        return c1 - c2;
      }
    }

    if (o1 !== o2) {
      return o1 - o2;
    }

    return 0;
  };

  /**
   * The lookup a feature takes, chosen again once the lookups have loaded or
   * the options have changed: a feature drawn before the symbols arrived
   * would otherwise keep "no lookup" for as long as its tile is loaded.
   */
  private lookupIndex(feature: FeatureLike): number {
    const cached = feature as LookupCachedFeature;
    const revision = this.s57Service.lookupRevision;
    let lupIndex = cached[LOOKUPINDEXKEY];
    if (lupIndex === undefined || cached[LOOKUPREVISIONKEY] !== revision) {
      lupIndex = this.s57Service.selectLookup(feature);
      cached[LOOKUPINDEXKEY] = lupIndex;
      cached[LOOKUPREVISIONKEY] = revision;
    }
    return lupIndex;
  }

  public getStyle = (
    feature: FeatureLike,
    resolution: number
  ): Style[] | undefined => {
    this.currentResolution = resolution;
    // Every feature a tile draws is styled, also in a tile of one feature,
    // which OpenLayers does not sort; a tile styled before the next safe
    // contour moved is styled again through onSafeContourChange.
    this.updateSafeContour(feature);
    const lupIndex = this.lookupIndex(feature);
    if (lupIndex >= 0) {
      const lup = this.s57Service.getLookup(lupIndex);
      // simple feature filter
      if (
        lup.displayCategory === DisplayCategory.DISPLAYBASE ||
        lup.displayCategory === DisplayCategory.STANDARD ||
        lup.displayCategory === DisplayCategory.MARINERS_STANDARD ||
        this.s57Service.options.otherLayers.includes(lup.name) ||
        this.isSafetyContour(lup, feature)
      ) {
        const styles = this.getStylesFromRules(lup, feature);
        if (lup.name === 'LIGHTS') {
          styles.push(...this.getLightStyles(feature, resolution));
        }
        return styles;
      }
    }
    return undefined;
  };

  // S-52 shows the safety contour in Display Base, whatever the category of
  // the contour or depth area edge it runs along.
  private isSafetyContour(lup: Lookup, feature: FeatureLike): boolean {
    return (
      lup.instruction.includes('CS(DEPCNT02)') && this.isSafeContour(feature)
    );
  }

  // The sector and the description of a light, which S-52 draws beside the
  // flare that LIGHTS05 picks. Built per call: their size is in screen
  // pixels, so their geometry follows the resolution.
  private getLightStyles(feature: FeatureLike, resolution: number): Style[] {
    const properties = feature.getProperties();
    const styles: Style[] = [];
    const sector = lightSector(properties);
    const geometry = feature.getGeometry();
    if (
      sector &&
      (geometry instanceof RenderFeature || geometry instanceof Point) &&
      geometry.getType() === 'Point'
    ) {
      const flat = geometry.getFlatCoordinates();
      const center: [number, number] = [flat[0], flat[1]];
      const legStroke = new Stroke({
        color: this.s57Service.getColor('CHBLK'),
        width: 1,
        lineDash: [4, 4]
      });
      for (const leg of sectorLegs(
        center,
        SECTOR_LEG_PX * resolution,
        sector
      )) {
        styles.push(
          new Style({ geometry: new LineString(leg), stroke: legStroke })
        );
      }
      const arc = new LineString(
        sectorArc(center, SECTOR_ARC_PX * resolution, sector)
      );
      if (sector.obscured) {
        styles.push(
          new Style({
            geometry: arc,
            stroke: new Stroke({
              color: this.s57Service.getColor('CHBLK'),
              width: 1,
              lineDash: [4, 4]
            })
          })
        );
      } else {
        styles.push(
          new Style({
            geometry: arc,
            stroke: new Stroke({
              color: this.s57Service.getColor('OUTLW'),
              width: 4
            })
          }),
          new Style({
            geometry: arc,
            stroke: new Stroke({
              color: this.s57Service.getColor(sectorColourToken(properties)),
              width: 2
            })
          })
        );
      }
    }
    const description = lightDescription(properties, sector === null);
    if (description && this.s57Service.options.s101Text.includes('lights')) {
      const style = this.getTextStyle(['3', '3']);
      style.getText()?.setText(description);
      styles.push(style);
    }
    return styles;
  }
}
