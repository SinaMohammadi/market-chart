import type { ChartUi } from './chart-ui.js';
import { isColor } from './colors.js';
import type { SettingsField } from './extensions.js';
import { LEGEND_MODES } from './legend-preferences.js';
import type { LegendMode, LegendStyle, LegendStyleKey } from './legend-preferences.js';
import type { UiPreferences } from './preferences.js';
import type { SettingsModel } from './settings.js';

/**
 * The legend's look when the user set nothing, per interface theme: the stylesheet's colours (the row
 * background is the interface background at 55 %). The colour fields show these until changed.
 */
export const LEGEND_LOOK = {
  light: { textColor: '#131722', labelColor: '#6a6d78', background: 'rgba(255, 255, 255, 0.55)' },
  dark: { textColor: '#d1d4dc', labelColor: '#868993', background: 'rgba(30, 34, 45, 0.55)' },
  upColor: '#089981',
  downColor: '#f23645',
} as const;

/** The colour a legend style key shows now: the user's own, or the look of the current theme. */
export function legendColor(
  ui: ChartUi,
  key: Exclude<LegendStyleKey, 'trendColors' | 'indicatorColors'>,
): string {
  const own = ui.preferences.get().legend.style[key];
  if (own) return own;
  if (key === 'upColor' || key === 'downColor') return LEGEND_LOOK[key];
  const theme = ui.chart.theme().name === 'dark' ? 'dark' : 'light';
  return LEGEND_LOOK[theme][key];
}

/**
 * The display mode and colour fields of the Legend section: when the values show, colouring by the bar's
 * direction, the colours of rising and falling values, other values, labels and the row background, and
 * indicator values in their line colours.
 */
export function legendFields(
  ui: ChartUi,
  model: SettingsModel,
): {
  readonly mode: SettingsField;
  readonly colors: readonly SettingsField[];
} {
  const prefs = (): UiPreferences => ui.preferences.get();
  const style = (): LegendStyle => prefs().legend.style;
  const base = (): LegendStyle => model.defaults().legend.style;
  const t = (key: string): string => ui.translate(key);
  const write = (key: LegendStyleKey, value: unknown): void => {
    const next = Object.fromEntries(
      Object.entries({ ...style(), [key]: value }).filter(([, v]) => v !== undefined),
    );
    void ui.preferences.update({ legend: { style: next as LegendStyle } });
  };
  const common = (key: LegendStyleKey) => ({
    id: `legend.${key}`,
    label: `legend.style.${key}`,
    changed: () => style()[key] !== base()[key],
    reset: () => write(key, base()[key]),
    disabled: () => !prefs().legend.visible,
  });
  const color = (
    key: Exclude<LegendStyleKey, 'trendColors' | 'indicatorColors'>,
    extra: { disabled?: () => boolean; contrast?: boolean } = {},
  ): SettingsField => ({
    kind: 'color',
    ...common(key),
    value: () => legendColor(ui, key),
    set: (value) => {
      if (isColor(value)) write(key, value.trim());
    },
    ...(extra.disabled ? { disabled: () => !prefs().legend.visible || extra.disabled!() } : {}),
    ...(extra.contrast ? { contrastWith: () => ui.chart.theme().background } : {}),
  });
  const flag = (key: 'trendColors' | 'indicatorColors'): SettingsField => ({
    kind: 'toggle',
    ...common(key),
    value: () => style()[key] !== false,
    set: (on) => write(key, on ? undefined : false),
  });
  const noTrend = (): boolean => style().trendColors === false;
  return {
    mode: {
      kind: 'select',
      id: 'legend.mode',
      label: 'legend.mode',
      options: () => LEGEND_MODES.map((m) => ({ value: m, label: t(`legend.mode.${m}`) })),
      value: () => prefs().legend.mode,
      defaultValue: () => model.defaults().legend.mode,
      set: (value) => {
        if (LEGEND_MODES.includes(value as LegendMode))
          void ui.preferences.update({ legend: { mode: value as LegendMode } });
      },
      disabled: () => !prefs().legend.visible,
    },
    colors: [
      { kind: 'heading', id: 'legendColorsSection', label: 'settings.legendColorsSection' },
      flag('trendColors'),
      color('upColor', { disabled: noTrend, contrast: true }),
      color('downColor', { disabled: noTrend, contrast: true }),
      color('textColor', { contrast: true }),
      color('labelColor', { contrast: true }),
      color('background'),
      flag('indicatorColors'),
    ],
  };
}
