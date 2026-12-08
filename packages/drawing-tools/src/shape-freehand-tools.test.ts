import { describe, expect, it } from 'vitest';
import { createFakeContext } from '@market-chart/testing';
import { simplifyPath } from './geometry.js';
import { DrawingToolRegistry, createDefaultToolRegistry } from './registry.js';
import { DRAWINGS_SCHEMA_VERSION, migrateSnapshot, validateDrawing } from './serialization.js';
import { resolveStyle } from './style.js';
import {
  arc,
  arcGeometry,
  curve,
  doubleCurve,
  isClosedPath,
  path,
  polyline,
  rotatedCorners,
  rotatedRectangle,
  triangle,
} from './tools/figures.js';
import { brush, highlighter } from './tools/freehand.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView, Point } from './types.js';

/** Linear test view: 1 bar per second of time, x = 10 px per bar, y = 400 − price. */
const view: DrawingView = {
  width: 800,
  height: 400,
  barSpacing: 10,
  timeToX: (t) => (t / 1000) * 10,
  xToTime: (x) => (x / 10) * 1000,
  priceToY: (p) => 400 - p,
  yToPrice: (y) => 400 - y,
  timeToLogical: (t) => t / 1000,
  logicalToTime: (l) => l * 1000,
  logicalToX: (l) => l * 10,
  formatPrice: (p) => p.toFixed(2),
};

/** Anchor at pane pixel (x, y) in the test view. */
const px = (x: number, y: number): Anchor => ({ time: x * 100, price: 400 - y });

function drawingOf(
  tool: DrawingToolDefinition,
  points: Anchor[],
  style: Partial<Drawing['style']> = {},
): Drawing {
  return {
    id: 'd1',
    type: tool.type,
    seriesId: 's1',
    points,
    style: { ...resolveStyle(tool), ...style },
    text: '',
    locked: false,
    visible: true,
    zIndex: 1,
    groupId: null,
  };
}

const dist = (tool: DrawingToolDefinition, d: Drawing, x: number, y: number) =>
  tool.distance(d, view, x, y, undefined);

/** Canvas calls made while drawing, by method name. */
function calls(tool: DrawingToolDefinition, d: Drawing, selected = false) {
  const fake = createFakeContext({} as HTMLCanvasElement);
  const log: { name: string; args: unknown[]; alpha: unknown }[] = [];
  const ctx = new Proxy(fake, {
    get(target, key) {
      const value = (target as unknown as Record<string | symbol, unknown>)[key];
      if (typeof value !== 'function' || typeof key !== 'string') return value;
      return (...args: unknown[]) => {
        log.push({
          name: key,
          args,
          alpha: (target as unknown as Record<string, unknown>)['globalAlpha'],
        });
        return (value as (...a: unknown[]) => unknown)(...args);
      };
    },
  });
  tool.draw(ctx, d, view, { selected, hovered: false }, undefined);
  return log;
}
const count = (log: { name: string }[], name: string) => log.filter((c) => c.name === name).length;

const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('shapes and freehand batch: registry', () => {
  it('registers the new tools with categories, point ranges and input modes', () => {
    const registry = createDefaultToolRegistry();
    const expected: Record<string, [string, number, number | undefined]> = {
      triangle: ['shapes', 3, undefined],
      'rotated-rectangle': ['shapes', 3, undefined],
      polyline: ['shapes', 2, 100],
      path: ['lines', 2, 100],
      arc: ['shapes', 3, undefined],
      curve: ['shapes', 3, undefined],
      'double-curve': ['shapes', 3, undefined],
      brush: ['freehand', 2, 1000],
      highlighter: ['freehand', 2, 1000],
    };
    for (const [type, [category, points, maxPoints]] of Object.entries(expected)) {
      const tool = registry.get(type);
      expect(tool.category, type).toBe(category);
      expect(tool.points, type).toBe(points);
      expect(tool.maxPoints, type).toBe(maxPoints);
    }
    expect(registry.get('brush').input).toBe('freehand');
    expect(registry.get('highlighter').input).toBe('freehand');
    expect(registry.get('polyline').closable).toBe(true);
    expect(registry.get('path').closable).toBeFalsy();
  });

  it('declares their style fields', () => {
    for (const tool of [triangle, rotatedRectangle, polyline, arc, brush])
      expect(tool.styleFields, tool.type).toEqual(['line', 'fill']);
    for (const tool of [path, curve, doubleCurve, highlighter])
      expect(tool.styleFields, tool.type).toEqual(['line']);
  });

  it('rejects broken variable-point definitions', () => {
    const registry = new DrawingToolRegistry();
    expect(() => registry.register({ ...polyline, type: 'p1', maxPoints: 1 })).toThrow(/maxPoints/);
    expect(() => registry.register({ ...polyline, type: 'p2', maxPoints: 5000 })).toThrow(
      /maxPoints/,
    );
    expect(() => registry.register({ ...brush, type: 'b1', maxPoints: undefined })).toThrow(
      /freehand/,
    );
    expect(() => registry.register({ ...triangle, type: 'e', input: 'drag' as never })).toThrow(
      /input/,
    );
  });
});

