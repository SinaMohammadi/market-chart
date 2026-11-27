import type { OhlcBar } from '@market-chart/core';
import { ChartsError } from './types.js';

export type StructureDirection = 'bullish' | 'bearish';

/** A confirmed swing point: higher (lower) than the `swingLength` bars on each side. */
export interface SwingPoint {
  readonly kind: 'high' | 'low';
  readonly time: number;
  readonly price: number;
  /** Index in the input bars. */
  readonly index: number;
}

/**
 * A close beyond the last unbroken swing: a break of structure (`bos`) continues the trend, a change of
 * character (`choch`) reverses it.
 */
export interface StructureBreak {
  readonly kind: 'bos' | 'choch';
  readonly direction: StructureDirection;
  /** The swing level that was broken. */
  readonly price: number;
  /** Time of the swing that was broken. */
  readonly from: number;
  /** Time of the bar whose close broke it. */
  readonly time: number;
}

/** A price zone that starts at `from` and is active until `to` (null: still active). */
export interface StructureZone {
  readonly direction: StructureDirection;
  readonly top: number;
  readonly bottom: number;
  readonly from: number;
  /** When the zone stopped (an order block closed through, a gap filled), or null. */
  readonly to: number | null;
}

/** Equal highs or lows: resting liquidity above (`high`) or below (`low`) them, until swept. */
export interface LiquidityLevel {
  readonly side: 'high' | 'low';
  /** The outermost of the equal swings (the level a sweep has to pass). */
  readonly price: number;
  /** Times of the swings that form it (two or more). */
  readonly touches: readonly number[];
  readonly from: number;
  /** When price traded beyond it, or null. */
  readonly to: number | null;
}

export interface MarketStructure {
  readonly swings: readonly SwingPoint[];
  readonly breaks: readonly StructureBreak[];
  readonly orderBlocks: readonly StructureZone[];
  readonly fairValueGaps: readonly StructureZone[];
  readonly liquidity: readonly LiquidityLevel[];
}

export interface MarketStructureOptions {
  /** Bars on each side that confirm a swing (default 5). A swing is known `swingLength` bars after it. */
  readonly swingLength?: number;
  /** Smallest fair value gap, in price units (default 0: every gap). */
  readonly fvgMinSize?: number;
  /** Swings within this fraction of the price count as equal (default 0.001 = 0.1 %). */
  readonly liquidityTolerance?: number;
}

const MAX_OPEN_SWINGS = 100;
/** Active zones tracked per kind; beyond this the oldest stop being checked (they stay in the result). */
const MAX_ACTIVE = 1000;

type MutableZone = { -readonly [K in keyof StructureZone]: StructureZone[K] };

/** Removes the items matching `closed` from `list` and returns them. */
function closeWhere<T>(list: T[], closed: (item: T) => boolean): T[] {
  const out: T[] = [];
  let w = 0;
  for (const item of list) {
    if (closed(item)) out.push(item);
    else list[w++] = item;
  }
  list.length = w;
  return out;
}

function track<T>(active: T[], item: T): void {
  active.push(item);
  if (active.length > MAX_ACTIVE) active.shift();
}

interface OpenLevel {
  side: 'high' | 'low';
  price: number;
  touches: number[];
  from: number;
  to: number | null;
}

/**
 * Detects market structure in OHLC bars, in one pass and without looking ahead: swings are confirmed
 * `swingLength` bars later, and every break, order block, gap and liquidity level is what was known at its
 * bar. The rules:
 *
 * - **BOS / CHoCH:** a close above the last unbroken swing high (below the last swing low) breaks it; a
 *   `choch` when it goes against the trend set by the previous break, a `bos` otherwise.
 * - **Order block:** on a bullish break, the last bearish candle (close < open) between the broken swing and
 *   the breaking bar, as a zone from its low to its high; invalidated when a close goes below the zone
 *   (above it for a bearish block).
 * - **Fair value gap:** three bars where the third's low is above the first's high (bullish; the reverse for
 *   bearish), the gap between them, at the middle bar; filled when price trades through all of it.
 * - **Liquidity:** two or more swing highs (lows) within `liquidityTolerance` of each other; swept when a
 *   later high goes above the highest of them (a low below the lowest).
 */
