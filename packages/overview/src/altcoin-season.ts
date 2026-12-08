import type { PriceSeries } from './correlation.js';
import { MAX_DAYS, dailyLookup, dailyReadings } from './daily.js';
import { OverviewError, wholeNumber } from './errors.js';
import { cleanSentiment } from './sentiment.js';
import { DAY_MS } from './ticks.js';

/** An asset and its prices, supplied by the application. */
export interface SeasonAsset {
  /** Unique symbol. */
  readonly symbol: string;
  /** Prices (points, or bars by their close) in any order, all assets in the same currency. */
  readonly data: PriceSeries;
  /**
   * Market cap that ranks the asset: one number for every day, or a history of which the last value up to each
   * day counts. Without any market caps, the order of the list is the ranking.
   */
  readonly marketCap?: number | readonly { readonly time: number; readonly value: number }[];
}

/** What a value of the index is called: below, between or above the two bounds. */
export type AltcoinSeason = 'bitcoin' | 'neutral' | 'altcoin';

/** The highest value of bitcoin season and the lowest of altcoin season. */
export type AltcoinSeasonBounds = readonly [bitcoin: number, altcoin: number];

/** 25 or less is bitcoin season, 75 or more altcoin season. */
export const DEFAULT_ALTCOIN_SEASON_BOUNDS: AltcoinSeasonBounds = [25, 75];

export interface AltcoinSeasonOptions {
  /** Symbols to leave out, e.g. stablecoins and wrapped tokens (upper and lower case are the same). */
  readonly exclude?: readonly string[];
  /** How many of the largest remaining assets to look at (1 to 1,000, default 100). */
  readonly topN?: number;
  /** Days over which the price changes are compared (1 to 3,650, default 90). */
  readonly windowDays?: number;
  /**
   * Assets with a price change that a day needs to get a value (1 to `topN`, default half of `topN`, or half of
   * the assets if there are fewer).
   */
  readonly minAssets?: number;
  /** Where the seasons start (default 25 and 75). */
  readonly bounds?: AltcoinSeasonBounds;
}

/** One day of an altcoin season index. */
export interface AltcoinSeasonPoint {
  /** Start of the UTC day, in milliseconds. */
  readonly time: number;
  /** Percentage of the compared assets that did better than the benchmark (0 to 100). */
  readonly value: number;
  readonly season: AltcoinSeason;
  /** Assets that did better than the benchmark. */
  readonly beating: number;
  /** Assets of the top N with a price on the day and one at the start of its window. */
  readonly compared: number;
  /** Change of the benchmark over the window, in percent. */
  readonly benchmarkChange: number;
}

/** Change of one asset over the window. */
export interface AltcoinSeasonReturn {
  readonly symbol: string;
  /** Percent. */
  readonly change: number;
  /** Did better than the benchmark. */
  readonly beats: boolean;
}

/** The newest value of the index with the changes behind it. */
export interface AltcoinSeasonReturns extends AltcoinSeasonPoint {
  /** The compared assets, best first. */
  readonly assets: readonly AltcoinSeasonReturn[];
}

const MAX_ASSETS = 1000;
const MAX_WINDOW = 3650;
/** Rounding noise: an asset that moves exactly like the benchmark does not beat it. */
const NOISE = 1e-9;

/** Throws unless the bounds are two ascending numbers from 0 to 100. */
export function checkSeasonBounds(bounds: AltcoinSeasonBounds): void {
  const [bitcoin, altcoin] = bounds;
  if (!(bitcoin >= 0 && altcoin > bitcoin && altcoin <= 100))
    throw new OverviewError('bounds must be two ascending numbers from 0 to 100');
}

/** Season of an index value; null for values that are missing or outside 0 to 100. */
export function altcoinSeason(
  value: number | null | undefined,
  bounds: AltcoinSeasonBounds = DEFAULT_ALTCOIN_SEASON_BOUNDS,
): AltcoinSeason | null {
  checkSeasonBounds(bounds);
  const clean = cleanSentiment(value);
  if (clean === null) return null;
  return clean >= bounds[1] ? 'altcoin' : clean <= bounds[0] ? 'bitcoin' : 'neutral';
}

