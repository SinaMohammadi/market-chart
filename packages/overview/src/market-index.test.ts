// Totals of the market and the cap-weighted index. All values are SIMULATED.
import { describe, expect, it } from 'vitest';
import { indexOf, totalMarket } from './market-index.js';

const DAY = 86_400_000;
/** 30 November 2026: the next day starts a month. */
const START = Date.UTC(2026, 10, 30);
const daily = (values: readonly number[], first = 0) =>
  values.map((value, i) => ({ time: START + (first + i) * DAY, value }));
const asset = (symbol: string, prices: number[], caps: number[], first = 0) => ({
  symbol,
  data: daily(prices, first),
  marketCap: daily(caps, first),
});
const weights = (members: readonly { symbol: string; weight: number }[]) =>
  Object.fromEntries(members.map((m) => [m.symbol, Math.round(m.weight * 100) / 100]));

describe('totalMarket', () => {
  it('adds up market caps and volumes for each day', () => {
    const assets = [
      { symbol: 'A', marketCap: daily([100, 110]), volume: daily([5, 6]) },
      { symbol: 'B', marketCap: daily([50], 1), volume: daily([2], 1) },
      { symbol: 'USD', marketCap: daily([1000, 1000]), volume: daily([900, 900]) },
    ];
    expect(totalMarket(assets, { exclude: ['usd'] })).toEqual([
      { time: START, value: 100, volume: 5 },
      { time: START + DAY, value: 160, volume: 8 },
    ]);
  });

  it('carries market caps over short gaps, never volumes', () => {
    const points = totalMarket([
      { symbol: 'A', marketCap: daily([1, 1, 1, 1, 1, 1, 1]) },
      { symbol: 'B', marketCap: daily([10]), volume: daily([3]) },
    ]);
    expect(points.map((p) => p.value)).toEqual([11, 11, 11, 11, 11, 1, 1]);
    expect(points[0]!.volume).toBe(3);
    expect(points[1]!.volume).toBeNull();
  });

  it('skips broken values and bounds its input', () => {
    expect(totalMarket([])).toEqual([]);
    expect(totalMarket([{ symbol: 'A', marketCap: daily([NaN, -1, 0]) }])).toEqual([]);
    const same = { symbol: 'A', marketCap: daily([1]) };
    expect(() => totalMarket([same, same])).toThrow(/symbol/);
    const many = Array.from({ length: 1001 }, (_, i) => ({ symbol: `S${i}`, marketCap: [] }));
    expect(() => totalMarket(many)).toThrow(/1000/);
  });
});

