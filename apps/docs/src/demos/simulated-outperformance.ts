/**
 * SIMULATED assets for the outperformance examples: seeded random walks around an invented benchmark, with a
 * slow swing that favours the benchmark or the others. None of them is a real asset.
 */
import { DAY, createRandom } from '@market-chart/testing';
import type { OutperformanceAsset } from '@market-chart/overview';

const DAYS = 900;
const START = Date.UTC(2026, 11, 5) - (DAYS - 1) * DAY;
const random = createRandom(17);
/** A random number around 0, from -1 to 1. */
const noise = () => random() + random() - 1;

/** Daily moves shared by all assets, and what the others gain on top of them. */
const MARKET = Array.from({ length: DAYS }, () => noise() * 0.04);
let swing = 0;
const ROTATION = MARKET.map(() => (swing += swing * -0.03 + noise() * 0.0022));

function prices(start: number, move: (day: number) => number) {
  let price = start;
  return MARKET.map((_, i) => {
    price *= Math.exp(move(i));
    return { time: START + i * DAY, value: price };
  });
}

export const BENCHMARK: OutperformanceAsset = {
  symbol: 'SYN:BASE',
  data: prices(40_000, (i) => MARKET[i]!),
};

/** 60 invented coins and one invented stablecoin, each with a market cap that follows its price. */
export const ASSETS: readonly OutperformanceAsset[] = [
  ...Array.from({ length: 60 }, (_, n) => {
    const data = prices(1 + n, (i) => MARKET[i]! + ROTATION[i]! + noise() * 0.05);
    const supply = 1e9 / (n + 1) ** 2;
    return {
      symbol: `SYN:${String(n + 1).padStart(2, '0')}`,
      data,
      marketCap: data.map(({ time, value }) => ({ time, value: value * supply })),
    };
  }),
  { symbol: 'SYN:USD', data: prices(1, () => 0), marketCap: 1e11 },
];

/** Symbols to leave out of the index. */
export const STABLECOINS = ['SYN:USD'];
