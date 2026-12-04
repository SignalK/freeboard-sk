/** *****************************
 *  Unit Conversion Module
 ****************************** */

/**
 * Conversion from SI base units
 */
const siBaseFn: Partial<
  Record<UNIT, Partial<Record<UNIT, (v: number) => number>>>
> = {
  K: {
    C: (v: number) => v - 273.15,
    F: (v: number) => ((v - 273.15) * 9) / 5 + 32
  },
  rad: {
    degree: (v: number) => (v * 180) / Math.PI
  },
  deg: {
    radian: (v: number) => v * 0.0174532925199433
  },
  ratio: {
    percent: (v: number) => v * 100
  },
  'm/s': {
    kn: (v: number) => v * 1.94384,
    'km/h': (v: number) => v * 3.6,
    mph: (v: number) => v * 2.2369362920544025,
    Bf: (v: number) => Math.pow(v / 0.836, 2 / 3),
    fps: (v: number) => v * 3.280839895013124
  },
  'rad/s': {
    'deg/s': (v: number) => v * 57.2958,
    rpm: (v: number) => v * 9.549296585513723
  },
  Hz: {
    rpm: (v: number) => v * 60
  },
  m: {
    fathom: (v: number) => v * 0.5467468562055768,
    league: (v: number) => v * 0.0002071251035625518,
    kilometer: (v: number) => v * 0.001,
    mile: (v: number) => v * 0.000621371192237334,
    'naut-mile': (v: number) => v * 0.0005399568034557236,
    foot: (v: number) => v * 3.280839895013124,
    yard: (v: number) => v * 1.0936132983377078
  },
  s: {
    hour: (v: number) => v * 0.0002777777777777778,
    minute: (v: number) => v * 0.016666666666666666,
    day: (v: number) => v * 0.000011574074074074073,
    year: (v: number) => v * 3.168876461541279e-8
  },
  foot: {
    m: (v: number) => v / 3.280839895013124
  }
};

export type SI_BASE_UNIT =
  'K' | 'rad' | 'deg' | 'ratio' | 'm/s' | 'rad/s' | 'Hz' | 'm' | 's';
export type TARGET_UNIT =
  | 'C'
  | 'F'
  | 'degree'
  | 'radian'
  | 'percent'
  | 'kn'
  | 'km/h'
  | 'mph'
  | 'Bf'
  | 'fps'
  | 'deg/s'
  | 'rpm'
  | 'fathom'
  | 'league'
  | 'kilometer'
  | 'mile'
  | 'naut-mile'
  | 'foot'
  | 'yard'
  | 'hour'
  | 'minute'
  | 'day'
  | 'year';

export type DEPTH_UNIT = 'm' | 'foot' | 'fathom';

type UNIT = SI_BASE_UNIT | TARGET_UNIT;

const symbolMap: Partial<Record<UNIT, { symbol: string; name: string }>> = {
  degree: {
    symbol: String.fromCharCode(186),
    name: 'Degrees'
  },
  radian: {
    symbol: 'rad',
    name: 'Radians'
  },
  percent: {
    symbol: '%',
    name: 'Percent'
  },
  kilometer: {
    symbol: 'km',
    name: 'Kilometer'
  },
  'naut-mile': {
    symbol: 'nmi',
    name: 'Nautical Mile'
  },
  foot: {
    symbol: 'ft',
    name: 'Feet'
  },
  yard: {
    symbol: 'yd',
    name: 'Yard'
  },
  fathom: {
    symbol: 'fm',
    name: 'Fathom'
  },
  hour: {
    symbol: 'hr',
    name: 'Hour'
  },
  minute: {
    symbol: 'min',
    name: 'Minute'
  },
  F: {
    symbol: `${String.fromCharCode(186)}F`,
    name: 'Fahrenheit'
  },
  C: {
    symbol: `${String.fromCharCode(186)}C`,
    name: 'Celcius'
  }
};

export class Convert {
  /**
   * Transform number value in base unit to target units
   * @param value Number to convert
   * @param baseUnit units of value
   * @param targetUnit units to convert value to
   * @returns Converted number value (null if value is not numeric)
   */
  static transform(
    value: number,
    baseUnit: SI_BASE_UNIT,
    targetUnit: TARGET_UNIT
  ): number | null {
    if (!Number.isFinite(value)) return null;
    if ((baseUnit as string) === (targetUnit as string)) return value; // no conversion required
    const fn = siBaseFn[baseUnit]?.[targetUnit];
    if (!fn) {
      throw new Error('Transformation not found!');
    }
    return fn(value);
  }

