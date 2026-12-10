import { isColor } from './colors.js';

/** Line styles of the chart engine. */
export type StyleLineStyle = 'solid' | 'dashed' | 'dotted';
export const LINE_STYLES: readonly StyleLineStyle[] = ['solid', 'dashed', 'dotted'];

/**
 * The price a line, area, baseline or column chart draws from each OHLC bar: one of the four prices, or
 * the average of high and low (`hl2`), of high, low and close (`hlc3`), or of all four (`ohlc4`).
 */
export type PriceSource = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4';
export const PRICE_SOURCES: readonly PriceSource[] = [
  'open',
  'high',
  'low',
  'close',
  'hl2',
  'hlc3',
  'ohlc4',
];

/** The value of `bar` for a price source. */
export function priceFromBar(
  bar: {
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
  },
  source: PriceSource,
): number {
  switch (source) {
    case 'open':
    case 'high':
    case 'low':
    case 'close':
      return bar[source];
    case 'hl2':
      return (bar.high + bar.low) / 2;
    case 'hlc3':
      return (bar.high + bar.low + bar.close) / 3;
    case 'ohlc4':
      return (bar.open + bar.high + bar.low + bar.close) / 4;
  }
}

/**
 * The user's style for one chart type: series options of the chart engine. A key that is not set keeps the
 * application's own option (and the theme's colour).
 */
export interface SeriesStyle {
  /** Candles, bars and the other rising/falling types. */
  readonly upColor?: string;
  readonly downColor?: string;
  readonly bodyVisible?: boolean;
  readonly borderVisible?: boolean;
  readonly borderUpColor?: string;
  readonly borderDownColor?: string;
  readonly wickVisible?: boolean;
  readonly wickUpColor?: string;
  readonly wickDownColor?: string;
  readonly colorByPreviousClose?: boolean;
  readonly openVisible?: boolean;
  readonly thinBars?: boolean;
  /** Line and column colour. */
  readonly color?: string;
  /** Area. */
  readonly lineColor?: string;
  readonly topColor?: string;
  readonly bottomColor?: string;
  readonly lineWidth?: number;
  readonly lineStyle?: StyleLineStyle;
  readonly lineType?: 'simple' | 'step';
  /** Baseline. */
  readonly baseValue?: number;
  readonly topLineColor?: string;
  readonly topFillColor?: string;
  readonly bottomLineColor?: string;
  readonly bottomFillColor?: string;
}

export type SeriesStyleKey = keyof SeriesStyle;

/** Last-price line and label of the main series, whatever its type. */
export interface LastPriceStyle {
  /** A fixed colour, or `null` to follow the series (rising or falling colour of the last bar). */
  readonly color?: string | null;
  readonly lineStyle?: StyleLineStyle;
}

export interface SeriesStylePreferences {
  /** Style per chart type id (`candlestick`, `heikinAshi`, `line` … as the `chartType` capability names them). */
  readonly byType: Readonly<Record<string, SeriesStyle>>;
  readonly lastPrice: LastPriceStyle;
  /** What line, area, baseline and column charts draw (see `ChartUiCapabilities.chartType.setPriceSource`). */
  readonly priceSource: PriceSource;
}

export interface SeriesStylePatch {
  /** Each type's style is replaced as a whole; `undefined` removes it. */
  readonly byType?: Readonly<Record<string, SeriesStyle | undefined>>;
  /** Replaced as a whole. */
  readonly lastPrice?: LastPriceStyle;
  readonly priceSource?: PriceSource;
}

export const DEFAULT_SERIES_STYLE: SeriesStylePreferences = {
  byType: {},
  lastPrice: {},
  priceSource: 'close',
};

/** Most chart types with a style of their own kept in the preferences. */
export const MAX_SERIES_STYLE_TYPES = 32;
/** Most recent colours offered by colour fields. */
export const MAX_RECENT_COLORS = 12;

const COLOR_KEYS = [
  'upColor',
  'downColor',
  'borderUpColor',
  'borderDownColor',
  'wickUpColor',
  'wickDownColor',
  'color',
  'lineColor',
  'topColor',
  'bottomColor',
  'topLineColor',
  'topFillColor',
  'bottomLineColor',
  'bottomFillColor',
] as const satisfies readonly SeriesStyleKey[];
const BOOLEAN_KEYS = [
  'bodyVisible',
  'borderVisible',
  'wickVisible',
  'colorByPreviousClose',
  'openVisible',
  'thinBars',
] as const satisfies readonly SeriesStyleKey[];

