import { describe, expect, it } from 'vitest';
import { createFakeContext, drawnTexts } from '@market-chart/testing';
import { createDefaultToolRegistry } from './registry.js';
import { hasRtlLetters } from './render.js';
import { resolveStyle } from './style.js';
import {
  fibCircles,
  fibSpiral,
  fibTrendTime,
  speedResistanceArcs,
  speedResistanceFan,
} from './tools/fibonacci.js';
import { sineLine, timeCycles } from './tools/patterns.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView } from './types.js';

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

const anchor = (bar: number, price: number): Anchor => ({ time: bar * 1000, price });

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

const near = (tool: DrawingToolDefinition, d: Drawing, bar: number, price: number) =>
  tool.distance(d, view, bar * 10, view.priceToY(price), undefined);

const hideLevel = (tool: DrawingToolDefinition, value: number) => ({
  levels: resolveStyle(tool).levels.map((l) =>
    Math.abs(l.value - value) < 1e-9 ? { ...l, visible: false } : l,
  ),
});

describe('fibonacci and cycles batch: registry', () => {
  it('registers the seven new tools in their categories', () => {
    const registry = createDefaultToolRegistry();
    const category = (type: string) => registry.get(type).category;
    for (const type of [
      'speed-resistance-fan',
      'speed-resistance-arcs',
      'fib-circles',
      'fib-spiral',
      'fib-trend-time',
    ])
      expect(category(type), type).toBe('fibonacci');
    expect(category('time-cycles')).toBe('patterns');
    expect(category('sine-line')).toBe('patterns');
  });

  it('declares their style fields', () => {
    for (const tool of [speedResistanceFan, speedResistanceArcs, fibCircles, fibTrendTime])
      expect(tool.styleFields, tool.type).toEqual(expect.arrayContaining(['line', 'levels']));
    expect(fibSpiral.styleFields).toEqual(['line']);
    expect(sineLine.styleFields).toEqual(['line']);
    expect(timeCycles.styleFields).toEqual(expect.arrayContaining(['line', 'fill']));
  });
});

describe('speed resistance fan', () => {
  // A(0, 100) → B(30, 190): a 30-bar, 90-price box.
  const d = drawingOf(speedResistanceFan, [anchor(0, 100), anchor(30, 190)]);

  it('price lines through a third and two thirds of the move at B’s time', () => {
    expect(near(speedResistanceFan, d, 60, 160)).toBeLessThan(1); // through (30, 130)
    expect(near(speedResistanceFan, d, 60, 220)).toBeLessThan(1); // through (30, 160)
    expect(near(speedResistanceFan, d, 60, 280)).toBeLessThan(1); // through B
  });

  it('time lines through a third and two thirds of the bars at B’s price', () => {
    expect(near(speedResistanceFan, d, 20, 280)).toBeLessThan(1); // through (10, 190)
    expect(near(speedResistanceFan, d, 40, 280)).toBeLessThan(1); // through (20, 190)
  });

  it('hides a level', () => {
    const hidden = drawingOf(
      speedResistanceFan,
      d.points as Anchor[],
      hideLevel(speedResistanceFan, 1 / 3),
    );
    expect(near(speedResistanceFan, hidden, 60, 160)).toBeGreaterThan(5);
    expect(near(speedResistanceFan, hidden, 20, 280)).toBeGreaterThan(5);
  });
});

describe('speed resistance arcs', () => {
  // A(0, 100) → B(30, 100): 300 px to the right.
  const d = drawingOf(speedResistanceArcs, [anchor(0, 100), anchor(30, 100)]);

  it('half circles around A facing B, at a third, two thirds and all of |AB|', () => {
    expect(near(speedResistanceArcs, d, 10, 100)).toBeLessThan(1);
    expect(near(speedResistanceArcs, d, 20, 100)).toBeLessThan(1);
    expect(near(speedResistanceArcs, d, 0, 300)).toBeLessThan(1); // top of the two-thirds arc
    expect(near(speedResistanceArcs, d, -10, 100)).toBeGreaterThan(20); // behind A
  });
});

describe('fibonacci circles', () => {
  // A(10, 100), B(30, 100): centre (20, 100), level 1 through both points (radius 100 px).
  const d = drawingOf(fibCircles, [anchor(10, 100), anchor(30, 100)]);

  it('concentric circles around the middle of A–B', () => {
    expect(near(fibCircles, d, 10, 100)).toBeLessThan(1);
    expect(near(fibCircles, d, 26.18, 100)).toBeLessThan(1); // 0.618
    expect(near(fibCircles, d, 20, 261.8)).toBeLessThan(1); // 1.618, above the centre
    expect(near(fibCircles, d, 20, 100)).toBeGreaterThan(20); // the centre itself
  });

  it('skips labels that would overlap the previous one', () => {
    // A 20 px radius puts the small levels 3–5 px apart at the top of their circles.
    const tight = drawingOf(fibCircles, [anchor(18, 100), anchor(22, 100)]); // radius 20 px
    const ctx = createFakeContext({} as HTMLCanvasElement);
    fibCircles.draw(ctx, tight, view, { selected: false, hovered: false }, undefined);
    const ys = drawnTexts(ctx).map((t) => t.y);
    for (let i = 1; i < ys.length; i++)
      expect(Math.abs(ys[i]! - ys[i - 1]!)).toBeGreaterThanOrEqual(tight.style.fontSize - 2);
    expect(drawnTexts(ctx).map((t) => t.text)).toEqual(expect.arrayContaining(['2.618']));
  });
});

