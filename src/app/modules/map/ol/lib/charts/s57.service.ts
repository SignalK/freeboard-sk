import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

import { FeatureLike } from 'ol/Feature';
import { Type as OlGeometryType } from 'ol/geom/Geometry';
import { Subject } from 'rxjs';
import * as xml2js from 'xml2js';
import { Style } from 'ol/style';
import { DEPTH_UNIT } from 'src/app/lib/convert';

interface Symbol {
  image: HTMLImageElement | null;
  width: number;
  height: number;
  originX: number;
  originY: number;
  pivotX: number;
  pivotY: number;
  locationX: number;
  locationY: number;
}

// a complex line style (LC) as chartsymbols.xml defines it: the colour and
// pen width of its vector symbol
export interface LineStyle {
  colorName: string;
  width: number;
}

export interface Lookup {
  name: string;
  geometryType: GeometryType;
  lookupTable: LookupTable;
  instruction: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  attributes: any;
  id: number;
  displayPriority: DisplayPriority;
  displayCategory: DisplayCategory;
}

export type S101PaletteSetting = 'auto' | 'Day' | 'Dusk' | 'Night';

export interface Options {
  shallowDepth: number;
  safetyDepth: number;
  deepDepth: number;
  graphicsStyle: 'Simplified' | 'Paper';
  boundaries: 'Symbolized' | 'Plain';
  colors: 2 | 4;
  colorTable: number;
  otherLayers: string[];
  depthUnit: DEPTH_UNIT;
  /** The IHO palette S-101 charts are drawn in; 'auto' follows night mode. */
  s101Palette: S101PaletteSetting;
  /** S-102 depths drawn as the water stands, from the S-104 water level shown. */
  waterLevelAdjustment: boolean;
  /**
   * S-101 isolated danger symbols also on dangers inside the safety
   * contour, where the area around them is already shallow.
   */
  shallowWaterDangers: boolean;
  /** S-101 light sectors with their limits drawn to the light's range. */
  fullLightLines: boolean;
  /** S-101 features drawn at every scale, ignoring their scale minimum. */
  ignoreScaleMinimum: boolean;
  /** The S-101 text groups drawn (keys of `S101_TEXT_GROUPS`). */
  s101Text: string[];
  /** S-101 viewing groups no S-57 layer covers (keys of `S101_LAYER_GROUPS`). */
  s101Layers: string[];
  /**
   * S-122 protected areas whose only restrictions are on fishing and
   * trawling. The catalogue puts every protected area in one viewing group.
   */
  fishingProtectedAreas: boolean;
}

export const DefaultOptions: Options = {
  shallowDepth: 2,
  safetyDepth: 3,
  deepDepth: 6,
  graphicsStyle: 'Paper',
  boundaries: 'Plain',
  colors: 4,
  colorTable: 0, //color scheme
  s101Palette: 'auto',
  otherLayers: [
    'SOUNDG',
    'OBSTRN',
    'UWTROC',
    'WRECKS',
    'DEPCNT',
    'RIVERS',
    'LAKARE',
    'BUISGL',
    'LNDELV',
    'WEDKLP',
    'SBDARE'
  ],
  depthUnit: 'm',
  waterLevelAdjustment: true,
  shallowWaterDangers: false,
  fullLightLines: false,
  ignoreScaleMinimum: false,
  s101Text: [
    'important',
    'names',
    'lights',
    'supplementary',
    'seabed',
    'geographic',
    'magvar',
    'heights',
    'berths',
    'currents',
    'otherNames'
  ],
  s101Layers: [],
  fishingProtectedAreas: true
};

interface ColorTable {
  symbolfile: string;
  colors: Map<string, string>;
}

export enum GeometryType {
  POINT = 0,
  LINES = 1,
  AREA = 2
}

// A vector tile cuts a line or area that crosses the tile edge into parts, so
// a Multi* geometry is the same S-52 object as its single-part form.
export function s52GeometryType(
  type: OlGeometryType | undefined
): GeometryType {
  switch (type) {
    case 'LineString':
    case 'MultiLineString':
      return GeometryType.LINES;
    case 'Polygon':
    case 'MultiPolygon':
      return GeometryType.AREA;
    default:
      return GeometryType.POINT;
  }
}

