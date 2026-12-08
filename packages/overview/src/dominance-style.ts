import { createPriceFormatter, parseColor, safeText } from '@market-chart/core';
import type { ChartTheme, PriceFormat } from '@market-chart/core';
import { OverviewError } from './errors.js';

/** How the dominance views colour and write shares. Everything is optional and can change at any time. */
export interface DominanceStyle {
  /** Colours of the assets in their order, for those without a `color` of their own (default: eight hues). */
  readonly colors?: readonly string[];
  /** Colour of everything else (default grey). */
  readonly othersColor?: string;
  /** Name of everything else (default "Others"). */
  readonly othersLabel?: string;
  /** Decimals of the shares, 0 to 8 (default 1). */
  readonly decimals?: number;
  /** Writes a share (0 to 100), e.g. `(share) => share.toFixed(0) + ' %'`. */
  readonly valueFormat?: (share: number) => string;
  /** Market caps in the cards (default: short, such as 1.25T). */
  readonly marketCapFormat?: PriceFormat;
}

/** Neighbours stay apart with colour-blind vision too; one set for each kind of background. */
const COLORS = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
} as const;
const OTHERS = '#7d8290';

/** Throws for colours that cannot be drawn; returns the options. */
export function checkDominanceStyle<O extends DominanceStyle>(options: O): O {
  if (!(options.colors ?? []).every((c) => parseColor(c)))
    throw new OverviewError('colors must be #rgb, #rrggbb or rgb() colours');
  if (options.othersColor !== undefined && !parseColor(options.othersColor))
    throw new OverviewError('othersColor must be a #rgb, #rrggbb or rgb() colour');
  return options;
}

/** Colour of each asset, and of everything else at the end. */
export function dominanceColors(
  theme: ChartTheme,
  assets: readonly { readonly color?: string | undefined }[],
  style: DominanceStyle,
): string[] {
  const [r, g, b] = parseColor(theme.background) ?? [0, 0, 0];
  const palette = r + g + b > 382 ? COLORS.light : COLORS.dark;
  return [
    ...assets.map(({ color }, i) =>
      color && parseColor(color) ? color : (style.colors?.[i] ?? palette[i % palette.length]!),
    ),
    style.othersColor ?? OTHERS,
  ];
}

export function shareDecimals(style: DominanceStyle): number {
  const n = Math.floor(style.decimals ?? 1);
  return n >= 0 ? Math.min(8, n) : 1;
}

/** A share in Latin digits. */
export function shareText(share: number, style: DominanceStyle): string {
  return style.valueFormat
    ? safeText(style.valueFormat(share), 40)
    : `${share.toFixed(shareDecimals(style))}%`;
}

/** A market cap in Latin digits. */
export function marketCapText(value: number, style: DominanceStyle): string {
  return createPriceFormatter(style.marketCapFormat ?? { type: 'volume', precision: 2 })(value);
}
