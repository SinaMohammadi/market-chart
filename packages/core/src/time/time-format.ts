import type { ZonedClock } from './zoned-clock.js';

/** Granularity of a time-axis tick, from coarsest to finest. */
export type TickGranularity = 'year' | 'month' | 'day' | 'time' | 'seconds';

/** Clock of times on the chart: `'h23'` (00:00 to 23:59) or `'h12'` (1:00 to 12:59 with AM/PM). */
export type HourCycle = 'h23' | 'h12';
export const HOUR_CYCLES: readonly HourCycle[] = ['h23', 'h12'];

/**
 * How a date is written: `'default'` (weekday, day, month and year in the locale's words), `'text'` (the same
 * without the weekday), `'ymd'` (2024-01-31), `'dmy'` (31/01/2024) or `'mdy'` (01/31/2024).
 */
export type DateFormat = 'default' | 'text' | 'ymd' | 'dmy' | 'mdy';
export const DATE_FORMATS: readonly DateFormat[] = ['default', 'text', 'ymd', 'dmy', 'mdy'];

export interface DateFormatOptions {
  /** IANA zone for `Intl`; leave out for the runtime's zone. The chart passes `'UTC'` with shifted dates. */
  readonly timeZone?: string;
  /** `Intl` calendar, such as `'persian'`; leave out for the locale's. */
  readonly calendar?: string;
  /** `Intl` numbering system, such as `'latn'`; leave out for the locale's. */
  readonly numberingSystem?: string;
}

/**
 * A function that writes dates in `format` for an `Intl` locale (which can carry a calendar and a numbering
 * system, such as `fa-IR-u-ca-persian`). The numeric formats take the year, month and day from `Intl`, so
 * they follow the locale's calendar.
 */
export function createDateFormat(
  locale: string,
  format: DateFormat,
  options: DateFormatOptions = {},
): (date: Date | number) => string {
  const zone: Intl.DateTimeFormatOptions = {};
  if (options.timeZone !== undefined) zone.timeZone = options.timeZone;
  if (options.calendar !== undefined) zone.calendar = options.calendar;
  if (options.numberingSystem !== undefined) zone.numberingSystem = options.numberingSystem;
  if (format === 'default' || format === 'text') {
    const words = new Intl.DateTimeFormat(locale, {
      ...zone,
      ...(format === 'default' ? { weekday: 'short' } : {}),
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    return (date) => words.format(date);
  }
  const numbers = new Intl.DateTimeFormat(locale, {
    ...zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (date) => {
    let year = '';
    let month = '';
    let day = '';
    for (const part of numbers.formatToParts(date)) {
      if (part.type === 'year') year = part.value;
      else if (part.type === 'month') month = part.value;
      else if (part.type === 'day') day = part.value;
    }
    if (format === 'ymd') return `${year}-${month}-${day}`;
    if (format === 'dmy') return `${day}/${month}/${year}`;
    return `${month}/${day}/${year}`;
  };
}

export interface TimeFormatterOptions {
  readonly hourCycle?: HourCycle;
  readonly dateFormat?: DateFormat;
}

/**
 * Formats wall-clock dates. All Intl formatters use `timeZone: 'UTC'` and are fed
 * zone-shifted dates from `ZonedClock.wallDate`, so output is deterministic for any zone.
 */
export class TimeFormatter {
  private readonly clock: ZonedClock;
  private readonly year: Intl.DateTimeFormat;
  private readonly month: Intl.DateTimeFormat;
  private readonly day: Intl.DateTimeFormat;
  private readonly date: (date: Date) => string;
  /** 12-hour clock formatters; null on the 24-hour clock, which is written without `Intl`. */
  private readonly hm: Intl.DateTimeFormat | null;
  private readonly hms: Intl.DateTimeFormat | null;

  /** Applied to every label (e.g. native digits for the chart locale). */
  private readonly post: (text: string) => string;

  constructor(
    clock: ZonedClock,
    locale = 'en-US',
    post?: ((text: string) => string) | null,
    options: TimeFormatterOptions = {},
  ) {
    this.clock = clock;
    this.post = post ?? ((text) => text);
    const base = { timeZone: 'UTC' } as const;
    this.year = new Intl.DateTimeFormat(locale, { ...base, year: 'numeric' });
    this.month = new Intl.DateTimeFormat(locale, { ...base, month: 'short' });
    this.day = new Intl.DateTimeFormat(locale, { ...base, day: 'numeric' });
    this.date = createDateFormat(locale, options.dateFormat ?? 'default', base);
    const twelve = options.hourCycle === 'h12';
    this.hm = twelve
      ? new Intl.DateTimeFormat(locale, {
          ...base,
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        })
      : null;
    this.hms = twelve
      ? new Intl.DateTimeFormat(locale, {
          ...base,
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })
      : null;
  }

  tick(time: number, granularity: TickGranularity): string {
    return this.post(this.rawTick(time, granularity));
  }

  private rawTick(time: number, granularity: TickGranularity): string {
    const d = this.clock.wallDate(time);
    switch (granularity) {
      case 'year':
        return this.year.format(d);
      case 'month':
        return this.month.format(d);
      case 'day':
        return this.day.format(d);
      case 'time':
        return this.clockText(d, false);
      case 'seconds':
        return this.clockText(d, true);
    }
  }

  private clockText(d: Date, seconds: boolean): string {
    const twelve = seconds ? this.hms : this.hm;
    if (twelve) return twelve.format(d);
    const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return seconds ? `${hm}:${pad(d.getUTCSeconds())}` : hm;
  }

  /** Crosshair label. `intraday` adds the wall-clock time. */
  crosshair(time: number, intraday: boolean, withSeconds = false): string {
    const d = this.clock.wallDate(time);
    const date = this.date(d);
    if (!intraday) return this.post(date);
    return this.post(`${date}  ${this.clockText(d, withSeconds)}`);
  }
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
