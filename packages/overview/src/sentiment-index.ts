import { MAX_DAYS, MAX_GAP_DAYS, dailyReadings } from './daily.js';
import { OverviewError } from './errors.js';
import { DAY_MS } from './ticks.js';

/** A market measure that goes into a sentiment index, supplied by the application. */
export interface SentimentComponent {
  /** Unique name, e.g. `volatility` or `momentum`. */
  readonly key: string;
  /** Readings in any unit and order; `time` is UTC milliseconds. The last one of each UTC day counts. */
  readonly data: readonly { readonly time: number; readonly value: number }[];
  /** Share in the index relative to the other components (default 1). */
  readonly weight?: number;
  /** High readings lower the index instead of raising it (e.g. volatility). */
  readonly invert?: boolean;
}

export interface SentimentIndexOptions {
  /** Days a reading is compared with, its own included (2 to 3,650, default 365). */
  readonly lookbackDays?: number;
  /**
   * Daily readings a component needs in the lookback before it counts (at least 2, default 30 or the lookback
   * if that is shorter).
   */
  readonly minReadings?: number;
  /** Share of the total weight (0 to 1) that must have a score for a day to get a value (default 0.5). */
  readonly minCoverage?: number;
}

/** Part of a component in one day's value. */
export interface SentimentScore {
  readonly key: string;
  /** 0 (low) to 100 (high). */
  readonly score: number;
  /** Share in this value: the shares of a day's scores add up to 1. */
  readonly weight: number;
}

/** One day of a sentiment index. */
export interface SentimentIndexPoint {
  /** Start of the UTC day, in milliseconds. */
  readonly time: number;
  /** 0 (very low) to 100 (very high). */
  readonly value: number;
  /** Share of the total weight that had a score that day (0 to 1). */
  readonly coverage: number;
  readonly scores: readonly SentimentScore[];
}

const MAX_COMPONENTS = 32;
const MAX_LOOKBACK = 3650;

/** Index of the first element of a sorted array that is not below `value` (or, with `after`, above it). */
function bound(sorted: readonly number[], value: number, after = false): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (after ? sorted[mid]! <= value : sorted[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Scores of a component by day, asked for in ascending day order. Keeps the lookback's readings sorted, so each
 * day costs one insertion and one removal.
 */
function scorer(
  component: SentimentComponent,
  lookback: number,
  minReadings: number,
): { readonly days: readonly number[]; scoreOn(day: number): number | null } {
  const readings = dailyReadings(component.data);
  const sorted: number[] = [];
  let next = 0;
  let oldest = 0;
  return {
    days: readings.map(([day]) => day),
    scoreOn(day) {
      while (next < readings.length && readings[next]![0] <= day) {
        const value = readings[next++]![1];
        sorted.splice(bound(sorted, value, true), 0, value);
      }
      while (oldest < next && readings[oldest]![0] <= day - lookback)
        sorted.splice(bound(sorted, readings[oldest++]![1]), 1);
      const last = readings[next - 1];
      if (!last || last[0] < day - MAX_GAP_DAYS || sorted.length < minReadings) return null;
      const below = bound(sorted, last[1]);
      const equal = bound(sorted, last[1], true) - below - 1;
      const score = (100 * (below + equal / 2)) / (sorted.length - 1);
      return component.invert ? 100 - score : score;
    },
  };
}

function checkWeights(components: readonly SentimentComponent[]): number {
  if (components.length > MAX_COMPONENTS)
    throw new OverviewError(`a sentiment index takes at most ${MAX_COMPONENTS} components`);
  if (new Set(components.map((c) => c.key)).size !== components.length)
    throw new OverviewError('every component needs its own key');
  let total = 0;
  for (const { weight = 1 } of components) {
    if (!(weight >= 0)) throw new OverviewError('weight must be 0 or more');
    total += weight;
  }
  if (!(total > 0 && Number.isFinite(total)))
    throw new OverviewError('the weights must add up to a positive, finite number');
  return total;
}

/**
 * A daily 0 to 100 sentiment index from measures the application supplies.
 *
 * Each day, every component's latest reading is ranked among its readings of the lookback up to that day: the
 * share of the other readings that are lower, equal ones counting half. The lowest scores 0, the highest 100;
 * `invert` turns the score around. The value of the day is the weighted average of the scores. Later days never
 * change earlier values. Days without enough data get no point.
 */
export function sentimentIndex(
  components: readonly SentimentComponent[],
  options: SentimentIndexOptions = {},
): SentimentIndexPoint[] {
  const lookback = options.lookbackDays ?? 365;
  if (!(Number.isInteger(lookback) && lookback >= 2 && lookback <= MAX_LOOKBACK))
    throw new OverviewError(`lookbackDays must be a whole number from 2 to ${MAX_LOOKBACK}`);
  const minReadings = options.minReadings ?? Math.min(30, lookback);
  if (!(Number.isInteger(minReadings) && minReadings >= 2 && minReadings <= lookback))
    throw new OverviewError('minReadings must be a whole number from 2 to lookbackDays');
  const minCoverage = options.minCoverage ?? 0.5;
  if (!(minCoverage >= 0 && minCoverage <= 1))
    throw new OverviewError('minCoverage must be a number from 0 to 1');
  if (!components.length) return [];
  const total = checkWeights(components);

  const scorers = components.map((c) => scorer(c, lookback, minReadings));
  const days = [...new Set(scorers.flatMap((s) => s.days))].sort((a, b) => a - b).slice(-MAX_DAYS);
  const result: SentimentIndexPoint[] = [];
  for (const day of days) {
    const scored = components.flatMap(({ key, weight = 1 }, i) => {
      const score = scorers[i]!.scoreOn(day);
      return score === null ? [] : [{ key, score, weight }];
    });
    const sum = scored.reduce((s, c) => s + c.weight, 0);
    const coverage = Math.min(1, sum / total);
    // The tolerance accepts the rounding of sums such as 0.1 + 0.2.
    if (!(sum > 0) || coverage < minCoverage - 1e-9) continue;
    const scores = scored.map((c) => ({ ...c, weight: c.weight / sum }));
    const value = scores.reduce((s, c) => s + c.score * c.weight, 0);
    result.push({
      time: day * DAY_MS,
      value: Math.max(0, Math.min(100, value)),
      coverage,
      scores,
    });
  }
  return result;
}
