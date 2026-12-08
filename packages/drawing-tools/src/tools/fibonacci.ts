import {
  distance,
  distanceToExtended,
  distanceToPolyline,
  distanceToSegment,
  extendSegment,
} from '../geometry.js';
import { label, line, polyline, stroke, withAlpha } from '../render.js';
import type {
  Anchor,
  Drawing,
  DrawingToolDefinition,
  DrawingView,
  LevelStyle,
  Point,
} from '../types.js';
import {
  EXTENSION_LEVELS,
  FIB_COLORS,
  RETRACEMENT_LEVELS,
  levelsOf,
  project,
  ratioText,
  visibleLevels,
} from './common.js';
import type { Box } from '../geometry.js';
import { drawnText } from '../texts.js';
import { channelLine } from './shapes.js';

interface HorizontalLevel {
  readonly level: LevelStyle;
  readonly price: number;
  readonly y: number;
}

/** Horizontal level lines between x0 and x1 with fills between neighbours and labels. */
function drawHorizontalLevels(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  levels: readonly HorizontalLevel[],
  x0: number,
  x1: number,
): void {
  const right = d.style.extendRight ? view.width : x1;
  const left = d.style.extendLeft ? 0 : x0;
  const sorted = [...levels].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    ctx.fillStyle = withAlpha(sorted[i]!.level.color ?? d.style.lineColor, 0.1);
    ctx.fillRect(left, sorted[i - 1]!.y, right - left, sorted[i]!.y - sorted[i - 1]!.y);
  }
  for (const { level, price, y } of levels) {
    const color = level.color ?? d.style.lineColor;
    stroke(ctx, d.style, undefined, color);
    line(ctx, { x: left, y }, { x: right, y });
    if (d.style.showLabels) {
      label(
        ctx,
        `${ratioText(level.value)} (${view.formatPrice(price)})`,
        Math.max(left, 0) + 2,
        y - 2,
        {
          color,
          fontSize: d.style.fontSize - 2,
          baseline: 'bottom',
        },
      );
    }
  }
}

function horizontalDistance(
  levels: readonly HorizontalLevel[],
  d: Drawing,
  view: DrawingView,
  x0: number,
  x1: number,
  x: number,
  y: number,
): number {
  const right = d.style.extendRight ? view.width : x1;
  const left = d.style.extendLeft ? 0 : x0;
  let best = Infinity;
  for (const l of levels)
    best = Math.min(best, distanceToSegment({ x, y }, { x: left, y: l.y }, { x: right, y: l.y }));
  return best;
}

function retracementLevels(d: Drawing, view: DrawingView): HorizontalLevel[] {
  const [a, b] = d.points as [Anchor, Anchor];
  return visibleLevels(d.style.levels).map((level) => {
    const price = b.price + (a.price - b.price) * level.value;
    return { level, price, y: view.priceToY(price) };
  });
}

/** Level 0 is at the second anchor and level 1 at the first (drag from swing start to swing end). */
export const fibRetracement: DrawingToolDefinition = {
  type: 'fib-retracement',
  name: 'Fibonacci Retracement',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1, levels: RETRACEMENT_LEVELS },
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view) as [Point, Point];
    drawHorizontalLevels(
      ctx,
      d,
      view,
      retracementLevels(d, view),
      Math.min(a.x, b.x),
      Math.max(a.x, b.x),
    );
    stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state, withAlpha(d.style.lineColor, 0.6));
    line(ctx, a, b);
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view) as [Point, Point];
    return Math.min(
      horizontalDistance(
        retracementLevels(d, view),
        d,
        view,
        Math.min(a.x, b.x),
        Math.max(a.x, b.x),
        x,
        y,
      ),
      distanceToSegment({ x, y }, a, b),
    );
  },
};

function extensionLevels(d: Drawing, view: DrawingView): HorizontalLevel[] {
  const [a, b, c] = d.points as [Anchor, Anchor, Anchor];
  return visibleLevels(d.style.levels).map((level) => {
    const price = c.price + (b.price - a.price) * level.value;
    return { level, price, y: view.priceToY(price) };
  });
}

