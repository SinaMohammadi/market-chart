import { DEFAULT_RSI_BOUNDS, checkRsiBounds } from './market-rsi.js';
import type { RsiBounds } from './market-rsi.js';
import { SentimentGauge } from './sentiment-gauge.js';
import type { SentimentGaugeOptions } from './sentiment-gauge.js';
import type { SentimentScaleBand, SentimentStyle } from './sentiment-style.js';

/** Colours of the oversold, neutral and overbought zones. */
export type RsiColors = readonly [oversold: string, neutral: string, overbought: string];

/** Told apart with every common colour blindness, and at least 3:1 on the dark and the light background. */
export const DEFAULT_RSI_COLORS: RsiColors = ['#2f78f0', '#7d8290', '#c8651b'];

/** How the RSI views draw their zones. */
export interface MarketRsiStyle extends Omit<SentimentStyle, 'bounds' | 'colors'> {
  /** The highest oversold and the lowest overbought value (default 30 and 70). */
  readonly rsiBounds?: RsiBounds;
  readonly rsiColors?: RsiColors;
  /** Your own bands instead of the three zones; `rsiBounds` and `rsiColors` then do nothing. */
  readonly bands?: readonly SentimentScaleBand[];
}

/** The three zones as bands, e.g. for a `createSentimentHistory` of the average. */
export function marketRsiBands(
  bounds: RsiBounds = DEFAULT_RSI_BOUNDS,
  colors: RsiColors = DEFAULT_RSI_COLORS,
): SentimentScaleBand[] {
  checkRsiBounds(bounds);
  return [
    { key: 'oversold', color: colors[0] },
    // The bound itself is still oversold.
    { key: 'neutral', from: bounds[0], fromExclusive: true, color: colors[1] },
    { key: 'overbought', from: bounds[1], color: colors[2] },
  ];
}

export const rsiBandsOf = (style: MarketRsiStyle) =>
  style.bands ?? marketRsiBands(style.rsiBounds, style.rsiColors);

export interface MarketRsiGaugeOptions
  extends Omit<SentimentGaugeOptions, keyof SentimentStyle>, MarketRsiStyle {}

/**
 * Gauge of the average RSI with its three zones. A `SentimentGauge` with other bands: it takes the same data and
 * options. Use `createMarketRsiGauge`.
 */
export class MarketRsiGauge extends SentimentGauge {
  private style: MarketRsiStyle;

  constructor(container: HTMLElement, options: MarketRsiGaugeOptions = {}) {
    super(container, { ...options, bands: rsiBandsOf(options) });
    this.style = options;
  }

  override applyOptions(patch: Partial<MarketRsiGaugeOptions>): void {
    const style = { ...this.style, ...patch };
    const zones = 'bands' in patch || 'rsiBounds' in patch || 'rsiColors' in patch;
    super.applyOptions({ ...patch, ...(zones ? { bands: rsiBandsOf(style) } : {}) });
    this.style = style;
  }

  protected override kind(): string {
    return this.t('overview.rsi.average');
  }
}

/** Creates a gauge of the average RSI in `container`. */
export function createMarketRsiGauge(
  container: HTMLElement,
  options: MarketRsiGaugeOptions = {},
): MarketRsiGauge {
  return new MarketRsiGauge(container, options);
}
