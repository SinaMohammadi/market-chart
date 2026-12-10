import type { ChartUi } from './chart-ui.js';
import {
  CANVAS_LIMITS,
  MAX_WATERMARK_TEXT,
  WATERMARK_MODES,
  cleanWatermarkText,
} from './canvas-preferences.js';
import type { CanvasStyle, CanvasStyleKey } from './canvas-preferences.js';
import { isColor } from './colors.js';
import type { SettingsField, SettingsListField, SettingsScope } from './extensions.js';
import type { UiPreferences } from './preferences.js';
import type { BuiltInSection, SettingsModel } from './settings.js';
import { LINE_STYLES } from './style-preferences.js';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const BOTH: readonly SettingsScope[] = ['chart', 'defaults'];
const LINE_STYLE_LABELS = {
  solid: 'style.lineSolid',
  dashed: 'style.lineDashed',
  dotted: 'style.lineDotted',
} as const;

/**
 * The "Chart area" section (id `canvas`): colour presets, background, grid, crosshair, text, separators and border, watermark and
 * margins. Values are the user's where set, otherwise what the chart shows (the application's options and the
 * theme's colours).
 */
export function canvasSection(ui: ChartUi, model: SettingsModel): BuiltInSection {
  const prefs = (): UiPreferences => ui.preferences.get();
  const canvas = (): CanvasStyle => prefs().canvas;
  const base = (): CanvasStyle => model.defaults().canvas;
  const t = (key: string): string => ui.translate(key);
  const theme = () => ui.chart.theme();
  const options = () => ui.chart.options();
  const write = (key: CanvasStyleKey, value: unknown): void => {
    const next = Object.fromEntries(
      Object.entries({ ...canvas(), [key]: value }).filter(([, v]) => v !== undefined),
    );
    void ui.preferences.update({ canvas: next as CanvasStyle });
  };
  const common = <T>(key: CanvasStyleKey, read: () => T) => ({
    id: `canvas.${key}`,
    value: read,
    changed: () => !same(canvas()[key], base()[key]),
    reset: () => write(key, base()[key]),
  });
  const heading = (id: string): SettingsField => ({
    kind: 'heading',
    id: `canvas.${id}`,
    label: `canvas.${id}`,
  });
  const color = (
    key: CanvasStyleKey,
    label: string,
    read: () => string,
    extra: { contrastWith?: () => string | null; disabled?: () => boolean } = {},
  ): SettingsField => ({
    kind: 'color',
    label,
    ...common(key, () => {
      const own = canvas()[key];
      return typeof own === 'string' ? own : read();
    }),
    set: (value) => {
      if (isColor(value)) write(key, value.trim());
    },
    ...extra,
  });
  const number = (
    key: keyof typeof CANVAS_LIMITS,
    label: string,
    read: () => number,
    extra: { description?: string; disabled?: () => boolean; slider?: boolean } = {},
  ): SettingsField => {
    const [min, max] = CANVAS_LIMITS[key];
    return {
      kind: 'number',
      label,
      min,
      max,
      step: 1,
      slider: extra.slider ?? true,
      ...common(key, () => {
        const own = canvas()[key];
        return typeof own === 'number' ? own : Math.min(max, Math.max(min, Math.round(read())));
      }),
      set: (value) => {
        if (Number.isFinite(value)) write(key, Math.min(max, Math.max(min, Math.round(value))));
      },
      ...(extra.description ? { description: extra.description } : {}),
      ...(extra.disabled ? { disabled: extra.disabled } : {}),
    };
  };
  const flag = (key: CanvasStyleKey, label: string, read: () => boolean): SettingsField => ({
    kind: 'toggle',
    label,
    ...common(key, () => {
      const own = canvas()[key];
      return typeof own === 'boolean' ? own : read();
    }),
    set: (value) => write(key, value),
  });
  const choice = (
    key: CanvasStyleKey,
    label: string,
    values: readonly (readonly [string, string])[],
    read: () => string,
  ): SettingsField => ({
    kind: 'select',
    label,
    options: () => values.map(([value, l]) => ({ value, label: t(l) })),
    ...common(key, () => {
      const own = canvas()[key];
      return typeof own === 'string' ? own : read();
    }),
    set: (value) => {
      if (values.some(([v]) => v === value)) write(key, value);
    },
  });
  const lineStyles = LINE_STYLES.map((s) => [s, LINE_STYLE_LABELS[s]] as const);

  const presets: SettingsListField = {
    kind: 'list',
    id: 'colorPresets',
    label: 'settings.colorPresets',
    list: 'colorPresets',
    items: () => ui.colorPresets.list().map((p) => p.name),
    // A library, not a setting: resetting the section or restoring defaults keeps it.
    changed: () => false,
    reset: () => undefined,
    // Presets are this chart's own; they are not part of the defaults for new charts.
    scopes: ['chart'],
  };

  const background = (): string => {
    const own = canvas();
    return own.backgroundMode === 'gradient'
      ? (own.gradientTop ?? own.background ?? theme().background)
      : theme().background;
  };

  return {
    id: 'canvas',
    label: 'settings.canvas',
    order: 250,
    scopes: BOTH,
    // Also the values of settings not shown now (gradient ends, the watermark text…).
    reset: () => void ui.preferences.update({ canvas: base() }),
    fields: () => {
      const own = canvas();
      const gradient = own.backgroundMode === 'gradient';
      const watermark = own.watermark ?? (options().watermark.visible ? 'text' : 'off');
      const outline = own.outline ?? options().layout.border.visible;
      return [
        presets,
        heading('backgroundSection'),
        choice(
          'backgroundMode',
          'canvas.backgroundMode',
          [
            ['solid', 'canvas.solid'],
            ['gradient', 'canvas.gradient'],
          ],
          () => (options().layout.backgroundGradient ? 'gradient' : 'solid'),
        ),
        ...(gradient
          ? [
              color(
                'gradientTop',
                'canvas.gradientTop',
                () => own.background ?? theme().background,
              ),
              color(
                'gradientBottom',
                'canvas.gradientBottom',
                () => own.background ?? theme().background,
              ),
            ]
          : [color('background', 'canvas.background', () => theme().background)]),
        heading('gridSection'),
        flag('gridVertical', 'canvas.gridVertical', () => options().grid.vertLines.visible),
        flag('gridHorizontal', 'canvas.gridHorizontal', () => options().grid.horzLines.visible),
        color(
          'gridColor',
          'canvas.gridColor',
          () => options().grid.horzLines.color ?? theme().gridColor,
        ),
        choice('gridStyle', 'canvas.gridStyle', lineStyles, () => options().grid.horzLines.style),
        heading('crosshairSection'),
        color(
          'crosshairColor',
          'canvas.crosshairColor',
          () => options().crosshair.horzLine.color ?? theme().crosshairColor,
        ),
        number('crosshairWidth', 'canvas.crosshairWidth', () => options().crosshair.horzLine.width),
        choice(
          'crosshairStyle',
          'canvas.crosshairStyle',
          lineStyles,
          () => options().crosshair.horzLine.style,
        ),
        color(
          'crosshairLabelBackground',
          'canvas.crosshairLabelBackground',
          () => theme().crosshairLabelBackground,
        ),
        color('crosshairLabelText', 'canvas.crosshairLabelText', () => theme().crosshairLabelText, {
          contrastWith: () => own.crosshairLabelBackground ?? theme().crosshairLabelBackground,
        }),
        heading('textSection'),
        color('textColor', 'canvas.textColor', () => theme().textColor, {
          contrastWith: background,
        }),
        number('textSize', 'canvas.textSize', () => options().layout.fontSize),
        heading('linesSection'),
        color('separatorColor', 'canvas.separatorColor', () => theme().paneSeparatorColor),
        number('separatorWidth', 'canvas.separatorWidth', () => options().panes.separatorHeight),
        color('borderColor', 'canvas.borderColor', () => theme().borderColor),
        flag('outline', 'canvas.outline', () => options().layout.border.visible),
        number('outlineWidth', 'canvas.outlineWidth', () => options().layout.border.width, {
          disabled: () => !outline,
        }),
        heading('watermarkSection'),
        choice(
          'watermark',
          'canvas.watermark',
          WATERMARK_MODES.map((m) => [m, `canvas.watermark.${m}`] as const),
          () => watermark,
        ),
        ...(watermark === 'text'
          ? [
              {
                kind: 'text',
                label: 'canvas.watermarkText',
                maxLength: MAX_WATERMARK_TEXT,
                multiline: true,
                ...common('watermarkText', () => own.watermarkText ?? options().watermark.text),
                set: (value: string) => write('watermarkText', cleanWatermarkText(value)),
              } satisfies SettingsField,
            ]
          : []),
        ...(watermark !== 'off'
          ? [
              color(
                'watermarkColor',
                'canvas.watermarkColor',
                () => options().watermark.color ?? theme().textColor,
              ),
              number('watermarkSize', 'canvas.watermarkSize', () => options().watermark.fontSize),
            ]
          : []),
        heading('marginsSection'),
        number(
          'marginTop',
          'canvas.marginTop',
          () => options().rightPriceScale.scaleMargins.top * 100,
          {
            description: 'canvas.marginPercentHint',
          },
        ),
        number(
          'marginBottom',
          'canvas.marginBottom',
          () => options().rightPriceScale.scaleMargins.bottom * 100,
        ),
        number('marginRight', 'canvas.marginRight', () => options().timeScale.rightOffset, {
          description: 'canvas.marginRightHint',
        }),
      ];
    },
  };
}
