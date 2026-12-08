/**
 * SIMULATED prices, market caps and volumes for the total market example: seeded random walks of 40 invented
 * coins. Some are listed later than the others, and one stops. None of them is a real asset.
 */
import { DAY, createRandom } from '@market-chart/testing';
import type { IndexAsset, TotalMarketAsset } from '@market-chart/overview';

const DAYS = 900;
const START = Date.UTC(2026, 11, 5) - (DAYS - 1) * DAY;
const random = createRandom(31);
/** A random number around 0, from -1 to 1. */
const noise = () => random() + random() - 1;
/** Daily moves shared by all coins. */
const MARKET = Array.from({ length: DAYS }, () => 0.0009 + noise() * 0.035);

export const COINS: readonly (IndexAsset & TotalMarketAsset)[] = Array.from(
  { length: 40 },
  (_, n) => {
    const supply = 8e9 / (n + 1) ** 1.5;
    let price = 100;
    const days = MARKET.map((move, i) => {
      const change = move + noise() * 0.04;
      price *= Math.exp(change);
      const cap = price * supply;
      // More is traded on days with large moves.
      const volume = cap * (0.02 + Math.abs(change) * 0.5 + random() * 0.02);
      return { time: START + i * DAY, price, cap, volume };
    }).slice(n > 30 ? (n - 30) * 60 : 0, n === 6 ? 700 : undefined);
    return {
      symbol: `SYN:${String(n + 1).padStart(2, '0')}`,
      name: `Coin ${n + 1}`,
      data: days.map((d) => ({ time: d.time, value: d.price })),
      marketCap: days.map((d) => ({ time: d.time, value: d.cap })),
      volume: days.map((d) => ({ time: d.time, value: d.volume })),
    };
  },
);