/** Line widths the settings offer (CSS px). */
export const MIN_LINE_WIDTH = 1;
export const MAX_LINE_WIDTH = 4;
const TYPE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** One chart type's style with every invalid or unknown entry dropped (the others are kept). */
export function cleanSeriesStyle(input: unknown): SeriesStyle {
  const s = record(input);
  const out: Record<string, unknown> = {};
  for (const key of COLOR_KEYS) if (isColor(s[key])) out[key] = (s[key] as string).trim();
  for (const key of BOOLEAN_KEYS) if (typeof s[key] === 'boolean') out[key] = s[key];
  const width = s['lineWidth'];
  if (
    typeof width === 'number' &&
    Number.isInteger(width) &&
    width >= MIN_LINE_WIDTH &&
    width <= MAX_LINE_WIDTH
  )
    out['lineWidth'] = width;
  if (LINE_STYLES.includes(s['lineStyle'] as StyleLineStyle)) out['lineStyle'] = s['lineStyle'];
  if (s['lineType'] === 'simple' || s['lineType'] === 'step') out['lineType'] = s['lineType'];
  const base = s['baseValue'];
  if (typeof base === 'number' && Number.isFinite(base) && Math.abs(base) <= 1e15)
    out['baseValue'] = base;
  return out as SeriesStyle;
}

function cleanLastPrice(input: unknown): LastPriceStyle {
  const s = record(input);
  const out: { color?: string | null; lineStyle?: StyleLineStyle } = {};
  if (s['color'] === null) out.color = null;
  else if (isColor(s['color'])) out.color = (s['color'] as string).trim();
  if (LINE_STYLES.includes(s['lineStyle'] as StyleLineStyle))
    out.lineStyle = s['lineStyle'] as StyleLineStyle;
  return out;
}

function cleanByType(input: Readonly<Record<string, unknown>>): Record<string, SeriesStyle> {
  const out: Record<string, SeriesStyle> = {};
  let count = 0;
  for (const [id, value] of Object.entries(input)) {
    if (count >= MAX_SERIES_STYLE_TYPES) break;
    if (!TYPE_ID.test(id) || value === undefined) continue;
    const style = cleanSeriesStyle(value);
    if (!Object.keys(style).length) continue;
    out[id] = style;
    count++;
  }
  return out;
}

/** Stored or imported series style, bad entries dropped one by one. */
export function validateSeriesStyle(input: unknown): SeriesStylePreferences {
  const s = record(input);
  return {
    byType: cleanByType(record(s['byType'])),
    lastPrice: cleanLastPrice(s['lastPrice']),
    priceSource: PRICE_SOURCES.includes(s['priceSource'] as PriceSource)
      ? (s['priceSource'] as PriceSource)
      : DEFAULT_SERIES_STYLE.priceSource,
  };
}

/** Applies a patch; what it brings is checked like stored values, so a developer cannot set a bad colour. */
export function mergeSeriesStyle(
  base: SeriesStylePreferences,
  patch: SeriesStylePatch | undefined,
): SeriesStylePreferences {
  if (!patch) return base;
  const byType = patch.byType
    ? Object.fromEntries(
        Object.entries({ ...base.byType, ...patch.byType }).filter(([, v]) => v !== undefined),
      )
    : base.byType;
  return {
    byType: patch.byType ? cleanByType(byType) : base.byType,
    lastPrice: patch.lastPrice ? cleanLastPrice(patch.lastPrice) : base.lastPrice,
    priceSource: PRICE_SOURCES.includes(patch.priceSource as PriceSource)
      ? patch.priceSource!
      : base.priceSource,
  };
}

/** Recent colours: valid, without repeats, newest first, bounded. */
export function cleanRecentColors(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const c of input) {
    if (!isColor(c)) continue;
    const color = c.trim();
    if (!out.includes(color)) out.push(color);
    if (out.length >= MAX_RECENT_COLORS) break;
  }
  return out;
}