/** Trend-based extension: levels project the A→B move from C. */
export const fibExtension: DrawingToolDefinition = {
  type: 'fib-extension',
  name: 'Trend-Based Fibonacci Extension',
  category: 'fibonacci',
  points: 3,
  defaultStyle: { lineWidth: 1, levels: EXTENSION_LEVELS },
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    if (d.points.length === 3) {
      const [, b, c] = pts as [Point, Point, Point];
      const x0 = Math.min(b.x, c.x);
      drawHorizontalLevels(
        ctx,
        d,
        view,
        extensionLevels(d, view),
        x0,
        Math.max(b.x, c.x) + Math.abs(c.x - b.x),
      );
    }
    stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state, withAlpha(d.style.lineColor, 0.6));
    polyline(ctx, pts);
    ctx.stroke();
  },
  distance(d, view, x, y) {
    const pts = project(d, view) as [Point, Point, Point];
    const [, b, c] = pts;
    const x0 = Math.min(b.x, c.x);
    return Math.min(
      horizontalDistance(
        extensionLevels(d, view),
        d,
        view,
        x0,
        Math.max(b.x, c.x) + Math.abs(c.x - b.x),
        x,
        y,
      ),
      distanceToSegment({ x, y }, pts[0], b),
      distanceToSegment({ x, y }, b, c),
    );
  },
};

function fanRays(d: Drawing, view: DrawingView): { level: LevelStyle; from: Point; to: Point }[] {
  const [a, b] = project(d, view) as [Point, Point];
  return visibleLevels(d.style.levels).map((level) => ({
    level,
    from: a,
    to: { x: b.x, y: b.y + (a.y - b.y) * level.value },
  }));
}

export const fibFan: DrawingToolDefinition = {
  type: 'fib-fan',
  name: 'Fibonacci Fan',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1, levels: levelsOf([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) },
  draw(ctx, d, view, state) {
    for (const { level, from, to } of fanRays(d, view)) {
      const [s, e] = extendSegment(from, to, false, true);
      stroke(ctx, d.style, state, level.color);
      line(ctx, s, e);
      if (d.style.showLabels)
        label(ctx, ratioText(level.value), to.x + 3, to.y, {
          color: level.color ?? d.style.lineColor,
          fontSize: d.style.fontSize - 2,
          baseline: 'middle',
        });
    }
  },
  distance(d, view, x, y) {
    return Math.min(
      ...fanRays(d, view).map((r) => distanceToExtended({ x, y }, r.from, r.to, false, true)),
    );
  },
};

export const fibChannel: DrawingToolDefinition = {
  type: 'fib-channel',
  name: 'Fibonacci Channel',
  category: 'fibonacci',
  points: 3,
  defaultStyle: { lineWidth: 1, levels: levelsOf([0, 0.382, 0.618, 1, 1.618]), extendRight: true },
  draw(ctx, d, view, state) {
    if (d.points.length < 3) {
      const [a, b] = project(d, view) as [Point, Point];
      stroke(ctx, d.style, state);
      line(ctx, a, b);
      return;
    }
    for (const level of visibleLevels(d.style.levels)) {
      const [s, e] = extendSegment(
        ...channelLine(d, view, level.value),
        d.style.extendLeft,
        d.style.extendRight,
      );
      stroke(ctx, d.style, state, level.color);
      line(ctx, s, e);
      if (d.style.showLabels)
        label(
          ctx,
          ratioText(level.value),
          channelLine(d, view, level.value)[0].x - 4,
          channelLine(d, view, level.value)[0].y,
          {
            color: level.color ?? d.style.lineColor,
            fontSize: d.style.fontSize - 2,
            align: 'right',
            baseline: 'middle',
          },
        );
    }
  },
  distance(d, view, x, y) {
    if (d.points.length < 3) return Infinity;
    return Math.min(
      ...visibleLevels(d.style.levels).map((level) =>
        distanceToExtended(
          { x, y },
          ...channelLine(d, view, level.value),
          d.style.extendLeft,
          d.style.extendRight,
        ),
      ),
    );
  },
};

const FIB_SEQUENCE = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233];

