import { defaultSeriesOptions } from '@market-chart/core';
import type { SeriesApi } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import { mainSeries } from './builtins/helpers.js';
import { isColor } from './colors.js';
import type { ResolvedSettingsField, SettingsField } from './extensions.js';
import type { UiPreferences, UiPreferencesPatch } from './preferences.js';
import {
  PRICE_SOURCE_KINDS,
  SERIES_TYPE_OF_KIND,
  STYLE_KIND_BY_SERIES,
  STYLE_KIND_BY_TYPE,
  activeStyleType,
} from './series-style.js';
import type { StyleKind } from './series-style.js';
import type { BuiltInSection, SettingsModel } from './settings.js';
import { LINE_STYLES, MAX_LINE_WIDTH, MIN_LINE_WIDTH, PRICE_SOURCES } from './style-preferences.js';
import type { LastPriceStyle, SeriesStyle, SeriesStyleKey } from './style-preferences.js';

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

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const LINE_STYLE_LABELS = {
  solid: 'style.lineSolid',
  dashed: 'style.lineDashed',
  dotted: 'style.lineDotted',
} as const;

/**
 * The "Symbol" section: the style of the main series for each chart type (colours, outlines, wicks, lines and
 * fills, price source) and its last-price line and label. Values are the user's style where set, otherwise
 * what the chart shows (the application's options and the theme's colours).
 */
