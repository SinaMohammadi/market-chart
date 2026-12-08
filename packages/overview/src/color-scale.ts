import { parseColor } from '@market-chart/core';
import type { ChartTheme } from '@market-chart/core';
import { OverviewError } from './errors.js';

export interface ColorScaleOptions {
  /**
   * Values at the low end, the neutral point and the high end, ascending. Values outside are clamped.
   * Default `[-3, 0, 3]` (percent change).
   */
  readonly domain?: readonly [number, number, number];
  /** Colours at those three points (`#rgb`, `#rrggbb` or `rgb()`). */
  readonly colors: readonly [string, string, string];
  /** Discrete steps on each side of the neutral point; 0 (default) is continuous. */
  readonly steps?: number;
  /** Colour of missing values (NaN, null). Default: the neutral colour. */
  readonly missing?: string;
}

/** Maps a value to a colour (`rgb(r, g, b)`). */
export interface ColorScale {
  (value: number | null | undefined): string;
  readonly domain: readonly [number, number, number];
  readonly colors: readonly [string, string, string];
  readonly steps: number;
}

type Rgb = readonly [number, number, number];

export function rgbOf(color: string, name: string): Rgb {
  const rgb = parseColor(color);
  if (!rgb)
    throw new OverviewError(`${name} must be a #rgb, #rrggbb or rgb() colour, got "${color}"`);
  return rgb;
}

export const mix = (a: Rgb, b: Rgb, t: number): string =>
  `rgb(${[0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)).join(', ')})`;

/**
 * A diverging colour scale: low values towards the first colour, high values towards the third, the neutral
 * point in the middle colour. Used for change (red–grey–green) and correlation (−1…+1).
 */
export function createColorScale(options: ColorScaleOptions): ColorScale {
  const domain = options.domain ?? [-3, 0, 3];
  const [lo, mid, hi] = domain;
  if (![lo, mid, hi].every(Number.isFinite) || !(lo < mid && mid < hi))
    throw new OverviewError('domain must be three ascending finite numbers');
  const [low, neutral, high] = options.colors.map((c, i) => rgbOf(c, `colors[${i}]`)) as [
    Rgb,
    Rgb,
    Rgb,
  ];
  const steps = Math.max(0, Math.min(50, Math.floor(options.steps ?? 0)));
  const missing = options.missing ?? mix(neutral, neutral, 0);
  const quantize = (t: number): number => (steps > 0 ? Math.ceil(t * steps - 1e-9) / steps : t);
  const scale = ((value: number | null | undefined): string => {
    if (value === null || value === undefined || !Number.isFinite(value)) return missing;
    if (value >= mid) {
      const t = Math.min(1, (value - mid) / (hi - mid));
      return mix(neutral, high, quantize(t));
    }
    const t = Math.min(1, (mid - value) / (mid - lo));
    return mix(neutral, low, quantize(t));
  }) as ColorScale;
  return Object.assign(scale, {
    domain: [lo, mid, hi] as const,
    colors: options.colors,
    steps,
  });
}

/** Neutral tile colour of a theme (between the up and down colours). */
export function neutralColor(theme: ChartTheme): string {
  return theme.name === 'light' ? '#c1c4cd' : '#3a3e4a';
}

/**
 * Change colours from a theme: `downColor` at `-range`, a neutral grey at 0, `upColor` at `+range` (percent).
 */
export function changeColorScale(
  theme: ChartTheme,
  options: { readonly range?: number; readonly steps?: number; readonly neutral?: string } = {},
): ColorScale {
  const range = options.range ?? 3;
  if (!(range > 0) || !Number.isFinite(range)) throw new OverviewError('range must be positive');
  return createColorScale({
    domain: [-range, 0, range],
    colors: [theme.downColor, options.neutral ?? neutralColor(theme), theme.upColor],
    steps: options.steps ?? 0,
  });
}

/** Correlation colours from a theme: −1 in `downColor`, 0 neutral, +1 in `lineColor`. */
export function correlationColorScale(theme: ChartTheme): ColorScale {
  return createColorScale({
    domain: [-1, 0, 1],
    colors: [theme.downColor, neutralColor(theme), theme.lineColor],
  });
}