describe('snapshot schema version 2', () => {
  const registry = createDefaultToolRegistry();
  const record = (type: string, n: number) => ({
    id: `${type}-1`,
    type,
    seriesId: 's',
    points: Array.from({ length: n }, (_, i) => px(10 * i, 100 + i)),
  });

  it('is version 2 and upgrades version 1 snapshots without changing their drawings', () => {
    expect(DRAWINGS_SCHEMA_VERSION).toBe(2);
    const drawings = [record('trend-line', 2)];
    const v1 = { version: 1, drawings };
    const migrated = migrateSnapshot(v1);
    expect(migrated.version).toBe(2);
    expect(migrated.drawings).toEqual(drawings);
    expect(migrated.drawings).not.toBe(drawings);
    expect(v1.version).toBe(1);
    expect(migrateSnapshot({ drawings: [] }).version).toBe(2);
    expect(() => migrateSnapshot({ version: 3, drawings: [] })).toThrow(/newer/);
  });

  it('accepts a variable number of points within each tool range', () => {
    expect(validateDrawing(record('polyline', 2), registry).points).toHaveLength(2);
    expect(validateDrawing(record('polyline', 100), registry).points).toHaveLength(100);
    expect(validateDrawing(record('brush', 1000), registry).points).toHaveLength(1000);
    expect(() => validateDrawing(record('polyline', 1), registry)).toThrow(/2–100 points/);
    expect(() => validateDrawing(record('polyline', 101), registry)).toThrow(/2–100 points/);
    expect(() => validateDrawing(record('brush', 1001), registry)).toThrow(/2–1000 points/);
    expect(() => validateDrawing(record('triangle', 4), registry)).toThrow(/exactly 3/);
  });
});

describe('triangle', () => {
  const d = drawingOf(triangle, [px(100, 300), px(200, 100), px(300, 300)]);

  it('is filled by default and hit inside', () => {
    expect(d.style.fillColor).not.toBe('transparent');
    expect(dist(triangle, d, 200, 250)).toBe(0);
    expect(dist(triangle, d, 200, 50)).toBeCloseTo(50, 6);
  });

  it('is hit only on its outline when not filled', () => {
    const hollow = drawingOf(triangle, d.points.slice(), { fillColor: 'transparent' });
    expect(dist(triangle, hollow, 200, 250)).toBeGreaterThan(6);
    expect(dist(triangle, hollow, 200, 300)).toBe(0);
  });

  it('draws a line while the third point is not placed', () => {
    const log = calls(triangle, drawingOf(triangle, [px(100, 300), px(200, 100)]));
    expect(count(log, 'lineTo')).toBe(1);
    expect(count(log, 'fill')).toBe(0);
  });
});

