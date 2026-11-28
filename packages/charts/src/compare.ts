import { EventEmitter, safeText } from '@market-chart/core';
import type {
  ChartApi,
  LinePoint,
  OhlcBar,
  PriceScaleMode,
  SeriesApi,
  Unsubscribe,
} from '@market-chart/core';
import { ChartsError } from './types.js';

/** Default colours of compared symbols, used in turn (chosen to stay apart from the up/down colours). */
export const COMPARE_COLORS: readonly string[] = [
  '#f5a623',
  '#7e57c2',
  '#00acc1',
  '#ec407a',
  '#8d6e63',
  '#9ccc65',
  '#5c6bc0',
  '#ffca28',
];

/** Longest symbol accepted (matches the interface's stored-symbol limit). */
const MAX_SYMBOL_LENGTH = 64;

export interface CompareOptions {
  /** Colours of compared symbols, used in turn; freed colours are reused first. */
  readonly colors?: readonly string[];
  /** Price scale shared with the main series (default `right`). */
  readonly priceScaleId?: string;
  /** Pane of the main series (default 0). */
  readonly pane?: number;
  /** Scale mode while comparisons exist (default `percentage`); the previous mode returns afterwards. */
  readonly mode?: Extract<PriceScaleMode, 'percentage' | 'indexed'>;
  /** Line width in CSS px (default 2). */
  readonly lineWidth?: number;
  /** Most comparisons at once (default 10). */
  readonly maxItems?: number;
}

export interface CompareItemOptions {
  /** Legend title (default: the symbol). Cleaned of control characters. */
  readonly title?: string;
  readonly color?: string;
}

export interface CompareItem {
  readonly symbol: string;
  readonly title: string;
  readonly color: string;
  readonly series: SeriesApi<'line'>;
}

export interface CompareEvents {
  /** A comparison was added, removed or replaced. */
  change: { readonly items: readonly CompareItem[] };
}

/** Bars (plotted by their closes) or points. */
export type CompareData = readonly (OhlcBar | LinePoint)[];

export interface CompareController {
  /**
   * Adds a symbol (or replaces its data when it is already compared) as a line measured from its own first
   * visible bar. The first comparison switches the scale to percentage.
   */
  add(symbol: string, data: CompareData, options?: CompareItemOptions): CompareItem;
  setData(symbol: string, data: CompareData): void;
  /** Updates or appends the latest point of a compared symbol (realtime). */
  update(symbol: string, point: OhlcBar | LinePoint): void;
  remove(symbol: string): boolean;
  clear(): void;
  has(symbol: string): boolean;
  list(): readonly CompareItem[];
  on<K extends keyof CompareEvents>(
    event: K,
    listener: (payload: CompareEvents[K]) => void,
  ): Unsubscribe;
  /** Removes every comparison series and restores the scale mode. */
  destroy(): void;
  readonly destroyed: boolean;
}

const toPoint = (p: OhlcBar | LinePoint): LinePoint =>
  'close' in p ? { time: p.time, value: p.close } : { time: p.time, value: p.value };

/**
 * Compare symbols: other symbols drawn over the main series as percent change from the first visible bar
 * (series option `rebase`). The application supplies each symbol's data; `compareCapability` connects it to
 * the interface's "Compare symbol" button and symbol search.
 */
