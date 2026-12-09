import { parseColor, safeText } from '@market-chart/core';
import type { ChartTheme } from '@market-chart/core';
import { createColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { MINUS } from './locale.js';
import type { OverviewMessageKey } from './messages.js';
import { DEFAULT_SENTIMENT_BOUNDS, SENTIMENT_BANDS, checkSentimentBounds } from './sentiment.js';
import type { SentimentBounds, SentimentRange } from './sentiment.js';
import type { ViewTone } from './view.js';

/** A part of the scale with its own name and colour. */
export interface SentimentScaleBand {
  /** Unique name, reported as `band`. The built-in keys (`veryLow`, …, `benchmark`, `mixed`, `others`, `oversold`, `overbought`) keep their translated names. */
  readonly key: string;
  /**
   * Where the band starts. The first band always starts at the low end of the range. Give it for all the
   * others or for none (then all bands are equally wide).
   */
  readonly from?: number;
  /** Only values above `from` belong to the band; `from` itself stays in the band below. */
  readonly fromExclusive?: boolean;
  /** Name to show (default: the built-in name of the key, otherwise the key). */
  readonly label?: string;
  /** `#rgb`, `#rrggbb` or `rgb()` (default: from the theme's down colour over grey to its up colour). */
  readonly color?: string;
}

/** The scale of sentiment views and how they show values. Everything is optional and can change at any time. */
export interface SentimentStyle {
  /** Lowest and highest value of the scale (default 0 and 100). Values outside it count as no data. */
  readonly range?: SentimentRange;
  /** Your own bands, lowest first (1 to 12), instead of the five built-in ones. `bounds` and `colors` then do nothing. */
  readonly bands?: readonly SentimentScaleBand[];
  /** Where the second to fifth built-in band start (default: five equal bands, 20, 40, 60 and 80 of 100). */
  readonly bounds?: SentimentBounds;
  /** Colours of the five built-in bands, lowest first. */
  readonly colors?: readonly [string, string, string, string, string];
  /** Decimals of the values, 0 to 8 (default 0). The band named is that of the rounded value. */
  readonly decimals?: number;
  /** Writes values and the numbers of the scale, e.g. `(v) => v.toFixed(0) + '%'`. */
  readonly valueFormat?: (value: number) => string;
}

/** A band ready to draw. */
export interface ResolvedBand {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly fromExclusive: boolean;
  readonly label: string | undefined;
  readonly color: string | undefined;
}

export interface ResolvedScale {
  readonly min: number;
  readonly max: number;
  readonly bands: readonly ResolvedBand[];
}

/** Grey of the neutral band: at least 3:1 against the dark and the light theme's background. */
const NEUTRAL = '#7d8290';
const MAX_BANDS = 12;

const BAND_NAMES: ReadonlyMap<string, OverviewMessageKey> = new Map([
  ['veryLow', 'overview.sentiment.veryLow'],
  ['low', 'overview.sentiment.low'],
  ['neutral', 'overview.sentiment.neutral'],
  ['high', 'overview.sentiment.high'],
  ['veryHigh', 'overview.sentiment.veryHigh'],
  ['benchmark', 'overview.outperformance.benchmarkLeads'],
  ['mixed', 'overview.outperformance.mixed'],
  ['others', 'overview.outperformance.othersLead'],
  ['oversold', 'overview.rsi.oversold'],
  ['overbought', 'overview.rsi.overbought'],
]);

function checkColor(color: string | undefined, name: string): void {
  if (color !== undefined && !parseColor(color))
    throw new OverviewError(`${name} must be #rgb, #rrggbb or rgb() colours`);
}

/** Where the bands start, the first one included. */
function bandStarts(style: SentimentStyle, min: number, max: number): number[] {
  const share = (i: number, count: number) => min + ((max - min) * i) / count;
  const { bands, bounds } = style;
  if (!bands) {
    if (bounds) {
      checkSentimentBounds(bounds, [min, max]);
      return [min, ...bounds];
    }
    return [min, ...DEFAULT_SENTIMENT_BOUNDS.map((b) => share(b, 100))];
  }
  if (!(bands.length >= 1 && bands.length <= MAX_BANDS))
    throw new OverviewError(`bands must be 1 to ${MAX_BANDS} bands`);
  if (new Set(bands.map((b) => b.key)).size !== bands.length)
    throw new OverviewError('every one of the bands needs its own key');
  const even = bands.slice(1).every((b) => b.from === undefined);
  const starts = bands.map((b, i) => (i === 0 ? min : even ? share(i, bands.length) : b.from!));
  if (!starts.every((s, i) => i === 0 || (s > starts[i - 1]! && s < max)))
    throw new OverviewError('bands must start at ascending values inside the range');
  return starts;
}

/** The scale of a style; throws for ranges, bands, bounds and colours that cannot be drawn. */
export function sentimentScale(style: SentimentStyle): ResolvedScale {
  const [min, max] = style.range ?? [0, 100];
  if (!(min < max && Number.isFinite(max - min)))
    throw new OverviewError('range must be two ascending finite numbers');
  const starts = bandStarts(style, min, max);
  const { colors } = style;
  if (colors && colors.length !== 5) throw new OverviewError('colors must be five colours');
  colors?.forEach((c) => checkColor(String(c), 'colors'));
  style.bands?.forEach((b) => checkColor(b.color, 'bands'));
  const bands = starts.map((from, i): ResolvedBand => {
    const own = style.bands?.[i];
    return {
      key: own ? own.key : SENTIMENT_BANDS[i]!,
      from,
      to: starts[i + 1] ?? max,
      fromExclusive: own?.fromExclusive ?? false,
      label: own?.label,
      color: own ? own.color : colors?.[i],
    };
  });
  return { min, max, bands };
}

/** Throws when the style cannot be drawn; returns the options. */
export function checkSentimentStyle<O extends SentimentStyle>(options: O): O {
  sentimentScale(options);
  return options;
}

/** Index of the band a value belongs to: on a bound, the one above it (unless that is exclusive). */
export function bandIndex(scale: ResolvedScale, value: number): number {
  return Math.max(
    0,
    scale.bands.filter((b) => (b.fromExclusive ? value > b.from : value >= b.from)).length - 1,
  );
}

/** Colours of the bands: their own, or from the theme's down colour over grey to its up colour. */
export function sentimentColors(theme: ChartTheme, scale: ResolvedScale): readonly string[] {
  const last = scale.bands.length - 1;
  const ramp = createColorScale({
    domain: [0, 0.5, 1],
    colors: [theme.downColor, NEUTRAL, theme.upColor],
  });
  return scale.bands.map((b, i) => b.color ?? ramp(last ? i / last : 0.5));
}

export function bandLabel(band: ResolvedBand, t: (key: OverviewMessageKey) => string): string {
  const name = BAND_NAMES.get(band.key);
  return band.label !== undefined
    ? safeText(band.label, 40)
    : name
      ? t(name)
      : safeText(band.key, 40);
}

export function sentimentDecimals(style: SentimentStyle): number {
  const n = Math.floor(style.decimals ?? 0);
  return n >= 0 ? Math.min(8, n) : 0;
}

/** The value as shown. */
export function roundSentiment(value: number, style: SentimentStyle): number {
  return Number(value.toFixed(sentimentDecimals(style)));
}

const signed = (value: number, text: string) => (value < 0 ? `${MINUS}${text}` : text);

/** A value in Latin digits. */
export function sentimentText(value: number, style: SentimentStyle): string {
  return style.valueFormat
    ? safeText(style.valueFormat(value), 40)
    : signed(roundSentiment(value, style), Math.abs(value).toFixed(sentimentDecimals(style)));
}

/** A number of the scale in Latin digits: at least one decimal if it has one, without trailing zeros. */
export function edgeText(value: number, style: SentimentStyle): string {
  if (style.valueFormat) return sentimentText(value, style);
  const rounded = Number(value.toFixed(Math.max(1, sentimentDecimals(style))));
  return signed(rounded, String(Math.abs(rounded)));
}

/** Tone of a band by its place: below, in or above the middle. */
export function sentimentTone(scale: ResolvedScale, index: number): ViewTone {
  const middle = (scale.bands.length - 1) / 2;
  return index > middle ? 'up' : index < middle ? 'down' : 'flat';
}
