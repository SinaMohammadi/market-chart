import { DATE_FORMATS, createDateFormat } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import type { SettingsField, SettingsScope } from './extensions.js';
import type { MarkerField, UiPreferences, UiPreferencesPatch } from './preferences.js';
import { PRICE_SCALE_MODES, SCALE_POSITIONS, TIME_ZONE_CHOICES } from './scale-preferences.js';
import { mainSeries } from './builtins/helpers.js';
import type { ScaleSettingKey, ScaleSettings } from './scale-preferences.js';
import { exchangeTimeZone, mainPriceScale } from './scale-style.js';
import type { BuiltInSection, SettingsModel } from './settings.js';

const BOTH: readonly SettingsScope[] = ['chart', 'defaults'];

type Toggle = (
  id: string,
  label: string,
  read: (p: UiPreferences) => boolean,
  write: (value: boolean) => UiPreferencesPatch,
  disabled?: () => boolean,
) => SettingsField;

type Select = (
  id: string,
  label: string,
  options: () => readonly (readonly [string, string])[],
  read: (p: UiPreferences) => string,
  write: (value: string) => UiPreferencesPatch,
) => SettingsField;

/** The price labels that sit on the scales (the last price ones are in the Symbol section). */
const SCALE_MARKERS: readonly MarkerField[] = ['highLow', 'previousClose', 'indicatorLabels'];

/** A fixed day for the date format examples (28 April 2024, noon UTC): day and month differ in every calendar. */
const EXAMPLE_DAY = Date.UTC(2024, 3, 28, 12);

/**
 * The name of a time zone in `locale` (such as "Japan Time"), from `Intl`; the zone's city when `Intl`
 * only knows an offset.
 */
export function timeZoneName(zone: string, locale: string): string {
  const city = zone.split('/').pop()!.replace(/_/g, ' ');
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'longGeneric' })
      .formatToParts(EXAMPLE_DAY)
      .find((p) => p.type === 'timeZoneName')?.value;
    return part && !/^(GMT|UTC)[+-−]/.test(part) ? part : city;
  } catch {
    return city;
  }
}

/**
 * The "Scales and time" section: the main price scale (mode, direction, side), the labels on the scales and
 * the time axis (time zone, clock, date format, closed time, session breaks and shading). Values are the
 * user's where set, otherwise what the chart shows.
 */
