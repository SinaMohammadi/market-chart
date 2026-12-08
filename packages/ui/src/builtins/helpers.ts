import { createDigitLocalizer, createPriceFormatter } from '@market-chart/core';
import type { SeriesApi } from '@market-chart/core';
import type { ActionContext, SubmenuItem } from '../types.js';

/** The chart's first series (the main price series in typical layouts). */
export function mainSeries(ctx: ActionContext): SeriesApi | undefined {
  const indicators = ctx.capabilities.indicators;
  const compared = new Set(ctx.capabilities.compare?.list?.().map((c) => c.series));
  return (
    ctx.chart.series().find((s) => !indicators?.indicatorForSeries(s) && !compared.has(s)) ??
    ctx.chart.series()[0]
  );
}

/** Price formatted like the series' axis labels, with locale digits when the user wants them. */
export function formatPrice(ctx: ActionContext, price: number, series?: SeriesApi): string {
  const format = (series ?? mainSeries(ctx))?.options().priceFormat;
  const text = createPriceFormatter(format ?? { type: 'price', precision: 2 })(price);
  const localDigits = ctx.ui.preferences.get().localDigits && ctx.i18n.numerals === 'native';
  return localDigits ? (createDigitLocalizer(ctx.i18n.formatLocale)?.(text) ?? text) : text;
}

export function formatTime(ctx: ActionContext, time: number): string {
  const { timeZone, calendar } = ctx.chart.options().localization;
  try {
    return ctx.i18n.formatDate(time, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
      calendar,
    });
  } catch {
    return ctx.i18n.formatDate(time, { dateStyle: 'medium', timeStyle: 'short', calendar });
  }
}

/** Drawing tools grouped by category, as nested submenu items that activate the tool. */
export function drawingToolItems(ctx: ActionContext): SubmenuItem[] {
  const drawings = ctx.capabilities.drawings;
  if (!drawings) return [];
  const byCategory = new Map<string, SubmenuItem[]>();
  const active = drawings.activeTool();
  for (const tool of drawings.tools()) {
    let list = byCategory.get(tool.category);
    if (!list) byCategory.set(tool.category, (list = []));
    list.push({
      id: tool.type,
      label: ctx.i18n.has(`tool.${tool.type}`) ? `tool.${tool.type}` : tool.name,
      icon: toolIcon(tool.type),
      checked: active === tool.type,
      run: () => drawings.setActiveTool(tool.type),
    });
  }
  return [...byCategory].map(([category, children]) => ({
    id: `category-${category}`,
    label: ctx.i18n.has(`toolCategory.${category}`) ? `toolCategory.${category}` : category,
    icon: toolIcon(children[0]!.id),
    children,
  }));
}

/** `ERASER_TOOL` and `RULER_TOOL` of drawing-tools (ui only imports its types): manager modes, not tools. */
export const ERASER = 'eraser';
export const RULER = 'ruler';

/** The label of a drawing tool or mode: its translation key, else its registered name. */
export function toolLabel(ctx: ActionContext, type: string): string {
  return ctx.i18n.has(`tool.${type}`)
    ? `tool.${type}`
    : (ctx.capabilities.drawings?.tools().find((t) => t.type === type)?.name ?? type);
}

/** Every tool and mode by category, checked when it is a favourite; choosing one adds or removes it. */
export function favoriteToolItems(ctx: ActionContext): SubmenuItem[] {
  const drawings = ctx.capabilities.drawings;
  if (!drawings) return [];
  const favorites = new Set(drawings.favoriteTools());
  const tools: { type: string; category: string }[] = [
    ...drawings.tools().map((t) => ({ type: t.type, category: t.category as string })),
    { type: ERASER, category: 'freehand' },
    { type: RULER, category: 'measure' },
  ];
  const byCategory = new Map<string, SubmenuItem[]>();
  for (const { type, category } of tools) {
    let list = byCategory.get(category);
    if (!list) byCategory.set(category, (list = []));
    list.push({
      id: type,
      label: toolLabel(ctx, type),
      icon: toolIcon(type),
      checked: favorites.has(type),
      run: () => drawings.setFavoriteTool(type, !favorites.has(type)),
    });
  }
  return [...byCategory].map(([category, children]) => ({
    id: `category-${category}`,
    label: ctx.i18n.has(`toolCategory.${category}`) ? `toolCategory.${category}` : category,
    icon: toolIcon(children[0]!.id),
    children,
  }));
}

