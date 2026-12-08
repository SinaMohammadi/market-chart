import type { PriceSeries } from './correlation.js';
import { MAX_DAYS, MAX_GAP_DAYS, dailyLookup, dailyReadings } from './daily.js';
import { OverviewError, wholeNumber } from './errors.js';
import { DAY_MS } from './ticks.js';

/** An asset and its market cap over time, supplied by the application. */
export interface DominanceAsset {
  /** Unique symbol. */
  readonly symbol: string;
  /** Shown in the cards. */
  readonly name?: string;
  /** Its colour in the views: `#rgb`, `#rrggbb` or `rgb()`. */
  readonly color?: string;
  /** Market caps in any order, all assets in the same currency. */
  readonly marketCap: PriceSeries;
}

export interface DominanceOptions {
  /** How many of the assets that are largest on the newest day get a share of their own (1 to 20, default 5). */
  readonly top?: number;
  /** Give these symbols (at most 20) a share of their own instead, in this order. */
  readonly symbols?: readonly string[];
  /** Symbols to leave out, e.g. stablecoins (upper and lower case are the same). */
  readonly exclude?: readonly string[];
  /** Market cap of the whole market over time. Default: the sum of the assets. */
  readonly total?: PriceSeries;
}

/** Shares of one day. */
export interface DominancePoint {
  /** Start of the UTC day, in milliseconds. */
  readonly time: number;
  /** Market cap of the whole market. */
  readonly total: number;
  /** Percent of the total, one for each of `assets`. */
  readonly shares: readonly number[];
  /** Percent of the total that belongs to everything else. */
  readonly others: number;
}

export interface MarketDominance {
  /** The assets with a share of their own. */
  readonly assets: readonly Omit<DominanceAsset, 'marketCap'>[];
  /** One point for each UTC day, oldest first. */
  readonly points: readonly DominancePoint[];
}

/** Part of the market on one day. */
export interface DominanceSlice {
  readonly marketCap: number;
  /** Percent of the total. */
  readonly share: number;
  /** Change of the share over `changeDays`, in percentage points; null when there is no day to compare with. */
  readonly change: number | null;
}

export interface DominanceSnapshot {
  readonly time: number;
  readonly total: number;
  readonly changeDays: number;
  readonly assets: readonly (Omit<DominanceAsset, 'marketCap'> & DominanceSlice)[];
  readonly others: DominanceSlice;
}

const MAX_ASSETS = 1000;
/** Most assets with a share of their own. */
export const MAX_NAMED = 20;

/**
 * Share of the largest assets in the market cap of the whole market, for each UTC day.
 *
 * The last market cap of a day counts and stays in use for up to four days without one; before its first and
 * after its last one an asset has no share. Whatever the named assets leave of the total belongs to the others.
 */
export function marketDominance(
  assets: readonly DominanceAsset[],
  options: DominanceOptions = {},
): MarketDominance {
  const top = wholeNumber('top', options.top ?? 5, MAX_NAMED);
  if ((options.symbols?.length ?? 0) > MAX_NAMED)
    throw new OverviewError(`at most ${MAX_NAMED} symbols`);
  if (assets.length > MAX_ASSETS)
    throw new OverviewError(`market dominance takes at most ${MAX_ASSETS} assets`);
  if (new Set(assets.map((a) => a.symbol)).size !== assets.length)
    throw new OverviewError('every asset needs its own symbol');
  const excluded = new Set(options.exclude?.map((s) => s.toUpperCase()));
  const used = assets
    .filter((a) => !excluded.has(a.symbol.toUpperCase()))
    .map((asset) => {
      const readings = dailyReadings(asset.marketCap, true);
      const lookup = dailyLookup(readings);
      return { asset, readings, capOn: (day: number) => lookup(day) ?? 0 };
    });
  const totals = options.total && dailyReadings(options.total, true);
  const known = totals ? [totals] : used.map((u) => u.readings);
  const days = [...new Set(known.flatMap((readings) => readings.map(([day]) => day)))]
    .sort((a, b) => a - b)
    .slice(-MAX_DAYS);
  const last = days.at(-1);
  if (last === undefined) return { assets: [], points: [] };

  const wanted = options.symbols?.map((s) => s.toUpperCase());
  const named = wanted
    ? [...new Set(wanted)].flatMap(
        (s) => used.find((u) => u.asset.symbol.toUpperCase() === s) ?? [],
      )
    : used
        .map((u) => ({ u, cap: u.capOn(last) }))
        .sort((a, b) => b.cap - a.cap)
        .slice(0, top)
        .map(({ u }) => u);
  const totalOn = totals && dailyLookup(totals);
  const rest = totalOn ? [] : used.filter((u) => !named.includes(u));
  const points = days.flatMap((day): DominancePoint[] => {
    const caps = named.map((u) => u.capOn(day));
    const sum = caps.reduce((a, b) => a + b, 0);
    const other = totalOn
      ? Math.max(0, (totalOn(day) ?? 0) - sum)
      : rest.reduce((a, u) => a + u.capOn(day), 0);
    const total = sum + other;
    if (!(total > 0 && Number.isFinite(total))) return [];
    const shares = caps.map((cap) => (100 * cap) / total);
    return [{ time: day * DAY_MS, total, shares, others: (100 * other) / total }];
  });
  return { assets: named.map(({ asset: { marketCap: _, ...asset } }) => asset), points };
}

/**
 * The shares of the newest day (or the last one up to `time`) with their change over `changeDays` (1 to 3,650,
 * default 30); null without a day.
 */
export function dominanceSnapshot(
  data: MarketDominance,
  options: { readonly time?: number; readonly changeDays?: number } = {},
): DominanceSnapshot | null {
  const changeDays = wholeNumber('changeDays', options.changeDays ?? 30, 3650);
  const upTo = (time: number) => data.points.filter((p) => p.time <= time).at(-1);
  const now = upTo(options.time ?? Infinity);
  if (!now) return null;
  const start = now.time - changeDays * DAY_MS;
  const found = upTo(start);
  const before = found && found.time >= start - MAX_GAP_DAYS * DAY_MS ? found : null;
  const slice = (share: number, earlier: number | undefined): DominanceSlice => ({
    marketCap: (share * now.total) / 100,
    share,
    change: earlier === undefined ? null : share - earlier,
  });
  return {
    time: now.time,
    total: now.total,
    changeDays,
    assets: data.assets.map((a, i) => ({ ...a, ...slice(now.shares[i]!, before?.shares[i]) })),
    others: slice(now.others, before?.others),
  };
}
