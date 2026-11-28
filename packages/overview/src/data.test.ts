import { describe, expect, it } from 'vitest';
import { correlationMatrix, pearson, returnsOf } from './correlation.js';
import { depthLevels } from './depth.js';
import { sparklinePoints } from './sparkline-geometry.js';

const DAY = 86_400_000;
const series = (values: readonly number[], start = 0) =>
  values.map((value, i) => ({ time: (start + i) * DAY, value }));

describe('returns and correlation', () => {
  it('computes simple and log returns keyed by time', () => {
    const r = returnsOf(series([100, 110, 99]), 'simple');
    expect([...r.keys()]).toEqual([DAY, 2 * DAY]);
    expect(r.get(DAY)).toBeCloseTo(0.1, 12);
    expect(r.get(2 * DAY)).toBeCloseTo(-0.1, 12);
    expect(returnsOf(series([100, 110]), 'log').get(DAY)).toBeCloseTo(Math.log(1.1), 12);
    // Levels as they are; bars by their close; unusable values are skipped.
    expect([...returnsOf(series([1, 2]), 'none').values()]).toEqual([1, 2]);
    const bars = [
      { time: 0, open: 1, high: 1, low: 1, close: 10 },
      { time: DAY, open: 1, high: 1, low: 1, close: 20 },
    ];
    expect(returnsOf(bars, 'simple').get(DAY)).toBeCloseTo(1, 12);
    expect(returnsOf(series([100, Number.NaN, 0, 50]), 'log').size).toBe(0);
  });

  it('computes the Pearson coefficient', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 12);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 12);
    expect(pearson([1, 2, 3], [5, 5, 5])).toBeNaN();
    expect(pearson([1], [1])).toBeNaN();
    expect(() => pearson([1, 2], [1])).toThrow(/same length/);
  });

  it('builds a symmetric matrix over the times the symbols share', () => {
    // SIMULATED closes: B moves with A, C against it; D starts later.
    const a = [100, 102, 101, 104, 103, 107, 106, 110, 108, 112, 111, 115];
    const b = a.map((v) => v * 2 + 3);
    const c = a.map((v) => 300 - v);
    const result = correlationMatrix(
      [
        { symbol: 'A', data: series(a) },
        { symbol: 'B', data: series(b) },
        { symbol: 'C', data: series(c) },
        { symbol: 'D', data: series(a.slice(6), 6) },
      ],
      { returns: 'simple', minOverlap: 3 },
    );
    expect(result.symbols).toEqual(['A', 'B', 'C', 'D']);
    const v = result.values;
    expect(v[0]![0]).toBe(1);
    expect(v[0]![1]).toBeGreaterThan(0.99);
    expect(v[0]![2]).toBeLessThan(-0.99);
    expect(v[1]![0]).toBe(v[0]![1]);
    // Pairwise overlap: D shares 5 returns with A (from its second point on).
    expect(result.overlap[0]![3]).toBe(5);
    expect(result.overlap[3]![3]).toBe(5);
    expect(Number.isFinite(v[0]![3]!)).toBe(true);
  });

  it('leaves pairs with too little overlap empty and can use only the latest points', () => {
    const a = [1, 2, 3, 2, 4, 5, 3, 6];
    const result = correlationMatrix(
      [
        { symbol: 'A', data: series(a) },
        { symbol: 'B', data: series([5, 4, 6], 5) },
      ],
      { returns: 'simple', minOverlap: 5 },
    );
    expect(result.values[0]![1]).toBeNaN();
    const windowed = correlationMatrix(
      [
        { symbol: 'A', data: series(a) },
        { symbol: 'B', data: series(a.map((x) => x * 3)) },
      ],
      { returns: 'simple', window: 4, minOverlap: 2 },
    );
    expect(windowed.overlap[0]![1]).toBe(4);
    expect(windowed.values[0]![1]).toBeCloseTo(1, 12);
  });

  it('rejects duplicate symbols', () => {
    expect(() =>
      correlationMatrix([
        { symbol: 'A', data: [] },
        { symbol: 'A', data: [] },
      ]),
    ).toThrow(/duplicate/);
  });
});

describe('depthLevels', () => {
  // SIMULATED order book.
  const book = {
    bids: [
      [99, 2],
      [100, 1],
      [98, 4],
      [100, 1],
      [97, 0],
      [Number.NaN, 5],
    ] as [number, number][],
    asks: [
      [101, 3],
      [103, 1],
      [102, 2],
    ] as [number, number][],
  };

  it('sorts both sides away from the mid price and accumulates sizes', () => {
    const depth = depthLevels(book);
    expect(depth.bids.map((l) => [l.price, l.size, l.total])).toEqual([
      [100, 2, 2],
      [99, 2, 4],
      [98, 4, 8],
    ]);
    expect(depth.asks.map((l) => [l.price, l.size, l.total])).toEqual([
      [101, 3, 3],
      [102, 2, 5],
      [103, 1, 6],
    ]);
    expect(depth).toMatchObject({ bestBid: 100, bestAsk: 101, mid: 100.5, spread: 1, maxTotal: 8 });
  });

  it('limits levels and the price range around the mid price', () => {
    expect(depthLevels(book, { maxLevels: 1 }).bids).toHaveLength(1);
    // ±1.6 % of the mid price 100.5 is 98.89 to 102.11.
    const near = depthLevels(book, { range: 0.016 });
    expect(near.bids.map((l) => l.price)).toEqual([100, 99]);
    expect(near.asks.map((l) => l.price)).toEqual([101, 102]);
    expect(near.maxTotal).toBe(5);
  });

  it('handles one-sided and empty books', () => {
    expect(depthLevels({ bids: [], asks: [] })).toMatchObject({
      mid: null,
      spread: null,
      maxTotal: 0,
    });
    expect(depthLevels({ bids: [[10, 1]], asks: [] })).toMatchObject({ mid: 10, spread: null });
  });
});

describe('sparklinePoints', () => {
  it('fits the values into the box and reports the trend', () => {
    const s = sparklinePoints(series([1, 3, 2]), { width: 100, height: 20, padding: 2 });
    expect(s.points).toEqual([
      [2, 18],
      [50, 2],
      [98, 10],
    ]);
    expect(s).toMatchObject({ first: 1, last: 2, min: 1, max: 3, trend: 'up' });
    expect(s.change).toBeCloseTo(100, 12);
  });

  it('accepts plain numbers and bars, skipping gaps', () => {
    const s = sparklinePoints([5, Number.NaN, 4], { width: 10, height: 10, padding: 0 });
    expect(s.points).toHaveLength(2);
    expect(s.trend).toBe('down');
    const flat = sparklinePoints([2, 2], { width: 10, height: 10, padding: 0 });
    expect(flat.points.map((p) => p[1])).toEqual([5, 5]);
    expect(flat.trend).toBe('flat');
    expect(sparklinePoints([], { width: 10, height: 10 }).points).toEqual([]);
  });

  it('includes a baseline value in the vertical range', () => {
    const s = sparklinePoints([10, 12], { width: 10, height: 10, padding: 0, baseline: 8 });
    expect(s.baselineY).toBe(10);
    expect(s.points[0]![1]).toBe(5);
  });
});
