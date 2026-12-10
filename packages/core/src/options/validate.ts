import { CALENDAR_SYSTEMS } from '../time/calendar.js';
import { DATE_FORMATS, HOUR_CYCLES } from '../time/time-format.js';
import { darkTheme } from '../theme/themes.js';
import type { ChartTheme } from '../theme/themes.js';
import { ChartError, isFiniteNumber } from '../utils/errors.js';
import { CANVAS_THEME_KEYS } from './chart-options.js';
import type { ChartOptions, ChartStyleOverrides } from './chart-options.js';
import type { PriceScaleOptions } from '../scales/price-scale.js';

const PRICE_MODES = new Set(['normal', 'logarithmic', 'percentage', 'indexed']);
const CROSSHAIR_MODES = new Set(['normal', 'magnet', 'hidden']);
const LINE_STYLES = new Set(['solid', 'dashed', 'dotted']);
const HORZ_ALIGN = new Set(['start', 'center', 'end']);
const VERT_ALIGN = new Set(['top', 'center', 'bottom']);
/** Longest watermark text kept (all lines together). */
export const MAX_WATERMARK_LENGTH = 300;

function inRange(value: unknown, min: number, max: number, name: string): void {
  if (!isFiniteNumber(value) || value < min || value > max)
    throw new ChartError(`${name} must be a number from ${min} to ${max}, got ${String(value)}`);
}

const PLAIN_HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const PLAIN_RGB =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d{1,4}|1\.0{1,4})\s*)?\)$/i;

/** `#rgb`, `#rrggbb`, `rgb(r, g, b)` or `rgba(r, g, b, a)`, with channels 0–255 and opacity 0–1. */
export function isPlainColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40) return false;
  const text = value.trim();
  if (PLAIN_HEX.test(text)) return true;
  if (!PLAIN_RGB.test(text)) return false;
  const inside = text.slice(text.indexOf('(') + 1, -1).split(',');
  if ((inside.length === 4) !== text.toLowerCase().startsWith('rgba')) return false;
  return inside.slice(0, 3).every((n) => Number(n) <= 255);
}

function colorOrNull(value: unknown, name: string): void {
  if (value !== null && typeof value !== 'string')
    throw new ChartError(`${name} must be a colour string or null`);
}

function positive(value: unknown, name: string): void {
  if (!isFiniteNumber(value) || value <= 0)
    throw new ChartError(`${name} must be a positive number, got ${String(value)}`);
}

function nonNegative(value: unknown, name: string): void {
  if (!isFiniteNumber(value) || value < 0)
    throw new ChartError(`${name} must be a non-negative number, got ${String(value)}`);
}

function oneOf(value: unknown, allowed: Set<string>, name: string): void {
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new ChartError(`${name} must be one of ${[...allowed].join(', ')}, got ${String(value)}`);
  }
}

export function validatePriceScaleOptions(o: PriceScaleOptions, name: string): void {
  oneOf(o.mode, PRICE_MODES, `${name}.mode`);
  const { top, bottom } = o.scaleMargins;
  nonNegative(top, `${name}.scaleMargins.top`);
  nonNegative(bottom, `${name}.scaleMargins.bottom`);
  if (top + bottom >= 1) throw new ChartError(`${name}.scaleMargins top + bottom must be < 1`);
  nonNegative(o.minimumWidth, `${name}.minimumWidth`);
}

/** Fills a partial custom theme from the dark theme and checks every token is a string. */
export function normalizeTheme(theme: ChartOptions['theme']): ChartOptions['theme'] {
  if (typeof theme === 'string') return theme;
  if (theme === null || typeof theme !== 'object')
    throw new ChartError('theme must be a theme name or object');
  const merged: Record<string, unknown> = { ...darkTheme };
  for (const key of Object.keys(darkTheme) as (keyof ChartTheme)[]) {
    const value = (theme as unknown as Record<string, unknown>)[key];
    if (value !== undefined) {
      if (typeof value !== 'string') throw new ChartError(`theme.${key} must be a string`);
      merged[key] = value;
    }
  }
  return merged as unknown as ChartTheme;
}

