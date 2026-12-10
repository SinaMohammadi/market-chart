import { isColor } from './colors.js';

/** When the legend shows its values: all the time, or only while the crosshair is on a bar. */
export type LegendMode = 'always' | 'hover';

export const LEGEND_MODES: readonly LegendMode[] = ['always', 'hover'];

/**
 * The user's colours for the legend (preferences `legend.style`, version 5). Every key is optional: a key left
 * out keeps the interface's look. Colours are `#rgb`, `#rrggbb`, `rgb()` or `rgba()`.
 */
export interface LegendStyle {
  /** Values of a rising bar (and a positive change). */
  readonly upColor?: string;
  /** Values of a falling bar (and a negative change). */
  readonly downColor?: string;
  /** Values that do not follow the bar's direction, and all values with `trendColors: false`. */
  readonly textColor?: string;
  /** The short names before the values (O, H, L, C, Vol). */
  readonly labelColor?: string;
  /** Background of the legend rows. */
  readonly background?: string;
  /** Colour open, high, low, close and change by the bar's direction (default on). */
  readonly trendColors?: boolean;
  /** Draw each indicator value in its line's colour (default on). */
  readonly indicatorColors?: boolean;
}

export type LegendStyleKey = keyof LegendStyle;

export const LEGEND_COLOR_KEYS = [
  'upColor',
  'downColor',
  'textColor',
  'labelColor',
  'background',
] as const satisfies readonly LegendStyleKey[];

const LEGEND_FLAG_KEYS = [
  'trendColors',
  'indicatorColors',
] as const satisfies readonly LegendStyleKey[];

/** Keeps the good values of a stored or imported legend style and drops the others one by one. */
export function cleanLegendStyle(value: unknown): LegendStyle {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of LEGEND_COLOR_KEYS)
    if (isColor(raw[key])) out[key] = (raw[key] as string).trim();
  for (const key of LEGEND_FLAG_KEYS) if (typeof raw[key] === 'boolean') out[key] = raw[key];
  return out as LegendStyle;
}

/** A stored legend mode, or `'always'`. */
export function cleanLegendMode(value: unknown): LegendMode {
  return LEGEND_MODES.includes(value as LegendMode) ? (value as LegendMode) : 'always';
}
