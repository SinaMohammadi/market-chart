import {
  distance,
  distanceToPolygon,
  distanceToPolyline,
  midpoint,
  pointInPolygon,
} from '../geometry.js';
import { arrowHead, line, polyline as tracePolyline, stroke } from '../render.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { project } from './common.js';

const SHAPE_FILL = 'rgba(41, 98, 255, 0.15)';
/** Segments per curve (or half of a double curve) for hit testing. */
const CURVE_STEPS = 24;
/** Segments of an arc for hit testing and its filled area. */
const ARC_STEPS = 64;
const TAU = Math.PI * 2;

const filled = (color: string): boolean => color !== 'transparent';

function fillCurrentPath(ctx: CanvasRenderingContext2D, color: string): void {
  if (!filled(color)) return;
  ctx.fillStyle = color;
  ctx.fill();
}

const sameAnchor = (a: Anchor, b: Anchor): boolean => a.time === b.time && a.price === b.price;

/** A polyline is closed when its last anchor repeats the first (at least a triangle). */
export function isClosedPath(points: readonly Anchor[]): boolean {
  const n = points.length;
  return n >= 4 && sameAnchor(points[0]!, points[n - 1]!);
}

// ───────────────────────────── triangle ─────────────────────────────

export const triangle: DrawingToolDefinition = {
  type: 'triangle',
  name: 'Triangle',
  category: 'shapes',
  points: 3,
  defaultStyle: { fillColor: SHAPE_FILL },
  styleFields: ['line', 'fill'],
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    if (pts.length >= 3) {
      tracePolyline(ctx, pts.slice(0, 3), true);
      fillCurrentPath(ctx, d.style.fillColor);
    } else tracePolyline(ctx, pts);
    stroke(ctx, d.style, state);
    ctx.stroke();
  },
  distance(d, view, x, y) {
    return distanceToPolygon({ x, y }, project(d, view), filled(d.style.fillColor));
  },
};

// ───────────────────────────── rotated rectangle ─────────────────────────────

/**
 * Corners of the rectangle with side a–b whose opposite side passes through c's distance from that side:
 * a, b, then b and a moved across by that distance (in pixels, so it stays a rectangle at any zoom).
 */
export function rotatedCorners(a: Point, b: Point, c: Point): Point[] {
  const n = unitNormal(a, b);
  if (!n) return [a, a, a, a];
  const h = (c.x - a.x) * n.x + (c.y - a.y) * n.y;
  return [a, b, { x: b.x + n.x * h, y: b.y + n.y * h }, { x: a.x + n.x * h, y: a.y + n.y * h }];
}