/** Runtime validation for options that may come from untrusted sources (imports, JSON). */
export function validateChartOptions(o: ChartOptions): ChartOptions {
  positive(o.layout.fontSize, 'layout.fontSize');
  const gradient = o.layout.backgroundGradient;
  if (gradient !== null) {
    // The canvas throws on a gradient colour it cannot read, so only plain colours are accepted here.
    if (
      typeof gradient !== 'object' ||
      !isPlainColor(gradient.top) ||
      !isPlainColor(gradient.bottom)
    )
      throw new ChartError(
        'layout.backgroundGradient must be null or { top, bottom } colours (#rgb, #rrggbb, rgb() or rgba())',
      );
  }
  const border = o.layout.border;
  if (typeof border?.visible !== 'boolean')
    throw new ChartError('layout.border.visible must be a boolean');
  colorOrNull(border.color, 'layout.border.color');
  inRange(border.width, 1, 10, 'layout.border.width');
  const mark = o.watermark;
  if (typeof mark?.visible !== 'boolean')
    throw new ChartError('watermark.visible must be a boolean');
  if (typeof mark.text !== 'string' || mark.text.length > MAX_WATERMARK_LENGTH)
    throw new ChartError(
      `watermark.text must be a string of at most ${MAX_WATERMARK_LENGTH} characters`,
    );
  colorOrNull(mark.color, 'watermark.color');
  inRange(mark.fontSize, 8, 200, 'watermark.fontSize');
  oneOf(mark.horzAlign, HORZ_ALIGN, 'watermark.horzAlign');
  oneOf(mark.vertAlign, VERT_ALIGN, 'watermark.vertAlign');
  if (typeof o.layout.fontFamily !== 'string')
    throw new ChartError('layout.fontFamily must be a string');
  nonNegative(o.width, 'width');
  nonNegative(o.height, 'height');
  nonNegative(o.panes.separatorHeight, 'panes.separatorHeight');
  const ts = o.timeScale;
  positive(ts.barSpacing, 'timeScale.barSpacing');
  positive(ts.minBarSpacing, 'timeScale.minBarSpacing');
  nonNegative(ts.maxBarSpacing, 'timeScale.maxBarSpacing');
  if (!isFiniteNumber(ts.rightOffset))
    throw new ChartError('timeScale.rightOffset must be a finite number');
  for (const key of ['calendar', 'sessionBreaks', 'closedShading'] as const)
    if (typeof ts[key] !== 'boolean') throw new ChartError(`timeScale.${key} must be a boolean`);
  if (ts.calendarStep !== null) positive(ts.calendarStep, 'timeScale.calendarStep');
  if (
    !Number.isInteger(ts.calendarMaxGapBars) ||
    ts.calendarMaxGapBars < 0 ||
    ts.calendarMaxGapBars > 1_000_000
  )
    throw new ChartError('timeScale.calendarMaxGapBars must be an integer from 0 to 1,000,000');
  validatePriceScaleOptions(o.rightPriceScale, 'rightPriceScale');
  validatePriceScaleOptions(o.leftPriceScale, 'leftPriceScale');
  nonNegative(o.panes.minHeight, 'panes.minHeight');
  if (typeof o.ariaLabel !== 'string') throw new ChartError('ariaLabel must be a string');
  if (typeof o.localization.locale !== 'string' || !o.localization.locale)
    throw new ChartError('localization.locale must be a non-empty string');
  oneOf(o.localization.direction, new Set(['ltr', 'rtl']), 'localization.direction');
  if (typeof o.localization.localizeNumbers !== 'boolean')
    throw new ChartError('localization.localizeNumbers must be a boolean');
  oneOf(o.localization.calendar, new Set(CALENDAR_SYSTEMS), 'localization.calendar');
  oneOf(o.localization.hourCycle, new Set(HOUR_CYCLES), 'localization.hourCycle');
  oneOf(o.localization.dateFormat, new Set(DATE_FORMATS), 'localization.dateFormat');
  oneOf(o.layout.priceScaleSide, new Set(['right', 'left', 'both']), 'layout.priceScaleSide');
  oneOf(o.crosshair.mode, CROSSHAIR_MODES, 'crosshair.mode');
  for (const [name, line] of [
    ['crosshair.vertLine', o.crosshair.vertLine],
    ['crosshair.horzLine', o.crosshair.horzLine],
    ['grid.vertLines', o.grid.vertLines],
    ['grid.horzLines', o.grid.horzLines],
  ] as const) {
    oneOf(line.style, LINE_STYLES, `${name}.style`);
  }
  return { ...o, theme: normalizeTheme(o.theme) };
}

