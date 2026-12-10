import { resolveTheme, safeText } from '@market-chart/core';
import type { ChartStyleOverrides, ChartTheme, ThemeInput, Unsubscribe } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import { exchangeTimeZone, mergeOverrides, scaleOverrides } from './scale-style.js';
import {
  BUILT_IN_PRESET_IDS,
  MAX_COLOR_PRESETS,
  MAX_PRESET_JSON,
  cleanColorPreset,
  cleanPresetName,
} from './canvas-preferences.js';
import type { CanvasStyle, ColorPreset } from './canvas-preferences.js';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The theme the application gave the chart, without the user's colours. */
export function baseTheme(ui: ChartUi): ChartTheme {
  try {
    return resolveTheme(ui.chart.options().theme as ThemeInput);
  } catch {
    return ui.chart.theme();
  }
}

/** The symbol and interval, one per line, for a watermark that shows them. */
export function symbolWatermark(ui: ChartUi): string {
  const caps = ui.capabilities;
  const symbol = safeText(caps.symbols?.value() ?? caps.symbol?.value() ?? '', 40);
  const interval = safeText(caps.timeframe?.value() ?? '', 20);
  return [symbol, interval].filter((line) => line !== '').join('\n');
}

/**
 * The chart style overrides for a canvas style (`ChartApi.setStyleOverrides`). Keys that are not set are left
 * out, so the chart keeps the application's options and the theme's colours for them.
 */
export function canvasOverrides(
  style: CanvasStyle,
  theme: ChartTheme,
  watermarkText = '',
): ChartStyleOverrides {
  const colors: Record<string, string> = {};
  const put = (key: keyof ChartTheme, value: string | undefined): void => {
    if (value !== undefined) colors[key] = value;
  };
  put('background', style.background);
  put('gridColor', style.gridColor);
  put('crosshairColor', style.crosshairColor);
  put('crosshairLabelBackground', style.crosshairLabelBackground);
  put('crosshairLabelText', style.crosshairLabelText);
  put('textColor', style.textColor);
  put('paneSeparatorColor', style.separatorColor);
  put('borderColor', style.borderColor);

  const out: Record<string, unknown> = {};
  if (Object.keys(colors).length) out['theme'] = colors;
  const layout: Record<string, unknown> = {};
  if (style.textSize !== undefined) layout['fontSize'] = style.textSize;
  if (style.backgroundMode === 'gradient') {
    const solid = style.background ?? theme.background;
    layout['backgroundGradient'] = {
      top: style.gradientTop ?? solid,
      bottom: style.gradientBottom ?? solid,
    };
  }
  if (style.outline !== undefined || style.outlineWidth !== undefined) {
    layout['border'] = {
      ...(style.outline !== undefined ? { visible: style.outline } : {}),
      ...(style.outlineWidth !== undefined ? { width: style.outlineWidth } : {}),
    };
  }
  if (Object.keys(layout).length) out['layout'] = layout;

  // Line colours too, so the user's colours win over line colours the application set.
  const line = (visible: boolean | undefined): Record<string, unknown> => ({
    ...(visible !== undefined ? { visible } : {}),
    ...(style.gridColor !== undefined ? { color: style.gridColor } : {}),
    ...(style.gridStyle !== undefined ? { style: style.gridStyle } : {}),
  });
  const vert = line(style.gridVertical);
  const horz = line(style.gridHorizontal);
  if (Object.keys(vert).length || Object.keys(horz).length)
    out['grid'] = {
      ...(Object.keys(vert).length ? { vertLines: vert } : {}),
      ...(Object.keys(horz).length ? { horzLines: horz } : {}),
    };
  const cross = {
    ...(style.crosshairColor !== undefined ? { color: style.crosshairColor } : {}),
    ...(style.crosshairWidth !== undefined ? { width: style.crosshairWidth } : {}),
    ...(style.crosshairStyle !== undefined ? { style: style.crosshairStyle } : {}),
  };
  if (Object.keys(cross).length) out['crosshair'] = { vertLine: cross, horzLine: cross };
  if (style.separatorWidth !== undefined) out['panes'] = { separatorHeight: style.separatorWidth };

  if (style.watermark !== undefined) {
    const text =
      style.watermark === 'text'
        ? (style.watermarkText ?? '')
        : style.watermark === 'symbol'
          ? watermarkText
          : '';
    out['watermark'] = {
      visible: style.watermark !== 'off' && text !== '',
      text,
      ...(style.watermarkColor !== undefined ? { color: style.watermarkColor } : {}),
      ...(style.watermarkSize !== undefined ? { fontSize: style.watermarkSize } : {}),
    };
  }
  if (style.marginTop !== undefined || style.marginBottom !== undefined) {
    const margins = {
      ...(style.marginTop !== undefined ? { top: style.marginTop / 100 } : {}),
      ...(style.marginBottom !== undefined ? { bottom: style.marginBottom / 100 } : {}),
    };
    out['rightPriceScale'] = { scaleMargins: margins };
    out['leftPriceScale'] = { scaleMargins: margins };
  }
  if (style.marginRight !== undefined) out['timeScale'] = { rightOffset: style.marginRight };
  return out as ChartStyleOverrides;
}

