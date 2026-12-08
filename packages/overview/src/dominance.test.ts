// Shares of the market by market cap. All values are SIMULATED.
import { describe, expect, it } from 'vitest';
import { dominanceSnapshot, marketDominance } from './dominance.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
/** Daily market caps that end today. */
const caps = (...values: number[]) =>
  values.map((value, i) => ({ time: NOW - (values.length - 1 - i) * DAY, value }));
const asset = (symbol: string, ...values: number[]) => ({ symbol, marketCap: caps(...values) });
const symbols = (data: { assets: readonly { symbol: string }[] }) =>
  data.assets.map((a) => a.symbol);

describe('marketDominance', () => {
  const assets = [asset('C', 10, 10), asset('A', 60, 50), asset('B', 20, 30), asset('D', 10, 10)];

  it('gives the shares of the largest assets and the rest for each day', () => {
    const result = marketDominance(assets, { top: 2 });
    expect(symbols(result)).toEqual(['A', 'B']);
    expect(result.points).toEqual([
      { time: NOW - DAY, total: 100, shares: [60, 20], others: 20 },
      { time: NOW, total: 100, shares: [50, 30], others: 20 },
    ]);
    expect(marketDominance(assets).points[1]!.others).toBe(0);
  });

  it('measures against a total market cap when there is one', () => {
    const { points } = marketDominance(assets, { top: 1, total: caps(50, 200) });
    // A total below the named assets cannot be right: their sum counts instead.
    expect(points[0]).toEqual({ time: NOW - DAY, total: 60, shares: [100], others: 0 });
    expect(points[1]).toEqual({ time: NOW, total: 200, shares: [25], others: 75 });
  });

  it('names the symbols asked for in their order, and leaves symbols out', () => {
    expect(symbols(marketDominance(assets, { symbols: ['d', 'A', 'missing'] }))).toEqual([
      'D',
      'A',
    ]);
    const result = marketDominance(assets, { top: 1, exclude: ['a'] });
    expect(symbols(result)).toEqual(['B']);
    expect(result.points[1]).toMatchObject({ total: 50, shares: [60] });
  });

  it('ranks by the newest day, counts unlisted assets as nothing and carries short gaps over', () => {
    const late = { symbol: 'NEW', marketCap: [{ time: NOW, value: 900 }] };
    const gappy = { symbol: 'OLD', marketCap: [{ time: NOW - 5 * DAY, value: 100 }] };
    const steady = asset('A', 100, 100, 100, 100, 100, 100);
    const { points, ...rest } = marketDominance([steady, gappy, late]);
    expect(symbols(rest)).toEqual(['NEW', 'A', 'OLD']);
    expect(points[0]!.shares).toEqual([0, 50, 50]);
    expect(points[4]!.shares).toEqual([0, 50, 50]);
    expect(points[5]!.shares).toEqual([90, 10, 0]);
  });

  it('skips broken values and bounds its input', () => {
    const broken = asset('X', NaN, -5);
    expect(marketDominance([broken])).toEqual({ assets: [], points: [] });
    expect(marketDominance([]).points).toEqual([]);
    expect(marketDominance([asset('A', 1, 1), broken], { top: 1 }).points).toHaveLength(2);
    expect(() => marketDominance(assets, { top: 0 })).toThrow(/top/);
    expect(() => marketDominance(assets, { top: 21 })).toThrow(/top/);
    expect(() => marketDominance([assets[0]!, assets[0]!])).toThrow(/symbol/);
    const many = Array.from({ length: 1001 }, (_, i) => asset(`S${i}`, 1));
    expect(() => marketDominance(many)).toThrow(/1000/);
    expect(() =>
      marketDominance(assets, { symbols: Array.from({ length: 21 }, (_, i) => `S${i}`) }),
    ).toThrow(/symbols/);
  });
});

describe('dominanceSnapshot', () => {
  const data = marketDominance([asset('A', 60, 50, 70), asset('B', 40, 50, 130)], {
    symbols: ['A'],
  });

  it('gives the newest day with the change of each share in points', () => {
    expect(dominanceSnapshot(data, { changeDays: 2 })).toEqual({
      time: NOW,
      total: 200,
      changeDays: 2,
      assets: [{ symbol: 'A', marketCap: 70, share: 35, change: -25 }],
      others: { marketCap: 130, share: 65, change: 25 },
    });
  });

  it('takes an earlier day, and knows when there is nothing to compare with', () => {
    const past = dominanceSnapshot(data, { time: NOW - DAY })!;
    expect(past).toMatchObject({ time: NOW - DAY, changeDays: 30, others: { share: 50 } });
    expect(past.assets[0]!.change).toBeNull();
    expect(dominanceSnapshot(data, { time: 0 })).toBeNull();
    expect(dominanceSnapshot({ assets: [], points: [] })).toBeNull();
    expect(() => dominanceSnapshot(data, { changeDays: 0 })).toThrow(/changeDays/);
  });
});
