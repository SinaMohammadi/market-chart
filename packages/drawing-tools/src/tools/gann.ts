import {
  boxOf,
  distanceToBox,
  distanceToExtended,
  distanceToSegment,
  extendSegment,
} from '../geometry.js';
import { fillBox, label, line, stroke } from '../render.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { FIB_COLORS, levelsOf, project, ratioText, visibleLevels } from './common.js';

/** Price/time ratios of the Gann fan relative to the 1×1 line (defined by the two anchors). */
const GANN_RATIOS: readonly [string, number][] = [
  ['1×8', 1 / 8],
  ['1×4', 1 / 4],
  ['1×3', 1 / 3],
  ['1×2', 1 / 2],
  ['1×1', 1],
  ['2×1', 2],
  ['3×1', 3],
  ['4×1', 4],
  ['8×1', 8],
];

function fanLines(
  d: Drawing,
  view: DrawingView,
): { name: string; color: string; from: Point; to: Point }[] {
  const [a, b] = project(d, view) as [Point, Point];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return GANN_RATIOS.map(([name, ratio], i) => ({
    name,
    color: FIB_COLORS[(i + 1) % FIB_COLORS.length]!,
    from: a,
    to: { x: a.x + dx, y: a.y + dy * ratio },
  }));
}

export const gannFan: DrawingToolDefinition = {
  type: 'gann-fan',
  name: 'Gann Fan',
  category: 'gann',
  points: 2,
  defaultStyle: { lineWidth: 1 },
  draw(ctx, d, view, state) {
    for (const { name, color, from, to } of fanLines(d, view)) {
      const [s, e] = extendSegment(from, to, false, true);
      stroke(ctx, d.style, state, color);
      line(ctx, s, e);
      if (d.style.showLabels)
        label(ctx, name, to.x + 3, to.y, {
          color,
          fontSize: d.style.fontSize - 2,
          baseline: 'middle',
        });
    }
  },
  distance(d, view, x, y) {
    return Math.min(
      ...fanLines(d, view).map((l) => distanceToExtended({ x, y }, l.from, l.to, false, true)),
    );
  },
};

/** Rectangle with time and price subdivisions at the given levels, plus both diagonals. */
export const gannBox: DrawingToolDefinition = {
  type: 'gann-box',
  name: 'Gann Box',
  category: 'gann',
  points: 2,
  defaultStyle: {
    lineWidth: 1,
    fillColor: 'rgba(41, 98, 255, 0.06)',
    levels: levelsOf([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]),
  },
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view) as [Point, Point];
    const box = boxOf(a, b);
    fillBox(ctx, box, d.style.fillColor);
    for (const level of visibleLevels(d.style.levels)) {
      const x = a.x + (b.x - a.x) * level.value;
      const y = a.y + (b.y - a.y) * level.value;
      stroke(ctx, { ...d.style, lineWidth: 1 }, state, level.color);
      line(ctx, { x, y: box.top }, { x, y: box.bottom });
      line(ctx, { x: box.left, y }, { x: box.right, y });
      if (d.style.showLabels) {
        label(ctx, ratioText(level.value), x, box.bottom + 2, {
          color: level.color ?? d.style.lineColor,
          fontSize: d.style.fontSize - 3,
          align: 'center',
        });
        label(ctx, ratioText(level.value), box.left - 3, y, {
          color: level.color ?? d.style.lineColor,
          fontSize: d.style.fontSize - 3,
          align: 'right',
          baseline: 'middle',
        });
      }
    }
    stroke(ctx, d.style, state);
    line(ctx, a, b);
    line(ctx, { x: a.x, y: b.y }, { x: b.x, y: a.y });
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view) as [Point, Point];
    return Math.min(distanceToBox({ x, y }, boxOf(a, b), false), distanceToSegment({ x, y }, a, b));
  },
};

