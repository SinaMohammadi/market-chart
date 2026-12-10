import { safeText } from '@market-chart/core';
import { isColor } from './colors.js';
import { LINE_STYLES } from './style-preferences.js';
import type { StyleLineStyle } from './style-preferences.js';

/** What the watermark shows: nothing, the symbol and interval, or the user's own text. */
export type WatermarkMode = 'off' | 'symbol' | 'text';
export const WATERMARK_MODES: readonly WatermarkMode[] = ['off', 'symbol', 'text'];

/**
 * The user's look of the chart canvas (version 5). Every key is optional: a key that is not set keeps the
 * application's option or the theme's colour. Colours are `#rgb`, `#rrggbb`, `rgb()` or `rgba()`.
 */
export interface CanvasStyle {
  /** One colour, or a gradient from `gradientTop` to `gradientBottom`. */
  readonly backgroundMode?: 'solid' | 'gradient';
  readonly background?: string;
  readonly gradientTop?: string;
  readonly gradientBottom?: string;
  readonly gridVertical?: boolean;
  readonly gridHorizontal?: boolean;
  readonly gridColor?: string;
  readonly gridStyle?: StyleLineStyle;
  readonly crosshairColor?: string;
  readonly crosshairWidth?: number;
  readonly crosshairStyle?: StyleLineStyle;
  readonly crosshairLabelBackground?: string;
  readonly crosshairLabelText?: string;
  readonly textColor?: string;
  /** Axis and label text, CSS px. */
  readonly textSize?: number;
  readonly separatorColor?: string;
  readonly separatorWidth?: number;
  /** Axis lines and the outline. */
  readonly borderColor?: string;
  /** A line around the whole chart. */
  readonly outline?: boolean;
  readonly outlineWidth?: number;
  readonly watermark?: WatermarkMode;
  readonly watermarkText?: string;
  readonly watermarkColor?: string;
  readonly watermarkSize?: number;
  /** Space above and below the series on the price scales, in percent of the pane height. */
  readonly marginTop?: number;
  readonly marginBottom?: number;
  /** Empty bars after the last bar. */
  readonly marginRight?: number;
}

export type CanvasStyleKey = keyof CanvasStyle;

/** Smallest and largest values of the number settings (all whole numbers). */
export const CANVAS_LIMITS = {
  crosshairWidth: [1, 4],
  textSize: [8, 24],
  separatorWidth: [1, 8],
  outlineWidth: [1, 4],
  watermarkSize: [16, 160],
  marginTop: [0, 40],
  marginBottom: [0, 40],
  marginRight: [0, 50],
} as const satisfies Partial<Record<CanvasStyleKey, readonly [number, number]>>;

export const MAX_WATERMARK_TEXT = 100;
/** Saved colour presets (the built-in dark and light ones come on top). */
export const MAX_COLOR_PRESETS = 20;
export const MAX_PRESET_NAME = 40;
/** The longest preset file `importJson` reads. */
export const MAX_PRESET_JSON = 64 * 1024;

const COLOR_KEYS = [
  'background',
  'gradientTop',
  'gradientBottom',
  'gridColor',
  'crosshairColor',
  'crosshairLabelBackground',
  'crosshairLabelText',
  'textColor',
  'separatorColor',
  'borderColor',
  'watermarkColor',
] as const satisfies readonly CanvasStyleKey[];
const FLAG_KEYS = [
  'gridVertical',
  'gridHorizontal',
  'outline',
] as const satisfies readonly CanvasStyleKey[];
const LINE_STYLE_KEYS = [
  'gridStyle',
  'crosshairStyle',
] as const satisfies readonly CanvasStyleKey[];