/** Checks the input; returns the benchmark's days and what each day's value is made of. */
function comparer(
  assets: readonly SeasonAsset[],
  benchmark: SeasonAsset,
  options: AltcoinSeasonOptions,
): { readonly days: readonly number[]; on(day: number): AltcoinSeasonReturns | null } {
  const topN = wholeNumber('topN', options.topN ?? 100, MAX_ASSETS);
  const window = wholeNumber('windowDays', options.windowDays ?? 90, MAX_WINDOW);
  const bounds = options.bounds ?? DEFAULT_ALTCOIN_SEASON_BOUNDS;
  checkSeasonBounds(bounds);
  if (assets.length > MAX_ASSETS)
    throw new OverviewError(`an altcoin season index takes at most ${MAX_ASSETS} assets`);
  if (new Set(assets.map((a) => a.symbol)).size !== assets.length)
    throw new OverviewError('every asset needs its own symbol');
  const left = new Set([benchmark.symbol, ...(options.exclude ?? [])].map((s) => s.toUpperCase()));
  const used = assets.filter((a) => !left.has(a.symbol.toUpperCase()));
  const minAssets =
    options.minAssets === undefined
      ? Math.max(1, Math.ceil(Math.min(topN, used.length) / 2))
      : wholeNumber('minAssets', options.minAssets, topN);

  const base = dailyReadings(benchmark.data, true);
  /** Price on a day over the price at the start of its window. */
  const growth = (readings: typeof base) => {
    const now = dailyLookup(readings);
    const then = dailyLookup(readings);
    return (day: number) => {
      const price = now(day);
      const start = then(day - window);
      return { listed: price !== null, ratio: price && start ? price / start : null };
    };
  };
  const baseGrowth = growth(base);
  const ranked = used.map(({ symbol, data, marketCap }, index) => ({
    symbol,
    index,
    growth: growth(dailyReadings(data, true)),
    // A market cap only ranks the asset, so an old one is better than none.
    capOn: Array.isArray(marketCap) ? dailyLookup(dailyReadings(marketCap, true), Infinity) : null,
    cap: typeof marketCap === 'number' && marketCap > 0 ? marketCap : -1,
  }));
  const rank = () =>
    ranked.sort((a, b) => (a.cap === b.cap ? a.index - b.index : b.cap > a.cap ? 1 : -1));
  const moving = ranked.some((a) => a.capOn);
  rank();

  return {
    days: base.map(([day]) => day),
    on(day) {
      const { ratio: baseRatio } = baseGrowth(day);
      if (baseRatio === null) return null;
      if (moving) {
        for (const a of ranked) if (a.capOn) a.cap = a.capOn(day) ?? -1;
        // Nearly sorted from the day before, which sorts quickly.
        rank();
      }
      const changes: AltcoinSeasonReturn[] = [];
      let taken = 0;
      for (const a of ranked) {
        if (taken === topN) break;
        const { listed, ratio } = a.growth(day);
        if (!listed) continue;
        taken++;
        if (ratio === null) continue;
        const beats = ratio > baseRatio * (1 + NOISE);
        changes.push({ symbol: a.symbol, change: (ratio - 1) * 100, beats });
      }
      if (changes.length < minAssets) return null;
      const beating = changes.filter((c) => c.beats).length;
      const value = (100 * beating) / changes.length;
      return {
        time: day * DAY_MS,
        value,
        season: altcoinSeason(value, bounds)!,
        beating,
        compared: changes.length,
        benchmarkChange: (baseRatio - 1) * 100,
        assets: changes,
      };
    },
  };
}

/**
 * A daily 0 to 100 index of how many large assets do better than a benchmark (e.g. bitcoin).
 *
 * For each UTC day with a benchmark price, the `topN` largest assets that have a price (the benchmark and the
 * excluded symbols left out) are compared with the benchmark by their price change over `windowDays`. The value
 * is the percentage of them that gained more, or lost less. Assets younger than the window are not compared.
 * Days with too few assets to compare get no point.
 */
export function altcoinSeasonIndex(
  assets: readonly SeasonAsset[],
  benchmark: SeasonAsset,
  options: AltcoinSeasonOptions = {},
): AltcoinSeasonPoint[] {
  const { days, on } = comparer(assets, benchmark, options);
  const result: AltcoinSeasonPoint[] = [];
  for (const day of days.slice(-MAX_DAYS)) {
    const found = on(day);
    if (!found) continue;
    const { assets: _, ...point } = found;
    result.push(point);
  }
  return result;
}

/** The newest point of `altcoinSeasonIndex` with the change of each compared asset; null without a point. */
export function altcoinSeasonReturns(
  assets: readonly SeasonAsset[],
  benchmark: SeasonAsset,
  options: AltcoinSeasonOptions = {},
): AltcoinSeasonReturns | null {
  const { days, on } = comparer(assets, benchmark, options);
  for (let i = days.length - 1; i >= 0; i--) {
    const found = on(days[i]!);
    if (found) return { ...found, assets: [...found.assets].sort((a, b) => b.change - a.change) };
  }
  return null;
}
