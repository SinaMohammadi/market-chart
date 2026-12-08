import {
  distanceToExtended,
  distanceToPolyline,
  distanceToSegment,
  extendSegment,
  isFinitePoint,
  lerp,
} from '../geometry.js';
import { label, line, polyline, stroke, withAlpha } from '../render.js';
import type {
  Anchor,
  Drawing,
  DrawingDataAccess,
  DrawingToolDefinition,
  DrawingView,
  Point,
} from '../types.js';
import { drawnText } from '../texts.js';
import { project, ratioText, visibleLevels } from './common.js';

interface Fork {
  readonly median: [Point, Point];
  readonly upper: [Point, Point];
  readonly lower: [Point, Point];
}

/**
 * Where the median line starts: the first point (Andrews), halfway to the second point in price only
 * (Schiff), or halfway in both time and price (modified Schiff).
 */
type ForkKind = 'andrews' | 'schiff' | 'modified-schiff' | 'inside';

/** Pitchfork geometry in pixels, before extension. */
function fork(d: Drawing, view: DrawingView, kind: ForkKind): Fork | null {
  if (d.points.length < 3) return null;
  const [a, b, c] = project(d, view) as [Point, Point, Point];
  const start =
    kind === 'modified-schiff'
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      : kind === 'schiff'
        ? { x: a.x, y: (a.y + b.y) / 2 }
        : a;
  const mid = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  const dx = mid.x - start.x;
  const dy = mid.y - start.y;
  // The inside pitchfork starts its tines halfway from A to B and from A to C.
  const upperStart = kind === 'inside' ? lerp(a, b, 0.5) : b;
  const lowerStart = kind === 'inside' ? lerp(a, c, 0.5) : c;
  return {
    median: [start, mid],
    upper: [upperStart, { x: upperStart.x + dx, y: upperStart.y + dy }],
    lower: [lowerStart, { x: lowerStart.x + dx, y: lowerStart.y + dy }],
  };
}

function pitchfork(type: string, name: string, kind: ForkKind): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'patterns',
    points: 3,
    styleFields: ['line', 'fill'],
    defaultStyle: { fillColor: 'rgba(41, 98, 255, 0.08)' },
    draw(ctx, d, view, state) {
      const pts = project(d, view);
      const f = fork(d, view, kind);
      stroke(ctx, d.style, state);
      if (!f) {
        polyline(ctx, pts);
        ctx.stroke();
        return;
      }
      const median = extendSegment(...f.median, false, true);
      const upper = extendSegment(...f.upper, false, true);
      const lower = extendSegment(...f.lower, false, true);
      if (d.style.fillColor !== 'transparent') {
        polyline(ctx, [upper[0], upper[1], lower[1], lower[0]], true);
        ctx.fillStyle = d.style.fillColor;
        ctx.fill();
      }
      line(ctx, ...median);
      line(ctx, ...upper);
      line(ctx, ...lower);
      stroke(
        ctx,
        { ...d.style, lineStyle: 'dashed', lineWidth: 1 },
        state,
        withAlpha(d.style.lineColor, 0.7),
      );
      line(ctx, pts[1]!, pts[2]!);
      if (kind === 'schiff' || kind === 'modified-schiff') line(ctx, pts[0]!, f.median[0]);
      if (kind === 'inside') line(ctx, f.upper[0], f.lower[0]);
    },
    distance(d, view, x, y) {
      const f = fork(d, view, kind);
      if (!f) return distanceToPolyline({ x, y }, project(d, view));
      const p = { x, y };
      return Math.min(
        distanceToExtended(p, ...f.median, false, true),
        distanceToExtended(p, ...f.upper, false, true),
        distanceToExtended(p, ...f.lower, false, true),
      );
    },
  };
}

export const pitchforkTool = pitchfork('pitchfork', 'Pitchfork', 'andrews');
export const schiffPitchfork = pitchfork('schiff-pitchfork', 'Schiff Pitchfork', 'schiff');
export const modifiedSchiffPitchfork = pitchfork(
  'modified-schiff-pitchfork',
  'Modified Schiff Pitchfork',
  'modified-schiff',
);

/** Median from A to the middle of B–C; tines from halfway A–B and halfway A–C, parallel to it. */
export const insidePitchfork = pitchfork('inside-pitchfork', 'Inside Pitchfork', 'inside');

export const PITCHFAN_LEVELS = [0, 0.25, 0.5, 0.75, 1].map((value) => ({ value }));

