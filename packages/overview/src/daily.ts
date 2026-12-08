import { valueOf } from './correlation.js';
import type { PriceSeries } from './correlation.js';
import { DAY_MS } from './ticks.js';

/** Largest time a `Date` can hold. */
const MAX_TIME = 8.64e15;
/** Newest readings and days used per series: bounds what a broken feed can make a function process. */
const MAX_READINGS = 100_000;
export const MAX_DAYS = 20_000;
/** Days a series' last reading stays in use (a weekend or a holiday without readings). */
export const MAX_GAP_DAYS = 4;

/** Value of a UTC day, counted from 1970-01-01. */
export type DailyReading = readonly [day: number, value: number];

/** Time steps other than UTC days: their length and where they are counted from, in milliseconds. */
export interface TimeSteps {
  readonly length: number;
  readonly origin: number;
}

/** Last finite (and, if asked, positive) value or close of each UTC day (or step), oldest first. */
export function dailyReadings(
  data: PriceSeries,
  positive = false,
  steps: TimeSteps = { length: DAY_MS, origin: 0 },
): DailyReading[] {
  const days = new Map<number, { time: number; value: number }>();
  for (const point of data.slice(-MAX_READINGS)) {
    const { time } = point;
    const value = valueOf(point);
    if (!Number.isFinite(value) || (positive && !(value > 0)) || !(Math.abs(time) <= MAX_TIME))
      continue;
    const day = Math.floor((time - steps.origin) / steps.length);
    const known = days.get(day);
    if (!known || time >= known.time) days.set(day, { time, value });
  }
  return [...days]
    .map(([day, reading]): DailyReading => [day, reading.value])
    .sort((a, b) => a[0] - b[0])
    .slice(-MAX_DAYS);
}

/**
 * Looks up the last value up to a day that is at most `maxGap` days older, or null. Quick when the days asked
 * for follow one another, in either direction.
 */
export function dailyLookup(
  readings: readonly DailyReading[],
  maxGap = MAX_GAP_DAYS,
): (day: number) => number | null {
  let next = 0;
  return (day) => {
    while (next < readings.length && readings[next]![0] <= day) next++;
    while (next > 0 && readings[next - 1]![0] > day) next--;
    const last = readings[next - 1];
    return last && last[0] >= day - maxGap ? last[1] : null;
  };
}
