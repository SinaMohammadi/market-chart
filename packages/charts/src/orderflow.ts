import type { HistogramPoint, OhlcBar } from '@market-chart/core';
import type { FootprintBar, FootprintLevel, Trade } from './types.js';
import { assertPositive, assertSorted } from './types.js';

export interface FootprintOptions {
  /** Bar length in ms (e.g. 60_000 for one-minute bars). Bars start at multiples of it (UTC). */
  readonly interval: number;
  /** Price bucket of a footprint level. */
  readonly tickSize: number;
}

/** Aggregates trades into footprint bars: OHLC, volume, delta and bid/ask volume per price level. */
export function aggregateFootprint(
  trades: readonly Trade[],
  options: FootprintOptions,
): FootprintBar[] {
  assertPositive(options.interval, 'interval');
  assertPositive(options.tickSize, 'tickSize');
  assertSorted(trades, 'trades');
  const out: FootprintBar[] = [];
  let start = Number.NaN;
  let open = 0;
  let high = 0;
  let low = 0;
  let close = 0;
  let volume = 0;
  let delta = 0;
  let levels = new Map<number, { bid: number; ask: number }>();
  const flush = (): void => {
    if (Number.isNaN(start)) return;
    const list: FootprintLevel[] = [...levels.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([k, v]) => ({
        price: Number((k * options.tickSize).toFixed(10)),
        bid: v.bid,
        ask: v.ask,
      }));
    out.push({ time: start, open, high, low, close, volume, delta, levels: list });
  };
  for (const t of trades) {
    const barStart = Math.floor(t.time / options.interval) * options.interval;
    if (barStart !== start) {
      flush();
      start = barStart;
      open = high = low = t.price;
      volume = 0;
      delta = 0;
      levels = new Map();
    }
    high = Math.max(high, t.price);
    low = Math.min(low, t.price);
    close = t.price;
    volume += t.size;
    delta += t.side === 'buy' ? t.size : -t.size;
    const key = Math.round(t.price / options.tickSize);
    const level = levels.get(key) ?? { bid: 0, ask: 0 };
    if (t.side === 'buy') level.ask += t.size;
    else level.bid += t.size;
    levels.set(key, level);
  }
  flush();
  return out;
}

/**
 * Cumulative volume delta as candles: open = CVD before the bar, close = after it, high/low = intrabar
 * extremes of the running CVD. Exact, because it is computed trade by trade.
 */
export function cumulativeVolumeDelta(
  trades: readonly Trade[],
  options: { readonly interval: number },
): OhlcBar[] {
  assertPositive(options.interval, 'interval');
  assertSorted(trades, 'trades');
  const out: OhlcBar[] = [];
  let cvd = 0;
  let current: { time: number; open: number; high: number; low: number; close: number } | null =
    null;
  for (const t of trades) {
    const barStart = Math.floor(t.time / options.interval) * options.interval;
    if (!current || current.time !== barStart) {
      if (current) out.push(current);
      current = { time: barStart, open: cvd, high: cvd, low: cvd, close: cvd };
    }
    cvd += t.side === 'buy' ? t.size : -t.size;
    current.high = Math.max(current.high, cvd);
    current.low = Math.min(current.low, cvd);
    current.close = cvd;
  }
  if (current) out.push(current);
  return out;
}

/**
 * Buy and sell volume per bar for volume-delta indicators: pass it to `IndicatorManager.setVolumeDelta` from
 * `@market-chart/indicators` (the CVD indicator then uses trades instead of estimates).
 */
export interface VolumeDeltaFromTrades {
  /** Buy and sell volume of the bar that opens at `time`, or null without trades in it. */
  at(time: number): { readonly buy: number; readonly sell: number } | null;
  /** Adds a live trade (bars are found by time, so trades may arrive in any order). */
  push(trade: Trade): void;
  /** Adds older trades (history); call `setVolumeDelta` again afterwards to recompute. */
  add(trades: readonly Trade[]): void;
  /** Number of bars with trades. */
  readonly size: number;
}

/**
 * Per-bar buy/sell volume from trades, bucketed like the chart's bars: `interval` in ms from 00:00 UTC, or
 * `barTime` to map a trade time to its bar's time when bars follow another grid.
 *
 * ```ts
 * const delta = volumeDeltaFromTrades(trades, { interval: 60_000 });
 * indicators.setVolumeDelta(delta);
 * indicators.add('cvd', candles);
 * socket.on('trade', (t) => { delta.push(t); candles.update(barWith(t)); });
 * ```
 */
export function volumeDeltaFromTrades(
  trades: readonly Trade[],
  options: { readonly interval: number; readonly barTime?: (time: number) => number },
): VolumeDeltaFromTrades {
  assertPositive(options.interval, 'interval');
  const interval = options.interval;
  const barTime = options.barTime ?? ((time: number) => Math.floor(time / interval) * interval);
  const bars = new Map<number, { buy: number; sell: number }>();
  const push = (t: Trade): void => {
    // Trades come from the network: ignore malformed ones rather than poisoning the sums.
    if (!Number.isFinite(t.time) || !Number.isFinite(t.size) || t.size < 0) return;
    if (t.side !== 'buy' && t.side !== 'sell') return;
    const key = barTime(t.time);
    if (!Number.isFinite(key)) return;
    let bar = bars.get(key);
    if (!bar) bars.set(key, (bar = { buy: 0, sell: 0 }));
    if (t.side === 'buy') bar.buy += t.size;
    else bar.sell += t.size;
  };
  for (const t of trades) push(t);
  return {
    at: (time) => {
      const bar = bars.get(time);
      return bar ? { buy: bar.buy, sell: bar.sell } : null;
    },
    push,
    add: (more) => {
      for (const t of more) push(t);
    },
    get size() {
      return bars.size;
    },
  };
}

/** Per-bar buy/sell volume from footprint bars (their volume and delta), for `setVolumeDelta`. */
export function volumeDeltaFromFootprint(bars: readonly FootprintBar[]): {
  at(time: number): { readonly buy: number; readonly sell: number } | null;
} {
  const byTime = new Map<number, { buy: number; sell: number }>();
  for (const b of bars) {
    // volume = buy + sell and delta = buy − sell.
    if (!Number.isFinite(b.volume) || !Number.isFinite(b.delta)) continue;
    byTime.set(b.time, { buy: (b.volume + b.delta) / 2, sell: (b.volume - b.delta) / 2 });
  }
  return { at: (time) => byTime.get(time) ?? null };
}

/** Delta per bar as histogram points coloured by sign. */
export function deltaHistogram(
  bars: readonly FootprintBar[],
  upColor = 'rgba(38, 166, 154, 0.8)',
  downColor = 'rgba(239, 83, 80, 0.8)',
): HistogramPoint[] {
  return bars.map((b) => ({
    time: b.time,
    value: b.delta,
    color: b.delta >= 0 ? upColor : downColor,
  }));
}
