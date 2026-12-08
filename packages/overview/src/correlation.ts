import type { LinePoint, OhlcBar } from '@market-chart/core';
import { OverviewError } from './errors.js';

/** `simple`: p/p₋₁ − 1; `log`: ln(p/p₋₁); `none`: the values themselves (levels, or returns you computed). */
export type ReturnKind = 'simple' | 'log' | 'none';

/** Points or bars (bars by their close). */
export type PriceSeries = readonly (LinePoint | OhlcBar)[];

/** Value of a point, or close of a bar. */
export const valueOf = (p: LinePoint | OhlcBar): number => ('close' in p ? p.close : p.value);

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

/**
 * Order of the symbols that puts strongly correlated ones next to each other: average-linkage clustering on
 * the distance 1 − ρ (unknown correlations count as unrelated), each merge turned so the closest ends meet.
 * Returns the original indices in their new order.
 */
export function clusterOrder(values: readonly (readonly number[])[]): number[] {
  const n = values.length;
  const distance = (i: number, j: number): number => {
    const a = values[i]?.[j];
    const b = values[j]?.[i];
    const known = [a, b].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return known.length ? 1 - known.reduce((s, v) => s + v, 0) / known.length : 1;
  };
  let clusters = Array.from({ length: n }, (_, i) => [i]);
  const linkage = (a: readonly number[], b: readonly number[]): number => {
    let sum = 0;
    for (const i of a) for (const j of b) sum += distance(i, j);
    return sum / (a.length * b.length);
  };
  while (clusters.length > 1) {
    let best = Infinity;
    let pair: [number, number] = [0, 1];
    for (let a = 0; a < clusters.length; a++)
      for (let b = a + 1; b < clusters.length; b++) {
        const d = linkage(clusters[a]!, clusters[b]!);
        if (d < best - 1e-12) {
          best = d;
          pair = [a, b];
        }
      }
    const left = clusters[pair[0]]!;
    const right = clusters[pair[1]]!;
    // Of the four ways to join them, keep the one whose touching ends are most alike.
    const options = [
      [left, right],
      [left, [...right].reverse()],
      [[...left].reverse(), right],
      [[...left].reverse(), [...right].reverse()],
    ] as const;
    let joined = options[0];
    let gap = Infinity;
    for (const option of options) {
      const d = distance(option[0][option[0].length - 1]!, option[1][0]!);
      if (d < gap - 1e-12) {
        gap = d;
        joined = option;
      }
    }
    clusters = clusters.filter((_, i) => i !== pair[0] && i !== pair[1]);
    clusters.splice(pair[0], 0, [...joined[0], ...joined[1]]);
  }
  return clusters[0] ?? [];
}