export function seriesStyleSection(
  ui: ChartUi,
  model: SettingsModel,
  helpers: { readonly toggle: Toggle; readonly select: Select },
): BuiltInSection {
  const { toggle, select } = helpers;
  const prefs = (): UiPreferences => ui.preferences.get();
  const base = (): UiPreferences => model.defaults();
  const update = (patch: UiPreferencesPatch): void => void ui.preferences.update(patch);
  const t = (key: string): string => ui.translate(key);
  const series = (): SeriesApi | null => mainSeries(ui.context()) ?? null;
  const current = (): string | null => {
    const s = series();
    return s ? activeStyleType(ui, s) : null;
  };
  /** The chart type being edited and its kind (null when there is nothing to style). */
  const target = (): { readonly id: string; readonly kind: StyleKind } | null => {
    const id = model.styleTarget ?? current();
    if (!id) return null;
    const s = series();
    if (s && id === current()) return { id, kind: STYLE_KIND_BY_SERIES[s.type] };
    const kind = STYLE_KIND_BY_TYPE[id];
    return kind ? { id, kind } : null;
  };
  /** The options the chart type shows: the series' own while it is on the chart, else the defaults with the style. */
  const optionsOf = (id: string, kind: StyleKind): Readonly<Record<string, unknown>> => {
    const s = series();
    if (s && id === current()) return s.options() as unknown as Record<string, unknown>;
    return {
      ...defaultSeriesOptions(SERIES_TYPE_OF_KIND[kind], ui.chart.theme()),
      ...prefs().seriesStyle.byType[id],
    };
  };
  const styleOf = (p: UiPreferences, id: string): SeriesStyle => p.seriesStyle.byType[id] ?? {};
  const writeStyle = (id: string, key: SeriesStyleKey, value: unknown): void => {
    const next = Object.fromEntries(
      Object.entries({ ...styleOf(prefs(), id), [key]: value }).filter(([, v]) => v !== undefined),
    );
    update({
      seriesStyle: {
        byType: { [id]: Object.keys(next).length ? (next as SeriesStyle) : undefined },
      },
    });
  };

  /** Common parts of a style setting of the target chart type. */
  function styleField<T>(
    id: string,
    kind: StyleKind,
    key: SeriesStyleKey,
    read: (o: Readonly<Record<string, unknown>>) => T,
  ) {
    return {
      id: `style.${key}`,
      value: () => read(optionsOf(id, kind)),
      changed: () => !same(styleOf(prefs(), id)[key], styleOf(base(), id)[key]),
      reset: () => writeStyle(id, key, styleOf(base(), id)[key]),
    };
  }
  const color = (
    id: string,
    kind: StyleKind,
    key: SeriesStyleKey,
    label: string,
    options: { fallback?: SeriesStyleKey; disabled?: () => boolean } = {},
  ): SettingsField => ({
    kind: 'color',
    label,
    ...styleField(id, kind, key, (o) => {
      const v = o[key] ?? (options.fallback ? o[options.fallback] : undefined);
      return typeof v === 'string' ? v : '#000000';
    }),
    set: (value) => {
      if (isColor(value)) writeStyle(id, key, value.trim());
    },
    ...(options.disabled ? { disabled: options.disabled } : {}),
  });
  const flag = (
    id: string,
    kind: StyleKind,
    key: SeriesStyleKey,
    label: string,
    description?: string,
  ): SettingsField => ({
    kind: 'toggle',
    label,
    ...(description ? { description } : {}),
    ...styleField(id, kind, key, (o) => o[key] === true),
    set: (value) => writeStyle(id, key, value),
  });
  const lineFields = (id: string, kind: StyleKind, step: boolean): SettingsField[] => [
    {
      kind: 'number',
      label: 'series.lineWidth',
      min: MIN_LINE_WIDTH,
      max: MAX_LINE_WIDTH,
      step: 1,
      slider: true,
      ...styleField(id, kind, 'lineWidth', (o) =>
        typeof o['lineWidth'] === 'number' ? o['lineWidth'] : 2,
      ),
      set: (value) => {
        if (Number.isInteger(value) && value >= MIN_LINE_WIDTH && value <= MAX_LINE_WIDTH)
          writeStyle(id, 'lineWidth', value);
      },
    },
    {
      kind: 'select',
      label: 'series.lineStyle',
      options: () => LINE_STYLES.map((s) => ({ value: s, label: t(LINE_STYLE_LABELS[s]) })),
      ...styleField(id, kind, 'lineStyle', (o) => String(o['lineStyle'] ?? 'solid')),
      set: (value) => {
        if (LINE_STYLES.includes(value as 'solid')) writeStyle(id, 'lineStyle', value);
      },
    },
    ...(step
      ? [
          {
            kind: 'toggle',
            label: 'series.stepLine',
            ...styleField(id, kind, 'lineType', (o) => o['lineType'] === 'step'),
            set: (on: boolean) => writeStyle(id, 'lineType', on ? 'step' : 'simple'),
          } as SettingsField,
        ]
      : []),
  ];
  const heading = (id: string, label: string): SettingsField => ({ kind: 'heading', id, label });

  function kindFields(id: string, kind: StyleKind): SettingsField[] {
    const o = (): Readonly<Record<string, unknown>> => optionsOf(id, kind);
    switch (kind) {
      case 'candles':
        return [
          heading('bodySection', 'series.bodySection'),
          flag(id, kind, 'bodyVisible', 'series.bodyVisible'),
          color(id, kind, 'upColor', 'series.bodyUp'),
          color(id, kind, 'downColor', 'series.bodyDown'),
          heading('borderSection', 'series.borderSection'),
          flag(id, kind, 'borderVisible', 'series.borderVisible'),
          color(id, kind, 'borderUpColor', 'series.borderUp', {
            fallback: 'upColor',
            disabled: () => o()['borderVisible'] === false,
          }),
          color(id, kind, 'borderDownColor', 'series.borderDown', {
            fallback: 'downColor',
            disabled: () => o()['borderVisible'] === false,
          }),
          heading('wickSection', 'series.wickSection'),
          flag(id, kind, 'wickVisible', 'series.wickVisible'),
          color(id, kind, 'wickUpColor', 'series.wickUp', {
            fallback: 'upColor',
            disabled: () => o()['wickVisible'] === false,
          }),
          color(id, kind, 'wickDownColor', 'series.wickDown', {
            fallback: 'downColor',
            disabled: () => o()['wickVisible'] === false,
          }),
          flag(
            id,
            kind,
            'colorByPreviousClose',
            'series.colorByPreviousClose',
            'series.colorByPreviousCloseHint',
          ),
        ];
      case 'bars':
        return [
          heading('barsSection', 'series.barsSection'),
          color(id, kind, 'upColor', 'series.barUp'),
          color(id, kind, 'downColor', 'series.barDown'),
          flag(id, kind, 'openVisible', 'series.openVisible'),
          flag(id, kind, 'thinBars', 'series.thinBars'),
          flag(
            id,
            kind,
            'colorByPreviousClose',
            'series.colorByPreviousClose',
            'series.colorByPreviousCloseHint',
          ),
        ];
      case 'upDown':
        return [
          heading('colorsSection', 'series.colorsSection'),
          color(id, kind, 'upColor', 'series.up'),
          color(id, kind, 'downColor', 'series.down'),
        ];
      case 'line':
        return [
          heading('lineSection', 'series.lineSection'),
          color(id, kind, 'color', 'series.lineColor'),
          ...lineFields(id, kind, true),
        ];
      case 'area':
        return [
          heading('lineSection', 'series.lineSection'),
          color(id, kind, 'lineColor', 'series.lineColor'),
          ...lineFields(id, kind, true),
          heading('fillSection', 'series.fillSection'),
          color(id, kind, 'topColor', 'series.topColor'),
          color(id, kind, 'bottomColor', 'series.bottomColor'),
        ];
      case 'baseline':
        return [
          heading('baselineSection', 'series.baselineSection'),
          {
            kind: 'number',
            label: 'series.baseValue',
            ...styleField(id, kind, 'baseValue', (v) =>
              typeof v['baseValue'] === 'number' ? v['baseValue'] : 0,
            ),
            set: (value) => {
              if (Number.isFinite(value) && Math.abs(value) <= 1e15)
                writeStyle(id, 'baseValue', value);
            },
          },
          color(id, kind, 'topLineColor', 'series.aboveLine'),
          color(id, kind, 'topFillColor', 'series.aboveFill'),
          color(id, kind, 'bottomLineColor', 'series.belowLine'),
          color(id, kind, 'bottomFillColor', 'series.belowFill'),
          ...lineFields(id, kind, false),
        ];
      case 'columns':
        return [
          heading('columnsSection', 'series.columnsSection'),
          color(id, kind, 'color', 'series.columnColor'),
        ];
    }
  }

  // ── last price ──
  const lastPrice = (p: UiPreferences): LastPriceStyle => p.seriesStyle.lastPrice;
  const writeLastPrice = (patch: LastPriceStyle): void => {
    const next = Object.fromEntries(
      Object.entries({ ...lastPrice(prefs()), ...patch }).filter(([, v]) => v !== undefined),
    );
    update({ seriesStyle: { lastPrice: next as LastPriceStyle } });
  };
  const lastPriceChanged = (key: keyof LastPriceStyle): boolean =>
    !same(lastPrice(prefs())[key], lastPrice(base())[key]);
  const resetLastPrice = (key: keyof LastPriceStyle): void =>
    writeLastPrice({ [key]: lastPrice(base())[key] });
  /** The series' own colour: what the last price follows when it has no colour of its own. */
  const seriesColor = (): string => {
    const o = (series()?.options() ?? {}) as Record<string, unknown>;
    for (const key of ['priceLineColor', 'upColor', 'color', 'lineColor', 'topLineColor'])
      if (isColor(o[key])) return o[key] as string;
    return '#2962ff';
  };
  const fixedColor = (): string | null => {
    const own = lastPrice(prefs()).color;
    if (own !== undefined) return own;
    const o = series()?.options() as { priceLineColor?: string | null } | undefined;
    return o?.priceLineColor ?? null;
  };

  function lastPriceFields(): SettingsField[] {
    const markerToggle = (field: 'lastPriceLine' | 'lastValueLabel'): SettingsField =>
      toggle(
        field,
        `markers.field.${field}`,
        (p) => p.markers[field],
        (on) => ({ markers: { [field]: on } }),
      );
    const fields: SettingsField[] = [
      heading('lastPriceSection', 'series.lastPriceSection'),
      markerToggle('lastPriceLine'),
      markerToggle('lastValueLabel'),
      {
        kind: 'select',
        id: 'lastPriceColorMode',
        label: 'series.lastPriceColorMode',
        options: () => [
          { value: 'auto', label: t('series.lastPriceAuto') },
          { value: 'fixed', label: t('series.lastPriceFixed') },
        ],
        value: () => (fixedColor() === null ? 'auto' : 'fixed'),
        set: (mode) => writeLastPrice({ color: mode === 'fixed' ? seriesColor() : null }),
        changed: () => lastPriceChanged('color'),
        reset: () => resetLastPrice('color'),
      },
    ];
    if (fixedColor() !== null)
      fields.push({
        kind: 'color',
        id: 'lastPriceColor',
        label: 'series.lastPriceColor',
        value: () => fixedColor() ?? seriesColor(),
        set: (value) => {
          if (isColor(value)) writeLastPrice({ color: value.trim() });
        },
        changed: () => lastPriceChanged('color'),
        reset: () => resetLastPrice('color'),
      });
    fields.push({
      kind: 'select',
      id: 'lastPriceStyle',
      label: 'series.lastPriceStyle',
      options: () => LINE_STYLES.map((s) => ({ value: s, label: t(LINE_STYLE_LABELS[s]) })),
      value: () =>
        lastPrice(prefs()).lineStyle ??
        (series()?.options() as { priceLineStyle?: string } | undefined)?.priceLineStyle ??
        'dashed',
      set: (value) => {
        if (LINE_STYLES.includes(value as 'solid')) writeLastPrice({ lineStyle: value as 'solid' });
      },
      changed: () => lastPriceChanged('lineStyle'),
      reset: () => resetLastPrice('lineStyle'),
    });
    return fields;
  }

  /** "Style of": which chart type's style is edited (only when the application offers several). */
  function styleFor(): SettingsField[] {
    const capability = ui.capabilities.chartType;
    const now = current();
    if (!capability || !now) return [];
    const ids = capability.options.filter((id) => id === now || STYLE_KIND_BY_TYPE[id]);
    if (!ids.includes(now)) ids.unshift(now);
    if (ids.length < 2) return [];
    return [
      {
        kind: 'select',
        id: 'styleFor',
        label: 'settings.styleFor',
        description: 'settings.styleForHint',
        options: () =>
          ids.map((id) => ({
            value: id,
            label: ui.i18n.has(`chartType.${id}`) ? t(`chartType.${id}`) : id,
          })),
        value: () => model.styleTarget ?? now,
        set: (id) => {
          model.styleTarget = id === current() ? null : id;
        },
      },
    ];
  }

  return {
    id: 'series',
    label: 'settings.series',
    order: 150,
    fields: (): ResolvedSettingsField[] => {
      const edit = target();
      const fields: SettingsField[] = [...styleFor()];
      if (edit) {
        fields.push(...kindFields(edit.id, edit.kind));
        const capability = ui.capabilities.chartType;
        if (PRICE_SOURCE_KINDS.has(edit.kind) && capability?.setPriceSource)
          fields.push(
            select(
              'priceSource',
              'series.priceSource',
              () => PRICE_SOURCES.map((s) => [s, t(`priceSource.${s}`)]),
              (p) => p.seriesStyle.priceSource,
              (v) => ({ seriesStyle: { priceSource: v as 'close' } }),
            ),
          );
      }
      // The last price belongs to the chart shown, whichever style is being edited.
      fields.push(...lastPriceFields());
      return fields;
    },
  };
}
