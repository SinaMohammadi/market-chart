import { describe, expect, it } from 'vitest';
import { createTradingSession } from '@market-chart/core';
import * as defs from './definitions/index.js';
import { computeIndicator } from './runner.js';
import type { Bar, IndicatorContext, IndicatorDefinition, VolumeDeltaSource } from './types.js';

const HOUR = 3_600_000;
const cvd = defs.cvd as unknown as IndicatorDefinition;

const bar = (time: number, o: number, h: number, l: number, c: number, volume = 100): Bar => ({
  time,
  open: o,
  high: h,
  low: l,
  close: c,
  volume,
});

function run(
  bars: readonly Bar[],
  params: Record<string, unknown> = {},
  context?: IndicatorContext,
): { cvd: number[]; delta: number[] } {
  const r = computeIndicator(cvd, bars, params, context);
  return {
    cvd: Array.from(r.values[0]!.slice(0, r.length)),
    delta: Array.from(r.values[1]!.slice(0, r.length)),
  };
}

/** A source with buy/sell volume for some bar times only. */
function source(byTime: Record<number, [number, number]>): VolumeDeltaSource {
  return {
    at: (time) => {
      const v = byTime[time];
      return v ? { buy: v[0], sell: v[1] } : null;
    },
  };
}

describe('Cumulative Volume Delta', () => {
  const t0 = Date.UTC(2024, 0, 8, 20);
  // Close in the upper quarter, at the low, at the top, and a doji with no range.
  const bars = [
    bar(t0, 10, 12, 8, 11),
    bar(t0 + HOUR, 11, 12, 9, 9),
    bar(t0 + 2 * HOUR, 9, 10, 9, 10),
    bar(t0 + 3 * HOUR, 10, 10, 10, 10),
    bar(t0 + 4 * HOUR, 10, 11, 9, 10.5),
  ];

  it('estimates each bar from where the close sits in its range', () => {
    // 100 × ((close − low) − (high − close)) / (high − low)
    const { delta, cvd: total } = run(bars, { anchor: 'none' });
    expect(delta).toEqual([50, -100, 100, 0, 50]);
    expect(total).toEqual([50, -50, 50, 50, 100]);
  });

  it('can use the bar direction instead', () => {
    const { delta } = run(bars, { anchor: 'none', method: 'direction' });
    expect(delta).toEqual([100, -100, 100, 0, 100]);
  });

  it('resets at each UTC day by default, and at each trading day with a session', () => {
    // t0 is 20:00 UTC: bars at 00:00 UTC and later start a new UTC day.
    expect(run(bars).cvd).toEqual([50, -50, 50, 50, 50]);
    // New York closes at 16:00 (21:00 UTC): the bar at 21:00 UTC already belongs to the next trading day.
    const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });
    expect(run(bars, {}, { session: nyse }).cvd).toEqual([50, -100, 0, 0, 50]);
  });

  it('uses trade data when given, estimating bars without it (auto)', () => {
    const trades = source({ [t0]: [70, 30], [t0 + HOUR]: [10, 90] });
    const auto = run(bars, { anchor: 'none' }, { session: null, volumeDelta: trades });
    expect(auto.delta).toEqual([40, -80, 100, 0, 50]);
    expect(auto.cvd).toEqual([40, -40, 60, 60, 110]);
    // `trades`: no value (and no change of the total) where there is no trade data.
    const strict = run(
      bars,
      { anchor: 'none', method: 'trades' },
      { session: null, volumeDelta: trades },
    );
    expect(strict.delta.slice(0, 2)).toEqual([40, -80]);
    expect(strict.cvd.slice(2).every(Number.isNaN)).toBe(true);
    // A failing source is treated as missing data, not as an error.
    const broken: VolumeDeltaSource = {
      at: () => {
        throw new Error('down');
      },
    };
    expect(run(bars, { anchor: 'none' }, { session: null, volumeDelta: broken }).delta).toEqual([
      50, -100, 100, 0, 50,
    ]);
  });
});
