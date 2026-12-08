// RSI of a market: the value of each asset and their average over time. All values are SIMULATED.
import { describe, expect, it } from 'vitest';
import { marketRsi, rsiZone } from './market-rsi.js';
import type { MarketRsiAsset } from './market-rsi.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** A Monday. */
const START = Date.UTC(2026, 0, 5);
const series = (values: readonly number[], step = DAY, start = START) =>
  values.map((value, i) => ({ time: start + i * step, value }));
const asset = (symbol: string, values: readonly number[]): MarketRsiAsset => ({
  symbol,
  data: series(values),
});

describe('marketRsi', () => {
  it('compares average gains with average losses, smoothed over the period', () => {
    // Changes +2, -1, +3, -2. First averages (2 changes): gain 1, loss 0.5.
    // Then gain (1 + 3) / 2 = 2, loss 0.25; then gain 1, loss (0.25 + 2) / 2 = 1.125.
    const { assets, points } = marketRsi([asset('A', [10, 12, 11, 14, 12])], { period: 2 });
    expect(points.map((p) => p.value)).toEqual([
      expect.closeTo(66.6667, 3),
      expect.closeTo(88.8889, 3),
      expect.closeTo(47.0588, 3),
    ]);
    expect(points[0]!.time).toBe(START + 2 * DAY);
    expect(assets[0]).toMatchObject({ symbol: 'A', zone: 'neutral', time: START + 4 * DAY });
    expect(assets[0]!.rsi).toBeCloseTo(47.0588, 3);
    expect(assets[0]!.previous).toBeCloseTo(88.8889, 3);
  });

  it('is 100 without losses, 0 without gains and 50 for a price that never moves', () => {
    const result = marketRsi(
      [asset('UP', [1, 2, 3]), asset('DOWN', [3, 2, 1]), asset('FLAT', [1, 1, 1])],
      { period: 2 },
    );
    expect(result.assets.map((a) => [a.symbol, a.rsi, a.zone])).toEqual([
      ['UP', 100, 'overbought'],
      ['DOWN', 0, 'oversold'],
      ['FLAT', 50, 'neutral'],
    ]);
    expect(result.average).toBe(50);
    expect(result.points.at(-1)).toEqual({ time: START + 2 * DAY, value: 50, count: 3 });
  });

  it('can weigh the average by market cap, without assets that have none', () => {
    const caps = (value: number) => ({ marketCap: series([value, value, value]) });
    const assets = [
      { ...asset('UP', [1, 2, 3]), ...caps(300) },
      { ...asset('DOWN', [3, 2, 1]), ...caps(100) },
      asset('NONE', [3, 2, 1]),
    ];
    const weighted = marketRsi(assets, { period: 2, weight: 'marketCap' });
    expect(weighted.average).toBe(75);
    expect(weighted.points.at(-1)!.count).toBe(2);
    expect(weighted.assets.map((a) => a.marketCap)).toEqual([300, 100, null]);
    expect(marketRsi(assets, { period: 2 }).average).toBeCloseTo(100 / 3, 6);
  });

  it('takes the last price of each period, days by default', () => {
    const hourly = series(
      Array.from({ length: 96 }, (_, i) => 100 + ((i * 7) % 24)),
      HOUR,
    );
    const closes = series([23, 47, 71, 95].map((i) => hourly[i]!.value));
    const rsi = (data: typeof hourly, interval?: number) =>
      marketRsi([{ symbol: 'A', data }], { period: 2, ...(interval ? { interval } : {}) });
    expect(rsi(hourly).points).toEqual(rsi(closes).points);
    expect(rsi(hourly, 4 * HOUR).points).toHaveLength(22);
    expect(rsi(hourly, 4 * HOUR).points[0]!.time).toBe(START + 8 * HOUR);
    // Weeks start on Monday.
    const days = series(Array.from({ length: 28 }, (_, i) => i + 1));
    expect(rsi(days, 7 * DAY).points.map((p) => p.time)).toEqual([
      START + 14 * DAY,
      START + 21 * DAY,
    ]);
  });

  it('leaves out excluded, too short and stopped assets', () => {
    const long = Array.from({ length: 12 }, (_, i) => i + 1);
    const result = marketRsi(
      [asset('A', long), asset('usd', long), asset('SHORT', [1, 2]), asset('STOPPED', [1, 2, 3])],
      { period: 2, exclude: ['USD'] },
    );
    expect(result.assets.map((a) => a.symbol)).toEqual(['A']);
    // The stopped one counts for four more days.
    expect(result.points.map((p) => p.count)).toEqual([2, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
  });

  it('skips broken prices, can be empty and refuses options it cannot use', () => {
    const broken = [asset('A', [1, NaN, 2, -1, 0, 3])];
    expect(marketRsi(broken, { period: 2 }).points).toHaveLength(1);
    expect(marketRsi([])).toEqual({ average: null, assets: [], points: [] });
    const use = (options: object) => () => marketRsi(broken, options);
    expect(use({ period: 0 })).toThrow('period');
    expect(use({ interval: 1000 })).toThrow('interval');
    expect(use({ interval: 8 * DAY })).toThrow('interval');
    expect(use({ weight: 'size' })).toThrow('weight');
    expect(use({ bounds: [70, 30] })).toThrow('bounds');
    expect(() => marketRsi([...broken, ...broken])).toThrow('symbol');
  });

  it('counts the bounds as oversold and overbought', () => {
    expect([0, 30, 30.1, 69.9, 70, 100].map((v) => rsiZone(v))).toEqual([
      'oversold',
      'oversold',
      'neutral',
      'neutral',
      'overbought',
      'overbought',
    ]);
    expect(rsiZone(25, [20, 80])).toBe('neutral');
    expect(rsiZone(null)).toBeNull();
    expect(rsiZone(101)).toBeNull();
  });
});
