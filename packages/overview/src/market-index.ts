import type { PriceSeries } from './correlation.js';
import { MAX_DAYS, dailyLookup, dailyReadings } from './daily.js';
import type { DailyReading } from './daily.js';
import { OverviewError, wholeNumber } from './errors.js';
import { DAY_MS } from './ticks.js';

/** An asset with its market cap and volume over time, supplied by the application. */
export interface TotalMarketAsset {
  /** Unique symbol. */
  readonly symbol: string;
  /** Market caps in any order, all assets in the same currency. */
  readonly marketCap: PriceSeries;
  /** One volume for each day, in the same currency. */
  readonly volume?: PriceSeries;
}

/** The whole market on one day. */
export interface TotalMarketPoint {
  /** Start of the UTC day, in milliseconds. */
  readonly time: number;
  /** Market cap of all assets. */
  readonly value: number;
  /** Volume of the assets that have one that day, or null. */
  readonly volume: number | null;
}

/** An asset with its prices and market cap over time, supplied by the application. */
export interface IndexAsset {
  /** Unique symbol. */
  readonly symbol: string;
  readonly name?: string;
  /** Prices (points, or bars by their close) in any order, all assets in the same currency. */
  readonly data: PriceSeries;
  /** Market caps over time: they choose and weight the assets on each rebalancing day. */
  readonly marketCap: PriceSeries;
}

/** When an index chooses and weights its assets again: at the start of a UTC period, on your own dates, or never. */
export type IndexRebalance =
  'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'never' | readonly number[];

export interface IndexOptions {
  /** How many of the largest assets the index follows (1 to 1,000, default 10). */
  readonly top?: number;
  /** Symbols to leave out, e.g. stablecoins and wrapped tokens (upper and lower case are the same). */
  readonly exclude?: readonly string[];
  /** Default `monthly`. Your own dates are UTC milliseconds (at most 5,000); a day without prices moves to the next. */
  readonly rebalance?: IndexRebalance;
  /** Value of the first day (default 100). */
  readonly base?: number;
  /** First day, as UTC milliseconds (default: the first one with a price and a market cap). */
  readonly start?: number;
  /** Highest weight of one asset on a rebalancing day in percent (more than 0, up to 100; default 100). */
  readonly maxWeight?: number;
}

export interface IndexMember {
  readonly symbol: string;
  readonly name?: string;
  /** Percent of the index. */
  readonly weight: number;
}

export interface IndexRebalancing {
  /** Start of the UTC day after whose prices the new weights count. */
  readonly time: number;
  /** The assets from then on, largest weight first. */
  readonly members: readonly IndexMember[];
  /** Symbols that were not in the index before. */
  readonly added: readonly string[];
  /** Symbols that are no longer in it. */
  readonly removed: readonly string[];
}

export interface MarketIndexResult {
  /** One value for each UTC day, oldest first. */
  readonly points: readonly { readonly time: number; readonly value: number }[];
  /** The first day and every rebalancing day. */
  readonly rebalances: readonly IndexRebalancing[];
  /** The assets with their weights on the newest day, largest first. */
  readonly members: readonly IndexMember[];
}

const MAX_ASSETS = 1000;
const MAX_DATES = 5000;

/** Checks the assets and leaves out the excluded ones. */
export function usedAssets<A extends { readonly symbol: string }>(
  assets: readonly A[],
  exclude: readonly string[] = [],
): A[] {
  if (assets.length > MAX_ASSETS) throw new OverviewError(`at most ${MAX_ASSETS} assets`);
  if (new Set(assets.map((a) => a.symbol)).size !== assets.length)
    throw new OverviewError('every asset needs its own symbol');
  const left = new Set(exclude.map((s) => s.toUpperCase()));
  return assets.filter((a) => !left.has(a.symbol.toUpperCase()));
}

/** Days with a reading in any of the series, ascending, the newest 20,000. */
export function daysOf(series: readonly (readonly DailyReading[])[]): number[] {
  return [...new Set(series.flatMap((readings) => readings.map(([day]) => day)))]
    .sort((a, b) => a - b)
    .slice(-MAX_DAYS);
}

/**
 * Market cap and volume of all assets together, for each UTC day with a market cap. The last market cap of a day
 * counts and stays in use for up to four days without one; volumes are never carried over.
 */
export function totalMarket(
  assets: readonly TotalMarketAsset[],
  options: { readonly exclude?: readonly string[] } = {},
): TotalMarketPoint[] {
  const used = usedAssets(assets, options.exclude).map(({ marketCap, volume }) => ({
    caps: dailyReadings(marketCap, true),
    volumes: new Map(dailyReadings(volume ?? [], true)),
  }));
  const lookups = used.map((u) => ({ capOn: dailyLookup(u.caps), volumes: u.volumes }));
  return daysOf(used.map((u) => u.caps)).flatMap((day) => {
    let value = 0;
    let volume: number | null = null;
    for (const { capOn, volumes } of lookups) {
      value += capOn(day) ?? 0;
      const traded = volumes.get(day);
      if (traded !== undefined) volume = (volume ?? 0) + traded;
    }
    return Number.isFinite(value) ? [{ time: day * DAY_MS, value, volume }] : [];
  });
}

