// Composite sentiment index. All values are SIMULATED.
import { describe, expect, it } from 'vitest';
import { createRandom } from '@market-chart/testing';
import { sentimentComparisons } from './sentiment.js';
import { sentimentIndex } from './sentiment-index.js';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const series = (values: readonly number[], from = 0, shift = 0) =>
  values.map((value, i) => ({ time: START + (from + i) * DAY + shift, value }));
const loose = { minReadings: 2 } as const;
const values = (points: readonly { value: number }[]) => points.map((p) => p.value);

describe('sentimentIndex', () => {
  it('scores a reading by its rank among the readings up to that day', () => {
    const result = sentimentIndex([{ key: 'momentum', data: series([1, 2, 3, 0, 1.5]) }], loose);
    // Day 1 has one reading only. Then: highest, highest, lowest, above 2 of 4 others.
    expect(values(result)).toEqual([100, 100, 0, 50]);
    expect(result[0]!.time).toBe(START + DAY);
  });

  it('counts equal readings as half below, so an unchanged series is neutral', () => {
    expect(values(sentimentIndex([{ key: 'a', data: series([5, 5, 5]) }], loose))).toEqual([
      50, 50,
    ]);
    // 3 against [1, 3, 3]: one below, two equal → (1 + 1) / 3.
    const last = sentimentIndex([{ key: 'a', data: series([1, 3, 3, 3]) }], loose).at(-1)!;
    expect(last.value).toBeCloseTo(66.667, 2);
  });

  it('inverts components whose high readings lower the index', () => {
    const data = series([1, 2, 3, 0, 1.5]);
    const plain = sentimentIndex([{ key: 'a', data }], loose);
    const inverted = sentimentIndex([{ key: 'a', data, invert: true }], loose);
    expect(values(inverted)).toEqual(values(plain).map((v) => 100 - v));
  });

  it('combines the scores by weight and reports them', () => {
    const result = sentimentIndex(
      [
        { key: 'up', data: series([1, 2, 3]), weight: 3 },
        { key: 'down', data: series([3, 2, 1]), weight: 1 },
      ],
      loose,
    );
    const last = result.at(-1)!;
    expect(last.value).toBe(75);
    expect(last.coverage).toBe(1);
    expect(last.scores).toEqual([
      { key: 'up', score: 100, weight: 0.75 },
      { key: 'down', score: 0, weight: 0.25 },
    ]);
  });

  it('only looks back over the lookback window, and never ahead', () => {
    const data = series([100, 1, 2, 3, 4]);
    expect(sentimentIndex([{ key: 'a', data }], { ...loose, lookbackDays: 3 }).at(-1)!.value).toBe(
      100,
    );
    expect(sentimentIndex([{ key: 'a', data }], loose).at(-1)!.value).toBe(75);
    const random = createRandom(3);
    const long = series(Array.from({ length: 200 }, () => random()));
    const all = sentimentIndex([{ key: 'a', data: long }], { lookbackDays: 60 });
    const early = sentimentIndex([{ key: 'a', data: long.slice(0, 120) }], { lookbackDays: 60 });
    expect(all.slice(0, early.length)).toEqual(early);
  });

  it('needs enough readings before it scores a component (default 30)', () => {
    const data = series(Array.from({ length: 31 }, (_, i) => i));
    expect(sentimentIndex([{ key: 'a', data }])).toHaveLength(2);
  });

  it('joins components by UTC day, with the last reading of a day', () => {
    const result = sentimentIndex(
      [
        { key: 'a', data: series([1, 2, 3]) },
        {
          key: 'b',
          data: [
            ...series([1, 2, 9], 0, 5 * 3_600_000),
            { time: START + 2 * DAY + 20 * 3_600_000, value: 0 },
          ],
        },
      ],
      loose,
    );
    expect(result).toHaveLength(2);
    expect(result.at(-1)!.time).toBe(START + 2 * DAY);
    expect(result.at(-1)!.value).toBe(50);
  });

  it('carries a reading over four days at most, then shares its weight among the others', () => {
    const daily = {
      key: 'daily',
      data: series(Array.from({ length: 12 }, (_, i) => i)),
      weight: 3,
    };
    const stopped = { key: 'stopped', data: series([3, 2, 1]) };
    const at = (day: number) =>
      sentimentIndex([daily, stopped], loose).find((p) => p.time === START + day * DAY)!;
    expect(at(6).value).toBe(75);
    expect(at(7).value).toBe(100);
    expect(at(7).coverage).toBe(0.75);
    expect(at(7).scores.map((s) => s.key)).toEqual(['daily']);
  });

  it('gives no value when too much of the weight is missing', () => {
    const late = { key: 'late', data: series([1, 2, 3], 3), weight: 3 };
    const early = { key: 'early', data: series([1, 2, 3, 4, 5, 6]) };
    const first = (minCoverage?: number) =>
      (sentimentIndex([early, late], { ...loose, minCoverage })[0]!.time - START) / DAY;
    expect(first()).toBe(4);
    expect(first(0.25)).toBe(1);
    expect(first(1)).toBe(4);
  });

  it('accepts any order, skips invalid readings and leaves its input alone', () => {
    const data = Object.freeze([
      { time: NaN, value: 1 },
      { time: 1e300, value: 1 },
      ...series([1, 2, 3]).reverse(),
      { time: START + DAY, value: NaN },
      { time: START + 3 * DAY, value: Infinity },
    ]);
    expect(values(sentimentIndex([{ key: 'a', data }], loose))).toEqual([100, 100]);
    expect(sentimentIndex([])).toEqual([]);
    expect(sentimentIndex([{ key: 'a', data: [] }])).toEqual([]);
  });

  it('rejects invalid components and options', () => {
    const data = series([1, 2, 3]);
    const run =
      (components: Parameters<typeof sentimentIndex>[0], options = {}) =>
      () =>
        sentimentIndex(components, options);
    expect(run([{ key: 'a', data, weight: -1 }])).toThrow(/weight/);
    expect(run([{ key: 'a', data, weight: NaN }])).toThrow(/weight/);
    expect(run([{ key: 'a', data, weight: 0 }])).toThrow(/weight/);
    expect(
      run([
        { key: 'a', data, weight: 1e308 },
        { key: 'b', data, weight: 1e308 },
      ]),
    ).toThrow(/weight/);
    expect(
      run([
        { key: 'a', data },
        { key: 'a', data },
      ]),
    ).toThrow(/key/);
    expect(run(Array.from({ length: 33 }, (_, i) => ({ key: `${i}`, data })))).toThrow(/32/);
    for (const lookbackDays of [1, 0, 1.5, NaN, 5000])
      expect(run([{ key: 'a', data }], { lookbackDays })).toThrow(/lookbackDays/);
    for (const minReadings of [1, 2.5, 400])
      expect(run([{ key: 'a', data }], { minReadings })).toThrow(/minReadings/);
    for (const minCoverage of [-0.1, 1.1, NaN])
      expect(run([{ key: 'a', data }], { minCoverage })).toThrow(/minCoverage/);
  });

  it('a short lookback lowers the default number of readings needed', () => {
    const data = series(Array.from({ length: 10 }, (_, i) => i));
    expect(sentimentIndex([{ key: 'a', data }], { lookbackDays: 7 })).toHaveLength(4);
  });

  it('keeps the newest 20,000 days and stays quick on a large input', () => {
    const random = createRandom(9);
    const data = series(
      Array.from({ length: 30_000 }, () => random()),
      -30_000,
    );
    const components = Array.from({ length: 8 }, (_, i) => ({ key: `${i}`, data }));
    const start = performance.now();
    const result = sentimentIndex(components);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(result).toHaveLength(20_000 - 29);
    expect(result.at(-1)!.time).toBe(START - DAY);
    for (const p of result) expect(p.value >= 0 && p.value <= 100).toBe(true);
  });

  it('feeds the gauge comparisons directly', () => {
    const random = createRandom(4);
    const data = series(Array.from({ length: 100 }, () => random()));
    const index = sentimentIndex([{ key: 'a', data }]);
    expect(sentimentComparisons(index).map((c) => c.key)).toEqual([
      'yesterday',
      'lastWeek',
      'lastMonth',
      'yearHigh',
      'yearLow',
    ]);
  });
});
