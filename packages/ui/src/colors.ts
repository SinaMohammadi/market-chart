/**
 * Colours a user or developer can set. Only four plain forms are accepted, `#rgb`, `#rrggbb`, `rgb(r, g, b)`
 * and `rgba(r, g, b, a)`, so a colour can never carry other CSS (`url()`, `var()`, `;`, functions) into a
 * style or a canvas.
 */

export interface ColorValue {
  /** 0–255. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Opacity, 0–1. */
  readonly a: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const BYTE = '\\s*(\\d{1,3})\\s*';
const ALPHA = '\\s*(0|1|0?\\.\\d{1,4}|1\\.0{1,4})\\s*';
const RGB = new RegExp(`^rgb\\(${BYTE},${BYTE},${BYTE}\\)$`, 'i');
const RGBA = new RegExp(`^rgba\\(${BYTE},${BYTE},${BYTE},${ALPHA}\\)$`, 'i');

/** Parses one of the accepted forms; null for anything else. */
export function parseColorValue(value: unknown): ColorValue | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const text = value.trim();
  const hex = HEX.exec(text);
  if (hex) {
    const h = hex[1]!;
    const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const m = RGB.exec(text) ?? RGBA.exec(text);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number) as [number, number, number];
  if (r > 255 || g > 255 || b > 255) return null;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  return a >= 0 && a <= 1 ? { r, g, b, a } : null;
}

/** Whether `value` is a colour in one of the accepted forms. */
export function isColor(value: unknown): value is string {
  return parseColorValue(value) !== null;
}

const hex2 = (n: number): string => Math.round(n).toString(16).padStart(2, '0');

/** `#rrggbb` when opaque, otherwise `rgba(r, g, b, a)` (opacity rounded to 2 decimals). */
export function formatColorValue(c: ColorValue): string {
  const clamp = (n: number): number => Math.min(255, Math.max(0, Math.round(n)));
  const a = Math.round(Math.min(1, Math.max(0, c.a)) * 100) / 100;
  if (a >= 1) return `#${hex2(clamp(c.r))}${hex2(clamp(c.g))}${hex2(clamp(c.b))}`;
  return `rgba(${clamp(c.r)}, ${clamp(c.g)}, ${clamp(c.b)}, ${a})`;
}

/** `#rrggbb` of a colour, ignoring its opacity (what a native colour picker shows). */
export function colorHex(c: ColorValue): string {
  return formatColorValue({ ...c, a: 1 });
}

function luminance(c: ColorValue): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/**
 * Contrast ratio (1–21) of `foreground` drawn on `background`, as the WCAG guidelines measure it. A see-through
 * foreground is first mixed with the background; a see-through background is taken as opaque. Unknown colours
 * give 21 (no warning).
 */
export function contrastRatio(foreground: string, background: string): number {
  const fg = parseColorValue(foreground);
  const bg = parseColorValue(background);
  if (!fg || !bg) return 21;
  const mixed: ColorValue = {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
  const l1 = luminance(mixed);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Contrast below this marks text as hard to read (the usual minimum for normal-size text). */
export const MIN_TEXT_CONTRAST = 4.5;