export function scalesSection(
  ui: ChartUi,
  model: SettingsModel,
  helpers: { readonly toggle: Toggle; readonly select: Select },
): BuiltInSection {
  const prefs = (): UiPreferences => ui.preferences.get();
  const scales = (): ScaleSettings => prefs().scales;
  const base = (): ScaleSettings => model.defaults().scales;
  const t = (key: string, values?: Record<string, string>): string => ui.translate(key, values);
  const options = () => ui.chart.options();
  const write = (key: ScaleSettingKey, value: unknown): void => {
    const next = Object.fromEntries(
      Object.entries({ ...scales(), [key]: value }).filter(([, v]) => v !== undefined),
    );
    void ui.preferences.update({ scales: next as ScaleSettings });
  };
  const common = (key: ScaleSettingKey) => ({
    id: `scales.${key}`,
    label: `scales.${key}`,
    changed: () => scales()[key] !== base()[key],
    reset: () => write(key, base()[key]),
  });
  const heading = (id: string): SettingsField => ({
    kind: 'heading',
    id: `scales.${id}`,
    label: `scales.${id}`,
  });
  const flag = (
    key: ScaleSettingKey,
    read: () => boolean,
    extra: { disabled?: () => boolean; description?: string } = {},
  ): SettingsField => ({
    kind: 'toggle',
    ...common(key),
    value: () => {
      const own = scales()[key];
      return typeof own === 'boolean' ? own : read();
    },
    set: (value) => write(key, value),
    ...extra,
  });
  const choice = (
    key: ScaleSettingKey,
    values: () => readonly (readonly [string, string])[],
    read: () => string,
    /** The stored value for a choice; undefined removes the key (the application's value). */
    store: (value: string) => unknown = (value) => value,
  ): SettingsField => ({
    kind: 'select',
    ...common(key),
    options: () => values().map(([value, label]) => ({ value, label })),
    value: () => {
      const own = scales()[key];
      return typeof own === 'string' ? own : read();
    },
    set: (value) => {
      if (values().some(([v]) => v === value)) write(key, store(value));
    },
  });

  const zoneChoices = (): (readonly [string, string])[] => {
    const locale = ui.i18n.formatLocale;
    const out: (readonly [string, string])[] = [['', t('scales.timeZone.application')]];
    const exchange = exchangeTimeZone(ui);
    if (exchange)
      out.push([
        'exchange',
        t('scales.timeZone.exchange', { zone: timeZoneName(exchange, locale) }),
      ]);
    out.push(['local', t('scales.timeZone.local')], ['UTC', t('scales.timeZone.utc')]);
    const zones = [...TIME_ZONE_CHOICES];
    // A zone stored from elsewhere (an import, another application) is offered too.
    const own = scales().timeZone;
    if (own && own !== 'exchange' && own !== 'local' && own !== 'UTC' && !zones.includes(own))
      zones.push(own);
    for (const zone of zones) out.push([zone, timeZoneName(zone, locale)]);
    return out;
  };
  const dateChoices = (): (readonly [string, string])[] => {
    const calendar = options().localization.calendar;
    const latn = !(prefs().localDigits && ui.i18n.numerals === 'native');
    return DATE_FORMATS.map((format) => {
      let example = '';
      try {
        example = createDateFormat(ui.i18n.formatLocale, format, {
          timeZone: 'UTC',
          calendar,
          ...(latn ? { numberingSystem: 'latn' } : {}),
        })(EXAMPLE_DAY);
      } catch {
        example = '';
      }
      return [format, t(`scales.dateFormat.${format}`, { example })] as const;
    });
  };
  // Like the time axis menu: the session the chart has (the UI's, or one the application set).
  const noSession = (): boolean => ui.chart.timeScale().session() === null;

  return {
    id: 'scales',
    label: 'settings.scales',
    order: 280,
    scopes: BOTH,
    reset: () =>
      void ui.preferences.update({
        scales: base(),
        sessionTimeZone: model.defaults().sessionTimeZone,
        markers: Object.fromEntries(
          SCALE_MARKERS.map((m) => [m, model.defaults().markers[m]]),
        ) as UiPreferencesPatch['markers'],
      }),
    fields: () => [
      heading('priceScaleSection'),
      {
        // What the scale does now: dragging the scale turns auto scaling off until it is turned on again.
        ...flag('autoScale', () => mainPriceScale(ui).options().autoScale),
        value: () => mainPriceScale(ui).options().autoScale,
      } as SettingsField,
      choice(
        'priceScaleMode',
        () => PRICE_SCALE_MODES.map((m) => [m, t(`scaleMode.${m}`)] as const),
        () => mainPriceScale(ui).options().mode,
      ),
      flag('invertScale', () => mainPriceScale(ui).options().invertScale),
      choice(
        'scalePosition',
        () => SCALE_POSITIONS.map((p) => [p, t(`scales.position.${p}`)] as const),
        () =>
          options().rightPriceScale.visible || options().leftPriceScale.visible
            ? options().layout.priceScaleSide
            : 'none',
      ),
      heading('labelsSection'),
      ...SCALE_MARKERS.map((field) =>
        helpers.toggle(
          `markers.${field}`,
          `markers.field.${field}`,
          (p) => p.markers[field],
          (on) => ({ markers: { [field]: on } }),
        ),
      ),
      flag('countdown', () => mainSeries(ui.context())?.options().countdownVisible ?? false, {
        description: 'scales.countdownHint',
      }),
      flag('crosshairPriceLabel', () => options().crosshair.horzLine.labelVisible),
      flag('crosshairTimeLabel', () => options().crosshair.vertLine.labelVisible),
      heading('timeAxisSection'),
      choice(
        'timeZone',
        zoneChoices,
        () => '',
        (value) => (value === '' ? undefined : value),
      ),
      helpers.select(
        'sessionTimeZone',
        'session.timeZone',
        () =>
          (['exchange', 'chart', 'local', 'application'] as const)
            // "Application" only when the application gave a time zone.
            .filter((c) => c !== 'application' || ui.applicationTimeZone !== null)
            .map((c) => [c, t(`session.timeZone.${c}`)]),
        (p) => p.sessionTimeZone,
        (v) => ({ sessionTimeZone: v as UiPreferences['sessionTimeZone'] }),
      ),
      choice(
        'clock',
        () => [
          ['24', t('scales.clock.24')],
          ['12', t('scales.clock.12')],
        ],
        () => (options().localization.hourCycle === 'h12' ? '12' : '24'),
      ),
      choice('dateFormat', dateChoices, () => options().localization.dateFormat),
      flag('closedTime', () => options().timeScale.calendar, {
        description: 'scales.closedTimeHint',
      }),
      flag('sessionBreaks', () => options().timeScale.sessionBreaks, {
        disabled: noSession,
        description: 'scales.sessionHint',
      }),
      flag('closedShading', () => options().timeScale.closedShading, { disabled: noSession }),
    ],
  };
}
