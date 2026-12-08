import type { Box } from '../geometry.js';
import { boxOf, distance, distanceToBox, distanceToSegment, isFinitePoint } from '../geometry.js';
import {
  arrowHead,
  fillBox,
  label,
  labelGoesRight,
  line,
  stroke,
  textWidth,
  withAlpha,
} from '../render.js';
import { drawnText, viewText } from '../texts.js';
import type {
  Anchor,
  DrawState,
  Drawing,
  DrawingBar,
  DrawingToolDefinition,
  DrawingView,
  Point,
} from '../types.js';
import { project } from './common.js';
import { measureLabel, measureStats, signedPercent } from './measure.js';

/** Most bars a bars pattern copies (from the start of its source range). */
const MAX_PATTERN_BARS = 500;
/** Width of a copied bar's body as a share of the bar spacing. */
const BODY = 0.6;
const LABEL_GAP = 8;
const LABEL_PADDING = 5;
const TARGET_RADIUS = 4;
const REACHED = '#089981';
const MISSED = '#f23645';

// ─────────────────────────────── bars pattern ───────────────────────────────

interface CopiedBar {
  readonly x: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/**
 * The source bars as drawn at the third point: same spacing in bars, prices shifted so the first bar opens at
 * the third point's price.
 */
function copiedBars(
  d: Drawing,
  view: DrawingView,
  bars: readonly DrawingBar[] | undefined,
): CopiedBar[] {
  const c = d.points[2];
  if (!c || !bars?.length) return [];
  const first = bars[0]!;
  const base = view.timeToLogical(c.time);
  const shift = c.price - first.open;
  return bars.map((b) => ({
    x: view.logicalToX(base + (b.logical - first.logical)),
    open: view.priceToY(b.open + shift),
    high: view.priceToY(b.high + shift),
    low: view.priceToY(b.low + shift),
    close: view.priceToY(b.close + shift),
  }));
}

function copyBox(copy: readonly CopiedBar[], half: number): Box {
  let top = Infinity;
  let bottom = -Infinity;
  for (const b of copy) {
    top = Math.min(top, b.high, b.low);
    bottom = Math.max(bottom, b.high, b.low);
  }
  return { left: copy[0]!.x - half, right: copy[copy.length - 1]!.x + half, top, bottom };
}

/** Dashed outline of the source range (shown while placing, selected or hovered). */
function sourceOutline(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  bars: readonly DrawingBar[] | undefined,
): void {
  const [a, b] = project(d, view);
  if (!a || !b) return;
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = withAlpha(d.style.lineColor, 0.7);
  if (bars?.length) {
    let high = -Infinity;
    let low = Infinity;
    for (const bar of bars) {
      high = Math.max(high, bar.high);
      low = Math.min(low, bar.low);
    }
    const half = view.barSpacing / 2;
    const top = view.priceToY(high);
    const bottom = view.priceToY(low);
    const left = Math.min(a.x, b.x) - half;
    ctx.strokeRect(
      left,
      Math.min(top, bottom),
      Math.abs(b.x - a.x) + 2 * half,
      Math.abs(bottom - top),
    );
  } else line(ctx, a, b);
  ctx.restore();
}

/**
 * Copies the bars between the first two points and draws them as a hollow (up) and filled (down) ghost at
 * the third point, for comparing a past move with what may come. Dragging the copy moves only the copy; the
 * first two handles change the source range.
 */
export const barsPattern: DrawingToolDefinition<readonly DrawingBar[]> = {
  type: 'bars-pattern',
  name: 'Bars Pattern',
  category: 'measure',
  points: 3,
  defaultStyle: { lineColor: '#2962ff' },
  styleFields: ['line'],
  compute(d, data) {
    const [a, b] = d.points;
    if (!a || !b) return [];
    return data.bars(Math.min(a.time, b.time), Math.max(a.time, b.time)).slice(0, MAX_PATTERN_BARS);
  },
  handles: (d, view) => project(d, view),
  moveBody(points, shift) {
    return points.map((p, i) => (i === 2 ? shift(p) : p));
  },
  draw(ctx, d, view, state, bars) {
    const copy = copiedBars(d, view, bars);
    if (state.selected || state.hovered || !copy.length) sourceOutline(ctx, d, view, bars);
    if (!copy.length) return;
    const half = Math.max(1, (view.barSpacing * BODY) / 2);
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = withAlpha(d.style.lineColor, state.hovered || state.selected ? 1 : 0.8);
    ctx.fillStyle = withAlpha(d.style.lineColor, 0.5);
    for (const b of copy) {
      const x = Math.round(b.x) + 0.5;
      const top = Math.min(b.open, b.close);
      const height = Math.max(1, Math.abs(b.close - b.open));
      ctx.beginPath();
      ctx.moveTo(x, b.high);
      ctx.lineTo(x, top);
      ctx.moveTo(x, top + height);
      ctx.lineTo(x, b.low);
      ctx.stroke();
      // Up bars (close above open: smaller y) hollow, down bars filled.
      if (b.close <= b.open) ctx.strokeRect(b.x - half, top, 2 * half, height);
      else {
        ctx.fillRect(b.x - half, top, 2 * half, height);
        ctx.strokeRect(b.x - half, top, 2 * half, height);
      }
    }
    ctx.restore();
  },
  distance(d, view, x, y, bars) {
    const copy = copiedBars(d, view, bars);
    if (!copy.length) {
      const [a, b] = project(d, view);
      return distanceToSegment({ x, y }, a!, b ?? a!);
    }
    const half = Math.max(1, (view.barSpacing * BODY) / 2);
    return distanceToBox({ x, y }, copyBox(copy, half), true);
  },
};

/** Whether a padded label at `x` goes to the right: the preferred side, unless only the other one has room. */
function sideOf(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  fontSize: number,
  view: DrawingView,
  preferRight: boolean,
): boolean {
  const width = LABEL_GAP + textWidth(ctx, text, fontSize) + 2 * LABEL_PADDING;
  return labelGoesRight(x, width, view.width, preferRight);
}

// ─────────────────────────────── projection ───────────────────────────────

/** Where a projection ends: the third point plus the first move (in bars and in price). */
export function projectionTarget(points: readonly Anchor[], view: DrawingView): Anchor {
  const [a, b, c] = points as [Anchor, Anchor, Anchor];
  const bars = view.timeToLogical(b.time) - view.timeToLogical(a.time);
  return {
    time: view.logicalToTime(view.timeToLogical(c.time) + bars),
    price: c.price + (b.price - a.price),
  };
}

/**
 * A measured move: the move from the first point to the second, repeated from the third. Shows the target
 * price with its change, bars and time from the third point.
 */
export const projection: DrawingToolDefinition = {
  type: 'projection',
  name: 'Projection',
  category: 'measure',
  points: 3,
  defaultStyle: { fillColor: 'rgba(41, 98, 255, 0.12)', textColor: '#ffffff' },
  styleFields: ['line', 'fill', 'text', 'labels'],
  draw(ctx, d, view, state) {
    const [a, b, c] = project(d, view);
    if (!a || !b || !isFinitePoint(a) || !isFinitePoint(b)) return;
    stroke(ctx, d.style, state);
    line(ctx, a, b);
    if (!c || d.points.length < 3) return;
    stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state);
    line(ctx, b, c);
    const target = projectionTarget(d.points, view);
    const t = { x: view.timeToX(target.time), y: view.priceToY(target.price) };
    if (!isFinitePoint(t)) return;
    fillBox(ctx, boxOf(c, t), d.style.fillColor);
    stroke(ctx, d.style, state);
    line(ctx, c, t);
    arrowHead(ctx, c, t, 8);
    if (!d.style.showLabels) return;
    const text = `${drawnText(view, view.formatPrice(target.price))}\n${measureLabel(view, d.points[2]!, target)}`;
    const right = sideOf(ctx, text, t.x, d.style.fontSize - 1, view, t.x >= c.x);
    label(ctx, text, t.x + (right ? LABEL_GAP : -LABEL_GAP), t.y, {
      color: d.style.textColor,
      fontSize: d.style.fontSize - 1,
      align: right ? 'left' : 'right',
      baseline: 'middle',
      background: withAlpha(d.style.lineColor, 0.9),
      direction: view.direction,
      padding: LABEL_PADDING,
    });
  },
  distance(d, view, x, y) {
    const [a, b, c] = project(d, view);
    const p = { x, y };
    if (!b) return distance(p, a!);
    let best = distanceToSegment(p, a!, b);
    if (!c || d.points.length < 3) return best;
    best = Math.min(best, distanceToSegment(p, b, c));
    const target = projectionTarget(d.points, view);
    const t = { x: view.timeToX(target.time), y: view.priceToY(target.price) };
    return Math.min(best, distanceToBox(p, boxOf(c, t), true));
  },
};

