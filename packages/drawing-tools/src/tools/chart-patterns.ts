import { distanceToPolygon, distanceToPolyline, distanceToSegment } from '../geometry.js';
import { label, line, polyline, stroke, withAlpha } from '../render.js';
import { drawnText, viewText } from '../texts.js';
import type { DrawingTexts } from '../texts.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { project, ratioText } from './common.js';

type DrawState = Parameters<DrawingToolDefinition['draw']>[3];

const PATTERN_FILL = 'rgba(41, 98, 255, 0.15)';

const filled = (d: Drawing): boolean => d.style.fillColor !== 'transparent';

/** True when the point sits above its neighbours (a peak on screen), so its label goes above it. */
function isPeak(pts: readonly Point[], i: number): boolean {
  const neighbours = [pts[i - 1], pts[i + 1]].filter((p): p is Point => p !== undefined);
  if (!neighbours.length) return true;
  return pts[i]!.y <= neighbours.reduce((sum, p) => sum + p.y, 0) / neighbours.length;
}

/** A word or letter next to a pattern point, above peaks and below troughs. */
function pointLabel(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  pts: readonly Point[],
  i: number,
  text: string,
): void {
  if (!d.style.showLabels || !text) return;
  const p = pts[i]!;
  const above = isPeak(pts, i);
  label(ctx, drawnText(view, text, 40), p.x, above ? p.y - 6 : p.y + 6, {
    color: d.style.lineColor,
    fontSize: d.style.fontSize,
    align: 'center',
    baseline: above ? 'bottom' : 'top',
    direction: view.direction ?? 'ltr',
  });
}

/** A ratio on a dashed connector: chart digits, drawn left to right. */
function ratioLabel(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  value: number,
  at: Point,
): void {
  if (!d.style.showLabels || !Number.isFinite(value)) return;
  label(ctx, drawnText(view, ratioText(value)), at.x, at.y, {
    color: d.style.textColor,
    fontSize: d.style.fontSize - 2,
    align: 'center',
    baseline: 'middle',
    background: withAlpha(d.style.lineColor, 0.85),
    direction: view.direction ?? 'ltr',
  });
}

function fillPolygon(ctx: CanvasRenderingContext2D, d: Drawing, pts: readonly Point[]): void {
  if (!filled(d) || pts.length < 3) return;
  polyline(ctx, pts);
  ctx.closePath();
  ctx.fillStyle = d.style.fillColor;
  ctx.fill();
}

function dashed(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  state: DrawState,
  a: Point,
  b: Point,
): void {
  stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state, withAlpha(d.style.lineColor, 0.7));
  line(ctx, a, b);
}

/** Price move between two anchors. */
const move = (p: readonly Anchor[], i: number, j: number): number =>
  Math.abs(p[j]!.price - p[i]!.price);
/** `num / den`, NaN when the denominator move is zero. */
const per = (num: number, den: number): number => (den > 0 ? num / den : NaN);

interface Connector {
  readonly from: number;
  readonly to: number;
  /** The ratio shown on the connector, from the anchors (all present up to `to`). */
  readonly value: (p: readonly Anchor[]) => number;
}

interface ZigzagSpec {
  readonly type: string;
  readonly name: string;
  /** Point names; empty for none. Their count is the tool's point count. */
  readonly names: readonly string[];
  readonly connectors: readonly Connector[];
  /** Point index triples filled as triangles. */
  readonly triangles?: readonly (readonly [number, number, number])[];
}

/**
 * A zigzag through its points with dashed connectors showing price ratios of its legs (harmonic patterns,
 * ABCD, three drives). Partial drawings show what their points allow.
 */