export function createCompare(chart: ChartApi, options: CompareOptions = {}): CompareController {
  const colors = options.colors?.length ? options.colors : COMPARE_COLORS;
  const priceScaleId = options.priceScaleId ?? 'right';
  const mode = options.mode ?? 'percentage';
  const maxItems = Math.max(1, Math.floor(options.maxItems ?? 10));
  const items: CompareItem[] = [];
  const emitter = new EventEmitter<CompareEvents>();
  let previousMode: PriceScaleMode | null = null;
  let destroyed = false;
  /** While clearing, one `change` is reported at the end. */
  let batching = false;

  const scale = () => chart.priceScale(priceScaleId, options.pane ?? 0);
  const changed = () => {
    if (!batching) emitter.emit('change', { items: items.slice() });
  };
  const find = (symbol: string) => items.find((item) => item.symbol === symbol);
  const alive = () => {
    if (destroyed) throw new ChartsError('this comparison has been destroyed');
  };
  const required = (symbol: string): CompareItem => {
    const item = find(symbol);
    if (!item) throw new ChartsError(`"${safeText(symbol, 64)}" is not compared`);
    return item;
  };

  const restoreMode = () => {
    if (items.length || previousMode === null) return;
    if (!chart.destroyed) scale().applyOptions({ mode: previousMode });
    previousMode = null;
  };

  const forget = (item: CompareItem) => {
    items.splice(items.indexOf(item), 1);
    restoreMode();
    changed();
  };

  const offRemoved = chart.on('seriesRemoved', ({ seriesId }) => {
    const item = items.find((i) => i.series.id === seriesId);
    if (item) forget(item);
  });

  const nextColor = () => {
    const used = new Set(items.map((i) => i.color));
    return colors.find((c) => !used.has(c)) ?? colors[items.length % colors.length]!;
  };

  return {
    get destroyed() {
      return destroyed;
    },
    add(symbol, data, itemOptions = {}) {
      alive();
      if (typeof symbol !== 'string' || !symbol.trim() || symbol.length > MAX_SYMBOL_LENGTH)
        throw new ChartsError(`symbol must be 1 to ${MAX_SYMBOL_LENGTH} characters`);
      const existing = find(symbol);
      if (existing) {
        existing.series.setData(data.map(toPoint));
        return existing;
      }
      if (items.length >= maxItems)
        throw new ChartsError(`at most ${maxItems} symbols can be compared`);
      const title = safeText(itemOptions.title ?? symbol, 64) || safeText(symbol, 64);
      const color = itemOptions.color ?? nextColor();
      if (previousMode === null) {
        const current = scale().options().mode;
        if (current !== mode) {
          previousMode = current;
          scale().applyOptions({ mode });
        }
      }
      const series = chart.addSeries('line', {
        title,
        color,
        lineWidth: options.lineWidth ?? 2,
        pane: options.pane ?? 0,
        priceScaleId,
        rebase: true,
        priceLineVisible: false,
      });
      series.setData(data.map(toPoint));
      const item: CompareItem = { symbol, title, color, series };
      items.push(item);
      changed();
      return item;
    },
    setData(symbol, data) {
      alive();
      required(symbol).series.setData(data.map(toPoint));
    },
    update(symbol, point) {
      alive();
      required(symbol).series.update(toPoint(point));
    },
    remove(symbol) {
      if (destroyed) return false;
      const item = find(symbol);
      if (!item) return false;
      // `seriesRemoved` forgets the item.
      chart.removeSeries(item.series);
      if (items.includes(item)) forget(item);
      return true;
    },
    clear() {
      if (!items.length) return;
      batching = true;
      try {
        for (const item of items.slice()) this.remove(item.symbol);
      } finally {
        batching = false;
      }
      changed();
    },
    has: (symbol) => !!find(symbol),
    list: () => items.slice(),
    on: (event, listener) => emitter.on(event, listener),
    destroy() {
      if (destroyed) return;
      this.clear();
      destroyed = true;
      offRemoved();
      emitter.clear();
    },
  };
}

/** The interface's `compare` capability (structurally `ChartUiCapabilities['compare']`). */
export interface CompareCapability {
  add(item: { readonly symbol: string; readonly name?: string }): Promise<void>;
  remove(symbol: string): void;
  list(): readonly {
    readonly symbol: string;
    readonly title: string;
    readonly color: string;
    readonly series: SeriesApi;
  }[];
  subscribe(listener: () => void): Unsubscribe;
}

/**
 * Connects a comparison to `@market-chart/ui`: pass the result as `capabilities.compare`, and the header's
 * "Compare symbol" button opens the symbol search in compare mode, loads the chosen symbol with `load` and
 * adds it; the legend lists comparisons with a remove button. A symbol without data rejects, so the
 * interface shows an error.
 */
export function compareCapability<T extends { readonly symbol: string; readonly name?: string }>(
  compare: CompareController,
  load: (symbol: string, item: T) => Promise<CompareData> | CompareData,
): CompareCapability {
  return {
    async add(item) {
      const data = await load(item.symbol, item as T);
      // The comparison may have been removed or destroyed while loading.
      if (compare.destroyed) return;
      if (!data.length) throw new ChartsError(`no data for ${safeText(item.symbol, 64)}`);
      compare.add(item.symbol, data);
    },
    remove: (symbol) => void compare.remove(symbol),
    list: () => compare.list(),
    subscribe: (listener) => compare.on('change', () => listener()),
  };
}
