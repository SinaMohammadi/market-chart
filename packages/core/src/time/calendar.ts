import { ChartError } from '../utils/errors.js';

/**
 * Calendars for the time axis: Gregorian (default), Solar Hijri (`persian`, the Iranian/Afghan calendar) and
 * Hijri (`islamic-umalqura`, the Saudi Umm al-Qura calendar, or `islamic-civil`, the tabular one).
 */
export type CalendarSystem = 'gregory' | 'persian' | 'islamic-umalqura' | 'islamic-civil';

export const CALENDAR_SYSTEMS: readonly CalendarSystem[] = [
  'gregory',
  'persian',
  'islamic-umalqura',
  'islamic-civil',
];

/** A date in a calendar; `month` and `day` start at 1. */
export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const DAY = 86_400_000;
const CACHE_LIMIT = 20_000;

/**
 * Year, month and day of wall-clock dates in a calendar, from `Intl` (no tables in this library), cached per
 * day: a chart's bars cover few distinct days, so tick computation stays cheap. Throws `ChartError` when the
 * JavaScript runtime does not support the calendar (rather than silently showing Gregorian dates).
 */
export class CalendarDates {
  readonly calendar: CalendarSystem;
  private readonly format: Intl.DateTimeFormat | null;
  private readonly cache = new Map<number, CalendarDate>();

  constructor(calendar: CalendarSystem) {
    if (!CALENDAR_SYSTEMS.includes(calendar))
      throw new ChartError(`unknown calendar "${String(calendar)}"`);
    this.calendar = calendar;
    if (calendar === 'gregory') {
      this.format = null;
      return;
    }
    const format = new Intl.DateTimeFormat('en-u-nu-latn', {
      calendar,
      timeZone: 'UTC',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    if (format.resolvedOptions().calendar !== calendar)
      throw new ChartError(
        `the calendar "${calendar}" is not supported by this JavaScript runtime`,
      );
    this.format = format;
  }

  /** The calendar date of a wall-clock time (`ZonedClock.wallDate(time).getTime()`). */
  dateOf(wall: number): CalendarDate {
    const day = Math.floor(wall / DAY);
    const cached = this.cache.get(day);
    if (cached) return cached;
    let date: CalendarDate;
    if (!this.format) {
      const d = new Date(day * DAY);
      date = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
    } else {
      let year = Number.NaN;
      let month = Number.NaN;
      let dayOfMonth = Number.NaN;
      for (const part of this.format.formatToParts(new Date(day * DAY))) {
        // Some runtimes report the year of lunisolar calendars as `relatedYear` (not in older Intl types).
        const type = part.type as string;
        if (type === 'year' || type === 'relatedYear') year = Number(part.value);
        else if (part.type === 'month') month = Number(part.value);
        else if (part.type === 'day') dayOfMonth = Number(part.value);
      }
      date = { year, month, day: dayOfMonth };
    }
    if (this.cache.size >= CACHE_LIMIT) this.cache.clear();
    this.cache.set(day, date);
    return date;
  }
}