describe('rotated rectangle', () => {
  // Side A–B at 45°, C sets the width (35.36 px) on the side of C.
  const a = { x: 100, y: 100 };
  const b = { x: 200, y: 200 };
  const c = { x: 160, y: 210 };
  const d = drawingOf(rotatedRectangle, [px(a.x, a.y), px(b.x, b.y), px(c.x, c.y)]);

  it('builds its corners from the side A–B and the distance of C', () => {
    const corners = rotatedCorners(a, b, c);
    close(corners[0]!, a);
    close(corners[1]!, b);
    close(corners[2]!, { x: 175, y: 225 });
    close(corners[3]!, { x: 75, y: 125 });
  });

  it('puts the third handle on the middle of the far side and moves only C with it', () => {
    const handles = rotatedRectangle.handles!(d, view);
    expect(handles).toHaveLength(3);
    close(handles[2]!, { x: 125, y: 175 });
    const moved = rotatedRectangle.moveHandle!(d.points, 2, px(120, 180), view);
    expect(moved.slice(0, 2)).toEqual(d.points.slice(0, 2));
    expect(moved[2]).toEqual(px(120, 180));
  });

  it('is hit inside when filled and on its edges', () => {
    expect(dist(rotatedRectangle, d, 137.5, 162.5)).toBe(0);
    expect(dist(rotatedRectangle, d, 150, 150)).toBe(0);
    expect(dist(rotatedRectangle, d, 300, 100)).toBeGreaterThan(50);
  });
});

describe('polyline and path', () => {
  const open = [px(100, 100), px(200, 200), px(300, 100), px(400, 200)];

  it('hit-tests an open polyline along its segments only', () => {
    const d = drawingOf(polyline, open);
    expect(isClosedPath(d.points)).toBe(false);
    expect(dist(polyline, d, 150, 150)).toBeCloseTo(0, 6);
    expect(dist(polyline, d, 250, 175)).toBeGreaterThan(6);
    expect(count(calls(polyline, d), 'fill')).toBe(0);
  });

  it('closes when the last point repeats the first: filled, hit inside, one handle per corner', () => {
    const closed = [px(100, 100), px(300, 100), px(200, 300), px(100, 100)];
    const d = drawingOf(polyline, closed);
    expect(isClosedPath(d.points)).toBe(true);
    expect(dist(polyline, d, 200, 150)).toBe(0);
    expect(count(calls(polyline, d), 'fill')).toBe(1);
    expect(polyline.handles!(d, view)).toHaveLength(3);
    const moved = polyline.moveHandle!(d.points, 0, px(90, 90), view);
    expect(moved[0]).toEqual(px(90, 90));
    expect(moved[3]).toEqual(px(90, 90));
    expect(moved[1]).toEqual(closed[1]);
  });

  it('draws the path with an arrow head at its last point', () => {
    const d = drawingOf(path, open);
    const log = calls(path, d);
    // 3 segments, then the two strokes of the arrow head ending at the last point.
    const heads = log.filter((c) => c.name === 'moveTo' && c.args[0] === 400 && c.args[1] === 200);
    expect(heads.length).toBeGreaterThanOrEqual(2);
    expect(dist(path, d, 350, 150)).toBeCloseTo(0, 6);
  });
});

describe('arc', () => {
  // A circle of radius 100 around (200, 200): A on the left, B on the right, C at the top.
  const d = drawingOf(arc, [px(100, 200), px(300, 200), px(200, 100)]);

  it('finds the circle through its three points and sweeps through C', () => {
    const g = arcGeometry({ x: 100, y: 200 }, { x: 300, y: 200 }, { x: 200, y: 100 })!;
    close(g.center, { x: 200, y: 200 });
    expect(g.radius).toBeCloseTo(100, 6);
    // From A (angle π) to B, passing the top (angle 3π/2 on screen): half a turn.
    expect(Math.abs(g.sweep)).toBeCloseTo(Math.PI, 6);
    const below = arcGeometry({ x: 100, y: 200 }, { x: 300, y: 200 }, { x: 200, y: 300 })!;
    expect(Math.sign(below.sweep)).toBe(-Math.sign(g.sweep));
  });

  it('is hit on the arc, not on the missing half of the circle', () => {
    expect(dist(arc, d, 200, 100)).toBeCloseTo(0, 6);
    expect(dist(arc, d, 271, 129)).toBeLessThan(1);
    expect(dist(arc, d, 200, 300)).toBeGreaterThan(50);
  });

  it('is hit inside the filled segment and draws a straight line when the points are in line', () => {
    expect(dist(arc, d, 200, 150)).toBe(0);
    expect(arcGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 0 })).toBeNull();
    const flat = drawingOf(arc, [px(100, 200), px(300, 200), px(200, 200)]);
    expect(dist(arc, flat, 150, 200)).toBeCloseTo(0, 6);
  });
});

