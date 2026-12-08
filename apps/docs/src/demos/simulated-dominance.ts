/**
 * SIMULATED market caps for the dominance example: seeded random walks of 14 invented coins, one of them listed
 * later than the others. None of them is a real asset.
 */
import { DAY, createRandom } from '@market-chart/testing';
import type { DominanceAsset } from '@market-chart/overview';

const DAYS = 900;
const START = Date.UTC(2026, 11, 5) - (DAYS - 1) * DAY;
const random = createRandom(23);
/** A random number around 0, from -1 to 1. */
const noise = () => random() + random() - 1;
/** Daily moves shared by all coins. */
const MARKET = Array.from({ length: DAYS }, () => 0.0008 + noise() * 0.03);

function coin(symbol: string, name: string, start: number, listed = 0): DominanceAsset {
  let cap = start;
  const marketCap = MARKET.map((move, i) => {
    cap *= Math.exp(move + noise() * 0.022);
    return { time: START + i * DAY, value: cap };
  }).slice(listed);
  return { symbol, name, marketCap };
}

export const COINS: readonly DominanceAsset[] = [
  coin('SYN:BASE', 'Base Coin', 8e11),
  coin('SYN:ALFA', 'Alfa Chain', 2.6e11),
  coin('SYN:BETA', 'Beta Network', 9e10),
  coin('SYN:GAMA', 'Gama Protocol', 7e10),
  coin('SYN:DLTA', 'Delta Coin', 6e10, 420),
  ...Array.from({ length: 9 }, (_, i) => coin(`SYN:${i + 1}`, `Small Coin ${i + 1}`, 2.4e10)),
];