function timeZoneXs(d: Drawing, view: DrawingView): { n: number; x: number }[] {
  const [a, b] = d.points as [Anchor, Anchor];
  const l0 = view.timeToLogical(a.time);
  const step = view.timeToLogical(b.time) - l0;
  if (!(Math.abs(step) >= 0.5)) return [{ n: 0, x: view.timeToX(a.time) }];
  return FIB_SEQUENCE.map((n) => ({ n, x: view.logicalToX(l0 + n * step) })).filter(
    (z) => z.x > -50 && z.x < view.width + 50,
  );
}

export const fibTimeZones: DrawingToolDefinition = {
  type: 'fib-time-zones',
  name: 'Fibonacci Time Zones',
  category: 'fibonacci',
  points: 2,
  draw(ctx, d, view, state) {
    timeZoneXs(d, view).forEach(({ n, x }, i) => {
      const color = FIB_COLORS[i % FIB_COLORS.length]!;
      stroke(ctx, { ...d.style, lineWidth: 1 }, state, color);
      line(ctx, { x, y: 0 }, { x, y: view.height });
      if (d.style.showLabels)
        label(ctx, String(n), x + 3, 4, { color, fontSize: d.style.fontSize - 2 });
    });
  },
  distance: (d, view, x) => Math.min(...timeZoneXs(d, view).map((z) => Math.abs(x - z.x))),
};

function arcRadii(d: Drawing, view: DrawingView): { level: LevelStyle; r: number }[] {
  const [a, b] = project(d, view) as [Point, Point];
  const base = distance(a, b);
  return visibleLevels(d.style.levels)
    .filter((l) => l.value > 0)
    .map((level) => ({ level, r: base * level.value }));
}

/** Arcs centred on the second anchor, opening towards the first. */
export const fibArcs: DrawingToolDefinition = {
  type: 'fib-arcs',
  name: 'Fibonacci Arcs',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1, levels: levelsOf([0.236, 0.382, 0.5, 0.618, 0.786, 1]) },
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view) as [Point, Point];
    const down = a.y > b.y;
    for (const { level, r } of arcRadii(d, view)) {
      stroke(ctx, d.style, state, level.color);
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, down ? 0 : Math.PI, down ? Math.PI : Math.PI * 2);
      ctx.stroke();
      if (d.style.showLabels)
        label(ctx, ratioText(level.value), b.x + 3, b.y + (down ? r : -r), {
          color: level.color ?? d.style.lineColor,
          fontSize: d.style.fontSize - 2,
          baseline: down ? 'bottom' : 'top',
        });
    }
    stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state, withAlpha(d.style.lineColor, 0.6));
    line(ctx, a, b);
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view) as [Point, Point];
    const down = a.y > b.y;
    const onSide = down ? y >= b.y : y <= b.y;
    const radial = distance({ x, y }, b);
    const arcs = onSide
      ? Math.min(...arcRadii(d, view).map(({ r }) => Math.abs(radial - r)))
      : Infinity;
    return Math.min(arcs, distanceToSegment({ x, y }, a, b));
  },
};

/** Arcs between two rays from the first anchor; radii scale with the distance to the second anchor. */
export const fibWedge: DrawingToolDefinition = {
  type: 'fib-wedge',
  name: 'Fibonacci Wedge',
  category: 'fibonacci',
  points: 3,
  defaultStyle: { lineWidth: 1, levels: levelsOf([0.236, 0.382, 0.5, 0.618, 0.786, 1]) },
  draw(ctx, d, view, state) {
    const pts = project(d, view);
    const [c, p1, p2] = pts as [Point, Point, Point | undefined];
    stroke(ctx, d.style, state);
    line(ctx, c, p1);
    if (!p2) return;
    line(ctx, c, p2);
    const r0 = distance(c, p1);
    const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
    const a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
    let sweep = a2 - a1;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;
    for (const level of visibleLevels(d.style.levels)) {
      stroke(ctx, d.style, state, level.color);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r0 * level.value, a1, a1 + sweep, sweep < 0);
      ctx.stroke();
    }
  },
  distance(d, view, x, y) {
    const pts = project(d, view);
    const [c, p1, p2] = pts as [Point, Point, Point | undefined];
    const rays = Math.min(
      distanceToSegment({ x, y }, c, p1),
      p2 ? distanceToSegment({ x, y }, c, p2) : Infinity,
    );
    if (!p2) return rays;
    const radial = distance({ x, y }, c);
    const r0 = distance(c, p1);
    return Math.min(
      rays,
      ...visibleLevels(d.style.levels).map((l) => Math.abs(radial - r0 * l.value) + 0),
    );
  },
};