/**
 * Puts the user's canvas style on the chart (`ChartApi.setStyleOverrides`) and keeps it there when the
 * preferences, the theme, the symbol or the interval change. With default preferences it touches nothing.
 */
export class CanvasStyler {
  private readonly offs: Unsubscribe[] = [];
  /** The overrides last put on the chart (the chart starts without any). */
  private applied: ChartStyleOverrides = {};
  private destroyed = false;

  constructor(
    private readonly ui: ChartUi,
    private readonly report: (error: unknown, where: string) => void,
  ) {
    const update = (): void => this.update();
    const symbolChange = (): void => {
      if (this.ui.preferences.get().canvas.watermark === 'symbol') this.update();
    };
    this.offs.push(
      // Synchronous, so the settings dialog shows the new look right after a change.
      ui.preferences.on('change', update),
      ui.chart.on('themeChanged', update),
      ui.on('change', symbolChange),
      ui.on('execute', symbolChange),
      ui.chart.on('dataChanged', symbolChange),
    );
    this.update();
  }

  update(): void {
    if (this.destroyed || this.ui.chart.destroyed) return;
    const prefs = this.ui.preferences.get();
    // One layer on the chart for the canvas and the scale settings.
    const overrides = mergeOverrides(
      canvasOverrides(prefs.canvas, baseTheme(this.ui), symbolWatermark(this.ui)),
      scaleOverrides(prefs.scales, exchangeTimeZone(this.ui)),
    );
    if (same(overrides, this.applied)) return;
    try {
      this.ui.chart.setStyleOverrides(Object.keys(overrides).length ? overrides : null);
      this.applied = overrides;
    } catch (error) {
      this.report(error, 'canvasStyle');
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const off of this.offs.splice(0)) off();
  }
}

/** A colour preset as `ui.colorPresets.list()` gives it. */
export interface ColorPresetEntry extends ColorPreset {
  /** The dark and light presets: they cannot be renamed or deleted. */
  readonly builtIn: boolean;
}

/** What `importJson` added, and how many entries of the file it could not use. */
export interface ColorPresetImport {
  readonly added: readonly ColorPresetEntry[];
  readonly skipped: number;
}

/** Saved colour presets: a theme and the canvas settings, under a name. */
export interface ColorPresetsApi {
  /** The built-in dark and light presets, then the saved ones. */
  list(): readonly ColorPresetEntry[];
  /** The preset that matches the chart's theme and canvas settings now, if any. */
  current(): string | null;
  /** Saves the chart's theme and canvas settings; null when the name is empty or 20 presets are saved. */
  save(name: string): ColorPresetEntry | null;
  apply(id: string): boolean;
  /** False for the built-in presets, unknown ids and empty names. */
  rename(id: string, name: string): boolean;
  /** False for the built-in presets and unknown ids. */
  remove(id: string): boolean;
  /** Saved presets (all, or those listed) as a JSON file's text. */
  exportJson(ids?: readonly string[]): string;
  /**
   * Adds the presets of a file made by `exportJson`, checked like stored preferences (bad colours and values
   * are dropped). Throws for text that is not such a file or longer than 64 KB.
   */
  importJson(json: string): ColorPresetImport;
}

/** The `type` of a preset file. */
export const COLOR_PRESET_FILE_TYPE = 'market-chart-color-presets';

let presetCounter = 0;

