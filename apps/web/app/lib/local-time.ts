// Date and time input in the visitor's time zone. A `datetime-local` field sends a wall-clock
// time without a zone; the form adds the browser's IANA time zone in a hidden field (set by
// `useTimeZone` once the page runs JavaScript). Without JavaScript that field says `UTC`, and
// the page tells the visitor so. Runs on the server and in the browser.

/** The zone of forms sent without JavaScript and of times rendered on the server. */
export const fallbackTimeZone = 'UTC';

/** The value format of `<input type="datetime-local">` with minute precision. */
const localDateTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Whether `value` is an IANA time zone this runtime knows. */
export function isTimeZone(value: string): boolean {
  if (value === '' || value.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The wall-clock time in `timeZone` at `instant`, as milliseconds of a UTC date. */
function wallClockMillis(instant: number, timeZone: string): number {
  const parts = new Map(
    formatterFor(timeZone)
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? 0;
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, timeZone: string): number {
  const whole = Math.floor(instant / 1000) * 1000;
  return wallClockMillis(whole, timeZone) - whole;
}

/**
 * Converts a `datetime-local` value in `timeZone` to an instant. The empty string means "no
 * date" (`null`); anything else that is not a real date, or an unknown zone, is `undefined`.
 * A wall-clock time that a daylight saving change skips is moved forward by the change.
 */
export function parseLocalDateTime(value: string, timeZone: string): Date | null | undefined {
  if (value === '') {
    return null;
  }
  const match = localDateTimePattern.exec(value);
  if (match === null || !isTimeZone(timeZone)) {
    return undefined;
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const clock: WallClock = {
    year: year ?? 0,
    month: month ?? 0,
    day: day ?? 0,
    hour: hour ?? 0,
    minute: minute ?? 0,
  };
  const asUtc = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);
  const check = new Date(asUtc);
  // Date.UTC rolls over invalid dates (February 30th); such input is rejected instead.
  if (
    check.getUTCFullYear() !== clock.year ||
    check.getUTCMonth() !== clock.month - 1 ||
    check.getUTCDate() !== clock.day ||
    clock.hour > 23 ||
    clock.minute > 59
  ) {
    return undefined;
  }
  // The offset at the guessed instant can differ from the offset at the result when a
  // daylight saving change lies between them; the second pass corrects that.
  const first = asUtc - offsetAt(asUtc, timeZone);
  return new Date(asUtc - offsetAt(first, timeZone));
}

/** The `datetime-local` value of `instant` in `timeZone`, to prefill a field. */
export function toLocalDateTime(instant: Date, timeZone: string): string {
  return new Date(wallClockMillis(instant.getTime(), timeZone)).toISOString().slice(0, 16);
}