describe('curve and double curve', () => {
  it('passes the curve through its third point', () => {
    const d = drawingOf(curve, [px(100, 200), px(300, 200), px(200, 100)]);
    expect(dist(curve, d, 200, 100)).toBeLessThan(0.5);
    expect(dist(curve, d, 200, 200)).toBeGreaterThan(80);
    const log = calls(curve, d);
    const q = log.find((c) => c.name === 'quadraticCurveTo')!;
    // Control point: 2 · C − (A + B) / 2.
    expect(q.args).toEqual([200, 0, 300, 200]);
  });

  it('bends the double curve to the other side in its second half', () => {
    const d = drawingOf(doubleCurve, [px(100, 200), px(300, 200), px(150, 150)]);
    expect(dist(doubleCurve, d, 150, 150)).toBeLessThan(0.5);
    // Mirror image of C through the middle of A–B lies on the second half.
    expect(dist(doubleCurve, d, 250, 250)).toBeLessThan(0.5);
    expect(dist(doubleCurve, d, 200, 200)).toBeLessThan(0.5);
    expect(count(calls(doubleCurve, d), 'quadraticCurveTo')).toBe(2);
  });
});

describe('brush and highlighter', () => {
  const stroke = [px(100, 100), px(120, 110), px(140, 100), px(160, 120), px(180, 100)];

  it('smooths the brush stroke and hits near it', () => {
    const d = drawingOf(brush, stroke);
    const log = calls(brush, d);
    expect(count(log, 'quadraticCurveTo')).toBe(3);
    expect(count(log, 'fill')).toBe(0);
    expect(dist(brush, d, 100, 100)).toBe(0);
    expect(dist(brush, d, 140, 160)).toBeGreaterThan(30);
  });

  it('fills the brush shape only with a fill colour', () => {
    const d = drawingOf(brush, stroke, { fillColor: 'rgba(255, 0, 0, 0.2)' });
    expect(count(calls(brush, d), 'fill')).toBe(1);
    expect(dist(brush, d, 150, 104)).toBe(0);
  });

  it('has no handles and marks a selected stroke with a dashed box', () => {
    const d = drawingOf(brush, stroke);
    expect(brush.handles!(d, view)).toEqual([]);
    expect(count(calls(brush, d, true), 'strokeRect')).toBe(1);
    expect(count(calls(brush, d, false), 'strokeRect')).toBe(0);
  });

  it('draws the highlighter wide and see-through, and counts its width in hit tests', () => {
    const d = drawingOf(highlighter, stroke);
    expect(d.style.lineWidth).toBeGreaterThanOrEqual(10);
    const log = calls(highlighter, d);
    const strokeCall = log.find((c) => c.name === 'stroke')!;
    expect(strokeCall.alpha).toBeLessThan(1);
    expect(dist(highlighter, d, 100, 100 + d.style.lineWidth / 2 - 1)).toBe(0);
  });

  it('draws a single press as a dot', () => {
    const d = drawingOf(brush, [px(100, 100), px(100, 100)]);
    const log = calls(brush, d);
    expect(count(log, 'stroke')).toBe(1);
    expect(dist(brush, d, 100, 100)).toBe(0);
  });
});

describe('simplifyPath', () => {
  it('keeps the ends and the corners, drops points in line', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0.1 },
      { x: 20, y: 0 },
      { x: 30, y: 10 },
      { x: 40, y: 20 },
      { x: 40, y: 20 },
    ];
    expect(simplifyPath(points, 0.5)).toEqual([0, 2, 5]);
    expect(simplifyPath(points.slice(0, 1), 0.5)).toEqual([0]);
    expect(simplifyPath([], 0.5)).toEqual([]);
  });

  it('handles long strokes without recursion limits', () => {
    // Every point is a corner: the worst case, at the most samples one stroke records (5000).
    const zigzag = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: i % 2 ? 5 : 0 }));
    const started = performance.now();
    const kept = simplifyPath(zigzag, 0.5);
    expect(kept[0]).toBe(0);
    expect(kept[kept.length - 1]).toBe(4999);
    expect(kept).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
