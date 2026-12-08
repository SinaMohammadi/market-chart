import { OverviewError } from './errors.js';

/** The five bands of a 0 to 100 sentiment value, lowest first. */
export const SENTIMENT_BANDS = ['extremeFear', 'fear', 'neutral', 'greed', 'extremeGreed'] as const;

export type SentimentBand = (typeof SENTIMENT_BANDS)[number];

/** Where the second, third, fourth and fifth band start (ascending, above 0 and below 100). */
export type SentimentBounds = readonly [number, number, number, number];

/** Lowest and highest value of a scale. */
export type SentimentRange = readonly [min: number, max: number];

/** Five bands of equal width. */
export const DEFAULT_SENTIMENT_BOUNDS: SentimentBounds = [20, 40, 60, 80];

/** One value of a sentiment history. */
export interface SentimentPoint {
  /** UTC time in milliseconds. */
  readonly time: number;
  /** 0 (extreme fear) to 100 (extreme greed). */
  readonly value: number;
}

/** An earlier value shown next to the current one. */
export interface SentimentComparison {
  /** `yesterday`, `lastWeek`, `lastMonth`, `yearHigh` and `yearLow` have built-in names; or a key of your own. */
  readonly key: string;
  /** Name to show (default: the built-in name of the key, otherwise the key). */
  readonly label?: string;
  readonly value: number | null;
  /** UTC time of the value in milliseconds. */
  readonly time?: number;
}

const DAY = 86_400_000;
/** Newest points read from a history: bounds what a broken feed can make the function process. */
const MAX_POINTS = 100_000;
/** Days a comparison may be older than asked for (a weekend or a holiday without values). */
const MAX_GAP_DAYS = 4;
/** Rounding noise accepted outside a scale of 100. */
const NOISE = 1e-6;

/** The value, or null when it is not a number from `min` to `max`. */
export function cleanSentiment(
  value: number | null | undefined,
  [min, max]: SentimentRange = [0, 100],
): number | null {
  const noise = (NOISE * (max - min)) / 100;
  if (typeof value !== 'number' || !(value >= min - noise && value <= max + noise)) return null;
  return Math.max(min, Math.min(max, value));
}

/** Throws unless `bounds` are four ascending numbers inside the range. */
export function checkSentimentBounds(
  bounds: SentimentBounds,
  [min, max]: SentimentRange = [0, 100],
): void {
  const ok =
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every((b, i) => b > (i ? bounds[i - 1]! : min) && b < max);
  if (!ok)
    throw new OverviewError(`bounds must be four ascending numbers between ${min} and ${max}`);
}

/**
 * Band of a sentiment value. A value on a bound belongs to the band above it. Null for values that are missing
 * or outside 0 to 100.
 */
export function sentimentBand(
  value: number | null | undefined,
  bounds: SentimentBounds = DEFAULT_SENTIMENT_BOUNDS,
): SentimentBand | null {
  checkSentimentBounds(bounds);
  const clean = cleanSentiment(value);
  return clean === null ? null : SENTIMENT_BANDS[bounds.filter((b) => clean >= b).length]!;
}

/**
 * The usual comparisons for the newest point of a history: the value one, seven and thirty days before it, and
 * the highest and lowest value of the last 365 days (the newest point included; the most recent one of equal
 * values). Days are UTC days. Where a day has no value, the last one up to four days older is used; without
 * one, that comparison is left out. Points may be in any order; invalid ones and values outside `range` (default
 * 0 to 100) are skipped.
 */
export function sentimentComparisons(
  history: readonly SentimentPoint[],
  range?: SentimentRange,
): SentimentComparison[] {
  const points = history
    .slice(-MAX_POINTS)
    .filter((p) => Number.isFinite(p.time) && cleanSentiment(p.value, range) !== null)
    .sort((a, b) => a.time - b.time);
  const newest = points.at(-1);
  if (!newest) return [];
  const dayOf = (p: SentimentPoint) => Math.floor(p.time / DAY);
  const today = dayOf(newest);
  const result: SentimentComparison[] = [];
  const add = (key: string, point: SentimentPoint | undefined) => {
    if (point) result.push({ key, value: cleanSentiment(point.value, range), time: point.time });
  };
  for (const [key, days] of [
    ['yesterday', 1],
    ['lastWeek', 7],
    ['lastMonth', 30],
  ] as const) {
    const target = today - days;
    add(key, points.filter((p) => dayOf(p) <= target && dayOf(p) >= target - MAX_GAP_DAYS).at(-1));
  }
  const year = points.filter((p) => dayOf(p) >= today - 365);
  add(
    'yearHigh',
    year.reduce((best, p) => (p.value >= best.value ? p : best)),
  );
  add(
    'yearLow',
    year.reduce((best, p) => (p.value <= best.value ? p : best)),
  );
  return result;
}