// ─────────────────────────────── forecast ───────────────────────────────

/** Whether a forecast came true: `time` is the bar that touched the target. */
export interface ForecastResult {
  /** `open` while the target time has not come, `reached` or `missed` after. */
  readonly status: 'open' | 'reached' | 'missed';
  readonly time: number | null;
}

function forecastText(d: Drawing, view: DrawingView, result: ForecastResult | undefined): string {
  const [a, b] = d.points as [Anchor, Anchor];
  const s = measureStats(a, b, view);
  const pct = signedPercent(s.percent);
  const lines = [
    drawnText(view, `${view.formatPrice(b.price)}${pct ? ` (${pct})` : ''}`),
    drawnText(view, viewText(view, 'bars', { count: s.bars })),
  ];
  if (result?.status === 'reached') lines.push(drawnText(view, viewText(view, 'reached', {})));
  if (result?.status === 'missed') lines.push(drawnText(view, viewText(view, 'missed', {})));
  return lines.join('\n');
}

function forecastColor(d: Drawing, result: ForecastResult | undefined): string {
  if (result?.status === 'reached') return REACHED;
  if (result?.status === 'missed') return MISSED;
  return withAlpha(d.style.lineColor, 0.9);
}

/**
 * A price target by a time: an arrow from the first point (now) to the second (target price and time). Once
 * bars arrive it shows whether the price touched the target by then (reached) or not (missed).
 */
