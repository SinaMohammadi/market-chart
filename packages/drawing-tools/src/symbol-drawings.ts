import { EventEmitter, safeText } from '@market-chart/core';
import type { Unsubscribe } from '@market-chart/core';
import type { DrawingManager } from './manager.js';
import { MAX_LOADED_DRAWINGS } from './manager.js';
import type { DrawingsSnapshot } from './serialization.js';
import { DRAWINGS_SCHEMA_VERSION, migrateSnapshot, validateDrawing } from './serialization.js';
import type { Drawing } from './types.js';
import { DrawingError } from './types.js';

export const SYMBOL_DRAWINGS_VERSION = 1;
/** Default for `maxSymbols`. */
export const MAX_DRAWING_SYMBOLS = 500;
/** Longest symbol name kept (characters). */
export const MAX_SYMBOL_LENGTH = 64;

/** The drawings of every symbol, plain JSON for storage (see `SymbolDrawings.load`). */
export interface SymbolDrawingsSnapshot {
  readonly version: number;
  readonly symbols: Readonly<Record<string, DrawingsSnapshot>>;
}

export interface SymbolDrawingsOptions {
  /** Most symbols kept; the one used longest ago is dropped first (default 500). */
  readonly maxSymbols?: number;
  /**
   * Maps a stored series id to a series of the chart when a symbol's drawings are shown (default: the same
   * id when that series exists, otherwise the chart's main series in pane 0).
   */
  readonly resolveSeriesId?: (storedId: string) => string | undefined;
}

export interface SymbolDrawingsEvents {
  /** The current symbol or the stored drawings changed. */
  change: { readonly symbol: string | null; readonly symbols: readonly string[] };
}

