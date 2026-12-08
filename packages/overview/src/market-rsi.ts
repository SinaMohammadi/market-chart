import type { PriceSeries } from './correlation.js';
import { MAX_GAP_DAYS, dailyLookup, dailyReadings } from './daily.js';
import type { DailyReading } from './daily.js';
import { OverviewError, wholeNumber } from './errors.js';
import { daysOf, usedAssets } from './market-index.js';
import { cleanSentiment } from './sentiment.js';
import { DAY_MS } from './ticks.js';

export type RsiZone = 'oversold' | 'neutral' | 'overbought';

/** The highest oversold and the lowest overbought value. */
export type RsiBounds = readonly [oversold: number, overbought: number];

export const DEFAULT_RSI_BOUNDS: RsiBounds = [30, 70];

export interface MarketRsiAsset {
  readonly symbol: string;
  readonly name?: string;
  /** Prices as `{ time, value }` points or OHLC bars, adjusted for splits. */
  readonly data: PriceSeries;
  /** For `weight: 'marketCap'` and the scatter. */
  readonly marketCap?: PriceSeries;
}

export interface MarketRsiOptions {
  /** Price changes the averages are smoothed over, 1 to 1,000 (default 14). */
  readonly period?: number;
  /**
   * Length of the time steps in milliseconds, from a minute to a week (default one day). The last price in a step
   * counts. Steps are counted from a Monday, 00:00 UTC.
   */
  readonly interval?: number;
  /** Average of all assets alike (default), or weighted by their market caps. */
  readonly weight?: 'equal' | 'marketCap';
  /** Symbols to leave out (upper or lower case), e.g. stablecoins. */
  readonly exclude?: readonly string[];
  /** Default 30 and 70. */
  readonly bounds?: RsiBounds;
}

export interface MarketRsiValue {
  readonly symbol: string;
  readonly name?: string;
  /** 0 to 100. */
  readonly rsi: number;
  /** RSI one price earlier, or null. */
  readonly previous: number | null;
  readonly zone: RsiZone;
  readonly marketCap: number | null;
  /** Start of the time step of the newest price (UTC milliseconds). */
  readonly time: number;
}

export interface MarketRsiPoint {
  /** Start of the time step (UTC milliseconds). */
  readonly time: number;
  /** Average RSI. */
  readonly value: number;
  /** Assets in the average. */
  readonly count: number;
}

export interface MarketRsi {
  /** The newest average, or null without data. */
  readonly average: number | null;
  /** The assets with a recent value, in the order given. */
  readonly assets: readonly MarketRsiValue[];
  /** The average over time, oldest first. */
  readonly points: readonly MarketRsiPoint[];
}

const MINUTE_MS = 60_000;
const WEEK_MS = 7 * DAY_MS;
/** 1970-01-05, the first Monday of UTC time. */
const MONDAY = 4 * DAY_MS;

/** Throws unless `bounds` are two ascending numbers inside 0 to 100. */
export function checkRsiBounds(bounds: RsiBounds): void {
  if (!(bounds.length === 2 && bounds[0] > 0 && bounds[0] < bounds[1] && bounds[1] < 100))
    throw new OverviewError('bounds must be two ascending numbers between 0 and 100');
}

/** Zone of an RSI value; the bounds themselves are oversold and overbought. Null for values outside 0 to 100. */
export function rsiZone(
  value: number | null | undefined,
  bounds: RsiBounds = DEFAULT_RSI_BOUNDS,
): RsiZone | null {
  checkRsiBounds(bounds);
  const clean = cleanSentiment(value);
  if (clean === null) return null;
  return clean <= bounds[0] ? 'oversold' : clean >= bounds[1] ? 'overbought' : 'neutral';
}

/** RSI after each price from the `period`th change on. */
function rsiReadings(prices: readonly DailyReading[], period: number): DailyReading[] {
  const result: DailyReading[] = [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < prices.length; i++) {
    const change = prices[i]![1] - prices[i - 1]![1];
    // A plain average of the first changes; then each new change counts for one part in `period`.
    const keep = i <= period ? 1 : (period - 1) / period;
    const share = 1 / period;
    gain = gain * keep + Math.max(change, 0) * share;
    loss = loss * keep + Math.max(-change, 0) * share;
    // A price that never moved is neither bought nor sold too much.
    if (i >= period)
      result.push([prices[i]![0], gain + loss > 0 ? (100 * gain) / (gain + loss) : 50]);
  }
  return result;
}

/**
 * The relative strength index (RSI) of each asset and their average over time. The last price of each time step
 * counts; a value stays in use for up to four days without prices (a week with weekly steps). Assets with too
 * few prices or without a recent one are left out.
 */
export function marketRsi(
  assets: readonly MarketRsiAsset[],
  options: MarketRsiOptions = {},
): MarketRsi {
  const { interval = DAY_MS, weight = 'equal', bounds = DEFAULT_RSI_BOUNDS } = options;
  const period = wholeNumber('period', options.period ?? 14, 1000);
  if (!(interval >= MINUTE_MS && interval <= WEEK_MS))
    throw new OverviewError('interval must be from one minute to one week, in milliseconds');
  if (weight !== 'equal' && weight !== 'marketCap')
    throw new OverviewError("weight must be 'equal' or 'marketCap'");
  checkRsiBounds(bounds);
  const gap = Math.max(1, Math.floor((MAX_GAP_DAYS * DAY_MS) / interval));
  const steps = { length: interval, origin: MONDAY };
  const used = usedAssets(assets, options.exclude).map((asset) => {
    const values = rsiReadings(dailyReadings(asset.data, true, steps), period);
    const caps = dailyReadings(asset.marketCap ?? [], true, steps);
    return {
      asset,
      values,
      rsiAt: dailyLookup(values, gap),
      capAt: dailyLookup(caps, gap),
    };
  });
  const times = daysOf(used.map((u) => u.values));
  const timeOf = (step: number) => MONDAY + step * interval;
  const points = times.flatMap((step): MarketRsiPoint[] => {
    let sum = 0;
    let weights = 0;
    let count = 0;
    for (const { rsiAt, capAt } of used) {
      const rsi = rsiAt(step);
      const w = weight === 'equal' ? 1 : capAt(step);
      if (rsi === null || w === null) continue;
      sum += rsi * w;
      weights += w;
      count++;
    }
    const value = cleanSentiment(sum / weights);
    return value === null ? [] : [{ time: timeOf(step), value, count }];
  });
  const newest = times.at(-1);
  if (newest === undefined) return { average: null, assets: [], points: [] };
  return {
    average: points.at(-1)?.time === timeOf(newest) ? points.at(-1)!.value : null,
    assets: used.flatMap(({ asset, values, rsiAt, capAt }): MarketRsiValue[] => {
      const rsi = rsiAt(newest);
      if (rsi === null) return [];
      return [
        {
          symbol: asset.symbol,
          ...(asset.name === undefined ? {} : { name: asset.name }),
          rsi,
          previous: values.at(-2)?.[1] ?? null,
          zone: rsiZone(rsi, bounds)!,
          marketCap: capAt(newest),
          time: timeOf(values.at(-1)![0]),
        },
      ];
    }),
    points,
  };
}
