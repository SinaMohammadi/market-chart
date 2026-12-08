import { DEFAULT_ALTCOIN_SEASON_BOUNDS, checkSeasonBounds } from './altcoin-season.js';
import type { AltcoinSeasonBounds } from './altcoin-season.js';
import { SentimentGauge } from './sentiment-gauge.js';
import type { SentimentGaugeOptions } from './sentiment-gauge.js';
import { SentimentHistory } from './sentiment-history.js';
import type { SentimentHistoryOptions } from './sentiment-history.js';
import type { SentimentScaleBand } from './sentiment-style.js';

/** Colours of bitcoin season, neither season and altcoin season. */
export type AltcoinSeasonColors = readonly [bitcoin: string, neutral: string, altcoin: string];

/** Told apart with every common colour blindness, and at least 3:1 on the dark and the light background. */
export const DEFAULT_ALTCOIN_SEASON_COLORS: AltcoinSeasonColors = ['#3b7de0', '#7d8290', '#c94f9b'];

/** How the season views draw the three seasons. */
export interface AltcoinSeasonStyle {
  /** The highest value of bitcoin season and the lowest of altcoin season (default 25 and 75). */
  readonly seasonBounds?: AltcoinSeasonBounds;
  readonly seasonColors?: AltcoinSeasonColors;
  /** Your own bands instead of the three seasons; `seasonBounds` and `seasonColors` then do nothing. */
  readonly bands?: readonly SentimentScaleBand[];
}

/** The three seasons as bands, e.g. for a half-circle `createSentimentGauge`. */
export function altcoinSeasonBands(
  bounds: AltcoinSeasonBounds = DEFAULT_ALTCOIN_SEASON_BOUNDS,
  colors: AltcoinSeasonColors = DEFAULT_ALTCOIN_SEASON_COLORS,
): SentimentScaleBand[] {
  checkSeasonBounds(bounds);
  return [
    { key: 'bitcoin', color: colors[0] },
    // The bound itself still belongs to bitcoin season.
    { key: 'neutral', from: bounds[0], fromExclusive: true, color: colors[1] },
    { key: 'altcoin', from: bounds[1], color: colors[2] },
  ];
}

type Omitted = 'bounds' | 'colors' | 'range' | 'bands';

export interface AltcoinSeasonScaleOptions
  extends Omit<SentimentGaugeOptions, Omitted>, AltcoinSeasonStyle {}

export interface AltcoinSeasonHistoryOptions
  extends Omit<SentimentHistoryOptions, Omitted>, AltcoinSeasonStyle {}

const bandsOf = (style: AltcoinSeasonStyle) =>
  style.bands ?? altcoinSeasonBands(style.seasonBounds, style.seasonColors);

const touchesBands = (patch: AltcoinSeasonStyle) =>
  'bands' in patch || 'seasonBounds' in patch || 'seasonColors' in patch;

/**
 * Horizontal scale from bitcoin season to altcoin season with a marker at the value. A `SentimentGauge` with
 * other defaults: it takes the same data and options. Use `createAltcoinSeasonScale`.
 */
export class AltcoinSeasonScale extends SentimentGauge {
  private season: AltcoinSeasonStyle;

  constructor(container: HTMLElement, options: AltcoinSeasonScaleOptions = {}) {
    super(container, { ...options, shape: options.shape ?? 'line', bands: bandsOf(options) });
    this.season = options;
  }

  override applyOptions(patch: Partial<AltcoinSeasonScaleOptions>): void {
    const season = { ...this.season, ...patch };
    super.applyOptions({
      ...patch,
      ...('shape' in patch ? { shape: patch.shape ?? 'line' } : {}),
      ...(touchesBands(patch) ? { bands: bandsOf(season) } : {}),
    });
    this.season = season;
  }

  protected override kind(): string {
    return this.t('overview.season');
  }
}

/** The altcoin season index over time on its three seasons. Use `createAltcoinSeasonHistory`. */
export class AltcoinSeasonHistory extends SentimentHistory {
  private season: AltcoinSeasonStyle;

  constructor(container: HTMLElement, options: AltcoinSeasonHistoryOptions = {}) {
    super(container, { ...options, bands: bandsOf(options) });
    this.season = options;
  }

  override applyOptions(patch: Partial<AltcoinSeasonHistoryOptions>): void {
    const season = { ...this.season, ...patch };
    super.applyOptions({ ...patch, ...(touchesBands(patch) ? { bands: bandsOf(season) } : {}) });
    this.season = season;
  }

  protected override kind(): string {
    return this.t('overview.season.history');
  }

  protected override seriesName(): string {
    return this.t('overview.season');
  }
}

/** Creates an altcoin season scale in `container`. */
export function createAltcoinSeasonScale(
  container: HTMLElement,
  options: AltcoinSeasonScaleOptions = {},
): AltcoinSeasonScale {
  return new AltcoinSeasonScale(container, options);
}

/** Creates an altcoin season history in `container`. */
export function createAltcoinSeasonHistory(
  container: HTMLElement,
  options: AltcoinSeasonHistoryOptions = {},
): AltcoinSeasonHistory {
  return new AltcoinSeasonHistory(container, options);
}