function validSymbol(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_SYMBOL_LENGTH &&
    safeText(value, MAX_SYMBOL_LENGTH) === value
    ? value
    : null;
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Drawings per symbol: each symbol keeps its own drawings on one chart. `setSymbol` stores the manager's
 * drawings under the current symbol and shows the next symbol's (the undo history starts again, so undo
 * cannot reach another symbol's drawings). The store follows every change of the manager, so `snapshot()`
 * is always current.
 */
export class SymbolDrawings {
  readonly manager: DrawingManager;
  /** Drawings by symbol; Map order is least recently used first. */
  private readonly stored = new Map<string, readonly Drawing[]>();
  private current: string | null = null;
  private switching = false;
  private destroyed = false;
  private readonly maxSymbols: number;
  private readonly resolveSeriesId: (storedId: string) => string | undefined;
  private readonly emitter = new EventEmitter<SymbolDrawingsEvents>();
  private readonly off: Unsubscribe;

  constructor(manager: DrawingManager, options: SymbolDrawingsOptions = {}) {
    const max = options.maxSymbols ?? MAX_DRAWING_SYMBOLS;
    if (!Number.isInteger(max) || max < 1)
      throw new DrawingError('maxSymbols must be a positive integer');
    this.manager = manager;
    this.maxSymbols = max;
    const chart = manager.chart;
    this.resolveSeriesId =
      options.resolveSeriesId ??
      ((id) =>
        chart.series().find((s) => s.id === id)?.id ??
        chart.series().find((s) => s.options().pane === 0)?.id);
    this.off = manager.on('change', () => {
      if (this.switching || this.current === null) return;
      this.capture();
      this.emit();
    });
  }

  on<K extends keyof SymbolDrawingsEvents>(
    event: K,
    listener: (payload: SymbolDrawingsEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  /** The symbol whose drawings are shown, or `null` before the first `setSymbol`. */
  symbol(): string | null {
    return this.current;
  }

  /** Symbols that have drawings. */
  symbols(): string[] {
    return [...this.stored.keys()];
  }

  /**
   * Shows a symbol's drawings, keeping the current ones under the current symbol. On the first call, drawings
   * already on the chart become the symbol's when it has none stored. Symbols are 1–64 characters without
   * control or bidi-control characters.
   */
  setSymbol(symbol: string): void {
    this.assertAlive();
    const next = validSymbol(symbol);
    if (!next)
      throw new DrawingError(
        `symbol must be 1–${MAX_SYMBOL_LENGTH} characters without control characters`,
      );
    if (next === this.current) return;
    const first = this.current === null;
    if (!first) this.capture();
    this.current = next;
    if (first && !this.stored.has(next)) this.capture();
    else this.show();
    this.emit();
  }

  /** Every symbol's drawings as plain JSON. */
  snapshot(): SymbolDrawingsSnapshot {
    return {
      version: SYMBOL_DRAWINGS_VERSION,
      symbols: Object.fromEntries(
        [...this.stored].map(([symbol, drawings]) => [
          symbol,
          {
            version: DRAWINGS_SCHEMA_VERSION,
            drawings: JSON.parse(JSON.stringify(drawings)) as Drawing[],
          },
        ]),
      ),
    };
  }

  /**
   * Replaces the stored drawings with an (untrusted) snapshot and shows the current symbol's. Invalid symbols,
   * snapshots and drawings are skipped and reported in `errors`; at most `maxSymbols` symbols and 5000
   * drawings per symbol are kept.
   */
  load(input: unknown): { errors: string[] } {
    this.assertAlive();
    const errors: string[] = [];
    this.stored.clear();
    const raw =
      input && typeof input === 'object' && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : null;
    const symbols = raw?.['symbols'];
    if (!raw || !symbols || typeof symbols !== 'object' || Array.isArray(symbols))
      errors.push('symbol drawings must be an object with symbols');
    else if (typeof raw['version'] === 'number' && raw['version'] > SYMBOL_DRAWINGS_VERSION)
      errors.push(`symbol drawings version ${raw['version']} is not supported`);
    else {
      for (const [key, value] of Object.entries(symbols as Record<string, unknown>)) {
        const symbol = validSymbol(key);
        if (!symbol) {
          errors.push(`invalid symbol "${safeText(key, MAX_SYMBOL_LENGTH)}"`);
          continue;
        }
        if (this.stored.size >= this.maxSymbols) {
          errors.push(`${symbol}: more than ${this.maxSymbols} symbols`);
          continue;
        }
        let list: unknown[];
        try {
          list = migrateSnapshot(value).drawings;
        } catch (error) {
          errors.push(`${symbol}: ${message(error)}`);
          continue;
        }
        const drawings: Drawing[] = [];
        list.slice(0, MAX_LOADED_DRAWINGS).forEach((d, i) => {
          try {
            drawings.push(validateDrawing(d, this.manager.registry));
          } catch (error) {
            errors.push(`${symbol}.drawings[${i}]: ${message(error)}`);
          }
        });
        if (list.length > MAX_LOADED_DRAWINGS)
          errors.push(`${symbol}: only the first ${MAX_LOADED_DRAWINGS} drawings were kept`);
        if (drawings.length) this.stored.set(symbol, drawings);
      }
    }
    if (this.current !== null) errors.push(...this.show());
    this.emit();
    return { errors };
  }

  /** Forgets a symbol's drawings (the chart is cleared when it is the current symbol). */
  remove(symbol: string): void {
    this.assertAlive();
    if (!this.stored.delete(symbol)) return;
    if (symbol === this.current) this.show();
    this.emit();
  }

  /** Stops following the manager (the drawings on the chart stay). */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.off();
    this.emitter.clear();
  }

  private assertAlive(): void {
    if (this.destroyed) throw new DrawingError('symbol drawings have been destroyed');
  }

  /** Stores the manager's drawings under the current symbol (most recently used last). */
  private capture(): void {
    const symbol = this.current;
    if (symbol === null) return;
    const drawings = this.manager.list();
    this.stored.delete(symbol);
    if (!drawings.length) return;
    this.stored.set(symbol, drawings);
    for (const key of this.stored.keys()) {
      if (this.stored.size <= this.maxSymbols) break;
      if (key !== symbol) this.stored.delete(key);
    }
  }

  /** Puts the current symbol's drawings on the chart with a fresh history. Returns load errors. */
  private show(): string[] {
    this.switching = true;
    try {
      const drawings = (this.current !== null && this.stored.get(this.current)) || [];
      const { errors } = this.manager.load(
        { version: DRAWINGS_SCHEMA_VERSION, drawings },
        { replace: true, resolveSeriesId: this.resolveSeriesId },
      );
      this.manager.select([]);
      this.manager.clearHistory();
      return errors;
    } finally {
      this.switching = false;
    }
  }

  private emit(): void {
    this.emitter.emit('change', { symbol: this.current, symbols: this.symbols() });
  }
}

/** Drawings per symbol on one chart's drawing manager (see `SymbolDrawings`). */
export function createSymbolDrawings(
  manager: DrawingManager,
  options?: SymbolDrawingsOptions,
): SymbolDrawings {
  return new SymbolDrawings(manager, options);
}