/** Rays from A through the points at each level's fraction of the way from B to C. */
function fanRays(
  d: Drawing,
  view: DrawingView,
): { value: number; color?: string; at: Point; ray: [Point, Point] }[] {
  if (d.points.length < 3) return [];
  const [a, b, c] = project(d, view) as [Point, Point, Point];
  if (![a, b, c].every(isFinitePoint)) return [];
  return visibleLevels(d.style.levels).flatMap((level) => {
    const at = lerp(b, c, level.value);
    if (at.x === a.x && at.y === a.y) return [];
    return [
      {
        value: level.value,
        ...(level.color !== undefined ? { color: level.color } : {}),
        at,
        ray: extendSegment(a, at, false, true),
      },
    ];
  });
}

/** A fan of rays from A through B, C and the levels between them (default quarters). */
export const pitchfan: DrawingToolDefinition = {
  type: 'pitchfan',
  name: 'Pitchfan',
  category: 'patterns',
  points: 3,
  defaultStyle: { levels: PITCHFAN_LEVELS },
  styleFields: ['line', 'labels', 'levels'],
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    const rays = fanRays(d, view);
    if (!rays.length) {
      stroke(ctx, d.style, state);
      polyline(ctx, pts.filter(isFinitePoint));
      ctx.stroke();
      return;
    }
    stroke(
      ctx,
      { ...d.style, lineStyle: 'dashed', lineWidth: 1 },
      state,
      withAlpha(d.style.lineColor, 0.7),
    );
    line(ctx, pts[1]!, pts[2]!);
    for (const r of rays) {
      stroke(ctx, r.value === 0.5 ? d.style : { ...d.style, lineWidth: 1 }, state, r.color);
      line(ctx, ...r.ray);
      if (d.style.showLabels) {
        label(ctx, drawnText(view, ratioText(r.value)), r.at.x + 4, r.at.y, {
          color: r.color ?? d.style.lineColor,
          fontSize: d.style.fontSize - 2,
          baseline: 'middle',
          direction: view.direction ?? 'ltr',
        });
      }
    }
  },
  distance(d, view, x, y) {
    const p = { x, y };
    const rays = fanRays(d, view);
    if (!rays.length) return distanceToPolyline(p, project(d, view).filter(isFinitePoint));
    return Math.min(...rays.map((r) => distanceToSegment(p, ...r.ray)));
  },
};

/** Least-squares fit of the source values between the two anchor times. */
export interface Regression {
  readonly slope: number;
  readonly intercept: number;
  readonly deviation: number;
  readonly from: number;
  readonly to: number;
}

export function linearRegression(
  logical: readonly number[],
  values: readonly number[],
): Regression | null {
  const n = logical.length;
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += logical[i]!;
    sy += values[i]!;
    sxx += logical[i]! * logical[i]!;
    sxy += logical[i]! * values[i]!;
  }
  const denom = n * sxx - sx * sx;
  if (denom === 0) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += (values[i]! - (intercept + slope * logical[i]!)) ** 2;
  return { slope, intercept, deviation: Math.sqrt(sq / n), from: logical[0]!, to: logical[n - 1]! };
}

function regressionLines(
  d: Drawing,
  view: DrawingView,
  r: Regression,
): { multiple: number; a: Point; b: Point }[] {
  const multiples = [
    0,
    ...d.style.levels.filter((l) => l.visible !== false).flatMap((l) => [l.value, -l.value]),
  ];
  return multiples.map((m) => ({
    multiple: m,
    a: {
      x: view.logicalToX(r.from),
      y: view.priceToY(r.intercept + r.slope * r.from + m * r.deviation),
    },
    b: {
      x: view.logicalToX(r.to),
      y: view.priceToY(r.intercept + r.slope * r.to + m * r.deviation),
    },
  }));
}

