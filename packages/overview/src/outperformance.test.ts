// Outperformance index. All prices are SIMULATED.
import { describe, expect, it } from 'vitest';
import { createRandom } from '@market-chart/testing';
import {
  outperformanceZone,
  outperformanceIndex,
  outperformanceReturns,
} from './outperformance.js';
import type { OutperformanceAsset } from './outperformance.js';
import { sentimentComparisons } from './sentiment.js';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const series = (values: readonly number[], from = 0, shift = 0) =>
  values.map((value, i) => ({ time: START + (from + i) * DAY + shift, value }));
const asset = (symbol: string, values: readonly number[], from = 0): OutperformanceAsset => ({
  symbol,
  data: series(values, from),
});
/** Benchmark that gains 10% in two days. */
const BENCHMARK = asset('SYN.BASE', [100, 105, 110]);
const short = { windowDays: 2, minAssets: 1 } as const;
const compare = (assets: readonly OutperformanceAsset[], options = {}) =>
  outperformanceIndex(assets, BENCHMARK, { ...short, ...options });

describe('outperformanceIndex', () => {
  it('gives the share of assets that gained more than the benchmark over the window', () => {
    const result = compare([
      asset('A', [10, 10, 12]), // +20%
      asset('B', [10, 20, 10.5]), // +5%
      asset('C', [10, 10, 11]), // +10%, the same: does not beat it
      asset('D', [1, 1, 3]), // +200%
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      time: START + 2 * DAY,
      value: 50,
      zone: 'mixed',
      beating: 2,
      compared: 4,
    });
    expect(result[0]!.benchmarkChange).toBeCloseTo(10);
  });

  it('counts a smaller loss than the benchmark as beating it', () => {
    const falling = asset('SYN.BASE', [100, 90, 80]);
    const [point] = outperformanceIndex([asset('A', [10, 9, 9])], falling, short);
    expect(point!.value).toBe(100);
  });

  it("names 75 or more the others' zone and 25 or less the benchmark's zone", () => {
    expect([0, 25, 25.1, 74.9, 75, 100].map((v) => outperformanceZone(v))).toEqual([
      'benchmark',
      'benchmark',
      'mixed',
      'mixed',
      'others',
      'others',
    ]);
    expect(outperformanceZone(60, [40, 60])).toBe('others');
    expect([NaN, -1, 101, null, undefined].map((v) => outperformanceZone(v))).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    const three = [asset('A', [1, 1, 2]), asset('B', [1, 1, 2]), asset('C', [1, 1, 2])];
    expect(compare([...three, asset('D', [1, 1, 1])])[0]).toMatchObject({
      value: 75,
      zone: 'others',
    });
    expect(compare([...three, asset('D', [1, 1, 1])], { bounds: [10, 90] })[0]!.zone).toBe('mixed');
  });

  it('leaves out the benchmark and the excluded symbols, whatever their case', () => {
    const assets = [
      asset('syn.base', [1, 1, 9]),
      asset('SYN.USD', [1, 1, 1]),
      asset('A', [1, 1, 2]),
    ];
    expect(compare(assets, { exclude: ['syn.usd'] })[0]).toMatchObject({ value: 100, compared: 1 });
    expect(compare(assets)[0]).toMatchObject({ value: 50, compared: 2 });
  });

  it('takes the top N after the exclusions: by market cap, else in the order given', () => {
    const up = (
      symbol: string,
      marketCap?: OutperformanceAsset['marketCap'],
    ): OutperformanceAsset => ({
      ...asset(symbol, [1, 1, 2]),
      ...(marketCap === undefined ? {} : { marketCap }),
    });
    const flat = (
      symbol: string,
      marketCap?: OutperformanceAsset['marketCap'],
    ): OutperformanceAsset => ({
      ...up(symbol, marketCap),
      data: series([1, 1, 1]),
    });
    expect(compare([up('A'), flat('B'), flat('C')], { topN: 1 })[0]!.value).toBe(100);
    expect(compare([up('A', 5), flat('B', 9), up('C')], { topN: 1 })[0]!.value).toBe(0);
    // Assets without a market cap come last.
    expect(compare([flat('A'), up('B', 1), up('C', 2)], { topN: 2 })[0]!.value).toBe(100);
    expect(
      compare([flat('A', 9), up('B', 5), flat('C', 1)], { topN: 1, exclude: ['A'] })[0]!.value,
    ).toBe(100);
  });

  it('ranks by the market cap of each day, never by a later one', () => {
    const benchmark = asset('SYN.BASE', [1, 1, 1, 1]);
    const result = outperformanceIndex(
      [
        { ...asset('A', [1, 1, 2, 2]), marketCap: series([5, 5, 5, 5]) },
        { ...asset('B', [1, 1, 1, 1]), marketCap: series([1, 1, 1, 9]) },
      ],
      benchmark,
      { ...short, topN: 1 },
    );
    expect(result.map((p) => p.value)).toEqual([100, 0]);
  });

  it('does not compare assets younger than the window, but keeps them in the top N', () => {
    const young = asset('NEW', [1, 5], 1);
    expect(
      compare([young, asset('A', [1, 1, 2]), asset('B', [1, 1, 1])], { topN: 2 })[0],
    ).toMatchObject({ value: 100, compared: 1 });
  });

  it('gives a day no point with too few assets to compare (by default half of them)', () => {
    const old = asset('A', [1, 1, 2]);
    const young = (symbol: string) => asset(symbol, [1], 2);
    const options = { windowDays: 2 };
    expect(outperformanceIndex([old, young('B')], BENCHMARK, options)).toHaveLength(1);
    expect(outperformanceIndex([old, young('B'), young('C')], BENCHMARK, options)).toHaveLength(0);
    expect(
      outperformanceIndex([old, young('B'), young('C')], BENCHMARK, { ...options, topN: 2 }),
    ).toHaveLength(1);
  });

  it('uses a price for up to four more days, then drops the asset', () => {
    const benchmark = asset('SYN.BASE', Array<number>(12).fill(1));
    const gone = asset('GONE', [1, 1, 2]);
    const steady = asset('A', Array<number>(12).fill(1));
    const compared = outperformanceIndex([gone, steady], benchmark, short).map((p) => p.compared);
    // Days 2 to 6 still have its price of day 2.
    expect(compared).toEqual([2, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
  });

  it('takes bars, any order, the last price of a UTC day, and skips invalid prices', () => {
    const bar = (day: number, close: number) => ({
      time: START + day * DAY,
      open: 1,
      high: 9,
      low: 1,
      close,
    });
    const messy: OutperformanceAsset = {
      symbol: 'M',
      data: [
        { time: START + 2 * DAY + 5, value: 2 },
        { time: START + 2 * DAY, value: 1 },
        { time: START, value: 1 },
        { time: START + 2 * DAY + 9, value: 0 },
        { time: START + 2 * DAY + 9, value: -5 },
        { time: START + 2 * DAY + 9, value: NaN },
        { time: NaN, value: 7 },
      ],
    };
    const bars: OutperformanceAsset = { symbol: 'B', data: [bar(0, 1), bar(1, 1), bar(2, 2)] };
    expect(compare([messy, bars])[0]).toMatchObject({ value: 100, compared: 2 });
  });

  it('never changes earlier points when days are added', () => {
    const random = createRandom(3);
    const walk = (length: number) => {
      let price = 100;
      return Array.from({ length }, () => (price *= 1 + (random() - 0.5) * 0.1));
    };
    const full = Array.from({ length: 12 }, (_, i) => {
      const values = walk(150);
      return {
        symbol: `S${i}`,
        data: series(values),
        marketCap: series(values.map((v) => v * (i + 1))),
      };
    });
    const cut = full.map((a) => ({
      ...a,
      data: a.data.slice(0, 120),
      marketCap: a.marketCap.slice(0, 120),
    }));
    const options = { topN: 8 };
    const long = outperformanceIndex(full.slice(1), full[0]!, options);
    const before = outperformanceIndex(cut.slice(1), cut[0]!, options);
    expect(long).toHaveLength(60);
    expect(before).toHaveLength(30);
    expect(long.slice(0, 30)).toEqual(before);
    expect(sentimentComparisons(long).length).toBeGreaterThan(0);
  });

  it('refuses invalid options and duplicate symbols; no data gives no points', () => {
    const a = asset('A', [1, 1, 2]);
    for (const options of [
      { topN: 0 },
      { topN: 1.5 },
      { topN: 1001 },
      { windowDays: 0 },
      { windowDays: 4000 },
      { minAssets: 0 },
      { minAssets: 101 },
      { bounds: [75, 25] as const },
      { bounds: [-1, 75] as const },
      { bounds: [25, 101] as const },
    ])
      expect(() => outperformanceIndex([a], BENCHMARK, options)).toThrow(/must be/);
    expect(() => compare([a, a])).toThrow(/own symbol/);
    expect(() => compare(Array.from({ length: 1001 }, (_, i) => asset(`S${i}`, [])))).toThrow(
      /at most 1000/,
    );
    expect(compare([])).toEqual([]);
    expect(outperformanceIndex([a], asset('SYN.BASE', []), short)).toEqual([]);
  });

  it('stays quick with 300 assets over ten years', () => {
    const random = createRandom(4);
    const make = (symbol: string): OutperformanceAsset => {
      const data = series(Array.from({ length: 3650 }, () => 1 + random()));
      return { symbol, data, marketCap: data };
    };
    const assets = Array.from({ length: 300 }, (_, i) => make(`S${i}`));
    const started = performance.now();
    expect(outperformanceIndex(assets, make('SYN.BASE'))).toHaveLength(3560);
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 30_000);
});

describe('outperformanceReturns', () => {
  const assets = [
    asset('B', [10, 20, 10.5]),
    asset('A', [10, 10, 12]),
    asset('NEW', [1, 5], 1),
    asset('C', [10, 10, 5]),
  ];

  it('lists the changes behind the newest value, best first', () => {
    const result = outperformanceReturns(assets, BENCHMARK, short)!;
    expect(result.assets.map((a) => [a.symbol, Math.round(a.change), a.beats])).toEqual([
      ['A', 20, true],
      ['B', 5, false],
      ['C', -50, false],
    ]);
    const { assets: _, ...point } = result;
    expect(point).toEqual(compare(assets).at(-1));
  });

  it('is null without a value', () => {
    expect(outperformanceReturns([], BENCHMARK, short)).toBeNull();
    expect(outperformanceReturns(assets, BENCHMARK, { windowDays: 30 })).toBeNull();
  });
});