/**
 * A level number on the chart: digits from the chart locale, always laid out left to right (also in a
 * right-to-left chart, where the label is still a number).
 */
function levelLabel(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  value: number,
  color: string,
  x: number,
  y: number,
  place: { readonly align?: CanvasTextAlign; readonly baseline?: CanvasTextBaseline } = {},
): Box | null {
  if (!d.style.showLabels) return null;
  return label(ctx, drawnText(view, ratioText(value)), x, y, {
    color,
    fontSize: d.style.fontSize - 2,
    ...place,
    direction: view.direction ?? 'ltr',
  });
}

/** Dashed, half-transparent guide line between anchors. */
function guide(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  state: Parameters<DrawingToolDefinition['draw']>[3],
  points: readonly Point[],
): void {
  if (points.length < 2) return;
  stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state, withAlpha(d.style.lineColor, 0.6));
  polyline(ctx, points);
  ctx.stroke();
}

const SPEED_LEVELS = levelsOf([1 / 3, 2 / 3, 1]);

interface SpeedRay {
  readonly level: LevelStyle;
  readonly kind: 'price' | 'time';
  readonly from: Point;
  readonly to: Point;
}

/**
 * Speed lines of the A–B box: price rays through each level of the price move at B's time, time rays through
 * each level of the bars at B's price. Level 1 is the A–B line itself and is drawn once.
 */
function speedRays(d: Drawing, view: DrawingView): SpeedRay[] {
  const [a, b] = project(d, view) as [Point, Point];
  const rays: SpeedRay[] = [];
  for (const level of visibleLevels(d.style.levels)) {
    const v = level.value;
    rays.push({ level, kind: 'price', from: a, to: { x: b.x, y: a.y + (b.y - a.y) * v } });
    if (Math.abs(v - 1) > 1e-9)
      rays.push({ level, kind: 'time', from: a, to: { x: a.x + (b.x - a.x) * v, y: b.y } });
  }
  return rays;
}

/** Speed resistance fan: rays from A through thirds of the A–B move in price and in time. */
export const speedResistanceFan: DrawingToolDefinition = {
  type: 'speed-resistance-fan',
  name: 'Speed Resistance Fan',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1, levels: SPEED_LEVELS },
  styleFields: ['line', 'labels', 'levels'],
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view) as [Point, Point];
    stroke(ctx, { ...d.style, lineStyle: 'dotted' }, state, withAlpha(d.style.lineColor, 0.4));
    ctx.strokeRect(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.abs(b.x - a.x),
      Math.abs(b.y - a.y),
    );
    const right = b.x >= a.x;
    const up = b.y <= a.y;
    for (const { level, kind, from, to } of speedRays(d, view)) {
      const color = level.color ?? d.style.lineColor;
      const [s, e] = extendSegment(from, to, false, true);
      stroke(ctx, d.style, state, color);
      line(ctx, s, e);
      if (kind === 'price')
        levelLabel(ctx, d, view, level.value, color, to.x + (right ? 4 : -4), to.y, {
          align: right ? 'left' : 'right',
          baseline: 'middle',
        });
      else
        levelLabel(ctx, d, view, level.value, color, to.x, to.y + (up ? -3 : 3), {
          align: 'center',
          baseline: up ? 'bottom' : 'top',
        });
    }
  },
  distance(d, view, x, y) {
    return Math.min(
      ...speedRays(d, view).map((r) => distanceToExtended({ x, y }, r.from, r.to, false, true)),
    );
  },
};

function speedArcs(d: Drawing, view: DrawingView) {
  const [a, b] = project(d, view) as [Point, Point];
  const base = distance(a, b);
  return {
    a,
    b,
    facing: Math.atan2(b.y - a.y, b.x - a.x),
    arcs: visibleLevels(d.style.levels)
      .filter((l) => l.value > 0)
      .map((level) => ({ level, r: base * level.value })),
  };
}

