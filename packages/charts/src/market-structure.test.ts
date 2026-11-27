import { describe, expect, it } from 'vitest';
import type { OhlcBar } from '@market-chart/core';
import { generateBars } from '@market-chart/testing';
import { computeMarketStructure } from './market-structure.js';

const t = (i: number) => 1_000_000 + i * 60_000;
const b = (i: number, open: number, high: number, low: number, close: number): OhlcBar => ({
  time: t(i),
  open,
  high,
  low,
  close,
});

/**
 * With `swingLength: 1`:
 * - swing high 13 (bar 1) and swing low 7 (bar 3);
 * - bar 5 closes above 13: bullish BOS, order block = last bearish candle before it (bar 3, 7–10);
 * - bars 4–6 leave a bullish fair value gap 11–13 (at bar 5);
 * - swing high 15 (bar 6); bar 8 closes below 7: bearish CHoCH, order block = bar 6 (13–15), and it
 *   invalidates the bullish block and fills the gap;
 * - swing low 6 (bar 8), swing high 15 again (bar 9): equal highs at 15;
 * - bar 11 trades above 15 (sweeps them) and closes above: bullish CHoCH, invalidating the bearish block.
 */
const bars = [
  b(0, 10, 11, 9, 10),
  b(1, 10, 13, 10, 12),
  b(2, 12, 12, 8, 9),
  b(3, 9, 10, 7, 8),
  b(4, 8, 11, 8, 11),
  b(5, 11, 14, 10, 13.5),
  b(6, 13.5, 15, 13, 14.5),
  b(7, 14.5, 14.6, 12, 12.5),
  b(8, 12.5, 12.6, 6, 6.5),
  b(9, 6.5, 15, 6, 14),
  b(10, 13, 13, 12, 12.5),
  b(11, 12.5, 15.5, 12, 15.2),
];

describe('computeMarketStructure', () => {
  const s = computeMarketStructure(bars, { swingLength: 1 });

  it('finds swings and labels breaks as BOS or CHoCH', () => {
    expect(s.swings.map((w) => `${w.kind}@${w.index}=${w.price}`)).toEqual([
      'high@1=13',
      'low@3=7',
      'high@6=15',
      'low@8=6',
      'high@9=15',
    ]);
    expect(s.breaks).toEqual([
      { kind: 'bos', direction: 'bullish', price: 13, from: t(1), time: t(5) },
      { kind: 'choch', direction: 'bearish', price: 7, from: t(3), time: t(8) },
      { kind: 'choch', direction: 'bullish', price: 15, from: t(9), time: t(11) },
    ]);
  });

  it('marks order blocks and closes them when a close goes through', () => {
    expect(s.orderBlocks).toEqual([
      { direction: 'bullish', top: 10, bottom: 7, from: t(3), to: t(8) },
      { direction: 'bearish', top: 15, bottom: 13, from: t(6), to: t(11) },
      // The bullish break at bar 11: last bearish candle since the swing high at bar 9 is bar 10.
      { direction: 'bullish', top: 13, bottom: 12, from: t(10), to: null },
    ]);
  });

  it('finds fair value gaps and closes them when filled', () => {
    expect(s.fairValueGaps[0]).toEqual({
      direction: 'bullish',
      top: 13,
      bottom: 11,
      from: t(5),
      to: t(8),
    });
    // A minimum size leaves out smaller gaps.
    expect(
      computeMarketStructure(bars, { swingLength: 1, fvgMinSize: 2.5 }).fairValueGaps,
    ).toHaveLength(s.fairValueGaps.filter((g) => g.top - g.bottom >= 2.5).length);
  });

  it('finds equal highs and when they are swept', () => {
    expect(s.liquidity).toEqual([
      { side: 'high', price: 15, touches: [t(6), t(9)], from: t(6), to: t(11) },
    ]);
  });

  it('never looks ahead: a shorter history gives the same past', () => {
    const many = generateBars({ count: 600, interval: 60_000, seed: 31, startPrice: 100 });
    const full = computeMarketStructure(many, { swingLength: 4 });
    for (const m of [150, 333, 599]) {
      const part = computeMarketStructure(many.slice(0, m), { swingLength: 4 });
      const end = many[m - 1]!.time;
      expect(part.breaks).toEqual(full.breaks.filter((x) => x.time <= end));
      // Zones that had closed by then closed at the same time; open ones may close later.
      const closedBy = (to: number | null) => to !== null && to <= end;
      const same = (a: readonly { from: number; to: number | null }[], b: typeof a) =>
        expect(a.map((z) => [z.from, closedBy(z.to) ? z.to : null])).toEqual(
          // A gap is dated at its middle bar but known only once the third bar has closed.
          b.filter((z) => z.from < end).map((z) => [z.from, closedBy(z.to) ? z.to : null]),
        );
      same(part.fairValueGaps, full.fairValueGaps);
    }
    expect(full.breaks.length).toBeGreaterThan(5);
  });

  it('rejects bad options and unsorted bars', () => {
    expect(() => computeMarketStructure(bars, { swingLength: 0 })).toThrow(/swingLength/);
    expect(() => computeMarketStructure(bars, { liquidityTolerance: 1 })).toThrow(
      /liquidityTolerance/,
    );
    expect(() => computeMarketStructure([bars[1]!, bars[0]!])).toThrow(/sorted/);
    expect(computeMarketStructure([])).toEqual({
      swings: [],
      breaks: [],
      orderBlocks: [],
      fairValueGaps: [],
      liquidity: [],
    });
  });
});