/** Every key of `CanvasStyle`, in the order of the settings. */
export const CANVAS_STYLE_KEYS: readonly CanvasStyleKey[] = [
  'backgroundMode',
  'background',
  'gradientTop',
  'gradientBottom',
  'gridVertical',
  'gridHorizontal',
  'gridColor',
  'gridStyle',
  'crosshairColor',
  'crosshairWidth',
  'crosshairStyle',
  'crosshairLabelBackground',
  'crosshairLabelText',
  'textColor',
  'textSize',
  'separatorColor',
  'separatorWidth',
  'borderColor',
  'outline',
  'outlineWidth',
  'watermark',
  'watermarkText',
  'watermarkColor',
  'watermarkSize',
  'marginTop',
  'marginBottom',
  'marginRight',
];

/** Watermark text as kept: at most three lines, each cleaned like any text drawn on the chart. */
export function cleanWatermarkText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const lines = value
    .slice(0, MAX_WATERMARK_TEXT * 2)
    .split(/\r\n|\r|\n/)
    .map((line) => safeText(line, MAX_WATERMARK_TEXT))
    .filter((line) => line !== '')
    .slice(0, 3);
  const text = lines.join('\n').slice(0, MAX_WATERMARK_TEXT);
  return text === '' ? undefined : text;
}

/** A canvas style with every bad value dropped on its own (unknown keys, colours, ranges, choices). */
export function cleanCanvasStyle(value: unknown): CanvasStyle {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of CANVAS_STYLE_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if ((COLOR_KEYS as readonly string[]).includes(key)) {
      if (isColor(v)) out[key] = (v as string).trim();
    } else if ((FLAG_KEYS as readonly string[]).includes(key)) {
      if (typeof v === 'boolean') out[key] = v;
    } else if ((LINE_STYLE_KEYS as readonly string[]).includes(key)) {
      if (LINE_STYLES.includes(v as StyleLineStyle)) out[key] = v;
    } else if (key in CANVAS_LIMITS) {
      const [min, max] = CANVAS_LIMITS[key as keyof typeof CANVAS_LIMITS];
      if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) out[key] = v;
    } else if (key === 'backgroundMode') {
      if (v === 'solid' || v === 'gradient') out[key] = v;
    } else if (key === 'watermark') {
      if (WATERMARK_MODES.includes(v as WatermarkMode)) out[key] = v;
    } else if (key === 'watermarkText') {
      const text = cleanWatermarkText(v);
      if (text !== undefined) out[key] = text;
    }
  }
  return out as CanvasStyle;
}

/** A saved colour preset: a theme and a canvas style. */
export interface ColorPreset {
  readonly id: string;
  readonly name: string;
  readonly theme: 'dark' | 'light';
  readonly canvas: CanvasStyle;
}

const PRESET_ID = /^[A-Za-z0-9_-]{1,40}$/;
/** Ids of the built-in presets; saved presets never use them. */
export const BUILT_IN_PRESET_IDS = ['dark', 'light'] as const;

/** A preset name as kept: one line, no control or direction characters, at most 40 characters. */
export function cleanPresetName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = safeText(value.slice(0, MAX_PRESET_NAME * 4), MAX_PRESET_NAME * 4).replace(
    /\s+/g,
    ' ',
  );
  return text.slice(0, MAX_PRESET_NAME).trim();
}

/** One preset, or null when it cannot be used (no name, unknown theme, bad id). */
export function cleanColorPreset(value: unknown): ColorPreset | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const name = cleanPresetName(raw['name']);
  const theme = raw['theme'];
  const id = raw['id'];
  if (!name || (theme !== 'dark' && theme !== 'light')) return null;
  if (
    typeof id !== 'string' ||
    !PRESET_ID.test(id) ||
    (BUILT_IN_PRESET_IDS as readonly string[]).includes(id)
  )
    return null;
  return { id, name, theme, canvas: cleanCanvasStyle(raw['canvas']) };
}

/** Saved presets: bad ones and repeated ids dropped, at most `MAX_COLOR_PRESETS`. */
export function cleanColorPresets(value: unknown): readonly ColorPreset[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: ColorPreset[] = [];
  for (const item of value) {
    const preset = cleanColorPreset(item);
    if (!preset || seen.has(preset.id)) continue;
    seen.add(preset.id);
    out.push(preset);
    if (out.length >= MAX_COLOR_PRESETS) break;
  }
  return out;
}