/** True for `'UTC'`, `'local'` and IANA zones this runtime knows (such as `'Asia/Tokyo'`). */
export function isTimeZone(value: unknown): value is string {
  if (value === 'UTC' || value === 'local') return true;
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The keys style overrides may hold, per group (see `ChartStyleOverrides`). */
const STYLE_OVERRIDE_KEYS: Readonly<Record<string, readonly string[] | null>> = {
  theme: CANVAS_THEME_KEYS,
  layout: ['fontSize', 'backgroundGradient', 'border', 'priceScaleSide'],
  grid: ['vertLines', 'horzLines'],
  crosshair: ['vertLine', 'horzLine'],
  panes: ['separatorHeight'],
  watermark: ['visible', 'text', 'color', 'fontSize', 'horzAlign', 'vertAlign'],
  rightPriceScale: ['scaleMargins', 'visible'],
  leftPriceScale: ['scaleMargins', 'visible'],
  timeScale: ['rightOffset', 'calendar', 'sessionBreaks', 'closedShading'],
  localization: ['timeZone', 'hourCycle', 'dateFormat'],
};

/**
 * Checks the shape of style overrides: only look settings, as plain objects. Values are checked by
 * `validateChartOptions` once merged.
 */
export function validateStyleOverrides(overrides: unknown): ChartStyleOverrides {
  const plain = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!plain(overrides)) throw new ChartError('setStyleOverrides expects an object or null');
  for (const [group, value] of Object.entries(overrides)) {
    if (!(group in STYLE_OVERRIDE_KEYS))
      throw new ChartError(`style overrides cannot set "${group}"`);
    if (value === undefined) continue;
    if (!plain(value)) throw new ChartError(`style overrides: "${group}" must be an object`);
    const keys = STYLE_OVERRIDE_KEYS[group];
    for (const key of Object.keys(value)) {
      if (keys && !keys.includes(key))
        throw new ChartError(`style overrides cannot set "${group}.${key}"`);
      if (group === 'theme' && value[key] !== undefined && typeof value[key] !== 'string')
        throw new ChartError(`style overrides: theme.${key} must be a colour string`);
    }
  }
  const zone = (overrides['localization'] as Record<string, unknown> | undefined)?.['timeZone'];
  if (zone !== undefined && !isTimeZone(zone))
    throw new ChartError(`style overrides: unknown time zone "${String(zone)}"`);
  for (const group of ['grid', 'crosshair'] as const) {
    const lines = overrides[group];
    if (!plain(lines)) continue;
    const allowed =
      group === 'grid'
        ? ['visible', 'color', 'style']
        : ['visible', 'labelVisible', 'color', 'width', 'style'];
    for (const line of Object.values(lines)) {
      if (line === undefined) continue;
      if (!plain(line)) throw new ChartError(`style overrides: ${group} lines must be objects`);
      for (const key of Object.keys(line))
        if (!allowed.includes(key))
          throw new ChartError(`style overrides cannot set "${group}.*.${key}"`);
    }
  }
  return overrides as ChartStyleOverrides;
}
