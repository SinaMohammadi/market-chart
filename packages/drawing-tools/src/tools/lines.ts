import {
  distance,
  distanceToExtended,
  distanceToPolygon,
  distanceToPolyline,
  distanceToSegment,
  extendSegment,
  isFinitePoint,
  lerp,
  lineAngle,
} from '../geometry.js';
import { arrowHead, label, line, polyline, stroke, withAlpha } from '../render.js';
import { defaultDrawingTexts, drawnText, viewText } from '../texts.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { formatDuration, project } from './common.js';

function straightLine(
  type: string,
  name: string,
  extendLeft: boolean,
  extendRight: boolean,
): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'lines',
    points: 2,
    defaultStyle: { extendLeft, extendRight },
    draw(ctx, d, view, state) {
      const [a, b] = project(d, view);
      if (!a || !b || !isFinitePoint(a) || !isFinitePoint(b)) return;
      const [s, e] = extendSegment(a, b, d.style.extendLeft, d.style.extendRight);
      stroke(ctx, d.style, state);
      line(ctx, s, e);
    },
    distance(d, view, x, y) {
      const [a, b] = project(d, view);
      return distanceToExtended({ x, y }, a!, b!, d.style.extendLeft, d.style.extendRight);
    },
  };
}

export const trendLine = straightLine('trend-line', 'Trend Line', false, false);
export const ray = straightLine('ray', 'Ray', false, true);
export const extendedLine = straightLine('extended-line', 'Extended Line', true, true);

export const arrow: DrawingToolDefinition = {
  type: 'arrow',
  name: 'Arrow',
  category: 'lines',
  points: 2,
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view);
    stroke(ctx, d.style, state);
    line(ctx, a!, b!);
    arrowHead(ctx, a!, b!, 8 + d.style.lineWidth * 2);
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view);
    return distanceToExtended({ x, y }, a!, b!, false, false);
  },
};

export const horizontalLine: DrawingToolDefinition = {
  type: 'horizontal-line',
  name: 'Horizontal Line',
  category: 'lines',
  points: 1,
  handles: (d, view) => [{ x: view.width / 2, y: view.priceToY(d.points[0]!.price) }],
  draw(ctx, d, view, state) {
    const y = view.priceToY(d.points[0]!.price);
    stroke(ctx, d.style, state);
    line(ctx, { x: 0, y }, { x: view.width, y });
    if (d.style.showLabels) {
      label(ctx, view.formatPrice(d.points[0]!.price), view.width - 4, y - 3, {
        color: d.style.lineColor,
        fontSize: d.style.fontSize - 1,
        align: 'right',
        baseline: 'bottom',
      });
    }
  },
  distance: (d, view, _x, y) => Math.abs(y - view.priceToY(d.points[0]!.price)),
};

export const horizontalRay: DrawingToolDefinition = {
  type: 'horizontal-ray',
  name: 'Horizontal Ray',
  category: 'lines',
  points: 1,
  draw(ctx, d, view, state) {
    const [a] = project(d, view);
    stroke(ctx, d.style, state);
    line(ctx, a!, { x: view.width + 10, y: a!.y });
    if (d.style.showLabels) {
      label(ctx, view.formatPrice(d.points[0]!.price), a!.x + 4, a!.y - 3, {
        color: d.style.lineColor,
        fontSize: d.style.fontSize - 1,
        baseline: 'bottom',
      });
    }
  },
  distance(d, view, x, y) {
    const [a] = project(d, view);
    return x < a!.x ? Math.hypot(x - a!.x, y - a!.y) : Math.abs(y - a!.y);
  },
};

export const verticalLine: DrawingToolDefinition = {
  type: 'vertical-line',
  name: 'Vertical Line',
  category: 'lines',
  points: 1,
  handles: (d, view) => [{ x: view.timeToX(d.points[0]!.time), y: view.height / 2 }],
  draw(ctx, d, view, state) {
    const x = view.timeToX(d.points[0]!.time);
    stroke(ctx, d.style, state);
    line(ctx, { x, y: 0 }, { x, y: view.height });
  },
  distance: (d, view, x) => Math.abs(x - view.timeToX(d.points[0]!.time)),
};

// ───────────────────────── info line, trend angle, cross line ─────────────────────────

/** Measurements of an info line (from the first point to the second). */
export interface InfoLineStats {
  /** Price change (second − first). */
  readonly change: number;
  /** Change in percent of the first price (NaN when it is 0). */
  readonly percent: number;
  /** Bars between the points (rounded). */
  readonly bars: number;
  /** Time between the points in ms. */
  readonly duration: number;
  /** On-screen angle in degrees (0 to the right, positive upwards). */
  readonly angle: number;
  /** On-screen length in CSS px. */
  readonly length: number;
}