/** Unit vector at a right angle to a–b, or null when a and b coincide. */
function unitNormal(a: Point, b: Point): Point | null {
  const length = distance(a, b);
  if (length === 0 || !Number.isFinite(length)) return null;
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

const toAnchor = (view: DrawingView, p: Point): Anchor => ({
  time: view.xToTime(p.x),
  price: view.yToPrice(p.y),
});

export const rotatedRectangle: DrawingToolDefinition = {
  type: 'rotated-rectangle',
  name: 'Rotated Rectangle',
  category: 'shapes',
  points: 3,
  defaultStyle: { fillColor: SHAPE_FILL },
  styleFields: ['line', 'fill'],
  handles(d, view) {
    const p = project(d, view);
    if (p.length < 3) return p;
    const [a, b, c, e] = rotatedCorners(p[0]!, p[1]!, p[2]!);
    return [a!, b!, midpoint(c!, e!)];
  },
  moveHandle(points, index, anchor, view) {
    if (index === 2 || points.length < 3) return points.map((p, i) => (i === index ? anchor : p));
    // Moving a corner of the base side keeps the width: the third anchor follows to the far side.
    const px = (q: Anchor): Point => ({ x: view.timeToX(q.time), y: view.priceToY(q.price) });
    const [a0, b0, c0] = points.map(px);
    const before = unitNormal(a0!, b0!);
    const next = points.map((q, i) => (i === index ? anchor : q));
    const a = px(next[0]!);
    const b = px(next[1]!);
    const after = unitNormal(a, b);
    if (!before || !after) return next;
    const h = (c0!.x - a0!.x) * before.x + (c0!.y - a0!.y) * before.y;
    const m = midpoint(a, b);
    return [next[0]!, next[1]!, toAnchor(view, { x: m.x + after.x * h, y: m.y + after.y * h })];
  },
  draw(ctx, d, view, state) {
    const p = project(d, view);
    stroke(ctx, d.style, state);
    if (p.length < 3) {
      line(ctx, p[0]!, p[1] ?? p[0]!);
      return;
    }
    tracePolyline(ctx, rotatedCorners(p[0]!, p[1]!, p[2]!), true);
    fillCurrentPath(ctx, d.style.fillColor);
    ctx.stroke();
  },
  distance(d, view, x, y) {
    const p = project(d, view);
    if (p.length < 3) return distanceToPolyline({ x, y }, p);
    return distanceToPolygon(
      { x, y },
      rotatedCorners(p[0]!, p[1]!, p[2]!),
      filled(d.style.fillColor),
    );
  },
};

// ───────────────────────────── polyline and path ─────────────────────────────

export const polyline: DrawingToolDefinition = {
  type: 'polyline',
  name: 'Polyline',
  category: 'shapes',
  points: 2,
  maxPoints: 100,
  closable: true,
  defaultStyle: { fillColor: SHAPE_FILL },
  styleFields: ['line', 'fill'],
  handles(d, view) {
    const p = project(d, view);
    return isClosedPath(d.points) ? p.slice(0, -1) : p;
  },
  moveHandle(points, index, anchor) {
    const closed = isClosedPath(points);
    const last = points.length - 1;
    return points.map((p, i) =>
      i === index || (closed && index === 0 && i === last) ? anchor : p,
    );
  },
  draw(ctx, d, view, state) {
    const p = project(d, view);
    if (isClosedPath(d.points)) {
      tracePolyline(ctx, p.slice(0, -1), true);
      fillCurrentPath(ctx, d.style.fillColor);
    } else tracePolyline(ctx, p);
    stroke(ctx, d.style, state);
    ctx.stroke();
  },
  distance(d, view, x, y) {
    const p = project(d, view);
    return isClosedPath(d.points)
      ? distanceToPolygon({ x, y }, p.slice(0, -1), filled(d.style.fillColor))
      : distanceToPolyline({ x, y }, p);
  },
};

export const path: DrawingToolDefinition = {
  type: 'path',
  name: 'Path',
  category: 'lines',
  points: 2,
  maxPoints: 100,
  styleFields: ['line'],
  draw(ctx, d, view, state) {
    const p = project(d, view);
    stroke(ctx, d.style, state);
    tracePolyline(ctx, p);
    ctx.stroke();
    const end = p[p.length - 1]!;
    // The arrow points along the last segment that has a length.
    let from: Point | undefined;
    for (let i = p.length - 2; i >= 0 && !from; i--) if (distance(p[i]!, end) > 0) from = p[i];
    if (from) arrowHead(ctx, from, end, 8 + d.style.lineWidth * 2);
  },
  distance(d, view, x, y) {
    return distanceToPolyline({ x, y }, project(d, view));
  },
};

// ───────────────────────────── arc ─────────────────────────────

export interface ArcGeometry {
  readonly center: Point;
  readonly radius: number;
  /** Angle of the start point (screen angles: y grows downwards). */
  readonly start: number;
  /** Signed angle from the start to the end point, going through the middle point. */
  readonly sweep: number;
}

/** The circle arc from a to b through c, or null when the points are (nearly) in line. */
export function arcGeometry(a: Point, b: Point, c: Point): ArcGeometry | null {
  const det = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const scale = Math.max(distance(a, b), distance(a, c), distance(b, c));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-9 * scale * scale) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / det,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / det,
  };
  const radius = distance(a, center);
  // A huge circle is a straight line for any pane.
  if (radius > 1e6) return null;
  const angle = (p: Point) => Math.atan2(p.y - center.y, p.x - center.x);
  const norm = (v: number) => ((v % TAU) + TAU) % TAU;
  const start = angle(a);
  const toMiddle = norm(angle(c) - start);
  const toEnd = norm(angle(b) - start);
  return { center, radius, start, sweep: toMiddle < toEnd ? toEnd : toEnd - TAU };
}

function arcPoints(g: ArcGeometry): Point[] {
  return Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const t = g.start + (g.sweep * i) / ARC_STEPS;
    return { x: g.center.x + g.radius * Math.cos(t), y: g.center.y + g.radius * Math.sin(t) };
  });
}