function zigzagPattern(spec: ZigzagSpec): DrawingToolDefinition {
  const triangles = spec.triangles ?? [];
  const polygons = (pts: readonly Point[]): Point[][] =>
    triangles.filter((t) => t.every((i) => pts[i])).map((t) => t.map((i) => pts[i]!));
  return {
    type: spec.type,
    name: spec.name,
    category: 'patterns',
    points: spec.names.length,
    defaultStyle: triangles.length
      ? { fillColor: PATTERN_FILL, textColor: '#ffffff' }
      : { textColor: '#ffffff' },
    styleFields: triangles.length ? ['line', 'fill', 'text', 'labels'] : ['line', 'text', 'labels'],
    draw(ctx, d, view, state) {
      const pts = project(d, view);
      for (const polygon of polygons(pts)) fillPolygon(ctx, d, polygon);
      const shown = spec.connectors.filter((c) => pts[c.to]);
      for (const c of shown) dashed(ctx, d, state, pts[c.from]!, pts[c.to]!);
      stroke(ctx, d.style, state);
      polyline(ctx, pts);
      ctx.stroke();
      pts.forEach((_, i) => pointLabel(ctx, d, view, pts, i, spec.names[i] ?? ''));
      for (const c of shown) {
        const a = pts[c.from]!;
        const b = pts[c.to]!;
        ratioLabel(ctx, d, view, c.value(d.points), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    },
    distance(d, view, x, y) {
      const p = { x, y };
      const pts = project(d, view);
      return Math.min(
        distanceToPolyline(p, pts),
        ...polygons(pts).map((polygon) => distanceToPolygon(p, polygon, filled(d))),
      );
    },
  };
}

/** XABCD harmonic pattern: B against XA, C against AB, D against BC and against XA. */
export const xabcdPattern = zigzagPattern({
  type: 'xabcd-pattern',
  name: 'XABCD Pattern',
  names: ['X', 'A', 'B', 'C', 'D'],
  triangles: [
    [0, 1, 2],
    [2, 3, 4],
  ],
  connectors: [
    { from: 0, to: 2, value: (p) => per(move(p, 1, 2), move(p, 0, 1)) },
    { from: 1, to: 3, value: (p) => per(move(p, 2, 3), move(p, 1, 2)) },
    { from: 2, to: 4, value: (p) => per(move(p, 3, 4), move(p, 2, 3)) },
    { from: 0, to: 4, value: (p) => per(move(p, 1, 4), move(p, 0, 1)) },
  ],
});

/** Cypher: B against XA, C as an extension of XA (from X), D as a retracement of XC. */
export const cypherPattern = zigzagPattern({
  type: 'cypher-pattern',
  name: 'Cypher Pattern',
  names: ['X', 'A', 'B', 'C', 'D'],
  triangles: [
    [0, 1, 2],
    [2, 3, 4],
  ],
  connectors: [
    { from: 0, to: 2, value: (p) => per(move(p, 1, 2), move(p, 0, 1)) },
    { from: 0, to: 3, value: (p) => per(move(p, 0, 3), move(p, 0, 1)) },
    { from: 0, to: 4, value: (p) => per(move(p, 3, 4), move(p, 0, 3)) },
  ],
});

/** ABCD: BC against AB and CD against BC. */
export const abcdPattern = zigzagPattern({
  type: 'abcd-pattern',
  name: 'ABCD Pattern',
  names: ['A', 'B', 'C', 'D'],
  connectors: [
    { from: 0, to: 2, value: (p) => per(move(p, 1, 2), move(p, 0, 1)) },
    { from: 1, to: 3, value: (p) => per(move(p, 2, 3), move(p, 1, 2)) },
  ],
});

/**
 * Three drives: a start and three drives with corrections A and B between them. Each correction is measured
 * against the drive before it, each later drive against the correction before it.
 */
export const threeDrives = zigzagPattern({
  type: 'three-drives-pattern',
  name: 'Three Drives Pattern',
  names: ['', '1', 'A', '2', 'B', '3'],
  connectors: [
    { from: 0, to: 2, value: (p) => per(move(p, 1, 2), move(p, 0, 1)) },
    { from: 1, to: 3, value: (p) => per(move(p, 2, 3), move(p, 1, 2)) },
    { from: 2, to: 4, value: (p) => per(move(p, 3, 4), move(p, 2, 3)) },
    { from: 3, to: 5, value: (p) => per(move(p, 4, 5), move(p, 3, 4)) },
  ],
});

/** The neckline through the two troughs (points 3 and 5), across the pattern. */
function neckline(pts: readonly Point[]): [Point, Point] | null {
  const n1 = pts[2];
  const n2 = pts[4];
  if (!n1 || !n2) return null;
  const x0 = pts[0]!.x;
  const x1 = (pts[6] ?? n2).x;
  const dx = n2.x - n1.x;
  if (Math.abs(dx) < 1e-9) return [n1, n2];
  const at = (x: number): Point => ({ x, y: n1.y + ((x - n1.x) * (n2.y - n1.y)) / dx });
  return [at(x0), at(x1)];
}

const HUMPS = [
  [0, 1, 2],
  [2, 3, 4],
  [4, 5, 6],
] as const;
const PART_NAMES: readonly (readonly [number, keyof DrawingTexts])[] = [
  [1, 'leftShoulder'],
  [3, 'head'],
  [5, 'rightShoulder'],
];

/** Head and shoulders (or inverse): start, left shoulder, neckline point, head, neckline point, right shoulder, end. */
export const headAndShoulders: DrawingToolDefinition = {
  type: 'head-and-shoulders',
  name: 'Head and Shoulders',
  category: 'patterns',
  points: 7,
  defaultStyle: { fillColor: PATTERN_FILL },
  styleFields: ['line', 'fill', 'text', 'labels'],
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    for (const hump of HUMPS)
      if (hump.every((i) => pts[i]))
        fillPolygon(
          ctx,
          d,
          hump.map((i) => pts[i]!),
        );
    stroke(ctx, d.style, state);
    polyline(ctx, pts);
    ctx.stroke();
    const neck = neckline(pts);
    if (neck) {
      stroke(ctx, { ...d.style, lineWidth: d.style.lineWidth + 1 }, state);
      line(ctx, neck[0], neck[1]);
    }
    if (!d.style.showLabels) return;
    for (const [i, key] of PART_NAMES) {
      if (!pts[i]) continue;
      const p = pts[i]!;
      const above = isPeak(pts, i);
      label(ctx, drawnText(view, viewText(view, key, {}), 40), p.x, above ? p.y - 6 : p.y + 6, {
        color: d.style.textColor,
        fontSize: d.style.fontSize,
        align: 'center',
        baseline: above ? 'bottom' : 'top',
        direction: view.direction ?? 'ltr',
      });
    }
  },
  distance(d, view, x, y) {
    const p = { x, y };
    const pts = project(d, view);
    const neck = neckline(pts);
    return Math.min(
      distanceToPolyline(p, pts),
      neck ? distanceToSegment(p, neck[0], neck[1]) : Infinity,
      ...HUMPS.filter((h) => h.every((i) => pts[i])).map((h) =>
        distanceToPolygon(
          p,
          h.map((i) => pts[i]!),
          filled(d),
        ),
      ),
    );
  },
};

/** Where lines a–b and c–d cross, or null when they are parallel. */
function crossing(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const denom = r.x * s.y - r.y * s.x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / denom;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/** A point on line a–b at screen x (b itself when the line is vertical). */
function onLineAt(a: Point, b: Point, x: number): Point {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 1e-9) return b;
  return { x, y: a.y + ((x - a.x) * (b.y - a.y)) / dx };
}

/**
 * The two sides of a triangle pattern, through points 1–3 and 2–4: to the apex when the sides meet to the
 * right of the points, otherwise to a quarter of the pattern's width after its last point.
 */
function triangleSides(pts: readonly Point[]): [Point, Point][] {
  const [a, b, c, e] = pts;
  if (!a || !b || !c) return [];
  if (!e) return [[a, c]];
  const xs = pts.map((p) => p.x);
  const right = Math.max(...xs);
  const apex = crossing(a, c, b, e);
  if (apex && apex.x > right && Number.isFinite(apex.y))
    return [
      [a, apex],
      [b, apex],
    ];
  const end = right + (right - Math.min(...xs)) / 4;
  return [
    [a, onLineAt(a, c, end)],
    [b, onLineAt(b, e, end)],
  ];
}

export const trianglePattern: DrawingToolDefinition = {
  type: 'triangle-pattern',
  name: 'Triangle Pattern',
  category: 'patterns',
  points: 4,
  defaultStyle: { fillColor: PATTERN_FILL },
  styleFields: ['line', 'fill', 'labels'],
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    const sides = triangleSides(pts);
    if (sides.length === 2) {
      const [[a, e1], [b, e2]] = sides as [[Point, Point], [Point, Point]];
      fillPolygon(ctx, d, [a, e1, e2, b]);
    }
    stroke(ctx, { ...d.style, lineWidth: Math.max(1, d.style.lineWidth - 1) }, state);
    polyline(ctx, pts);
    ctx.stroke();
    stroke(ctx, d.style, state);
    for (const [s, e] of sides) line(ctx, s, e);
    ['A', 'B', 'C', 'D'].forEach((name, i) => {
      if (pts[i]) pointLabel(ctx, d, view, pts, i, name);
    });
  },
  distance(d, view, x, y) {
    const p = { x, y };
    const pts = project(d, view);
    const sides = triangleSides(pts);
    const area =
      sides.length === 2
        ? distanceToPolygon(p, [sides[0]![0], sides[0]![1], sides[1]![1], sides[1]![0]], filled(d))
        : Infinity;
    return Math.min(
      distanceToPolyline(p, pts),
      area,
      ...sides.map(([s, e]) => distanceToSegment(p, s, e)),
    );
  },
};

export const chartPatternTools = [
  xabcdPattern,
  cypherPattern,
  abcdPattern,
  threeDrives,
  headAndShoulders,
  trianglePattern,
];
