/**
 * Template fields with `format: date-time` (#1451): an RFC 3339 timestamp,
 * stored as the provider wrote it, shown in the user's local time and
 * entered with the browser's date-time picker.
 */

const RFC3339 =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i;

/**
 * The instant an RFC 3339 date-time names, in ms, or null. Stricter than
 * Date.parse, which reads "1" as a year and rolls 30 February over into
 * March: anything else is shown as stored, never as a wrong date.
 */
export const parseDateTime = (value: string): number | null => {
  const m = RFC3339.exec(value);
  if (!m) {
    return null;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) {
    return null;
  }
  const ms = Date.parse(value.toUpperCase());
  return Number.isFinite(ms) ? ms : null;
};

/**
 * A date-time as Freeboard shows other timestamps: local date and time in
 * the user's locale. A value that is not one is shown as it is.
 */
export const formatDateTime = (value: string): string => {
  const ms = parseDateTime(value);
  return ms === null ? value : new Date(ms).toLocaleString();
};

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** An instant as a `datetime-local` input's value, in local time. */
export const toLocalInput = (ms: number): string => {
  const d = new Date(ms);
  return (
    `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
};

const LOCAL_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/**
 * A `datetime-local` input's value as a UTC date-time to store, or null.
 * The input omits seconds when they are zero.
 */
export const fromLocalInput = (text: string): string | null => {
  if (!LOCAL_INPUT.test(text)) {
    return null;
  }
  // Without an offset, Date reads a date-time form as local time.
  const d = new Date(text);
  const year = d.getUTCFullYear();
  if (!Number.isFinite(d.getTime()) || year < 1 || year > 9999) {
    return null;
  }
  return d.toISOString().replace('.000Z', 'Z');
};