export const arc: DrawingToolDefinition = {
  type: 'arc',
  name: 'Arc',
  category: 'shapes',
  points: 3,
  defaultStyle: { fillColor: SHAPE_FILL },
  styleFields: ['line', 'fill'],
  draw(ctx, d, view, state) {
    const [a, b, c] = project(d, view);
    const g = a && b && c ? arcGeometry(a, b, c) : null;
    stroke(ctx, d.style, state);
    if (!g) {
      line(ctx, a!, b ?? a!);
      return;
    }
    const end = g.start + g.sweep;
    if (filled(d.style.fillColor)) {
      ctx.beginPath();
      ctx.arc(g.center.x, g.center.y, g.radius, g.start, end, g.sweep < 0);
      ctx.closePath();
      fillCurrentPath(ctx, d.style.fillColor);
    }
    ctx.beginPath();
    ctx.arc(g.center.x, g.center.y, g.radius, g.start, end, g.sweep < 0);
    ctx.stroke();
  },
  distance(d, view, x, y) {
    const [a, b, c] = project(d, view);
    const g = a && b && c ? arcGeometry(a, b, c) : null;
    if (!g) return distanceToPolyline({ x, y }, [a!, b ?? a!]);
    const pts = arcPoints(g);
    if (filled(d.style.fillColor) && pointInPolygon({ x, y }, pts)) return 0;
    return distanceToPolyline({ x, y }, pts);
  },
};

// ───────────────────────────── curves ─────────────────────────────

/** Control point of the quadratic curve from a to b that passes through c halfway. */
function controlThrough(a: Point, b: Point, c: Point): Point {
  return { x: 2 * c.x - (a.x + b.x) / 2, y: 2 * c.y - (a.y + b.y) / 2 };
}

function quadratic(a: Point, k: Point, b: Point): Point[] {
  return Array.from({ length: CURVE_STEPS + 1 }, (_, i) => {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * k.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * k.y + t * t * b.y,
    };
  });
}

/** The two halves of a double curve: a → middle of a–b through c, then mirrored to b. */
function doubleCurveParts(a: Point, b: Point, c: Point) {
  const m = midpoint(a, b);
  const k1 = controlThrough(a, m, c);
  const k2 = { x: 2 * m.x - k1.x, y: 2 * m.y - k1.y };
  return { m, k1, k2 };
}

function curveTool(
  type: string,
  name: string,
  trace: (ctx: CanvasRenderingContext2D, a: Point, b: Point, c: Point) => void,
  samples: (a: Point, b: Point, c: Point) => Point[],
): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'shapes',
    points: 3,
    styleFields: ['line'],
    draw(ctx, d: Drawing, view, state) {
      const [a, b, c] = project(d, view);
      stroke(ctx, d.style, state);
      if (!c) {
        line(ctx, a!, b ?? a!);
        return;
      }
      ctx.beginPath();
      ctx.moveTo(a!.x, a!.y);
      trace(ctx, a!, b!, c);
      ctx.stroke();
    },
    distance(d, view, x, y) {
      const [a, b, c] = project(d, view);
      return distanceToPolyline({ x, y }, c ? samples(a!, b!, c) : [a!, b ?? a!]);
    },
  };
}

/** A smooth curve from the first to the second point, bending through the third. */
export const curve = curveTool(
  'curve',
  'Curve',
  (ctx, a, b, c) => {
    const k = controlThrough(a, b, c);
    ctx.quadraticCurveTo(k.x, k.y, b.x, b.y);
  },
  (a, b, c) => quadratic(a, controlThrough(a, b, c), b),
);

/**
 * An S-shaped curve: its first half bends through the third point, its second half bends the same amount to
 * the other side (a mirror image through the middle of the first two points).
 */
export const doubleCurve = curveTool(
  'double-curve',
  'Double Curve',
  (ctx, a, b, c) => {
    const { m, k1, k2 } = doubleCurveParts(a, b, c);
    ctx.quadraticCurveTo(k1.x, k1.y, m.x, m.y);
    ctx.quadraticCurveTo(k2.x, k2.y, b.x, b.y);
  },
  (a, b, c) => {
    const { m, k1, k2 } = doubleCurveParts(a, b, c);
    return [...quadratic(a, k1, m), ...quadratic(m, k2, b).slice(1)];
  },
);

export const figureTools = [triangle, rotatedRectangle, polyline, arc, curve, doubleCurve];