/** Gann angle lines from the first corner, ending where they leave the box. */
function squareAngles(a: Point, b: Point): { name: string; color: string; to: Point }[] {
  return GANN_RATIOS.map(([name, ratio], i) => ({
    name,
    color: FIB_COLORS[(i + 1) % FIB_COLORS.length]!,
    // Ratios up to 1×1 end on the far vertical edge, steeper ones on the far horizontal edge.
    to:
      ratio <= 1
        ? { x: b.x, y: a.y + (b.y - a.y) * ratio }
        : { x: a.x + (b.x - a.x) / ratio, y: b.y },
  }));
}

/**
 * Keeps the box's price-per-bar ratio while a corner is dragged: the dragged corner follows the pointer's time
 * and its price stays on the diagonal through the other corner.
 */
function keepRatio(
  points: readonly Anchor[],
  index: number,
  anchor: Anchor,
  view: DrawingView,
): Anchor[] {
  const other = points[1 - index]!;
  const own = points[index]!;
  const bars = view.timeToLogical(own.time) - view.timeToLogical(other.time);
  const ratio = (own.price - other.price) / bars;
  if (!Number.isFinite(ratio) || bars === 0)
    return points.map((p, i) => (i === index ? anchor : p));
  const moved = view.timeToLogical(anchor.time) - view.timeToLogical(other.time);
  const next = { time: anchor.time, price: other.price + moved * ratio };
  return points.map((p, i) => (i === index ? next : p));
}

function gannSquare(type: string, name: string, fixed: boolean): DrawingToolDefinition {
  return {
    type,
    name,
    category: 'gann',
    points: 2,
    defaultStyle: {
      lineWidth: 1,
      fillColor: 'rgba(41, 98, 255, 0.05)',
      levels: levelsOf([0, 0.25, 0.5, 0.75, 1]),
    },
    ...(fixed ? { moveHandle: keepRatio } : {}),
    draw(ctx, d, view, state) {
      const [a, b] = project(d, view) as [Point, Point];
      const box = boxOf(a, b);
      fillBox(ctx, box, d.style.fillColor);
      const levels = visibleLevels(d.style.levels);
      // Grid at the levels.
      for (const level of levels) {
        const x = a.x + (b.x - a.x) * level.value;
        const y = a.y + (b.y - a.y) * level.value;
        stroke(ctx, { ...d.style, lineWidth: 1, lineStyle: 'dotted' }, state, level.color);
        line(ctx, { x, y: box.top }, { x, y: box.bottom });
        line(ctx, { x: box.left, y }, { x: box.right, y });
      }
      // Arcs around the first corner, at the levels, inside the box.
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      ctx.clip();
      for (const level of levels) {
        if (level.value <= 0) continue;
        const rx = Math.abs(b.x - a.x) * level.value;
        const ry = Math.abs(b.y - a.y) * level.value;
        if (rx <= 0 || ry <= 0) continue;
        stroke(ctx, { ...d.style, lineWidth: 1 }, state, level.color);
        ctx.beginPath();
        ctx.ellipse(a.x, a.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      // Gann angles from the first corner.
      for (const { name: text, color, to } of squareAngles(a, b)) {
        stroke(ctx, d.style, state, color);
        line(ctx, a, to);
        if (d.style.showLabels && text !== '1×1')
          label(ctx, text, to.x, to.y, {
            color,
            fontSize: d.style.fontSize - 3,
            align: 'center',
            baseline: 'middle',
          });
      }
      stroke(ctx, d.style, state);
      ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    },
    distance(d, view, x, y) {
      const [a, b] = project(d, view) as [Point, Point];
      const p = { x, y };
      return Math.min(
        distanceToBox(p, boxOf(a, b), false),
        ...squareAngles(a, b).map((l) => distanceToSegment(p, a, l.to)),
      );
    },
  };
}

/** Gann square: a box with a level grid, arcs and Gann angles from its first corner. */
export const gannSquareTool = gannSquare('gann-square', 'Gann Square', false);
/** Gann square that keeps its price-per-bar ratio when resized, so its angles keep their meaning. */
export const gannSquareFixed = gannSquare('gann-square-fixed', 'Gann Square Fixed', true);

export const gannTools = [gannFan, gannBox, gannSquareTool, gannSquareFixed];