/** Speed resistance arcs: half circles around A, facing B, at levels of the A–B distance. */
export const speedResistanceArcs: DrawingToolDefinition = {
  type: 'speed-resistance-arcs',
  name: 'Speed Resistance Arcs',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1, levels: SPEED_LEVELS },
  styleFields: ['line', 'labels', 'levels'],
  draw(ctx, d, view, state) {
    const { a, b, facing, arcs } = speedArcs(d, view);
    for (const { level, r } of arcs) {
      const color = level.color ?? d.style.lineColor;
      stroke(ctx, d.style, state, color);
      ctx.beginPath();
      ctx.arc(a.x, a.y, r, facing - Math.PI / 2, facing + Math.PI / 2);
      ctx.stroke();
      const end = { x: a.x + r * Math.cos(facing), y: a.y + r * Math.sin(facing) };
      levelLabel(ctx, d, view, level.value, color, end.x + 3, end.y - 3, { baseline: 'bottom' });
    }
    guide(ctx, d, state, [a, b]);
  },
  distance(d, view, x, y) {
    const { a, b, facing, arcs } = speedArcs(d, view);
    const p = { x, y };
    const ahead = (x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y) >= 0;
    const radial = distance(p, a);
    const ends = (r: number) =>
      Math.min(
        distance(p, { x: a.x - r * Math.sin(facing), y: a.y + r * Math.cos(facing) }),
        distance(p, { x: a.x + r * Math.sin(facing), y: a.y - r * Math.cos(facing) }),
      );
    return Math.min(
      distanceToSegment(p, a, b),
      ...arcs.map(({ r }) => (ahead ? Math.abs(radial - r) : ends(r))),
    );
  },
};

function circleRadii(d: Drawing, view: DrawingView) {
  const [a, b] = project(d, view) as [Point, Point];
  const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const base = distance(a, b) / 2;
  return {
    centre,
    circles: visibleLevels(d.style.levels)
      .filter((l) => l.value > 0)
      .map((level) => ({ level, r: base * level.value })),
  };
}

/** Concentric circles around the middle of A–B; level 1 passes through both anchors. */
export const fibCircles: DrawingToolDefinition = {
  type: 'fib-circles',
  name: 'Fibonacci Circles',
  category: 'fibonacci',
  points: 2,
  defaultStyle: {
    lineWidth: 1,
    levels: levelsOf([0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]),
  },
  styleFields: ['line', 'labels', 'levels'],
  draw(ctx, d, view, state) {
    const { centre, circles } = circleRadii(d, view);
    // Labels sit on top of their circles; one closer than a line to the last drawn label is skipped.
    let labelled = -Infinity;
    for (const { level, r } of [...circles].sort((p, q) => p.r - q.r)) {
      const color = level.color ?? d.style.lineColor;
      stroke(ctx, d.style, state, color);
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (r - labelled < d.style.fontSize - 2) continue;
      labelled = r;
      levelLabel(ctx, d, view, level.value, color, centre.x, centre.y - r - 2, {
        align: 'center',
        baseline: 'bottom',
      });
    }
  },
  distance(d, view, x, y) {
    const { centre, circles } = circleRadii(d, view);
    const radial = distance({ x, y }, centre);
    return Math.min(...circles.map(({ r }) => Math.abs(radial - r)));
  },
};

const PHI = (1 + Math.sqrt(5)) / 2;
const QUARTER_TURN = Math.PI / 2;

/**
 * Golden spiral around A through B: the radius grows by φ every quarter turn, turning counter-clockwise on
 * screen. Angles are counted from the A→B direction.
 */
function spiral(d: Drawing, view: DrawingView) {
  const [a, b] = project(d, view) as [Point, Point];
  const r0 = distance(a, b);
  const base = Math.atan2(a.y - b.y, b.x - a.x);
  const radius = (theta: number) => r0 * PHI ** (theta / QUARTER_TURN);
  const angleFor = (r: number) => (QUARTER_TURN * Math.log(r / r0)) / Math.log(PHI);
  const farthest = Math.max(
    ...[
      { x: 0, y: 0 },
      { x: view.width, y: 0 },
      { x: 0, y: view.height },
      { x: view.width, y: view.height },
    ].map((corner) => distance(corner, a)),
  );
  return {
    a,
    b,
    r0,
    base,
    radius,
    from: angleFor(0.5),
    to: angleFor(farthest + 20),
  };
}