export enum DisplayPriority {
  PRIO_NODATA = 0, // no data fill area pattern
  PRIO_GROUP1 = 1, // S57 group 1 filled areas
  PRIO_AREA_1 = 2, // superimposed areas
  PRIO_AREA_2 = 3, // superimposed areas also water features
  PRIO_SYMB_POINT = 4, // point symbol also land features
  PRIO_SYMB_LINE = 5, // line symbol also restricted areas
  PRIO_SYMB_AREA = 6, // area symbol also traffic areas
  PRIO_ROUTEING = 7, // routeing lines
  PRIO_HAZARDS = 8, // hazards
  PRIO_MARINERS = 9 // VRM, EBL, own ship
}

export enum DisplayCategory {
  DISPLAYBASE = 0, //
  STANDARD = 1, //
  OTHER = 2, // O for OTHER
  MARINERS_STANDARD = 3, // Mariner specified
  MARINERS_OTHER = 4, // value not defined
  DISP_CAT_NUM = 5 // value not defined
}

enum LookupTable {
  SIMPLIFIED = 0,
  PAPER_CHART = 1,
  LINES = 2,
  PLAIN = 3,
  SYMBOLIZED = 4
}

// a COLOR-TABLE element of chartsymbols.xml, as parsed to JSON
interface ColorTableXml {
  'GRAPHICS-FILE': Array<{ $: { NAME: string } }>;
  COLOR: Array<{ $: { NAME: string; R: string; G: string; B: string } }>;
}

export function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

@Injectable({
  providedIn: 'root'
})
export class S57Service {
  private chartSymbols: Map<string, Symbol> = new Map<string, Symbol>();
  private lineStyles: Map<string, LineStyle> = new Map<string, LineStyle>();
  private colorTables: ColorTable[] = [];
  private selectedColorTable = 0;
  private chartSymbolsImage?: HTMLImageElement;
  private lookups: Lookup[] = [];
  private lookupStartIndex: Map<string, number> = new Map<string, number>();
  private styles: Map<string, Style> = new Map<string, Style>();
  public refresh: Subject<void> = new Subject<void>();
  /**
   * Counts the changes that can change which lookup a feature takes: the
   * lookups loading and the options changing. A lookup chosen for a feature
   * holds only under the revision it was chosen in.
   */
  public lookupRevision = 0;
  /** Whether the S-52 lookups loaded, so charts draw their depth and land areas. */
  public readonly lookupsReady = signal(false);
  private symbolsLoaded = false;

  //options

  public options: Options = DefaultOptions;
  private attMatch = new RegExp('([A-Za-z0-9_]{6})([0-9,\\?]*)');

  private http = inject(HttpClient);

  constructor() {}

  public init(options: Options = DefaultOptions) {
    this.options = Object.assign({}, options);
    this.selectedColorTable = this.options.colorTable;
  }

  public fetchSymbols() {
    if (this.symbolsLoaded) {
      return;
    }
    this.http
      .get('assets/s57/chartsymbols.xml', { responseType: 'text' })
      .subscribe({
        next: (symbolsXml) => {
          const parser = new xml2js.Parser({ strict: false, trim: true });
          parser.parseString(symbolsXml, (err, symbolsJs) => {
            this.processSymbols(symbolsJs);
            this.processLineStyles(symbolsJs);
            this.processLookup(symbolsJs);
            this.processColors(symbolsJs);
            this.lookupsReady.set(!err && this.lookups.length > 0);
          });
          this.symbolsLoaded = true;
          this.lookupRevision++;
          this.refresh.next();
          const image = new Image();
          image.onload = () => {
            this.chartSymbolsImage = image;
            this.refresh.next();
          };
          image.src =
            'assets/s57/' +
            this.colorTables[this.selectedColorTable].symbolfile;
          //console.log(image.src);
        },
        error: () => {
          this.symbolsLoaded = false;
        }
      });
  }

