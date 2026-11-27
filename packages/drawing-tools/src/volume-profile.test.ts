import { describe, expect, it } from 'vitest';
import { rangeVolumeProfile } from './tools/volume-profile.js';

const bar = (open: number, high: number, low: number, close: number, volume: number) => ({
  open,
  high,
  low,
  close,
  volume,
});

describe('rangeVolumeProfile', () => {
  it('spreads volume over the rows each bar covers, split by direction', () => {
    // Range 100–104 in 4 rows of 1.
    const p = rangeVolumeProfile(
      [
        bar(100, 102, 100, 101.5, 40),
        bar(103, 104, 102.5, 102.6, 20),
        bar(101, 101.5, 101, 101.2, 30),
      ],
      4,
    )!;
    expect([p.low, p.high, p.rowSize]).toEqual([100, 104, 1]);
    // Bar 1 (up, 100–102) covers rows 0–2: 40/3 each. Bar 2 (down, 102.5–104) covers rows 2–3: 10 each.
    // Bar 3 (up, 101–101.5) is in row 1.
    expect(p.up.map((v) => +v.toFixed(3))).toEqual([13.333, 43.333, 13.333, 0]);
    expect(p.down).toEqual([0, 0, 10, 10]);
    expect(p.total).toBeCloseTo(90, 9);
    // The point of control is row 1; the value area (70 % = 63) adds the larger neighbour first.
    expect(p.poc).toBe(1);
    expect([p.valueAreaLow, p.valueAreaHigh]).toEqual([1, 2]);
    expect(p.counted).toBe(false);
  });

  it('counts bars when there is no volume, and handles a flat range and no bars', () => {
    const counted = rangeVolumeProfile(
      [bar(1, 2, 1, 2, Number.NaN), bar(2, 2, 1, 1, Number.NaN)],
      2,
    )!;
    expect(counted.counted).toBe(true);
    expect(counted.total).toBeCloseTo(2, 9);
    const flat = rangeVolumeProfile([bar(5, 5, 5, 5, 10), bar(5, 5, 5, 5, 10)])!;
    expect(flat.up).toEqual([20]);
    expect(flat.poc).toBe(0);
    expect(rangeVolumeProfile([])).toBeNull();
  });
});
