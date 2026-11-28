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
}

export interface SparklineGeometry {
  /** `[x, y]` in CSS px, gaps (NaN values) left out. */
  readonly points: readonly (readonly [number, number])[];
  readonly first: number | null;
  readonly last: number | null;
  readonly min: number | null;
  readonly max: number | null;
  /** Percent change from the first value (or the baseline) to the last; null without two values. */
  readonly change: number | null;
  readonly trend: 'up' | 'down' | 'flat';
  /** y of the baseline, when one is given. */
  readonly baselineY: number | null;
}

const valueOf = (p: number | LinePoint | OhlcBar): number =>
  typeof p === 'number' ? p : 'close' in p ? p.close : p.value;

/** Geometry of a small line chart without axes (watchlists, tables). Equal spacing by index. */
export function sparklinePoints(data: SparklineData, box: SparklineBox): SparklineGeometry {
  const pad = Math.max(0, box.padding ?? 2);
  const values = data.map(valueOf);
  const finite = values.filter(Number.isFinite);
  const baseline =
    box.baseline !== undefined && box.baseline !== null && Number.isFinite(box.baseline)
      ? box.baseline
      : null;
  if (!finite.length)
    return {
      points: [],
      first: null,
      last: null,
      min: null,
      max: null,
      change: null,
      trend: 'flat',
      baselineY: null,
    };
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const lo = baseline === null ? min : Math.min(min, baseline);
  const hi = baseline === null ? max : Math.max(max, baseline);
  const innerW = Math.max(0, box.width - 2 * pad);
  const innerH = Math.max(0, box.height - 2 * pad);
  const y = (v: number) => (hi === lo ? box.height / 2 : pad + ((hi - v) / (hi - lo)) * innerH);
  const step = values.length > 1 ? innerW / (values.length - 1) : 0;
  const points: [number, number][] = [];
  values.forEach((v, i) => {
    if (Number.isFinite(v)) points.push([pad + i * step, y(v)]);
  });
  const first = finite[0]!;
  const last = finite[finite.length - 1]!;
  const from = baseline ?? first;
  const change =
    finite.length > 1 || baseline !== null
      ? from !== 0
        ? ((last - from) / Math.abs(from)) * 100
        : null
      : null;
  return {
    points,
    first,
    last,
    min,
    max,
    change,
    trend: last > from ? 'up' : last < from ? 'down' : 'flat',
    baselineY: baseline === null ? null : y(baseline),
  };
}