export const forecast: DrawingToolDefinition<ForecastResult> = {
  type: 'forecast',
  name: 'Forecast',
  category: 'measure',
  points: 2,
  defaultStyle: { textColor: '#ffffff' },
  styleFields: ['line', 'text', 'labels'],
  compute(d, data) {
    const [a, b] = d.points;
    if (!a || !b) return { status: 'open', time: null };
    const up = b.price >= a.price;
    for (const bar of data.bars(a.time, b.time)) {
      if (bar.time <= a.time) continue;
      if (up ? bar.high >= b.price : bar.low <= b.price)
        return { status: 'reached', time: bar.time };
    }
    const over = data.bars(b.time, Infinity).length > 0;
    return { status: over ? 'missed' : 'open', time: null };
  },
  draw(ctx, d, view, state: DrawState, result) {
    const [a, b] = project(d, view);
    if (!a || !b || !isFinitePoint(a) || !isFinitePoint(b)) return;
    stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state);
    line(ctx, a, b);
    stroke(ctx, { ...d.style, lineStyle: 'solid' }, state);
    arrowHead(ctx, a, b, 8);
    const color = forecastColor(d, result);
    ctx.beginPath();
    ctx.arc(b.x, b.y, TARGET_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    if (!d.style.showLabels || d.points.length < 2) return;
    const text = forecastText(d, view, result);
    const right = sideOf(ctx, text, b.x, d.style.fontSize - 1, view, b.x >= a.x);
    label(ctx, text, b.x + (right ? LABEL_GAP : -LABEL_GAP), b.y, {
      color: d.style.textColor,
      fontSize: d.style.fontSize - 1,
      align: right ? 'left' : 'right',
      baseline: 'middle',
      background: color,
      direction: view.direction,
      padding: LABEL_PADDING,
    });
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view) as [Point, Point | undefined];
    const p = { x, y };
    if (!b) return distance(p, a);
    return Math.min(distanceToSegment(p, a, b), Math.max(0, distance(p, b) - TARGET_RADIUS));
  },
};

export const projectionTools = [barsPattern, projection, forecast];
