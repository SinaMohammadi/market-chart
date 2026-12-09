import { createDigitLocalizer, safeText } from '@market-chart/core';
import type { I18n } from '@market-chart/i18n';
import { overviewMessages, overviewMessagesEn } from './messages.js';
import type { OverviewMessageKey } from './messages.js';
import type { TimeUnit } from './ticks.js';

export type TranslationValues = Readonly<Record<string, string | number>>;
export type Translate = (key: OverviewMessageKey, values?: TranslationValues) => string;

const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'ckb', 'dv', 'yi']);
/** True minus sign (U+2212), as on the chart axes. */
export const MINUS = String.fromCharCode(0x2212);

export function interpolate(text: string, values?: TranslationValues): string {
  return values
    ? text.replace(/\{(\w+)\}/g, (m, k: string) =>
        values[k] === undefined ? m : String(values[k]),
      )
    : text;
}

export const languageOf = (locale: string): string => locale.toLowerCase().split(/[-_]/)[0] ?? 'en';

/** Language settings shared by every overview view. */
export interface LocaleOptions {
  readonly i18n?: I18n;
  readonly locale?: string;
  readonly direction?: 'ltr' | 'rtl';
  readonly nativeDigits?: boolean;
  /** Your own texts by key, e.g. `{ 'overview.sentiment.high': 'Hot' }`; the others stay as they are. */
  readonly messages?: OverviewTexts;
}

/** Replacements for a view's texts, for every language it shows. */
export type OverviewTexts = { readonly [K in OverviewMessageKey]?: string };

/** Adds the views' texts to `i18n` for its languages, without replacing the application's own texts. */
export function installOverviewMessages(i18n: I18n): void {
  for (const [code, messages] of Object.entries(overviewMessages)) {
    if (!i18n.resolve(code)) continue;
    const missing: Record<string, string> = {};
    for (const [key, text] of Object.entries(messages))
      if (!i18n.has(key as never, code)) missing[key] = text;
    if (Object.keys(missing).length) i18n.extend(code, missing);
  }
}

/**
 * Translator for the options: your own `messages` first, then the `I18n` when given, otherwise the built-in
 * texts of `locale`.
 */
export function translatorFor(options: LocaleOptions): Translate {
  const translate = baseTranslator(options);
  const own = new Map(Object.entries(options.messages ?? {}));
  if (!own.size) return translate;
  return (key, values) => {
    const text = own.get(key);
    if (typeof text !== 'string') return translate(key, values);
    // The separator's spaces matter: `safeText` would trim them, so it cleans the parts between them.
    const clean =
      key === 'overview.separator'
        ? text
            .split(' ')
            .slice(0, 10)
            .map((part) => safeText(part, 10))
            .join(' ')
        : safeText(text, 200);
    return interpolate(clean, values);
  };
}

function baseTranslator(options: LocaleOptions): Translate {
  const i18n = options.i18n;
  if (i18n) {
    installOverviewMessages(i18n);
    return (key, values) => i18n.t(key as never, values);
  }
  const messages = overviewMessages[languageOf(options.locale ?? 'en')] ?? overviewMessagesEn;
  return (key, values) => interpolate(messages[key] ?? overviewMessagesEn[key], values);
}

export function directionFor(options: LocaleOptions): 'ltr' | 'rtl' {
  if (options.direction === 'ltr' || options.direction === 'rtl') return options.direction;
  if (options.i18n) return options.i18n.direction;
  return RTL_LANGUAGES.has(languageOf(options.locale ?? 'en')) ? 'rtl' : 'ltr';
}

/** Locale that formats in the language's own digits, or null when the options ask for Latin digits. */
function nativeLocale(options: LocaleOptions): string | null {
  const i18n = options.i18n;
  const native = options.nativeDigits ?? (i18n ? i18n.numerals === 'native' : false);
  if (!native) return null;
  let locale = i18n ? i18n.formatLocale : (options.locale ?? 'en');
  // Plain `ar` formats with Latin digits in current Intl data; asking for native digits means Arabic-Indic.
  if (!i18n && languageOf(locale) === 'ar' && !/-u-.*nu-/.test(locale))
    locale = `${locale}-u-nu-arab`;
  // `formatLocale` may carry `-u-nu-latn`; the localizer needs the language's own digits.
  return locale.replace(/-u-nu-latn\b/, '');
}

/** Digit rewriter for the options, or null for Latin digits. */
export function digitsFor(options: LocaleOptions): ((text: string) => string) | null {
  const locale = nativeLocale(options);
  return locale === null ? null : createDigitLocalizer(locale);
}

/** How views write dates. */
export interface DateOptions {
  /** Time zone of dates (an IANA name). */
  readonly timeZone?: string;
  /**
   * Calendar of dates (default `gregory`, like the chart axes; `persian` for Solar Hijri,
   * `islamic-umalqura` for Hijri).
   */
  readonly calendar?: string;
  /** Formats dates (replaces the built-in date format). */
  readonly formatTime?: (time: number) => string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
/** Locales can come from user input, so the cache is bounded. */
const MAX_FORMATTERS = 64;

/** `Intl.DateTimeFormat` is slow to create and views format hundreds of dates at once. */
function dateFormatter(locale: string, format: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify([locale, format]);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, format);
    if (formatters.size >= MAX_FORMATTERS) formatters.delete(formatters.keys().next().value!);
    formatters.set(key, formatter);
  }
  return formatter;
}

function intlDate(
  time: number,
  options: LocaleOptions & DateOptions,
  fields: Intl.DateTimeFormatOptions,
): string {
  const locale = options.i18n ? options.i18n.formatLocale : (options.locale ?? 'en');
  const native = nativeLocale(options);
  const format: Intl.DateTimeFormatOptions = {
    ...fields,
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    calendar: options.calendar ?? 'gregory',
    ...(native === null ? { numberingSystem: 'latn' } : {}),
  };
  try {
    return dateFormatter(native ?? locale, format).format(time);
  } catch {
    const date = new Date(time);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  }
}

const TICK_FIELDS: Record<TimeUnit, Intl.DateTimeFormatOptions> = {
  hour: { hour: '2-digit', minute: '2-digit', hour12: false },
  day: { day: 'numeric', month: 'short' },
  month: { month: 'short', year: 'numeric' },
  year: { year: 'numeric' },
};

/**
 * Label of a `timeTicks` tick. Days and longer units stand at the start of a UTC day, so they are written in
 * UTC: another zone could name the day before.
 */
export function formatTick(
  time: number,
  options: LocaleOptions & DateOptions,
  unit: TimeUnit,
): string {
  return intlDate(
    time,
    unit === 'hour' ? options : { ...options, timeZone: 'UTC' },
    TICK_FIELDS[unit],
  );
}

/** A date (with the time of day if `withTime`) in the options' language, digits, time zone and calendar. */
export function formatDate(
  time: number,
  options: LocaleOptions & DateOptions,
  withTime = false,
): string {
  if (options.formatTime) return safeText(options.formatTime(time), 60);
  return intlDate(time, options, {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' as const } : {}),
  });
}

/** `+1.25%` / `−0.40%` with a true minus sign; empty for missing values. */
export function signedPercent(
  value: number | null | undefined,
  digits: ((text: string) => string) | null,
  fraction = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const sign = value > 0 ? '+' : value < 0 ? MINUS : '';
  const text = `${sign}${Math.abs(value).toFixed(fraction)}%`;
  return digits ? digits(text) : text;
}