/** Whether a rebalancing is due on `day` when the last day before it was `before`. */
function schedule(rebalance: IndexRebalance): (before: number, day: number) => boolean {
  if (typeof rebalance !== 'string') {
    if (!(rebalance.length <= MAX_DATES && rebalance.every((t) => Math.abs(t) <= 8.64e15)))
      throw new OverviewError(`rebalance must be a period or at most ${MAX_DATES} valid dates`);
    const dates = rebalance.map((t) => Math.floor(t / DAY_MS));
    return (before, day) => dates.some((d) => d > before && d <= day);
  }
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[rebalance as 'monthly'];
  const monthOf = (day: number) => {
    const date = new Date(day * DAY_MS);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
  };
  const period =
    rebalance === 'never'
      ? () => 0
      : rebalance === 'weekly'
        ? // Day 4 of 1970 was a Monday.
          (day: number) => Math.floor((day + 3) / 7)
        : months
          ? (day: number) => Math.floor(monthOf(day) / months)
          : null;
  if (!period)
    throw new OverviewError(
      'rebalance must be weekly, monthly, quarterly, yearly, never or a list of dates',
    );
  return (before, day) => period(before) !== period(day);
}

/** Shares (0 to 1) by market cap, none above `max`: what is cut off goes to the others by their size. */
function weigh(caps: readonly number[], max: number): number[] {
  // With fewer assets than the limit needs, equal weights come closest.
  const limit = Math.max(max, 1 / caps.length);
  const cut = new Set<number>();
  for (;;) {
    const free = caps.reduce((sum, cap, i) => (cut.has(i) ? sum : sum + cap), 0);
    const left = 1 - cut.size * limit;
    const weights = caps.map((cap, i) => (cut.has(i) ? limit : (cap / free) * left));
    const over = weights.flatMap((w, i) => (!cut.has(i) && w > limit + 1e-12 ? [i] : []));
    if (!over.length) return weights;
    for (const i of over) cut.add(i);
  }
}

/**
 * A daily index of the largest assets, weighted by their market cap.
 *
 * On the first day and on every rebalancing day the `top` assets with the largest market caps are chosen and
 * weighted by them, at that day's prices; until the next one the index holds the same amount of each, so the
 * weights drift with the prices. An asset that stops having prices keeps its last one until then. For display
 * and analysis only: not a licensed or administered benchmark.
 */
export function indexOf(
  assets: readonly IndexAsset[],
  options: IndexOptions = {},
): MarketIndexResult {
  const top = wholeNumber('top', options.top ?? 10, MAX_ASSETS);
  const { base = 100, maxWeight = 100, start = -Infinity } = options;
  if (!(base > 0 && Number.isFinite(base)))
    throw new OverviewError('base must be a positive number');
  if (!(maxWeight > 0 && maxWeight <= 100))
    throw new OverviewError('maxWeight must be a number above 0, up to 100');
  if (Number.isNaN(start)) throw new OverviewError('start must be a time in milliseconds');
  const due = schedule(options.rebalance ?? 'monthly');
  const used = usedAssets(assets, options.exclude).map((asset) => {
    const prices = dailyReadings(asset.data, true);
    return {
      asset,
      prices,
      listedOn: dailyLookup(prices),
      priceOn: dailyLookup(prices, Infinity),
      capOn: dailyLookup(dailyReadings(asset.marketCap, true)),
    };
  });
  type Used = (typeof used)[number];
  let holdings: { readonly of: Used; readonly units: number }[] = [];
  const worth = (day: number) => holdings.map((h) => h.units * h.of.priceOn(day)!);
  const membersOn = (day: number): IndexMember[] => {
    const values = worth(day);
    const total = values.reduce((a, b) => a + b, 0);
    return holdings
      .map(({ of: { asset } }, i) => ({
        symbol: asset.symbol,
        ...(asset.name === undefined ? {} : { name: asset.name }),
        weight: (100 * values[i]!) / total,
      }))
      .sort((a, b) => b.weight - a.weight);
  };

  const points: { time: number; value: number }[] = [];
  const rebalances: IndexRebalancing[] = [];
  let before: number | null = null;
  for (const day of daysOf(used.map((u) => u.prices))) {
    if (day < Math.floor(start / DAY_MS)) continue;
    const value = holdings.length ? worth(day).reduce((a, b) => a + b, 0) : base;
    if (before === null || due(before, day)) {
      const chosen = used
        .flatMap((of) => {
          const price = of.listedOn(day);
          const cap = of.capOn(day);
          return price && cap ? [{ of, price, cap }] : [];
        })
        .sort((a, b) => b.cap - a.cap)
        .slice(0, top);
      if (chosen.length) {
        const old = holdings.map((h) => h.of.asset.symbol);
        const weights = weigh(
          chosen.map((c) => c.cap),
          maxWeight / 100,
        );
        holdings = chosen.map(({ of, price }, i) => ({ of, units: (value * weights[i]!) / price }));
        const now = chosen.map((c) => c.of.asset.symbol);
        rebalances.push({
          time: day * DAY_MS,
          members: membersOn(day),
          added: now.filter((s) => !old.includes(s)),
          removed: old.filter((s) => !now.includes(s)),
        });
      }
    }
    if (!holdings.length) continue;
    points.push({ time: day * DAY_MS, value });
    before = day;
  }
  return { points, rebalances, members: before === null ? [] : membersOn(before) };
}