export function infoLineStats(d: Drawing, view: DrawingView): InfoLineStats {
  const [a, b] = d.points as [Anchor, Anchor];
  const [pa, pb] = project(d, view) as [Point, Point];
  return {
    change: b.price - a.price,
    percent: a.price === 0 ? Number.NaN : ((b.price - a.price) / Math.abs(a.price)) * 100,
    bars: Math.round(view.timeToLogical(b.time) - view.timeToLogical(a.time)),
    duration: b.time - a.time,
    angle: lineAngle(pa, pb),
    length: distance(pa, pb),
  };
}

const signed = (value: number, text: string): string => `${value < 0 ? '−' : '+'}${text}`;

function infoLabel(d: Drawing, view: DrawingView): string {
  const s = infoLineStats(d, view);
  const change = signed(s.change, view.formatPrice(Math.abs(s.change)));
  const percent = Number.isFinite(s.percent)
    ? ` (${signed(s.percent, `${Math.abs(s.percent).toFixed(2)}%`)})`
    : '';
  const texts = view.texts ?? defaultDrawingTexts;
  return drawnText(
    view,
    [
      change + percent,
      `${viewText(view, 'bars', { count: s.bars })} · ${formatDuration(s.duration, texts)}`,
      `${viewText(view, 'angle', { value: s.angle.toFixed(1) })} · ${viewText(view, 'length', { value: Math.round(s.length) })}`,
    ].join('\n'),
  );
}

/** A segment with a label of its price change, bars, time, on-screen angle and length. */
export const infoLine: DrawingToolDefinition = {
  type: 'info-line',
  name: 'Info Line',
  category: 'lines',
  points: 2,
  defaultStyle: { textColor: '#ffffff' },
  styleFields: ['line', 'text', 'labels'],
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view);
    if (!a || !b || !isFinitePoint(a) || !isFinitePoint(b)) return;
    stroke(ctx, d.style, state);
    line(ctx, a, b);
    if (!d.style.showLabels || d.points.length < 2) return;
    const right = b.x >= a.x;
    label(ctx, infoLabel(d, view), b.x + (right ? 10 : -10), b.y, {
      color: d.style.textColor,
      fontSize: d.style.fontSize - 1,
      align: right ? 'left' : 'right',
      baseline: 'middle',
      background: withAlpha(d.style.lineColor, 0.9),
      direction: view.direction ?? 'ltr',
      padding: 5,
    });
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view);
    return distanceToSegment({ x, y }, a!, b ?? a!);
  },
};

/** A line with its angle against the horizontal, shown as an arc and a label at the first point. */
export const trendAngle: DrawingToolDefinition = {
  type: 'trend-angle',
  name: 'Trend Angle',
  category: 'lines',
  points: 2,
  styleFields: ['line', 'text', 'labels', 'extend'],
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view);
    if (!a || !b || !isFinitePoint(a) || !isFinitePoint(b)) return;
    const [s, e] = extendSegment(a, b, d.style.extendLeft, d.style.extendRight);
    stroke(ctx, d.style, state);
    line(ctx, s, e);
    const length = distance(a, b);
    if (length < 1) return;
    const angle = lineAngle(a, b);
    const radius = Math.max(16, Math.min(48, length * 0.5));
    stroke(ctx, { ...d.style, lineWidth: 1, lineStyle: 'dashed' }, state);
    line(ctx, a, { x: a.x + radius * 1.6, y: a.y });
    stroke(ctx, { ...d.style, lineWidth: 1 }, state);
    ctx.beginPath();
    // Canvas angles run clockwise (y down), so the on-screen angle is negated.
    ctx.arc(a.x, a.y, radius, 0, (-angle * Math.PI) / 180, angle > 0);
    ctx.stroke();
    if (!d.style.showLabels) return;
    const half = (-angle * Math.PI) / 360;
    label(
      ctx,
      drawnText(view, viewText(view, 'angle', { value: angle.toFixed(1) })),
      a.x + (radius + 6) * Math.cos(half),
      a.y + (radius + 6) * Math.sin(half),
      {
        color: d.style.textColor,
        fontSize: d.style.fontSize - 1,
        align: Math.cos(half) >= 0 ? 'left' : 'right',
        baseline: 'middle',
        direction: view.direction ?? 'ltr',
      },
    );
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view);
    return distanceToExtended({ x, y }, a!, b ?? a!, d.style.extendLeft, d.style.extendRight);
  },
};