describe('indexOf', () => {
  const assets = [
    asset('A', [10, 20, 20], [75, 150, 150]),
    asset('B', [10, 10, 10], [25, 25, 25]),
    asset('C', [1, 1, 2], [5, 175, 350]),
  ];

  it('follows the largest assets by weight and changes them when rebalancing', () => {
    const { points, rebalances, members } = indexOf(assets, { top: 2 });
    expect(points.map((p) => p.time)).toEqual([START, START + DAY, START + 2 * DAY]);
    expect(points[0]!.value).toBe(100);
    // The new weights count from the close of the rebalancing day on.
    expect(points[1]!.value).toBeCloseTo(175, 10);
    expect(points[2]!.value).toBeCloseTo((175 * 500) / 325, 10);
    expect(rebalances.map((r) => r.time)).toEqual([START, START + DAY]);
    expect(weights(rebalances[0]!.members)).toEqual({ A: 75, B: 25 });
    expect(weights(rebalances[1]!.members)).toEqual({ C: 53.85, A: 46.15 });
    expect(rebalances[0]).toMatchObject({ added: ['A', 'B'], removed: [] });
    expect(rebalances[1]).toMatchObject({ added: ['C'], removed: ['B'] });
    // Weights drift with the prices until the next rebalancing.
    expect(weights(members)).toEqual({ C: 70, A: 30 });
  });

  it('rebalances on your own dates, or never', () => {
    const never = indexOf(assets, { top: 2, rebalance: 'never', base: 1000 });
    expect(never.rebalances).toHaveLength(1);
    expect(never.points.map((p) => Math.round(p.value))).toEqual([1000, 1750, 1750]);
    const own = indexOf(assets, { top: 2, rebalance: [START + 2 * DAY + 5, START - 90 * DAY] });
    expect(own.rebalances.map((r) => r.time)).toEqual([START, START + 2 * DAY]);
  });

  it('knows weeks, months, quarters and years', () => {
    const days = Array.from({ length: 800 }, () => 1);
    const count = (rebalance: 'weekly' | 'monthly' | 'quarterly' | 'yearly') =>
      indexOf([asset('A', days, days)], { rebalance }).rebalances.slice(1);
    // 30 November 2026 is a Monday.
    expect(count('weekly')[0]!.time).toBe(START + 7 * DAY);
    expect(count('monthly')[0]!.time).toBe(Date.UTC(2026, 11, 1));
    expect(
      count('quarterly')
        .map((r) => r.time)
        .slice(0, 2),
    ).toEqual([Date.UTC(2027, 0, 1), Date.UTC(2027, 3, 1)]);
    expect(count('yearly').map((r) => r.time)).toEqual([
      Date.UTC(2027, 0, 1),
      Date.UTC(2028, 0, 1),
      Date.UTC(2029, 0, 1),
    ]);
  });

  it('limits single weights and hands the rest to the others', () => {
    const sized = [asset('A', [1], [80]), asset('B', [1], [15]), asset('C', [1], [5])];
    const limited = (maxWeight: number) => weights(indexOf(sized, { maxWeight }).members);
    expect(limited(50)).toEqual({ A: 50, B: 37.5, C: 12.5 });
    expect(limited(40)).toEqual({ A: 40, B: 40, C: 20 });
    // Three assets cannot stay under 30 percent: equal weights come closest.
    expect(limited(30)).toEqual({ A: 33.33, B: 33.33, C: 33.33 });
  });

  it('keeps the last price of an asset that stops until the next rebalancing', () => {
    const flat = Array.from({ length: 40 }, () => 1);
    const stops = asset('X', [1, 2], [100, 200]);
    const { points, rebalances } = indexOf([asset('A', flat, flat), stops], {
      rebalance: [START + 10 * DAY],
    });
    expect(points[9]!.value).toBeCloseTo(points[1]!.value, 10);
    expect(rebalances[1]).toMatchObject({
      removed: ['X'],
      members: [{ symbol: 'A', weight: 100 }],
    });
    expect(points.at(-1)!.value).toBeCloseTo(points[1]!.value, 10);
  });

  it('starts when asked to, leaves symbols out and can be empty', () => {
    const late = indexOf(assets, { start: START + DAY, exclude: ['c'] });
    expect(late.points[0]).toEqual({ time: START + DAY, value: 100 });
    expect(Object.keys(weights(late.members))).toEqual(['A', 'B']);
    expect(indexOf([])).toEqual({ points: [], rebalances: [], members: [] });
    expect(indexOf([asset('A', [1], [NaN])]).points).toEqual([]);
  });

  it('refuses options it cannot use', () => {
    expect(() => indexOf(assets, { top: 0 })).toThrow(/top/);
    expect(() => indexOf(assets, { base: 0 })).toThrow(/base/);
    expect(() => indexOf(assets, { maxWeight: 101 })).toThrow(/maxWeight/);
    expect(() => indexOf(assets, { rebalance: 'daily' as never })).toThrow(/rebalance/);
    expect(() => indexOf(assets, { rebalance: [NaN] })).toThrow(/rebalance/);
    expect(() => indexOf(assets, { start: NaN })).toThrow(/start/);
    expect(() => indexOf([assets[0]!, assets[0]!])).toThrow(/symbol/);
  });
});