/** Linear regression of the source closes between the anchors, with ±N standard-deviation lines (levels). */
export const regressionChannel: DrawingToolDefinition<Regression | null> = {
  type: 'regression-channel',
  name: 'Regression Channel',
  category: 'patterns',
  points: 2,
  defaultStyle: { levels: [{ value: 2 }], fillColor: 'rgba(41, 98, 255, 0.08)' },
  compute(d: Drawing, data: DrawingDataAccess) {
    const [a, b] = d.points as [Anchor, Anchor];
    const { logical, value } = data.values(Math.min(a.time, b.time), Math.max(a.time, b.time));
    return linearRegression(logical, value);
  },
  draw(ctx, d, view, state, r) {
    const pts = project(d, view);
    if (!r) {
      stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state);
      line(ctx, pts[0]!, pts[1]!);
      return;
    }
    const lines = regressionLines(d, view, r);
    const outer = lines.filter((l) => l.multiple !== 0);
    if (outer.length >= 2 && d.style.fillColor !== 'transparent') {
      const top = outer[0]!;
      const bottom = outer[1]!;
      const [t0, t1] = extendSegment(top.a, top.b, false, d.style.extendRight);
      const [b0, b1] = extendSegment(bottom.a, bottom.b, false, d.style.extendRight);
      polyline(ctx, [t0, t1, b1, b0], true);
      ctx.fillStyle = d.style.fillColor;
      ctx.fill();
    }
    for (const l of lines) {
      const [s, e] = extendSegment(l.a, l.b, false, d.style.extendRight);
      stroke(
        ctx,
        l.multiple === 0 ? d.style : { ...d.style, lineWidth: 1 },
        state,
        l.multiple === 0 ? undefined : withAlpha(d.style.lineColor, 0.8),
      );
      line(ctx, s, e);
    }
  },
  distance(d, view, x, y, r) {
    if (!r) return distanceToSegment({ x, y }, ...(project(d, view) as [Point, Point]));
    return Math.min(
      ...regressionLines(d, view, r).map((l) =>
        distanceToExtended({ x, y }, l.a, l.b, false, d.style.extendRight),
      ),
    );
  },
};

function wave(type: string, name: string, labels: readonly string[]): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'patterns',
    points: labels.length,
    draw(ctx, d, view, state) {
      const pts = project(d, view);
      stroke(ctx, d.style, state);
      polyline(ctx, pts);
      ctx.stroke();
      if (!d.style.showLabels) return;
      pts.forEach((p, i) => {
        const prev = pts[i - 1] ?? pts[i + 1];
        const above = prev ? p.y <= prev.y : true;
        label(ctx, labels[i]!, p.x, above ? p.y - 6 : p.y + 6, {
          color: d.style.lineColor,
          fontSize: d.style.fontSize,
          align: 'center',
          baseline: above ? 'bottom' : 'top',
        });
      });
    },
    distance: (d, view, x, y) => distanceToPolyline({ x, y }, project(d, view)),
  };
}

export const elliottImpulse = wave('elliott-impulse', 'Elliott Impulse Wave (12345)', [
  '(0)',
  '(1)',
  '(2)',
  '(3)',
  '(4)',
  '(5)',
]);
export const elliottCorrection = wave('elliott-correction', 'Elliott Correction Wave (ABC)', [
  '(0)',
  '(A)',
  '(B)',
  '(C)',
]);

function cycleXs(d: Drawing, view: DrawingView): number[] {
  const [a, b] = d.points as [Anchor, Anchor];
  const l0 = view.timeToLogical(a.time);
  const period = Math.abs(view.timeToLogical(b.time) - l0);
  if (!(period >= 1)) return [view.timeToX(a.time)];
  const xs: number[] = [];
  for (let k = 0; k < 500; k++) {
    const x = view.logicalToX(l0 + k * period);
    if (x > view.width + 10) break;
    xs.push(x);
  }
  return xs;
}

/** Vertical lines repeating the interval between the two anchors. */
export const cyclicLines: DrawingToolDefinition = {
  type: 'cyclic-lines',
  name: 'Cyclic Lines',
  category: 'patterns',
  points: 2,
  defaultStyle: { lineWidth: 1 },
  draw(ctx, d, view, state) {
    stroke(ctx, d.style, state);
    for (const x of cycleXs(d, view)) line(ctx, { x, y: 0 }, { x, y: view.height });
  },
  distance: (d, view, x) => Math.min(...cycleXs(d, view).map((cx) => Math.abs(x - cx))),
};

const ARC_STEPS = 32;

/**
 * Half ellipses of one period each, starting at the earlier anchor and repeating to the right. The base is at
 * the first anchor's price; the second anchor's price sets how high (or deep) they bulge.
 */
