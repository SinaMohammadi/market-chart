import { distanceToPolyline, midpoint, pointInPolygon } from '../geometry.js';
import { stroke, withAlpha } from '../render.js';
import type { DrawState, Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { project } from './common.js';

/** Most anchors one stroke keeps (longer strokes are simplified to fit). */
const MAX_STROKE_POINTS = 1000;
/** Opacity of the highlighter ink. */
const HIGHLIGHTER_ALPHA = 0.4;

/**
 * Traces a smooth stroke through the points: quadratic curves through the midpoints of the segments, so the
 * stroke has no corners where the pointer samples were.
 */
function traceStroke(ctx: CanvasRenderingContext2D, p: readonly Point[]): void {
  const n = p.length;
  ctx.beginPath();
  ctx.moveTo(p[0]!.x, p[0]!.y);
  for (let i = 1; i < n - 1; i++) {
    const m = midpoint(p[i]!, p[i + 1]!);
    ctx.quadraticCurveTo(p[i]!.x, p[i]!.y, m.x, m.y);
  }
  ctx.lineTo(p[n - 1]!.x, p[n - 1]!.y);
}

/** A dashed box around a selected stroke (strokes have no handles). */
function selectionBox(ctx: CanvasRenderingContext2D, p: readonly Point[], d: Drawing): void {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const q of p) {
    left = Math.min(left, q.x);
    top = Math.min(top, q.y);
    right = Math.max(right, q.x);
    bottom = Math.max(bottom, q.y);
  }
  const pad = d.style.lineWidth / 2 + 4;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = withAlpha(d.style.lineColor, 0.8);
  ctx.strokeRect(left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad);
  ctx.restore();
}

function strokeDistance(d: Drawing, view: DrawingView, x: number, y: number, fill: boolean) {
  const p = project(d, view);
  if (fill && p.length > 2 && pointInPolygon({ x, y }, p)) return 0;
  return Math.max(0, distanceToPolyline({ x, y }, p) - d.style.lineWidth / 2);
}

const hasFill = (d: Drawing): boolean => d.style.fillColor !== 'transparent';

function drawStroke(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  state: DrawState,
  alpha: number,
): void {
  const p = project(d, view);
  if (!p.length) return;
  if (hasFill(d) && p.length > 2) {
    traceStroke(ctx, p);
    ctx.closePath();
    ctx.fillStyle = d.style.fillColor;
    ctx.fill();
  }
  stroke(ctx, d.style, state);
  ctx.globalAlpha = alpha;
  traceStroke(ctx, p);
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (state.selected) selectionBox(ctx, p, d);
}

/** Freehand line; with a fill colour the stroke is closed and filled. */
export const brush: DrawingToolDefinition = {
  type: 'brush',
  name: 'Brush',
  category: 'freehand',
  points: 2,
  maxPoints: MAX_STROKE_POINTS,
  input: 'freehand',
  styleFields: ['line', 'fill'],
  handles: () => [],
  draw(ctx, d, view, state) {
    drawStroke(ctx, d, view, state, 1);
  },
  distance(d, view, x, y) {
    return strokeDistance(d, view, x, y, hasFill(d));
  },
};

/** Wide see-through freehand ink for marking areas of the chart. */
export const highlighter: DrawingToolDefinition = {
  type: 'highlighter',
  name: 'Highlighter',
  category: 'freehand',
  points: 2,
  maxPoints: MAX_STROKE_POINTS,
  input: 'freehand',
  defaultStyle: { lineColor: '#f5c400', lineWidth: 12 },
  styleFields: ['line'],
  handles: () => [],
  draw(ctx, d, view, state) {
    drawStroke(
      ctx,
      { ...d, style: { ...d.style, fillColor: 'transparent' } },
      view,
      state,
      HIGHLIGHTER_ALPHA,
    );
  },
  distance(d, view, x, y) {
    return strokeDistance(d, view, x, y, false);
  },
};

export const freehandTools = [brush, highlighter];
