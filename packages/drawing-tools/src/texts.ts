import { safeText } from '@market-chart/core';
import type { DrawingView } from './types.js';

/**
 * Words that built-in tools draw on the chart. Placeholders: `{count}` (bars), `{value}` (angle, length) and
 * `{n}` (durations); the head and shoulders names and the forecast words have none. Applications pass
 * translations with `DrawingManager.setTexts` (the ui package does this from its i18n dictionaries); numbers
 * inside follow the chart's digit setting.
 */
export interface DrawingTexts {
  readonly bars: string;
  readonly angle: string;
  readonly length: string;
  readonly days: string;
  readonly hours: string;
  readonly minutes: string;
  readonly leftShoulder: string;
  readonly head: string;
  readonly rightShoulder: string;
  /** Forecast: the price reached the target in time / did not. */
  readonly reached: string;
  readonly missed: string;
}

export const defaultDrawingTexts: DrawingTexts = {
  bars: '{count} bars',
  angle: '{value}°',
  length: '{value} px',
  days: '{n}d',
  hours: '{n}h',
  minutes: '{n}m',
  leftShoulder: 'Left Shoulder',
  head: 'Head',
  rightShoulder: 'Right Shoulder',
  reached: 'Reached',
  missed: 'Missed',
};

const MAX_TEXT_LENGTH = 40;

/**
 * Validated texts from untrusted input: known keys only, strings only, control and bidi-control characters
 * replaced (`safeText`), at most 40 characters. Missing or invalid entries keep the English default.
 */
export function resolveDrawingTexts(
  input: unknown,
  base: DrawingTexts = defaultDrawingTexts,
): DrawingTexts {
  const out: Record<string, string> = { ...base };
  if (!input || typeof input !== 'object') return out as unknown as DrawingTexts;
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(defaultDrawingTexts)) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const value = raw[key];
    if (typeof value !== 'string') continue;
    const text = safeText(value, MAX_TEXT_LENGTH);
    if (text) out[key] = text;
  }
  return out as unknown as DrawingTexts;
}

/** Fills `{name}` placeholders. */
export function fillText(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}

/** A view's text for `key` with placeholders filled. */
export function viewText(
  view: DrawingView,
  key: keyof DrawingTexts,
  values: Record<string, string | number>,
): string {
  return fillText((view.texts ?? defaultDrawingTexts)[key], values);
}

/**
 * Text the user typed, ready for the canvas: each line cleaned of control and bidi-control characters
 * (`safeText`). Digits are kept as typed.
 */
export function userText(text: string, maxLength = 500): string {
  return text
    .split('\n')
    .map((line) => safeText(line, maxLength))
    .join('\n');
}

/**
 * Label text ready for the canvas: each line (split at `\n`) cleaned of control and bidi-control characters
 * (`safeText`), then digits in the chart's numbering system when it localizes numbers.
 */
export function drawnText(view: DrawingView, text: string, maxLength = 200): string {
  const clean = userText(text, maxLength);
  return view.localizeDigits ? view.localizeDigits(clean) : clean;
}
