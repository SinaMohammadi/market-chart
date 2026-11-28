/**
 * A SIMULATED market for the overview examples: invented symbols in invented sectors, prices from seeded
 * random walks, sizes from the seed. None of it is real market data.
 */
import type { OhlcBar } from '@market-chart/core';
import { DAY, createRandom, generateBars, generateOrderBooks } from '@market-chart/testing';
import type { HeatMapItem, MarketMapItem } from '@market-chart/overview';

export const SECTORS = [
  'Technology',
  'Finance',
  'Energy',
  'Health',
  'Industry',
  'Consumer',
] as const;

export interface SimulatedStock {
  readonly symbol: string;
  readonly name: string;
  readonly sector: (typeof SECTORS)[number];
  readonly bars: readonly OhlcBar[];
  /** Synthetic "market cap". */
  readonly size: number;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const SIMULATED_STOCKS: readonly SimulatedStock[] = (() => {
  const random = createRandom(2026);
  const out: SimulatedStock[] = [];
  for (let i = 0; i < 48; i++) {
    // The last two letters encode the index, so every code is unique.
    const code = `${LETTERS[(i * 7 + 3) % 26]!}${LETTERS[Math.floor(i / 26)]!}${LETTERS[i % 26]!}`;
    const sector = SECTORS[i % SECTORS.length]!;
    out.push({
      symbol: `SYN:${code}`,
      name: `${code} ${sector} (synthetic)`,
      sector,
      bars: generateBars({
        count: 260,
        interval: DAY,
        startPrice: 20 + random() * 400,
        volatility: 0.01 + random() * 0.02,
        seed: 100 + i,
      }),
      // A few large, many small: like a real index, but invented.
      size: Math.round(5e9 * Math.exp(random() * 4.5)),
    });
  }
  return out;
})();

/** Change of the last bar against the one before, in percent. */
export function lastChange(bars: readonly OhlcBar[], back = 1): number {
  const last = bars[bars.length - 1]!.close;
  const before = bars[bars.length - 1 - back]!.close;
  return ((last - before) / before) * 100;
}

export const marketMapItems = (back = 1): MarketMapItem[] =>
  SIMULATED_STOCKS.map((s) => ({
    symbol: s.symbol,
    name: s.name,
    group: s.sector,
    size: s.size,
    change: lastChange(s.bars, back),
  }));

export const heatMapItems = (back = 1): HeatMapItem[] =>
  SIMULATED_STOCKS.slice(0, 24).map((s) => ({
    symbol: s.symbol,
    group: s.sector,
    change: lastChange(s.bars, back),
    value: s.bars[s.bars.length - 1]!.close,
  }));

/** A simulated order book around `mid`, different for each `step`. */
export function simulatedBook(mid: number, step: number) {
  return generateOrderBooks([{ time: step, price: mid }], {
    levels: 30,
    tickSize: 0.05,
    baseSize: 12,
    seed: 7 + step,
  })[0]!;
}
