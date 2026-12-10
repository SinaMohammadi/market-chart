import { DATE_FORMATS, isTimeZone } from '@market-chart/core';
import type { DateFormat, PriceScaleMode } from '@market-chart/core';

/** Where the price scale is drawn: one side, both sides, or not at all. */
export type ScalePosition = 'right' | 'left' | 'both' | 'none';

export const SCALE_POSITIONS: readonly ScalePosition[] = ['right', 'left', 'both', 'none'];

/** The clock the user chose: 24-hour (00:00 to 23:59) or 12-hour (with AM/PM). */
export type ClockChoice = '24' | '12';

/**
 * The user's settings for the price scale and the time axis (preferences `scales`, version 5). Every key is
 * optional: a key left out keeps what the application set on the chart. The object is replaced whole when
 * it is changed.
 */
export interface ScaleSettings {
  /** Fit the main series' price scale to the visible prices. */
  readonly autoScale?: boolean;
  /** Mode of the main series' price scale. */
  readonly priceScaleMode?: PriceScaleMode;
  /** Draw the main series' price scale upside down. */
  readonly invertScale?: boolean;
  /** Side of the main price scale, both sides, or no price scale. */
  readonly scalePosition?: ScalePosition;
  /** The time left until the bar closes, under the main series' last price label. */
  readonly countdown?: boolean;
  /** The crosshair's label on the price scale. */
  readonly crosshairPriceLabel?: boolean;
  /** The crosshair's label on the time axis. */
  readonly crosshairTimeLabel?: boolean;
  /** `'exchange'` (the trading session's zone), `'UTC'`, `'local'` or an IANA zone such as `'Asia/Tokyo'`. */
  readonly timeZone?: string;
  readonly clock?: ClockChoice;
  readonly dateFormat?: DateFormat;
  /** Keep nights, weekends and other closed time on the time axis (the core's calendar axis). */
  readonly closedTime?: boolean;
  /** Lines where each trading session opens. */
  readonly sessionBreaks?: boolean;
  /** Shade time outside trading hours. */
  readonly closedShading?: boolean;
}

export type ScaleSettingKey = keyof ScaleSettings;

export const SCALE_SETTING_KEYS: readonly ScaleSettingKey[] = [
  'autoScale',
  'priceScaleMode',
  'invertScale',
  'scalePosition',
  'countdown',
  'crosshairPriceLabel',
  'crosshairTimeLabel',
  'timeZone',
  'clock',
  'dateFormat',
  'closedTime',
  'sessionBreaks',
  'closedShading',
];

const FLAG_KEYS: readonly ScaleSettingKey[] = [
  'autoScale',
  'invertScale',
  'countdown',
  'crosshairPriceLabel',
  'crosshairTimeLabel',
  'closedTime',
  'sessionBreaks',
  'closedShading',
];

export const PRICE_SCALE_MODES: readonly PriceScaleMode[] = [
  'normal',
  'logarithmic',
  'percentage',
  'indexed',
];

/**
 * Time zones the Scales section offers besides the application's, the exchange's, UTC and this computer's:
 * one for each of the main market regions. Stored settings may hold any zone the runtime knows.
 */
export const TIME_ZONE_CHOICES: readonly string[] = [
  'America/Los_Angeles',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Africa/Johannesburg',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Asia/Riyadh',
  'Asia/Tehran',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Australia/Sydney',
];

/** A time zone as it may be stored: `'exchange'`, or a zone name of letters, digits and `_ + - /` the runtime knows. */
export function isStoredTimeZone(value: unknown): value is string {
  if (value === 'exchange') return true;
  return typeof value === 'string' && /^[A-Za-z0-9_+\-/]{1,64}$/.test(value) && isTimeZone(value);
}

/** Keeps the good values of stored or imported scale settings and drops the others one by one. */
export function cleanScaleSettings(value: unknown): ScaleSettings {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of SCALE_SETTING_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (FLAG_KEYS.includes(key)) {
      if (typeof v === 'boolean') out[key] = v;
    } else if (key === 'priceScaleMode') {
      if (PRICE_SCALE_MODES.includes(v as PriceScaleMode)) out[key] = v;
    } else if (key === 'scalePosition') {
      if (SCALE_POSITIONS.includes(v as ScalePosition)) out[key] = v;
    } else if (key === 'timeZone') {
      if (isStoredTimeZone(v)) out[key] = v;
    } else if (key === 'clock') {
      if (v === '24' || v === '12') out[key] = v;
    } else if (key === 'dateFormat') {
      if (DATE_FORMATS.includes(v as DateFormat)) out[key] = v;
    }
  }
  return out as ScaleSettings;
}