/** A horizontal and a vertical line through one point, with its price. */
export const crossLine: DrawingToolDefinition = {
  type: 'cross-line',
  name: 'Cross Line',
  category: 'lines',
  points: 1,
  styleFields: ['line', 'labels'],
  draw(ctx, d, view, state) {
    const [a] = project(d, view);
    if (!a || !isFinitePoint(a)) return;
    stroke(ctx, d.style, state);
    line(ctx, { x: 0, y: a.y }, { x: view.width, y: a.y });
    line(ctx, { x: a.x, y: 0 }, { x: a.x, y: view.height });
    if (!d.style.showLabels) return;
    label(ctx, drawnText(view, view.formatPrice(d.points[0]!.price)), view.width - 4, a.y - 3, {
      color: d.style.lineColor,
      fontSize: d.style.fontSize - 1,
      align: 'right',
      baseline: 'bottom',
      direction: view.direction ?? 'ltr',
    });
  },
  distance(d, view, x, y) {
    const [a] = project(d, view);
    return Math.min(Math.abs(x - a!.x), Math.abs(y - a!.y));
  },
};

export const lineTools = [
  trendLine,
  ray,
  extendedLine,
  arrow,
  horizontalLine,
  horizontalRay,
  verticalLine,
  infoLine,
  trendAngle,
  crossLine,
];

// ───────────────────────── flat top/bottom, disjoint channel (shapes) ─────────────────────────

/** Two lines over the same span of x, extended by the same amount so a fill between them stays closed. */
function extendedPair(
  first: [Point, Point],
  second: [Point, Point],
  left: boolean,
  right: boolean,
): { first: [Point, Point]; second: [Point, Point] } {
  const len = Math.max(1, distance(...first), distance(...second));
  const k = 100_000 / len;
  const at = ([p, q]: [Point, Point], t: number): Point => lerp(p, q, t);
  const t0 = left ? -k : 0;
  const t1 = right ? 1 + k : 1;
  return {
    first: [at(first, t0), at(first, t1)],
    second: [at(second, t0), at(second, t1)],
  };
}

function pairShape(
  d: Drawing,
  view: DrawingView,
  second: (a: Point, b: Point, c: Point) => [Point, Point],
): { first: [Point, Point]; second: [Point, Point] } | null {
  if (d.points.length < 3) return null;
  const [a, b, c] = project(d, view) as [Point, Point, Point];
  if (![a, b, c].every(isFinitePoint)) return null;
  return extendedPair([a, b], second(a, b, c), d.style.extendLeft, d.style.extendRight);
}

function pairTool(
  type: string,
  name: string,
  second: (a: Point, b: Point, c: Point) => [Point, Point],
  thirdHandle: (a: Point, b: Point, c: Point) => Point,
): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'shapes',
    points: 3,
    defaultStyle: { fillColor: 'rgba(41, 98, 255, 0.12)' },
    styleFields: ['line', 'fill', 'extend'],
    handles(d, view) {
      const pts = project(d, view);
      if (pts.length < 3) return pts;
      return [pts[0]!, pts[1]!, thirdHandle(pts[0]!, pts[1]!, pts[2]!)];
    },
    moveHandle(points, index, anchor) {
      // The third point only carries a price: keep its time so moving it never changes the shape's span.
      return points.map((p, i) =>
        i !== index ? p : i === 2 ? { time: p.time, price: anchor.price } : anchor,
      );
    },
    draw(ctx, d, view, state) {
      const shape = pairShape(d, view, second);
      stroke(ctx, d.style, state);
      if (!shape) {
        const pts = project(d, view).slice(0, 2);
        if (pts.length === 2 && pts.every(isFinitePoint)) line(ctx, pts[0]!, pts[1]!);
        return;
      }
      const { first: f, second: s } = shape;
      if (d.style.fillColor !== 'transparent') {
        polyline(ctx, [f[0], f[1], s[1], s[0]], true);
        ctx.fillStyle = d.style.fillColor;
        ctx.fill();
      }
      line(ctx, ...f);
      line(ctx, ...s);
    },
    distance(d, view, x, y) {
      const p = { x, y };
      const shape = pairShape(d, view, second);
      if (!shape) return distanceToPolyline(p, project(d, view).slice(0, 2));
      const { first: f, second: s } = shape;
      return Math.min(
        distanceToSegment(p, ...f),
        distanceToSegment(p, ...s),
        d.style.fillColor !== 'transparent'
          ? distanceToPolygon(p, [f[0], f[1], s[1], s[0]], true)
          : Infinity,
      );
    },
  };
}

/** A trend line and a horizontal side at the third point's price over the same span (a flat top or bottom). */
export const flatTopBottom = pairTool(
  'flat-top-bottom',
  'Flat Top/Bottom',
  (a, b, c) => [
    { x: a.x, y: c.y },
    { x: b.x, y: c.y },
  ],
  (a, b, c) => ({ x: (a.x + b.x) / 2, y: c.y }),
);

/**
 * A trend line and a second line starting at the third point's price (at the first point's time) with the
 * mirrored slope, so the two lines widen or narrow.
 */
export const disjointChannel = pairTool(
  'disjoint-channel',
  'Disjoint Channel',
  (a, b, c) => [
    { x: a.x, y: c.y },
    { x: b.x, y: c.y - (b.y - a.y) },
  ],
  (a, _b, c) => ({ x: a.x, y: c.y }),
);
