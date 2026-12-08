import type { LineStyle } from '@market-chart/core';
import type { DrawingTexts } from './texts.js';

/** A point in data space: UTC ms time (may lie between bars or in the future) and price. */
export interface Anchor {
  readonly time: number;
  readonly price: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A level of Fibonacci/Gann tools (or deviation multiple of a regression channel). */
export interface LevelStyle {
  readonly value: number;
  readonly color?: string;
  readonly visible?: boolean;
}

/** Visual settings. Every tool reads the subset it needs. Plain JSON. */
export interface DrawingStyle {
  readonly lineColor: string;
  readonly lineWidth: number;
  readonly lineStyle: LineStyle;
  /** Fill of closed shapes and zones; `'transparent'` for none. */
  readonly fillColor: string;
  readonly textColor: string;
  readonly fontSize: number;
  readonly extendLeft: boolean;
  readonly extendRight: boolean;
  /** Level / price / measurement labels. */
  readonly showLabels: boolean;
  readonly levels: readonly LevelStyle[];
}

export interface Drawing {
  readonly id: string;
  readonly type: string;
  /** Series whose price scale and pane the drawing is attached to. */
  readonly seriesId: string;
  readonly points: readonly Anchor[];
  readonly style: DrawingStyle;
  readonly text: string;
  readonly locked: boolean;
  readonly visible: boolean;
  readonly zIndex: number;
  readonly groupId: string | null;
}

/**
 * Coordinate system of one drawing on one pane: CSS px relative to the pane's top-left corner.
 * Conversions extrapolate beyond the data (drawings can extend into the future).
 */
export interface DrawingView {
  readonly width: number;
  readonly height: number;
  readonly barSpacing: number;
  timeToX(time: number): number;
  xToTime(x: number): number;
  priceToY(price: number): number;
  yToPrice(y: number): number;
  /** Fractional bar index of a time / time of a fractional bar index. */
  timeToLogical(time: number): number;
  logicalToTime(logical: number): number;
  logicalToX(logical: number): number;
  formatPrice(price: number): string;
  /** Words drawn by built-in tools (translations from `DrawingManager.setTexts`); English when absent. */
  readonly texts?: DrawingTexts;
  /** Text direction of the chart ('rtl' lays label parts out right to left); left to right when absent. */
  readonly direction?: 'ltr' | 'rtl';
  /** Turns ASCII digits and separators into the chart's numbering system (absent: keep them). */
  localizeDigits?(text: string): string;
}

/** One bar of the source series for data-driven tools (line series: open = high = low = close = value). */
export interface DrawingBar {
  readonly time: number;
  readonly logical: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  /** NaN when the series has no volume. */
  readonly volume: number;
}

/** Read access to the source series, used by data-driven tools such as the regression channel. */
export interface DrawingDataAccess {
  /** Points with `from <= time <= to`, as bar logical index and value (close). */
  values(
    from: number,
    to: number,
  ): { readonly logical: readonly number[]; readonly value: readonly number[] };
  /** Bars with `from <= time <= to` (OHLC and volume), e.g. for a volume profile. */
  bars(from: number, to: number): readonly DrawingBar[];
}

export type DrawingToolCategory =
  'lines' | 'shapes' | 'freehand' | 'annotations' | 'measure' | 'fibonacci' | 'gann' | 'patterns';

/** Most anchors a variable-point tool may declare (`maxPoints`). */
export const MAX_TOOL_POINTS = 2000;

/** Smallest and largest number of anchors a drawing of `tool` may have. */
export function pointRange(tool: DrawingToolDefinition<never> | DrawingToolDefinition): {
  readonly min: number;
  readonly max: number;
} {
  return { min: tool.points, max: tool.maxPoints ?? tool.points };
}

/** The error text for a wrong number of anchors. */
export function pointCountError(tool: DrawingToolDefinition): string {
  const { min, max } = pointRange(tool);
  return min === max
    ? `${tool.type} needs exactly ${min} point(s)`
    : `${tool.type} needs ${min}–${max} points`;
}

/** Throws unless every anchor of a pane-space tool (`space: 'pane'`) lies inside the pane (0…1). */
export function assertAnchorsInSpace(tool: DrawingToolDefinition, points: readonly Anchor[]): void {
  if (tool.space !== 'pane') return;
  points.forEach((p, i) => {
    if (!(p.time >= 0 && p.time <= 1 && p.price >= 0 && p.price <= 1))
      throw new DrawingError(
        `${tool.type}: points[${i}] must be between 0 and 1 (fractions of the pane)`,
      );
  });
}

/** A pane fraction kept inside the pane. */
export const clampFraction = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Groups of fields a style dialog shows for a tool: `line` (colour, width, style), `fill`, `text` (colour and
 * size), `labels` (show labels), `extend` (extend left/right) and `levels` (level values and visibility).
 */
export type DrawingStyleField = 'line' | 'fill' | 'text' | 'labels' | 'extend' | 'levels';

/** Fields shown for tools that do not declare `styleFields`. */
export const DEFAULT_STYLE_FIELDS: readonly DrawingStyleField[] = [
  'line',
  'fill',
  'text',
  'labels',
];

export interface DrawState {
  readonly selected: boolean;
  readonly hovered: boolean;
}

/**
 * A drawing tool. Tools are stateless: they map anchors to pixels, draw, and measure distances.
 * `ctx` is in CSS px (already scaled by the device pixel ratio) and clipped to the pane.
 */
export interface DrawingToolDefinition<D = unknown> {
  readonly type: string;
  readonly name: string;
  readonly category: DrawingToolCategory;
  /** Number of anchors the user places (the minimum when `maxPoints` is set). */
  readonly points: number;
  /**
   * Tools with a variable number of anchors (polyline, path, brush): a drawing keeps between `points` and
   * `maxPoints` (at most 2000). Click tools end placing with Enter, a double-click or a second click on the
   * last point, or when `maxPoints` is reached; Backspace removes the last point placed.
   */
  readonly maxPoints?: number;
  /**
   * How anchors are placed: `'clicks'` (default; one anchor per click, or press-drag for the second) or
   * `'freehand'` (one press-drag records the stroke; needs `maxPoints`; anchors are not snapped to bars or
   * to prices by the magnet, and the stroke is simplified when the pointer is released).
   */
  readonly input?: 'clicks' | 'freehand';
  /**
   * A click on the first anchor ends placing and closes the shape, stored with the first anchor repeated at
   * the end (needs `maxPoints`).
   */
  readonly closable?: boolean;
  /**
   * Where anchors live: `'data'` (default; time and price, so the drawing follows scrolling and zooming) or
   * `'pane'` (fractions of the pane: `time` 0 = left edge … 1 = right edge, `price` 0 = top … 1 = bottom, so the
   * drawing stays at the same place on screen). Pane anchors are never snapped by the magnet.
   */
  readonly space?: 'data' | 'pane';
  readonly defaultStyle?: Partial<DrawingStyle>;
  readonly defaultText?: string;
  /** Double-click opens text editing (the app shows the editor via the `textEdit` event). */
  readonly editableText?: boolean;
  /** Style dialog fields this tool uses (default `DEFAULT_STYLE_FIELDS`). */
  readonly styleFields?: readonly DrawingStyleField[];
  /**
   * Anchors created by the first click. Returning `points` anchors creates the drawing immediately
   * (one-click tools such as positions).
   */
  seed?(first: Anchor, view: DrawingView): Anchor[];
  /**
   * Pixel positions of the handles (default: the projected anchors). `derived` is the result of `compute`
   * when the tool has one (absent while it is not known yet).
   */
  handles?(drawing: Drawing, view: DrawingView, derived?: D): Point[];
  /** New anchors after handle `index` was dragged to `anchor` (default: replace that anchor). */
  moveHandle?(
    points: readonly Anchor[],
    index: number,
    anchor: Anchor,
    view: DrawingView,
  ): Anchor[];
  /**
   * New anchors when the whole drawing is dragged or pasted: `shift` moves one anchor by the drag (or the
   * paste offset). Default: every anchor is shifted. The bars pattern shifts only its copy, so its source stays.
   */
  moveBody?(points: readonly Anchor[], shift: (anchor: Anchor) => Anchor): Anchor[];
  /** Data-derived values, recomputed only when the drawing or the source data changes. */
  compute?(drawing: Drawing, data: DrawingDataAccess): D;
  draw(
    ctx: CanvasRenderingContext2D,
    drawing: Drawing,
    view: DrawingView,
    state: DrawState,
    derived: D | undefined,
  ): void;
  /** Distance in px from (x, y) to the shape (0 inside filled areas). */
  distance(
    drawing: Drawing,
    view: DrawingView,
    x: number,
    y: number,
    derived: D | undefined,
  ): number;
}

export class DrawingError extends Error {
  constructor(message: string) {
    super(`[market-chart/drawing-tools] ${message}`);
    this.name = 'DrawingError';
  }
}

/** Identity helper for typed custom tools. */
export function defineTool<D = unknown>(
  definition: DrawingToolDefinition<D>,
): DrawingToolDefinition<D> {
  return definition;
}