describe('fibonacci spiral', () => {
  // A(0, 100) is the centre; B(10, 100) is 100 px to its right.
  const d = drawingOf(fibSpiral, [anchor(0, 100), anchor(10, 100)]);

  it('passes through B and grows by φ every quarter turn (counter-clockwise on screen)', () => {
    expect(near(fibSpiral, d, 10, 100)).toBeLessThan(1);
    expect(near(fibSpiral, d, 0, 261.8)).toBeLessThan(1); // a quarter turn up: 100 · φ
    expect(near(fibSpiral, d, -26.18, 100)).toBeLessThan(1); // half a turn: 100 · φ²
    expect(near(fibSpiral, d, 0, 200)).toBeGreaterThan(20);
  });
});

describe('trend-based fibonacci time', () => {
  // A(0) → B(10): 10 bars, projected from C(20).
  const d = drawingOf(fibTrendTime, [anchor(0, 100), anchor(10, 200), anchor(20, 150)]);

  it('vertical lines at C plus each level times the A–B bars', () => {
    expect(near(fibTrendTime, d, 20, 50)).toBeLessThan(1); // 0
    expect(near(fibTrendTime, d, 30, 380)).toBeLessThan(1); // 1
    expect(near(fibTrendTime, d, 36.18, 10)).toBeLessThan(1); // 1.618
    const hidden = drawingOf(fibTrendTime, d.points as Anchor[], hideLevel(fibTrendTime, 1.618));
    expect(near(fibTrendTime, hidden, 36.18, 10)).toBeGreaterThan(5);
  });

  it('labels are numbers drawn left to right, also in a right-to-left chart', () => {
    const ctx = createFakeContext({} as HTMLCanvasElement);
    fibTrendTime.draw(
      ctx,
      d,
      { ...view, direction: 'rtl' },
      { selected: false, hovered: false },
      undefined,
    );
    const labels = drawnTexts(ctx);
    expect(labels.map((t) => t.text)).toEqual(expect.arrayContaining(['0', '1', '2']));
    expect(labels.every((t) => t.direction === 'ltr')).toBe(true);
  });

  it('skips labels that would overlap the previous one', () => {
    // A–B is 2 bars (20 px), so 0.382, 0.5 and 0.618 are 2–3 px apart.
    const tight = drawingOf(fibTrendTime, [anchor(0, 100), anchor(2, 200), anchor(20, 150)]);
    const ctx = createFakeContext({} as HTMLCanvasElement);
    fibTrendTime.draw(ctx, tight, view, { selected: false, hovered: false }, undefined);
    const labels = [...drawnTexts(ctx)].sort((p, q) => p.x - q.x);
    for (let i = 1; i < labels.length; i++)
      expect(labels[i]!.x - labels[i - 1]!.x).toBeGreaterThanOrEqual(
        labels[i - 1]!.text.length * 6,
      );
    expect(labels.map((t) => t.text)).toEqual(expect.arrayContaining(['0', '4.236']));
  });
});

describe('time cycles', () => {
  // Period A(10) → B(30) = 20 bars; arcs 50 price high on A's price.
  const d = drawingOf(timeCycles, [anchor(10, 100), anchor(30, 150)]);

  it('repeats half ellipses of the period to the right', () => {
    expect(near(timeCycles, d, 20, 150)).toBeLessThan(1); // top of the first arc
    expect(near(timeCycles, d, 40, 150)).toBeLessThan(1); // top of the second
    expect(near(timeCycles, d, 30, 100)).toBeLessThan(1); // where two arcs meet
    expect(near(timeCycles, d, 20, 300)).toBeGreaterThan(20);
  });
});

describe('sine line', () => {
  // Peak A(10, 200), trough B(30, 100): half a period is 20 bars.
  const d = drawingOf(sineLine, [anchor(10, 200), anchor(30, 100)]);

  it('a wave through both extremes across the pane', () => {
    expect(near(sineLine, d, 10, 200)).toBeLessThan(1);
    expect(near(sineLine, d, 30, 100)).toBeLessThan(1);
    expect(near(sineLine, d, 50, 200)).toBeLessThan(1); // next peak
    expect(near(sineLine, d, 20, 150)).toBeLessThan(1); // crossing the middle
    expect(near(sineLine, d, 0, 150)).toBeLessThan(1); // also before A
    expect(near(sineLine, d, 20, 200)).toBeGreaterThan(20);
  });
});

describe('right-to-left detection of localized numbers', () => {
  it('treats Arabic decimal, thousands and percent signs as part of a number', () => {
    const arabicNumber = String.fromCodePoint(0x6f1, 0x66b, 0x6f6, 0x6f1, 0x6f8); // 1.618 in Persian
    const grouped = String.fromCodePoint(0x661, 0x66c, 0x662, 0x663, 0x664, 0x66a); // 1,234% in Arabic
    expect(hasRtlLetters(arabicNumber)).toBe(false);
    expect(hasRtlLetters(grouped)).toBe(false);
    expect(hasRtlLetters(String.fromCodePoint(0x645, 0x6cc, 0x644, 0x647))).toBe(true);
  });
});
