import { createDigitLocalizer } from '@market-chart/core';
import type { I18n } from '@market-chart/i18n';
import { overviewMessages, overviewMessagesEn } from './messages.js';
import type { OverviewMessageKey } from './messages.js';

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
}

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

/** Translator for the options: the `I18n` when given, otherwise the built-in texts of `locale`. */
export function translatorFor(options: LocaleOptions): Translate {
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

/** Digit rewriter for the options, or null for Latin digits. */
export function digitsFor(options: LocaleOptions): ((text: string) => string) | null {
  const i18n = options.i18n;
  const native = options.nativeDigits ?? (i18n ? i18n.numerals === 'native' : false);
  if (!native) return null;
  let locale = i18n ? i18n.formatLocale : (options.locale ?? 'en');
  // Plain `ar` formats with Latin digits in current Intl data; asking for native digits means Arabic-Indic.
  if (!i18n && languageOf(locale) === 'ar' && !/-u-.*nu-/.test(locale))
    locale = `${locale}-u-nu-arab`;
  // `formatLocale` may carry `-u-nu-latn`; the localizer needs the language's own digits.
  return createDigitLocalizer(locale.replace(/-u-nu-latn\b/, ''));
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