export function computeMarketStructure(
  bars: readonly OhlcBar[],
  options: MarketStructureOptions = {},
): MarketStructure {
  const length = options.swingLength ?? 5;
  if (!Number.isInteger(length) || length < 1 || length > 500)
    throw new ChartsError('swingLength must be an integer from 1 to 500');
  const minGap = options.fvgMinSize ?? 0;
  const tolerance = options.liquidityTolerance ?? 0.001;
  if (!(minGap >= 0)) throw new ChartsError('fvgMinSize must be 0 or more');
  if (!(tolerance >= 0 && tolerance < 1))
    throw new ChartsError('liquidityTolerance must be in [0, 1)');

  const swings: SwingPoint[] = [];
  const breaks: StructureBreak[] = [];
  const orderBlocks: MutableZone[] = [];
  const gaps: MutableZone[] = [];
  const levels: OpenLevel[] = [];
  const activeBlocks: MutableZone[] = [];
  const activeGaps: MutableZone[] = [];
  const activeLevels: OpenLevel[] = [];
  /** Unswept single swings that may become equal highs / lows. */
  const openSwings: SwingPoint[] = [];

  let trend: 0 | 1 | -1 = 0;
  let lastHigh: SwingPoint | null = null;
  let lastLow: SwingPoint | null = null;

  const isSwing = (i: number, kind: 'high' | 'low'): boolean => {
    const value = kind === 'high' ? bars[i]!.high : bars[i]!.low;
    for (let j = i - length; j <= i + length; j++) {
      if (j === i) continue;
      const other = kind === 'high' ? bars[j]!.high : bars[j]!.low;
      // Strictly beyond the bars before it, at least equal to the ones after (the first of a flat top wins).
      if (
        kind === 'high'
          ? j < i
            ? other >= value
            : other > value
          : j < i
            ? other <= value
            : other < value
      )
        return false;
    }
    return true;
  };

  const addLiquidity = (swing: SwingPoint): void => {
    const near = (price: number) =>
      Math.abs(price - swing.price) <= tolerance * Math.abs(swing.price);
    const level = activeLevels.find((l) => l.side === swing.kind && near(l.price));
    if (level) {
      level.touches.push(swing.time);
      level.price =
        swing.kind === 'high'
          ? Math.max(level.price, swing.price)
          : Math.min(level.price, swing.price);
      return;
    }
    const index = openSwings.findIndex((s) => s.kind === swing.kind && near(s.price));
    if (index >= 0) {
      const first = openSwings[index]!;
      openSwings.splice(index, 1);
      const created: OpenLevel = {
        side: swing.kind,
        price:
          swing.kind === 'high'
            ? Math.max(first.price, swing.price)
            : Math.min(first.price, swing.price),
        touches: [first.time, swing.time],
        from: first.time,
        to: null,
      };
      levels.push(created);
      track(activeLevels, created);
      return;
    }
    openSwings.push(swing);
    if (openSwings.length > MAX_OPEN_SWINGS) openSwings.shift();
  };

  const addBlock = (direction: StructureDirection, index: number): void => {
    const b = bars[index]!;
    const zone: MutableZone = { direction, top: b.high, bottom: b.low, from: b.time, to: null };
    orderBlocks.push(zone);
    track(activeBlocks, zone);
  };

  const lastOpposite = (from: number, to: number, bearishCandle: boolean): number => {
    for (let j = to; j >= from; j--) {
      const b = bars[j]!;
      if (bearishCandle ? b.close < b.open : b.close > b.open) return j;
    }
    return -1;
  };

  for (let k = 0; k < bars.length; k++) {
    const bar = bars[k]!;
    if (k > 0 && bar.time <= bars[k - 1]!.time)
      throw new ChartsError('bars must be sorted by time');

    // Sweeps and invalidations by this bar (of things formed before it). Only active items are checked, and
    // closed ones leave the active lists, so long histories stay linear.
    closeWhere(activeLevels, (level) =>
      level.side === 'high' ? bar.high > level.price : bar.low < level.price,
    ).forEach((level) => (level.to = bar.time));
    closeWhere(openSwings, (swing) =>
      swing.kind === 'high' ? bar.high > swing.price : bar.low < swing.price,
    );
    closeWhere(activeBlocks, (zone) =>
      zone.direction === 'bullish' ? bar.close < zone.bottom : bar.close > zone.top,
    ).forEach((zone) => (zone.to = bar.time));
    closeWhere(activeGaps, (gap) =>
      gap.direction === 'bullish' ? bar.low <= gap.bottom : bar.high >= gap.top,
    ).forEach((gap) => (gap.to = bar.time));

    // Fair value gap formed by bars k−2, k−1, k (dated at the middle bar).
    if (k >= 2) {
      const first = bars[k - 2]!;
      let gap: MutableZone | null = null;
      if (bar.low > first.high && bar.low - first.high >= minGap)
        gap = {
          direction: 'bullish',
          top: bar.low,
          bottom: first.high,
          from: bars[k - 1]!.time,
          to: null,
        };
      else if (bar.high < first.low && first.low - bar.high >= minGap)
        gap = {
          direction: 'bearish',
          top: first.low,
          bottom: bar.high,
          from: bars[k - 1]!.time,
          to: null,
        };
      if (gap) {
        gaps.push(gap);
        track(activeGaps, gap);
      }
    }

    // Swing confirmed now: the bar `length` bars ago.
    const i = k - length;
    if (i >= length) {
      for (const kind of ['high', 'low'] as const) {
        if (!isSwing(i, kind)) continue;
        const swing: SwingPoint = {
          kind,
          time: bars[i]!.time,
          price: kind === 'high' ? bars[i]!.high : bars[i]!.low,
          index: i,
        };
        swings.push(swing);
        if (kind === 'high') lastHigh = swing;
        else lastLow = swing;
        addLiquidity(swing);
      }
    }

    // Structure breaks on the close.
    if (lastHigh && bar.close > lastHigh.price && lastHigh.index < k) {
      breaks.push({
        kind: trend === -1 ? 'choch' : 'bos',
        direction: 'bullish',
        price: lastHigh.price,
        from: lastHigh.time,
        time: bar.time,
      });
      trend = 1;
      const ob = lastOpposite(lastHigh.index, k - 1, true);
      if (ob >= 0) addBlock('bullish', ob);
      lastHigh = null;
    } else if (lastLow && bar.close < lastLow.price && lastLow.index < k) {
      breaks.push({
        kind: trend === 1 ? 'choch' : 'bos',
        direction: 'bearish',
        price: lastLow.price,
        from: lastLow.time,
        time: bar.time,
      });
      trend = -1;
      const ob = lastOpposite(lastLow.index, k - 1, false);
      if (ob >= 0) addBlock('bearish', ob);
      lastLow = null;
    }
  }

  return {
    swings,
    breaks,
    orderBlocks: orderBlocks.map((z) => ({ ...z })),
    fairValueGaps: gaps.map((g) => ({ ...g })),
    liquidity: levels.map((l) => ({ ...l, touches: [...l.touches] })),
  };
}