  /**
   * Inverse of transform(): convert a value in the target unit back to its base
   * unit, e.g. a depth typed in feet to metres.
   * @param value Number in targetUnit
   * @param baseUnit unit to convert the value back to
   * @param targetUnit units of value
   * @returns Number in baseUnit (null if value is not numeric)
   */
  static untransform(
    value: number,
    baseUnit: SI_BASE_UNIT,
    targetUnit: TARGET_UNIT
  ): number | null {
    if (!Number.isFinite(value)) return null;
    if ((baseUnit as string) === (targetUnit as string)) return value;
    if (baseUnit === 'm/s' && targetUnit === 'Bf') {
      return 0.836 * Math.pow(Math.max(value, 0), 3 / 2);
    }
    const fn = siBaseFn[baseUnit]?.[targetUnit];
    if (!fn) {
      throw new Error('Transformation not found!');
    }
    // Every other conversion in the table is affine (y = a*x + b), so its
    // inverse follows from two points of the forward function.
    const b = fn(0);
    const a = fn(1) - b;
    return (value - b) / a;
  }

  /** The units `transform()` converts a base unit to. */
  static targetUnits(baseUnit: SI_BASE_UNIT): TARGET_UNIT[] {
    return Object.keys(siBaseFn[baseUnit] ?? {}) as TARGET_UNIT[];
  }

  static setSymbol(unit: TARGET_UNIT, symbol: string) {
    const entry = symbolMap[unit];
    if (entry) {
      entry.symbol = symbol ?? entry.symbol;
    }
  }

  /**
   * Return symbol for supplied unit type
   * @param unit unit type e.g. 'naut-mile'
   * @returns Symbol for unit e.g. 'nmi'
   */
  static getSymbol(unit: SI_BASE_UNIT | TARGET_UNIT): string {
    return symbolMap[unit]?.symbol ?? unit;
  }

  /**
   * Convert supplied number of degrees to radians
   * @param value Angle in degrees
   * @returns Angle in radians
   */
  static degreesToRadians(value: number): number {
    return siBaseFn.deg!.radian!(value);
  }

  /**
   * Convert supplied number of radians to degrees
   * @param value Angle in radians
   * @returns Angle in degrees
   */
  static radiansToDegrees(value = 0): number {
    return siBaseFn.rad!.degree!(value);
  }

  /**
   * Convert supplied number of nautical miles to kilometers
   * @param value Number value of nautical miles
   * @returns Distance in kilometers
   */
  static nauticalMilesToKm(value = 0): number {
    return value * 1.852;
  }

  /** Return the resultant direction of travel in the range (0 - 2Pi radians) 
   @params angle - Offset from the reference value (-Pi to Pi radians)
   @params ref - Base value the angle is offset from (in radians) -ive = port **
   @returns Resultant direction in the range 0 - 2Pi radians
   */
  static angleToDirection(angle: number, ref: number) {
    const p = Math.PI * 2;
    if (!ref) {
      ref = 0;
    }
    if (!angle) {
      angle = 0;
    }
    if (!Number.isFinite(ref) || !Number.isFinite(angle)) {
      return null;
    }
    const res = ref + angle;
    if (res > p) {
      return res - p;
    } else if (res < 0) {
      return p + res;
    } else {
      return res;
    }
  }

  /** 
   Return the resultant offset angle of the direction of travel 
   from the base value   
   @params direction - Direction of travel (0 - 2Pi radians)
   @params ref - Reference angle from which direction is offset from (in radians) 
   @returns Angle in radians in the range (-Pi to Pi) -ive = port
  */
  static directionToAngle(direction: number, ref: number) {
    const p = Math.PI * 2;
    if (!ref) {
      ref = 0;
    }
    if (!direction) {
      direction = 0;
    }
    if (!Number.isFinite(ref) || !Number.isFinite(direction)) {
      return null;
    }
    const res = ref - direction;
    let a: number;
    if (res > 0) {
      a = res > Math.PI ? p - res : 0 - res;
    } else if (res < 0) {
      const rx = Math.abs(res);
      a = rx > Math.PI ? rx - p : rx;
    } else {
      a = res;
    }
    return a;
  }
}
