import type { LinePoint, OhlcBar } from '@market-chart/core';
import { OverviewError } from './errors.js';

/** `simple`: p/p₋₁ − 1; `log`: ln(p/p₋₁); `none`: the values themselves (levels, or returns you computed). */
export type ReturnKind = 'simple' | 'log' | 'none';

/** Points or bars (bars by their close). */
export type PriceSeries = readonly (LinePoint | OhlcBar)[];

const valueOf = (p: LinePoint | OhlcBar): number => ('close' in p ? p.close : p.value);

/**
 * Returns of a series keyed by the time of the later point. Points that are not positive finite numbers
 * (for `simple` and `log`) break the chain: the next return starts after them.
 */
export function returnsOf(data: PriceSeries, kind: ReturnKind = 'log'): Map<number, number> {
  const out = new Map<number, number>();
  let previous: number | null = null;
  for (const point of data) {
    const value = valueOf(point);
    if (kind === 'none') {
      if (Number.isFinite(value)) out.set(point.time, value);
      continue;
    }
    if (!Number.isFinite(value) || value <= 0) {
      previous = null;
      continue;
    }
    if (previous !== null)
      out.set(point.time, kind === 'log' ? Math.log(value / previous) : value / previous - 1);
    previous = value;
  }
  return out;
}

/** Pearson correlation coefficient of two equally long samples; NaN with fewer than 2 or no variance. */
export function pearson(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new OverviewError('samples must have the same length');
  const n = a.length;
  if (n < 2) return Number.NaN;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= n;
  mb /= n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i]! - ma;
    const db = b[i]! - mb;
    cov += da * db;
    va += da * da;
    vb += db * db;
  }
  if (!(va > 0) || !(vb > 0)) return Number.NaN;
  return Math.max(-1, Math.min(1, cov / Math.sqrt(va * vb)));
}

export interface CorrelationInput {
  readonly symbol: string;
  readonly data: PriceSeries;
}

export interface CorrelationOptions {
  /** How values become returns before correlating (default `log`). */
  readonly returns?: ReturnKind;
  /** Use only the latest `window` returns of each symbol (default: all). */
  readonly window?: number;
  /** Fewest shared returns for a coefficient; pairs with fewer get NaN (default 10). */
  readonly minOverlap?: number;
}

export interface CorrelationResult {
  readonly symbols: readonly string[];
  /** `values[i][j]`: correlation of symbols i and j (1 on the diagonal, NaN without enough data). */
  readonly values: readonly (readonly number[])[];
  /** Number of shared returns per pair. */
  readonly overlap: readonly (readonly number[])[];
}

/**
 * Pairwise correlation of returns. Each pair uses the times both symbols have (pairwise deletion), so a
 * symbol with a shorter history still correlates with the others over its own period.
 */
export function correlationMatrix(
  inputs: readonly CorrelationInput[],
  options: CorrelationOptions = {},
): CorrelationResult {
  const seen = new Set<string>();
  for (const input of inputs) {
    if (seen.has(input.symbol))
      throw new OverviewError(`duplicate symbol "${input.symbol.slice(0, 64)}"`);
    seen.add(input.symbol);
  }
  const minOverlap = Math.max(2, Math.floor(options.minOverlap ?? 10));
  const window = options.window && options.window > 0 ? Math.floor(options.window) : 0;
  const returns = inputs.map((input) => {
    const r = returnsOf(input.data, options.returns ?? 'log');
    if (!window || r.size <= window) return r;
    return new Map([...r].slice(r.size - window));
  });
  const n = inputs.length;
  const values = Array.from({ length: n }, () => new Array<number>(n).fill(Number.NaN));
  const overlap = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    overlap[i]![i] = returns[i]!.size;
    values[i]![i] = returns[i]!.size >= minOverlap ? 1 : Number.NaN;
    for (let j = i + 1; j < n; j++) {
      const a: number[] = [];
      const b: number[] = [];
      const other = returns[j]!;
      for (const [time, value] of returns[i]!) {
        const w = other.get(time);
        if (w === undefined) continue;
        a.push(value);
        b.push(w);
      }
      const r = a.length >= minOverlap ? pearson(a, b) : Number.NaN;
      values[i]![j] = values[j]![i] = r;
      overlap[i]![j] = overlap[j]![i] = a.length;
    }
  }
  return { symbols: inputs.map((i) => i.symbol), values, overlap };
}