/** `ui.colorPresets`: kept in the chart's preferences (`colorPresets`, version 5). */
export function createColorPresets(ui: ChartUi): ColorPresetsApi {
  const prefs = () => ui.preferences.get();
  const saved = (): readonly ColorPreset[] => prefs().colorPresets;
  const themeName = (): 'dark' | 'light' => {
    const p = prefs().theme;
    const name =
      p ??
      (typeof ui.chart.options().theme === 'string'
        ? ui.chart.options().theme
        : baseTheme(ui).name);
    return name === 'light' ? 'light' : 'dark';
  };
  const builtIns = (): ColorPresetEntry[] =>
    BUILT_IN_PRESET_IDS.map((id) => ({
      id,
      name: ui.translate(`theme.${id}`),
      theme: id,
      canvas: {},
      builtIn: true,
    }));
  const entry = (p: ColorPreset): ColorPresetEntry => ({ ...p, builtIn: false });
  const write = (list: readonly ColorPreset[]): void =>
    void ui.preferences.update({ colorPresets: list });
  const newId = (taken: ReadonlySet<string>): string => {
    let id: string;
    do id = `p${Date.now().toString(36)}${(presetCounter++).toString(36)}`;
    while (taken.has(id));
    return id;
  };
  /** The name, with " (2)", " (3)"… when another preset has it already. */
  const uniqueName = (name: string, others: readonly ColorPreset[]): string => {
    const names = new Set([...others.map((p) => p.name), ...builtIns().map((p) => p.name)]);
    if (!names.has(name)) return name;
    for (let i = 2; ; i++) {
      const suffix = ` (${i})`;
      const candidate = `${name.slice(0, 40 - suffix.length)}${suffix}`;
      if (!names.has(candidate)) return candidate;
    }
  };

  const api: ColorPresetsApi = {
    list: () => [...builtIns(), ...saved().map(entry)],
    current: () => {
      const theme = themeName();
      const canvas = prefs().canvas;
      return api.list().find((p) => p.theme === theme && same(p.canvas, canvas))?.id ?? null;
    },
    save: (name) => {
      const clean = cleanPresetName(name);
      const list = saved();
      if (!clean || list.length >= MAX_COLOR_PRESETS) return null;
      const preset: ColorPreset = {
        id: newId(new Set(list.map((p) => p.id))),
        name: uniqueName(clean, list),
        theme: themeName(),
        canvas: prefs().canvas,
      };
      write([...list, preset]);
      return entry(preset);
    },
    apply: (id) => {
      const preset = api.list().find((p) => p.id === id);
      if (!preset) return false;
      void ui.preferences.update({ theme: preset.theme, canvas: preset.canvas });
      return true;
    },
    rename: (id, name) => {
      const clean = cleanPresetName(name);
      const list = saved();
      const index = list.findIndex((p) => p.id === id);
      if (!clean || index < 0) return false;
      const others = list.filter((p) => p.id !== id);
      write(list.map((p) => (p.id === id ? { ...p, name: uniqueName(clean, others) } : p)));
      return true;
    },
    remove: (id) => {
      const list = saved();
      if (!list.some((p) => p.id === id)) return false;
      write(list.filter((p) => p.id !== id));
      return true;
    },
    exportJson: (ids) => {
      const chosen = ids ? saved().filter((p) => ids.includes(p.id)) : saved();
      return JSON.stringify(
        {
          type: COLOR_PRESET_FILE_TYPE,
          version: 1,
          presets: chosen.map(({ name, theme, canvas }) => ({ name, theme, canvas })),
        },
        null,
        2,
      );
    },
    importJson: (json) => {
      if (typeof json !== 'string' || json.length > MAX_PRESET_JSON)
        throw new TypeError('[market-chart/ui] colour preset file is too large');
      let data: unknown;
      try {
        data = JSON.parse(json);
      } catch {
        throw new TypeError('[market-chart/ui] colour preset file is not JSON');
      }
      const file = data as { type?: unknown; presets?: unknown } | null;
      if (
        !file ||
        typeof file !== 'object' ||
        file.type !== COLOR_PRESET_FILE_TYPE ||
        !Array.isArray(file.presets)
      )
        throw new TypeError('[market-chart/ui] not a colour preset file');
      const list = [...saved()];
      const added: ColorPresetEntry[] = [];
      let skipped = 0;
      for (const item of file.presets as unknown[]) {
        const raw = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const preset = cleanColorPreset({ ...raw, id: newId(new Set(list.map((p) => p.id))) });
        if (!preset || list.length >= MAX_COLOR_PRESETS) {
          skipped++;
          continue;
        }
        const named = { ...preset, name: uniqueName(preset.name, list) };
        list.push(named);
        added.push(entry(named));
      }
      if (added.length) write(list);
      return { added, skipped };
    },
  };
  return api;
}
