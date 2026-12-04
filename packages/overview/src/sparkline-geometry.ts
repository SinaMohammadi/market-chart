import type { LinePoint, OhlcBar } from '@market-chart/core';

/** Values for a sparkline: numbers, points or bars (bars by their close). */
export type SparklineData = readonly (number | LinePoint | OhlcBar)[];

export interface SparklineBox {
  readonly width: number;
  readonly height: number;
  /** Space kept free at every edge in CSS px (default 2, room for the line width). */
  readonly padding?: number;
  /** A value to keep in the vertical range and mark (e.g. the previous close); default none. */
  readonly baseline?: number | null;
  /** Vertical range from the values (default) or, for bars, from their highs and lows (mini candles). */
  readonly range?: 'close' | 'highLow';
}

/** One drawn point with what it came from. */
export interface SparklineItem {
  /** Position in the input data. */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  /** The value (a bar's close). */
  readonly value: number;
  /** The point's or bar's time, null for plain numbers. */
  readonly time: number | null;
  /** The bar, for OHLC input. */
  readonly bar: OhlcBar | null;
}

export interface SparklineGeometry {
  /** `[x, y]` in CSS px, gaps (NaN values) left out. */
  readonly points: readonly (readonly [number, number])[];
  /** The same points with their data index, time, value and bar. */
  readonly items: readonly SparklineItem[];
  readonly first: number | null;
  readonly last: number | null;
  readonly min: number | null;
  readonly max: number | null;
  /** Positions in `items` of the highest and lowest value (-1 without data). */
  readonly highIndex: number;
  readonly lowIndex: number;
  /** Percent change from the first value (or the baseline) to the last; null without two values. */
  readonly change: number | null;
  readonly trend: 'up' | 'down' | 'flat';
  /** y of the baseline, when one is given. */
  readonly baselineY: number | null;
  /** Position in `items` of the point nearest to `x` (-1 without data). */
  nearest(x: number): number;
  valueToY(value: number): number;
  yToValue(y: number): number;
}

const valueOf = (p: number | LinePoint | OhlcBar): number =>
  typeof p === 'number' ? p : 'close' in p ? p.close : p.value;

const isBar = (p: number | LinePoint | OhlcBar): p is OhlcBar =>
  typeof p === 'object' && p !== null && 'close' in p;

/**
 * Recent values of an item from untrusted data (`history` of the market map and heat map): an array of
 * numbers, `{ time, value }` points or bars, at most the last `max`; entries without a finite value are left
 * out. Undefined when fewer than two values remain.
 */
export function historyOf(raw: unknown, max = 1000): SparklineData | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: (number | LinePoint | OhlcBar)[] = [];
  for (const p of raw.slice(-max) as unknown[]) {
    if (typeof p === 'number') {
      if (Number.isFinite(p)) out.push(p);
    } else if (typeof p === 'object' && p !== null) {
      const v = 'close' in p ? (p as OhlcBar).close : (p as LinePoint).value;
      if (typeof v === 'number' && Number.isFinite(v)) out.push(p as LinePoint | OhlcBar);
    }
  }
  return out.length >= 2 ? out : undefined;
}

/** Geometry of a small line chart without axes (watchlists, tables). Equal spacing by index. */
export function sparklinePoints(data: SparklineData, box: SparklineBox): SparklineGeometry {
  const pad = Math.max(0, box.padding ?? 2);
  const values = data.map(valueOf);
  const baseline =
    box.baseline !== undefined && box.baseline !== null && Number.isFinite(box.baseline)
      ? box.baseline
      : null;
  const innerW = Math.max(0, box.width - 2 * pad);
  const innerH = Math.max(0, box.height - 2 * pad);

  let lo = Infinity;
  let hi = -Infinity;
  let min = Infinity;
  let max = -Infinity;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    min = Math.min(min, v);
    max = Math.max(max, v);
    const p = data[i]!;
    if (box.range === 'highLow' && isBar(p) && Number.isFinite(p.high) && Number.isFinite(p.low)) {
      lo = Math.min(lo, p.low, v);
      hi = Math.max(hi, p.high, v);
    } else {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  });
  if (baseline !== null) {
    lo = Math.min(lo, baseline);
    hi = Math.max(hi, baseline);
  }
  const span = hi - lo;
  const valueToY = (v: number) => (!(span > 0) ? box.height / 2 : pad + ((hi - v) / span) * innerH);
  const yToValue = (y: number) => (!(span > 0) ? lo : hi - ((y - pad) / (innerH || 1)) * span);

  const step = values.length > 1 ? innerW / (values.length - 1) : 0;
  const items: SparklineItem[] = [];
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const p = data[i]!;
    items.push({
      index: i,
      x: pad + i * step,
      y: valueToY(v),
      value: v,
      time: typeof p === 'number' ? null : p.time,
      bar: isBar(p) ? p : null,
    });
  });

  const nearest = (x: number): number => {
    if (!items.length) return -1;
    // Items are sorted by x: binary search for the first at or after x, then compare with the one before.
    let a = 0;
    let b = items.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (items[m]!.x < x) a = m + 1;
      else b = m;
    }
    if (a > 0 && Math.abs(items[a - 1]!.x - x) <= Math.abs(items[a]!.x - x)) return a - 1;
    return a;
  };

  if (!items.length)
    return {
      points: [],
      items: [],
      first: null,
      last: null,
      min: null,
      max: null,
      highIndex: -1,
      lowIndex: -1,
      change: null,
      trend: 'flat',
      baselineY: null,
      nearest,
      valueToY,
      yToValue,
    };

  let highIndex = 0;
  let lowIndex = 0;
  items.forEach((item, i) => {
    if (item.value > items[highIndex]!.value) highIndex = i;
    if (item.value < items[lowIndex]!.value) lowIndex = i;
  });
  const first = items[0]!.value;
  const last = items[items.length - 1]!.value;
  const from = baseline ?? first;
  const change =
    items.length > 1 || baseline !== null
      ? from !== 0
        ? ((last - from) / Math.abs(from)) * 100
        : null
      : null;
  return {
    points: items.map((i) => [i.x, i.y] as const),
    items,
    first,
    last,
    min,
    max,
    highIndex,
    lowIndex,
    change,
    trend: last > from ? 'up' : last < from ? 'down' : 'flat',
    baselineY: baseline === null ? null : valueToY(baseline),
    nearest,
    valueToY,
    yToValue,
  };
}