/** Indicators grouped by category; selecting one adds it to the main series. */
export function indicatorItems(ctx: ActionContext): SubmenuItem[] {
  const indicators = ctx.capabilities.indicators;
  const source = mainSeries(ctx);
  if (!indicators || !source) return [];
  const byCategory = new Map<string, SubmenuItem[]>();
  for (const definition of indicators.registry.list()) {
    let list = byCategory.get(definition.category);
    if (!list) byCategory.set(definition.category, (list = []));
    list.push({
      id: definition.type,
      label: ctx.i18n.has(`indicatorName.${definition.type}`)
        ? `indicatorName.${definition.type}`
        : definition.name,
      run: () => {
        indicators.add(definition.type, source);
      },
    });
  }
  return [...byCategory].map(([category, children]) => ({
    id: `category-${category}`,
    label: ctx.i18n.has(`indicatorCategory.${category}`)
      ? `indicatorCategory.${category}`
      : category,
    children,
  }));
}

const TOOL_ICONS: Record<string, string> = {
  'trend-line': 'tool-line',
  ray: 'tool-ray',
  'extended-line': 'tool-line',
  arrow: 'arrow',
  'horizontal-line': 'tool-hline',
  'horizontal-ray': 'tool-hline',
  'vertical-line': 'tool-vline',
  rectangle: 'rect',
  circle: 'circle',
  ellipse: 'circle',
  'parallel-channel': 'channel',
  'regression-channel': 'channel',
  text: 'text',
  note: 'note',
  callout: 'note',
  'price-label': 'note',
  'long-position': 'position-long',
  'short-position': 'position-short',
  'price-range': 'ruler',
  'date-range': 'ruler',
  'date-price-range': 'ruler',
  pitchfork: 'pitchfork',
  'schiff-pitchfork': 'pitchfork',
  'gann-fan': 'gann',
  'gann-box': 'gann',
  'elliott-impulse': 'pattern',
  'elliott-correction': 'pattern',
  'cyclic-lines': 'pattern',
  'info-line': 'tool-info',
  'trend-angle': 'tool-angle',
  'cross-line': 'tool-cross',
  'flat-top-bottom': 'tool-flat',
  'disjoint-channel': 'tool-disjoint',
  'inside-pitchfork': 'pitchfork',
  pitchfan: 'pitchfan',
  'speed-resistance-fan': 'tool-speed-fan',
  'speed-resistance-arcs': 'tool-speed-arcs',
  'fib-circles': 'tool-fib-circles',
  'fib-spiral': 'tool-spiral',
  'fib-trend-time': 'tool-fib-time',
  'time-cycles': 'tool-cycles',
  'sine-line': 'tool-sine',
  'xabcd-pattern': 'tool-xabcd',
  'cypher-pattern': 'tool-cypher',
  'abcd-pattern': 'tool-abcd',
  'three-drives-pattern': 'tool-drives',
  'head-and-shoulders': 'tool-head-shoulders',
  'triangle-pattern': 'tool-triangle',
  triangle: 'tool-triangle-shape',
  'rotated-rectangle': 'tool-rotated-rect',
  polyline: 'tool-polyline',
  path: 'tool-path',
  arc: 'tool-arc',
  curve: 'tool-curve',
  'double-curve': 'tool-double-curve',
  brush: 'tool-brush',
  highlighter: 'tool-highlighter',
  eraser: 'tool-eraser',
  'anchored-text': 'tool-anchored-text',
  comment: 'tool-comment',
  signpost: 'tool-signpost',
  'flag-mark': 'tool-flag-mark',
  'arrow-mark-up': 'tool-arrow-mark-up',
  'arrow-mark-down': 'tool-arrow-mark-down',
  'price-note': 'tool-price-note',
  'bars-pattern': 'tool-bars-pattern',
  projection: 'tool-projection',
  forecast: 'tool-forecast',
  'anchored-vwap': 'tool-anchored-vwap',
  'anchored-volume-profile': 'tool-anchored-volume-profile',
  ruler: 'tool-measure-ruler',
};

export function toolIcon(type: string): string {
  const icon = TOOL_ICONS[type];
  if (icon) return icon;
  if (type.startsWith('fib-')) return 'fib';
  return 'pencil';
}