function spiralPoints(d: Drawing, view: DrawingView): Point[] {
  const { a, r0, base, radius, from, to } = spiral(d, view);
  if (!(r0 >= 1)) return [];
  const pts: Point[] = [];
  const step = Math.max(0.04, (to - from) / 4000);
  for (let theta = from; theta <= to + step; theta += step) {
    const r = radius(theta);
    pts.push({ x: a.x + r * Math.cos(base + theta), y: a.y - r * Math.sin(base + theta) });
  }
  return pts;
}

export const fibSpiral: DrawingToolDefinition = {
  type: 'fib-spiral',
  name: 'Fibonacci Spiral',
  category: 'fibonacci',
  points: 2,
  defaultStyle: { lineWidth: 1 },
  styleFields: ['line'],
  draw(ctx, d, view, state) {
    const { a, b } = spiral(d, view);
    const pts = spiralPoints(d, view);
    if (pts.length > 1) {
      stroke(ctx, d.style, state);
      polyline(ctx, pts);
      ctx.stroke();
    }
    guide(ctx, d, state, [a, b]);
  },
  distance(d, view, x, y) {
    const { a, b, r0, base, radius, from, to } = spiral(d, view);
    const p = { x, y };
    const toGuide = distanceToSegment(p, a, b);
    if (!(r0 >= 1)) return toGuide;
    const rho = distance(p, a);
    const turn = Math.PI * 2;
    let alpha = (Math.atan2(a.y - y, x - a.x) - base) % turn;
    if (alpha < 0) alpha += turn;
    let best = toGuide;
    for (let n = Math.floor((from - alpha) / turn); n <= Math.ceil((to - alpha) / turn); n++)
      best = Math.min(best, Math.abs(rho - radius(alpha + n * turn)));
    return best;
  },
};

const TREND_TIME_LEVELS = levelsOf([0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618, 4.236]);

/** Vertical lines at C plus each level times the bars from A to B. */
function trendTimeXs(d: Drawing, view: DrawingView): { level: LevelStyle; x: number }[] {
  if (d.points.length < 3) return [];
  const [a, b, c] = d.points as [Anchor, Anchor, Anchor];
  const start = view.timeToLogical(c.time);
  const span = view.timeToLogical(b.time) - view.timeToLogical(a.time);
  return visibleLevels(d.style.levels)
    .map((level) => ({ level, x: view.logicalToX(start + span * level.value) }))
    .filter((z) => Number.isFinite(z.x) && z.x > -50 && z.x < view.width + 50);
}

/** Trend-based Fibonacci time: the A→B duration projected from C at each level. */
export const fibTrendTime: DrawingToolDefinition = {
  type: 'fib-trend-time',
  name: 'Trend-Based Fibonacci Time',
  category: 'fibonacci',
  points: 3,
  defaultStyle: { lineWidth: 1, levels: TREND_TIME_LEVELS },
  styleFields: ['line', 'labels', 'levels'],
  draw(ctx, d, view, state) {
    // Labels at the bottom, next to the time axis (the top is often covered by a legend); one that would
    // overlap the last drawn label is skipped.
    let free = -Infinity;
    for (const { level, x } of trendTimeXs(d, view).sort((p, q) => p.x - q.x)) {
      const color = level.color ?? d.style.lineColor;
      stroke(ctx, d.style, state, color);
      line(ctx, { x, y: 0 }, { x, y: view.height });
      if (x + 3 < free) continue;
      const box = levelLabel(ctx, d, view, level.value, color, x + 3, view.height - 4, {
        baseline: 'bottom',
      });
      if (box) free = box.right + 4;
    }
    guide(ctx, d, state, project(d, view));
  },
  distance(d, view, x, y) {
    return Math.min(
      distanceToPolyline({ x, y }, project(d, view)),
      ...trendTimeXs(d, view).map((z) => Math.abs(x - z.x)),
    );
  },
};

export const fibonacciTools = [
  fibRetracement,
  fibExtension,
  fibFan,
  fibChannel,
  fibTimeZones,
  fibArcs,
  fibWedge,
  speedResistanceFan,
  speedResistanceArcs,
  fibCircles,
  fibSpiral,
  fibTrendTime,
];