  public setOptions(options: Options) {
    if (this.isChanged(this.options, options)) {
      this.options = Object.assign({}, options);
      if (this.options.colorTable !== this.selectedColorTable) {
        // cached area and line styles hold the previous table's colours
        this.styles = new Map<string, Style>();
      }
      this.selectedColorTable = this.options.colorTable;
      this.lookupRevision++;
      this.refresh.next();
    }
  }

  public getStyle(key: string): Style | undefined {
    return this.styles.get(key);
  }

  public setStyle(key: string, style: Style) {
    this.styles.set(key, style);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private isChanged(currentValue: any, newValue: any): boolean {
    let changed = false;
    const keys = Object.keys(newValue);
    for (let i = 0; i < keys.length; i++) {
      if (currentValue[keys[i]] !== newValue[keys[i]]) {
        changed = true;
        break;
      }
    }
    return changed;
  }

  public getLookup(lookupIndex: number): Lookup {
    return this.lookups[lookupIndex];
  }

  public getColor(colorName: string): string | undefined {
    return this.colorTables[this.selectedColorTable].colors.get(colorName);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private processColors(symbolsJson: any) {
    const colorTables =
      symbolsJson['CHARTSYMBOLS']['COLOR-TABLES'][0]['COLOR-TABLE'];
    colorTables.forEach((colortable: ColorTableXml) => {
      const colorTable: ColorTable = {
        symbolfile: colortable['GRAPHICS-FILE'][0]['$']['NAME'],
        colors: new Map<string, string>()
      };
      colortable['COLOR'].forEach((color) => {
        colorTable.colors.set(
          color['$']['NAME'],
          'RGBA(' +
            color['$']['R'] +
            ', ' +
            color['$']['G'] +
            ', ' +
            color['$']['B'] +
            ',1)'
        );
      });
      this.colorTables.push(colorTable);
    });
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private processSymbols(symbolsJson: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (symbolsJson['CHARTSYMBOLS']['SYMBOLS'][0]['SYMBOL'] as any[]).forEach(
      (symbol) => {
        const bitmap = symbol['BITMAP'];
        if (bitmap) {
          this.chartSymbols.set(symbol['NAME'][0], {
            image: null,
            pivotX: parseInt(bitmap[0]['PIVOT'][0]['$']['X']),
            pivotY: parseInt(bitmap[0]['PIVOT'][0]['$']['Y']),
            originX: parseInt(bitmap[0]['ORIGIN'][0]['$']['X']),
            originY: parseInt(bitmap[0]['ORIGIN'][0]['$']['Y']),
            width: parseInt(bitmap[0]['$']['WIDTH']),
            height: parseInt(bitmap[0]['$']['HEIGHT']),
            locationX: parseInt(bitmap[0]['GRAPHICS-LOCATION'][0]['$']['X']),
            locationY: parseInt(bitmap[0]['GRAPHICS-LOCATION'][0]['$']['Y'])
          });
        }
      }
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private processLineStyles(symbolsJson: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lineStyles: any[] =
      symbolsJson['CHARTSYMBOLS']['LINE-STYLES']?.[0]?.['LINE-STYLE'] ?? [];
    lineStyles.forEach((lineStyle) => {
      // COLOR-REF pairs a one-letter pen with a five-letter colour name
      const colorName = (lineStyle['COLOR-REF']?.[0] ?? '').substring(1, 6);
      const penWidth = /SW(\d+)/.exec(lineStyle['HPGL']?.[0] ?? '');
      if (lineStyle['NAME']?.[0] && colorName) {
        this.lineStyles.set(lineStyle['NAME'][0], {
          colorName,
          width: penWidth ? parseInt(penWidth[1]) : 1
        });
      }
    });
  }

  public getLineStyle(name: string): LineStyle | undefined {
    return this.lineStyles.get(name);
  }

  private compareLookup(a: Lookup, b: Lookup): number {
    const lt = a.lookupTable - b.lookupTable;
    if (lt !== 0) return lt;
    const ir = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    if (ir !== 0) return ir;
    const c1 = Object.keys(a.attributes).length;
    const c2 = Object.keys(b.attributes).length;
    if (c1 !== c2) return c2 - c1;
    return a.id - b.id;
  }

  private getGeometryType(type: string): GeometryType {
    switch (type) {
      case 'Line':
        return GeometryType.LINES;
        break;
      case 'Area':
        return GeometryType.AREA;
        break;
      default:
        return GeometryType.POINT;
    }
  }

  private getLookupTable(table: string): LookupTable {
    switch (table) {
      case 'Simplified':
        return LookupTable.SIMPLIFIED;
        break;
      case 'Paper':
        return LookupTable.PAPER_CHART;
        break;
      case 'Lines':
        return LookupTable.LINES;
        break;
      case 'Plain':
        return LookupTable.PLAIN;
        break;
      default:
        return LookupTable.SYMBOLIZED;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private processLookup(symbolsJson: any) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (symbolsJson['CHARTSYMBOLS']['LOOKUPS'][0]['LOOKUP'] as any[]).forEach(
      (lookup) => {
        const lup: Lookup = {
          name: lookup['$']['NAME'],
          instruction: lookup['INSTRUCTION'][0],
          lookupTable: this.getLookupTable(lookup['TABLE-NAME'][0]),
          geometryType: this.getGeometryType(lookup['TYPE'][0]),
          displayCategory: this.getDisplayCategory(lookup['DISPLAY-CAT'][0]),
          attributes: {},
          id: parseInt(lookup['$']['ID']),
          displayPriority: this.getDisplayPriority(lookup['DISP-PRIO'][0])
        };
        const attributes = lookup['ATTRIB-CODE'];
        if (attributes) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (attributes as any[]).forEach((att) => {
            lup.attributes[att['$']['INDEX']] = att['_'];
          });
        }
        this.lookups.push(lup);
      }
    );
    // sort
    this.lookups = this.lookups.sort(this.compareLookup);
    // build index
    let lastkey = '';
    this.lookups.forEach((lup, index) => {
      const key =
        lup.lookupTable + ',' + lup.name.toUpperCase() + ',' + lup.geometryType;
      if (key !== lastkey) {
        this.lookupStartIndex.set(key, index);
        lastkey = key;
      }
    });
  }

  public getSymbol(key: string): Symbol | null {
    const icon = this.chartSymbols.get(key);
    if (icon && this.chartSymbolsImage) {
      if (!icon.image) {
        const image = new Image(icon.width, icon.height);
        icon.image = image;
        createImageBitmap(
          this.chartSymbolsImage,
          icon.locationX,
          icon.locationY,
          icon.width,
          icon.height
        ).then((bitmap) => {
          const canvas = document.createElement('CANVAS') as HTMLCanvasElement;
          canvas.height = icon.height;
          canvas.width = icon.width;
          // a fresh canvas always provides a 2d context
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(bitmap, 0, 0);
          image.src = canvas.toDataURL();
          //this.refresh.next()
        });
        return icon;
      } else {
        return icon;
      }
    } else {
      return null;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private propertyCompare(a: any, b: string): number {
    const t = typeof a;
    let b1: number;
    switch (t) {
      case 'number':
        b1 = parseInt(b);
        return a - b1;
      case 'string':
        return (a as string).localeCompare(b);
      default:
        return -1;
    }
  }

  public selectLookup(feature: FeatureLike): number {
    const props = feature.getProperties();
    const properties: typeof props = {};
    Object.keys(props).forEach((k) => {
      properties[k.toUpperCase()] = props[k];
    });

    const geometry = feature.getGeometry();
    if (!geometry) {
      return -1;
    }
    const name = properties['LAYER'];
    const type = s52GeometryType(geometry.getType());

    let lookupTable = LookupTable.PAPER_CHART;
    switch (type) {
      case GeometryType.POINT:
        {
          if (this.options.graphicsStyle === 'Paper') {
            lookupTable = LookupTable.PAPER_CHART;
          } else {
            lookupTable = LookupTable.SIMPLIFIED;
          }
        }
        break;
      case GeometryType.LINES:
        lookupTable = LookupTable.LINES;
        break;
      case GeometryType.AREA:
        {
          if (this.options.boundaries === 'Plain') {
            lookupTable = LookupTable.PLAIN;
          } else {
            lookupTable = LookupTable.SYMBOLIZED;
          }
        }
        break;
    }

    let best = -1;

    const startIndex = this.lookupStartIndex.get(
      lookupTable + ',' + name.toUpperCase() + ',' + type
    );
    if (startIndex !== undefined) {
      let currentIndex = startIndex;
      let lup = this.lookups[currentIndex];
      let lmatch = 0;
      while (
        lup &&
        lup.name.localeCompare(name, 'en', { sensitivity: 'base' }) === 0 &&
        lup.geometryType === type &&
        lup.lookupTable === lookupTable
      ) {
        let nmatch = 0;
        Object.keys(lup.attributes).forEach((k) => {
          const v = lup.attributes[k];
          const parts = this.attMatch.exec(v);
          if (!parts) {
            return;
          }
          const key = parts[1].toUpperCase();
          const value = parts[2].toUpperCase();
          if (value === ' ') {
            nmatch++;
            return;
          }
          // An acronym alone asks for the attribute to be present; one
          // followed by text the pattern drops (INFORMsquare|SG) is not that.
          if (value === '' && v.trim().length === key.length) {
            if (hasValue(properties[key])) {
              nmatch++;
            }
            return;
          }
          if (value === '?') return;
          if (this.propertyCompare(properties[key], value) === 0) {
            nmatch++;
          }
        });
        // According to S52 specs, match must be perfect,
        // and the first 100% match is selected
        if (Object.keys(lup.attributes).length === nmatch && nmatch > lmatch) {
          best = currentIndex;
          lmatch = nmatch;
        }
        currentIndex++;
        lup = this.lookups[currentIndex];
      }
      // If no match found, return the first LUP in the list which has no attributes
      if (best === -1) {
        let currentIndex = startIndex;
        let lup = this.lookups[currentIndex];
        while (
          lup &&
          lup.name.localeCompare(name, 'en', { sensitivity: 'base' }) === 0 &&
          lup.geometryType === type &&
          lup.lookupTable === lookupTable
        ) {
          if (Object.keys(lup.attributes).length === 0) {
            best = currentIndex;
            break;
          }
          currentIndex++;
          lup = this.lookups[currentIndex];
        }
      }
      return best;
    }
    return -1;
  }

  private getDisplayCategory(dispCategory: string): DisplayCategory {
    switch (dispCategory) {
      case 'Displaybase':
        return DisplayCategory.DISPLAYBASE;
      case 'Standard':
        return DisplayCategory.STANDARD;
      case 'Mariners':
        return DisplayCategory.MARINERS_STANDARD;
      default:
        return DisplayCategory.OTHER;
    }
  }

  private getDisplayPriority(dispPrio: string): DisplayPriority {
    switch (dispPrio) {
      case 'Group 1':
        return DisplayPriority.PRIO_GROUP1;
        break;
      case 'Area 1':
        return DisplayPriority.PRIO_AREA_1;
        break;
      case 'Area 2':
        return DisplayPriority.PRIO_AREA_2;
        break;
      case 'Point Symbol':
        return DisplayPriority.PRIO_SYMB_POINT;
        break;
      case 'Line Symbol':
        return DisplayPriority.PRIO_SYMB_LINE;
        break;
      case 'Area Symbol':
        return DisplayPriority.PRIO_SYMB_AREA;
        break;
      case 'Routing':
        return DisplayPriority.PRIO_ROUTEING;
        break;
      case 'Hazards':
        return DisplayPriority.PRIO_HAZARDS;
        break;
      case 'Mariners':
        return DisplayPriority.PRIO_MARINERS;
        break;
      default:
        return DisplayPriority.PRIO_NODATA;
        break;
    }
  }

  // the interface of this service
}