function cycleArcs(d: Drawing, view: DrawingView): Point[][] {
  const [a, b] = d.points as [Anchor, Anchor];
  const la = view.timeToLogical(a.time);
  const lb = view.timeToLogical(b.time);
  const period = Math.abs(lb - la);
  if (!(period >= 0.5)) return [];
  const baseY = view.priceToY(a.price);
  const height = view.priceToY(b.price) - baseY;
  const start = Math.min(la, lb);
  const arcs: Point[][] = [];
  for (let k = 0; k < 2000; k++) {
    const x0 = view.logicalToX(start + k * period);
    const x1 = view.logicalToX(start + (k + 1) * period);
    if (!Number.isFinite(x0) || x0 > view.width + 10) break;
    if (x1 < -10) continue;
    const cx = (x0 + x1) / 2;
    const rx = (x1 - x0) / 2;
    const pts: Point[] = [];
    for (let i = 0; i <= ARC_STEPS; i++) {
      const angle = (Math.PI * i) / ARC_STEPS;
      pts.push({ x: cx - rx * Math.cos(angle), y: baseY + height * Math.sin(angle) });
    }
    arcs.push(pts);
  }
  return arcs;
}

/** Time cycles: repeating half ellipses whose width is the time between the two anchors. */
export const timeCycles: DrawingToolDefinition = {
  type: 'time-cycles',
  name: 'Time Cycles',
  category: 'patterns',
  points: 2,
  defaultStyle: { lineWidth: 1, fillColor: 'rgba(41, 98, 255, 0.08)' },
  styleFields: ['line', 'fill'],
  draw(ctx, d, view, state) {
    const arcs = cycleArcs(d, view);
    if (!arcs.length) {
      const [a, b] = project(d, view) as [Point, Point];
      stroke(ctx, d.style, state);
      line(ctx, a, b);
      return;
    }
    for (const pts of arcs) {
      polyline(ctx, pts);
      ctx.closePath();
      ctx.fillStyle = d.style.fillColor;
      ctx.fill();
      stroke(ctx, d.style, state);
      polyline(ctx, pts);
      ctx.stroke();
    }
  },
  distance(d, view, x, y) {
    const arcs = cycleArcs(d, view);
    if (!arcs.length) {
      const [a, b] = project(d, view) as [Point, Point];
      return distanceToSegment({ x, y }, a, b);
    }
    return Math.min(...arcs.map((pts) => distanceToPolyline({ x, y }, pts)));
  },
};

/**
 * Sine wave through the two anchors: the first is an extreme and the second the next opposite extreme, so
 * the distance between them is half a period. The wave runs across the whole pane.
 */
function sinePoints(d: Drawing, view: DrawingView): Point[] {
  const [a, b] = project(d, view) as [Point, Point];
  const half = b.x - a.x;
  if (!(Math.abs(half) >= 1)) return [a, b];
  const middle = (a.y + b.y) / 2;
  const amplitude = (a.y - b.y) / 2;
  const step = Math.max(1, Math.min(4, Math.abs(half) / 16));
  const pts: Point[] = [];
  for (let x = -step; x <= view.width + step; x += step)
    pts.push({ x, y: middle + amplitude * Math.cos((Math.PI * (x - a.x)) / half) });
  return pts;
}

export const sineLine: DrawingToolDefinition = {
  type: 'sine-line',
  name: 'Sine Line',
  category: 'patterns',
  points: 2,
  defaultStyle: { lineWidth: 1 },
  styleFields: ['line'],
  draw(ctx, d, view, state) {
    stroke(ctx, d.style, state);
    polyline(ctx, sinePoints(d, view));
    ctx.stroke();
  },
  distance: (d, view, x, y) => distanceToPolyline({ x, y }, sinePoints(d, view)),
};

export const elliottTriangle = wave('elliott-triangle', 'Elliott Triangle Wave (ABCDE)', [
  '(0)',
  '(A)',
  '(B)',
  '(C)',
  '(D)',
  '(E)',
]);

export const elliottDoubleCombo = wave('elliott-double-combo', 'Elliott Double Combo Wave (WXY)', [
  '(0)',
  '(W)',
  '(X)',
  '(Y)',
]);

export const elliottTripleCombo = wave(
  'elliott-triple-combo',
  'Elliott Triple Combo Wave (WXYXZ)',
  ['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)'],
);

export const patternTools = [
  pitchforkTool,
  schiffPitchfork,
  modifiedSchiffPitchfork,
  insidePitchfork,
  pitchfan,
  regressionChannel,
  elliottImpulse,
  elliottCorrection,
  elliottTriangle,
  elliottDoubleCombo,
  elliottTripleCombo,
  cyclicLines,
  timeCycles,
  sineLine,
];
