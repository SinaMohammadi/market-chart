import { DEFAULT_OUTPERFORMANCE_BOUNDS, checkOutperformanceBounds } from './outperformance.js';
import type { OutperformanceBounds } from './outperformance.js';
import { SentimentGauge } from './sentiment-gauge.js';
import type { SentimentGaugeOptions } from './sentiment-gauge.js';
import { SentimentHistory } from './sentiment-history.js';
import type { SentimentHistoryOptions } from './sentiment-history.js';
import type { SentimentScaleBand } from './sentiment-style.js';

/** Colours of the three zones: the benchmark leads, mixed, the other assets lead. */
export type OutperformanceColors = readonly [benchmark: string, mixed: string, others: string];

/** Told apart with every common colour blindness, and at least 3:1 on the dark and the light background. */
export const DEFAULT_OUTPERFORMANCE_COLORS: OutperformanceColors = [
  '#3b7de0',
  '#7d8290',
  '#c94f9b',
];

/** How the outperformance views draw the three zones. */
export interface OutperformanceStyle {
  /** The highest value where the benchmark leads and the lowest where the others lead (default 25 and 75). */
  readonly outperformanceBounds?: OutperformanceBounds;
  readonly outperformanceColors?: OutperformanceColors;
  /** Your own bands instead of the three zones; `outperformanceBounds` and `outperformanceColors` then do nothing. */
  readonly bands?: readonly SentimentScaleBand[];
}

/** The three zones as bands, e.g. for a half-circle `createSentimentGauge`. */
export function outperformanceBands(
  bounds: OutperformanceBounds = DEFAULT_OUTPERFORMANCE_BOUNDS,
  colors: OutperformanceColors = DEFAULT_OUTPERFORMANCE_COLORS,
): SentimentScaleBand[] {
  checkOutperformanceBounds(bounds);
  return [
    { key: 'benchmark', color: colors[0] },
    // The bound itself still belongs to the benchmark's zone.
    { key: 'mixed', from: bounds[0], fromExclusive: true, color: colors[1] },
    { key: 'others', from: bounds[1], color: colors[2] },
  ];
}

type Omitted = 'bounds' | 'colors' | 'range' | 'bands';

export interface OutperformanceScaleOptions
  extends Omit<SentimentGaugeOptions, Omitted>, OutperformanceStyle {}

export interface OutperformanceHistoryOptions
  extends Omit<SentimentHistoryOptions, Omitted>, OutperformanceStyle {}

const bandsOf = (style: OutperformanceStyle) =>
  style.bands ?? outperformanceBands(style.outperformanceBounds, style.outperformanceColors);

const touchesBands = (patch: OutperformanceStyle) =>
  'bands' in patch || 'outperformanceBounds' in patch || 'outperformanceColors' in patch;

/**
 * Horizontal scale from the benchmark's zone to the others' zone with a marker at the value. A `SentimentGauge` with
 * other defaults: it takes the same data and options. Use `createOutperformanceScale`.
 */
export class OutperformanceScale extends SentimentGauge {
  private zones: OutperformanceStyle;

  constructor(container: HTMLElement, options: OutperformanceScaleOptions = {}) {
    super(container, { ...options, shape: options.shape ?? 'line', bands: bandsOf(options) });
    this.zones = options;
  }

  override applyOptions(patch: Partial<OutperformanceScaleOptions>): void {
    const zones = { ...this.zones, ...patch };
    super.applyOptions({
      ...patch,
      ...('shape' in patch ? { shape: patch.shape ?? 'line' } : {}),
      ...(touchesBands(patch) ? { bands: bandsOf(zones) } : {}),
    });
    this.zones = zones;
  }

  protected override kind(): string {
    return this.t('overview.outperformance');
  }
}

/** The outperformance index over time on its three zones. Use `createOutperformanceHistory`. */
export class OutperformanceHistory extends SentimentHistory {
  private zones: OutperformanceStyle;

  constructor(container: HTMLElement, options: OutperformanceHistoryOptions = {}) {
    super(container, { ...options, bands: bandsOf(options) });
    this.zones = options;
  }

  override applyOptions(patch: Partial<OutperformanceHistoryOptions>): void {
    const zones = { ...this.zones, ...patch };
    super.applyOptions({ ...patch, ...(touchesBands(patch) ? { bands: bandsOf(zones) } : {}) });
    this.zones = zones;
  }

  protected override kind(): string {
    return this.t('overview.outperformance.history');
  }

  protected override seriesName(): string {
    return this.t('overview.outperformance');
  }
}

/** Creates an outperformance scale in `container`. */
export function createOutperformanceScale(
  container: HTMLElement,
  options: OutperformanceScaleOptions = {},
): OutperformanceScale {
  return new OutperformanceScale(container, options);
}

/** Creates an outperformance history in `container`. */
export function createOutperformanceHistory(
  container: HTMLElement,
  options: OutperformanceHistoryOptions = {},
): OutperformanceHistory {
  return new OutperformanceHistory(container, options);
}
