import type { SeriesApi, SeriesType, Unsubscribe } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import { mainSeries } from './builtins/helpers.js';
import type { PriceSource, SeriesStyleKey, SeriesStylePreferences } from './style-preferences.js';

/** The groups of settings a chart type has (which series options its style can set). */
export type StyleKind = 'candles' | 'bars' | 'upDown' | 'line' | 'area' | 'baseline' | 'columns';

/**
 * Chart type ids (as a `chartType` capability names them) whose style can be edited before they are shown.
 * Other ids get the settings of their series type while they are on the chart.
 */
export const STYLE_KIND_BY_TYPE: Readonly<Record<string, StyleKind>> = {
  candlestick: 'candles',
  heikinAshi: 'candles',
  renko: 'candles',
  lineBreak: 'candles',
  rangeBars: 'candles',
  bar: 'bars',
  hollowCandles: 'upDown',
  volumeCandles: 'upDown',
  kagi: 'upDown',
  pointFigure: 'upDown',
  line: 'line',
  area: 'area',
  baseline: 'baseline',
  histogram: 'columns',
  columns: 'columns',
};

export const STYLE_KIND_BY_SERIES: Readonly<Record<SeriesType, StyleKind>> = {
  candlestick: 'candles',
  bar: 'bars',
  custom: 'upDown',
  line: 'line',
  area: 'area',
  baseline: 'baseline',
  histogram: 'columns',
};

/** The engine series type whose default options a kind shows before it is on the chart. */
export const SERIES_TYPE_OF_KIND: Readonly<Record<StyleKind, SeriesType>> = {
  candles: 'candlestick',
  bars: 'bar',
  upDown: 'custom',
  line: 'line',
  area: 'area',
  baseline: 'baseline',
  columns: 'histogram',
};

/** The series options each kind's style may set. */
export const STYLE_KEYS: Readonly<Record<StyleKind, readonly SeriesStyleKey[]>> = {
  candles: [
    'bodyVisible',
    'upColor',
    'downColor',
    'borderVisible',
    'borderUpColor',
    'borderDownColor',
    'wickVisible',
    'wickUpColor',
    'wickDownColor',
    'colorByPreviousClose',
  ],
  bars: ['upColor', 'downColor', 'openVisible', 'thinBars', 'colorByPreviousClose'],
  upDown: ['upColor', 'downColor'],
  line: ['color', 'lineWidth', 'lineStyle', 'lineType'],
  area: ['lineColor', 'topColor', 'bottomColor', 'lineWidth', 'lineStyle', 'lineType'],
  baseline: [
    'baseValue',
    'topLineColor',
    'topFillColor',
    'bottomLineColor',
    'bottomFillColor',
    'lineWidth',
    'lineStyle',
  ],
  columns: ['color'],
};

/** Kinds that draw one value per bar, so a price source applies to them. */
export const PRICE_SOURCE_KINDS: ReadonlySet<StyleKind> = new Set([
  'line',
  'area',
  'baseline',
  'columns',
]);

/** The chart type id the main series' style is kept under: the `chartType` capability's, else the series type. */
export function activeStyleType(ui: ChartUi, series: SeriesApi): string {
  try {
    const value = ui.capabilities.chartType?.value();
    if (typeof value === 'string' && value) return value;
  } catch {
    // A failing capability falls back to the series type.
  }
  return series.type;
}

/** The style overrides for a series of `seriesType` shown as chart type `typeId`. */
export function seriesOverrides(
  style: SeriesStylePreferences,
  typeId: string,
  seriesType: SeriesType,
): Record<string, unknown> {
  const own = style.byType[typeId] ?? {};
  const out: Record<string, unknown> = {};
  for (const key of STYLE_KEYS[STYLE_KIND_BY_SERIES[seriesType]])
    if (own[key] !== undefined) out[key] = own[key];
  if (style.lastPrice.color !== undefined) out['priceLineColor'] = style.lastPrice.color;
  if (style.lastPrice.lineStyle !== undefined) out['priceLineStyle'] = style.lastPrice.lineStyle;
  return out;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Puts the user's series style on the main series through the engine's style-override layer, so the
 * application's own options come back when the user resets it, and tells the application the price source.
 * With default preferences it touches nothing.
 */
export class SeriesStyler {
  private readonly offs: Unsubscribe[] = [];
  private styled: SeriesApi | null = null;
  /** What the application was last told; it is assumed to draw closes until told otherwise. */
  private source: PriceSource = 'close';
  private pending = false;
  private destroyed = false;

  constructor(
    private readonly ui: ChartUi,
    private readonly report: (error: unknown, where: string) => void,
  ) {
    const schedule = (): void => this.schedule();
    this.offs.push(
      // Synchronous, so the settings dialog reads the new options right after a change.
      ui.preferences.on('change', () => this.update()),
      ui.chart.on('seriesAdded', schedule),
      ui.chart.on('seriesRemoved', schedule),
    );
    this.update();
  }

  update(): void {
    if (this.destroyed || this.ui.chart.destroyed) return;
    const series = mainSeries(this.ui.context()) ?? null;
    const prefs = this.ui.preferences.get().seriesStyle;
    try {
      if (this.styled && this.styled !== series) {
        // A series that is no longer the main one gets its own options back (if it is still there).
        const old = this.styled;
        this.styled = null;
        if (this.ui.chart.series().includes(old) && Object.keys(old.styleOverrides()).length)
          old.setStyleOverrides(null);
      }
      if (series) {
        const overrides = seriesOverrides(prefs, activeStyleType(this.ui, series), series.type);
        // The countdown to bar close (Scales section) is in the same layer.
        const countdown = this.ui.preferences.get().scales.countdown;
        if (countdown !== undefined) overrides['countdownVisible'] = countdown;
        if (!same(overrides, series.styleOverrides()))
          series.setStyleOverrides(Object.keys(overrides).length ? (overrides as never) : null);
        this.styled = series;
      }
    } catch (error) {
      this.report(error, 'seriesStyle');
    }
    const setPriceSource = this.ui.capabilities.chartType?.setPriceSource;
    if (prefs.priceSource !== this.source && setPriceSource) {
      this.source = prefs.priceSource;
      try {
        setPriceSource.call(this.ui.capabilities.chartType, prefs.priceSource);
      } catch (error) {
        this.report(error, 'chartType.setPriceSource');
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const off of this.offs.splice(0)) off();
  }

  private schedule(): void {
    if (this.pending || this.destroyed) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.update();
    });
  }
}
