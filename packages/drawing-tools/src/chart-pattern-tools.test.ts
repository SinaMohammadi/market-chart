import { describe, expect, it } from 'vitest';
import { createFakeContext, drawnTexts } from '@market-chart/testing';
import { createDefaultToolRegistry } from './registry.js';
import { resolveStyle } from './style.js';
import { defaultDrawingTexts } from './texts.js';
import {
  abcdPattern,
  cypherPattern,
  headAndShoulders,
  threeDrives,
  trianglePattern,
  xabcdPattern,
} from './tools/chart-patterns.js';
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

function drawn(tool: DrawingToolDefinition, d: Drawing, v: DrawingView = view) {
  const ctx = createFakeContext({} as HTMLCanvasElement);
  tool.draw(ctx, d, v, { selected: false, hovered: false }, undefined);
  return drawnTexts(ctx);
}
const texts = (tool: DrawingToolDefinition, d: Drawing, v: DrawingView = view) =>
  drawn(tool, d, v).map((t) => t.text);

describe('chart patterns batch: registry', () => {
  it('registers the six new tools as patterns with their point counts', () => {
    const registry = createDefaultToolRegistry();
    const counts: Record<string, number> = {
      'xabcd-pattern': 5,
      'cypher-pattern': 5,
      'abcd-pattern': 4,
      'three-drives-pattern': 6,
      'head-and-shoulders': 7,
      'triangle-pattern': 4,
    };
    for (const [type, points] of Object.entries(counts)) {
      expect(registry.get(type).category, type).toBe('patterns');
      expect(registry.get(type).points, type).toBe(points);
    }
  });

  it('declares their style fields', () => {
    for (const tool of [xabcdPattern, cypherPattern, headAndShoulders])
      expect(tool.styleFields, tool.type).toEqual(['line', 'fill', 'text', 'labels']);
    for (const tool of [abcdPattern, threeDrives])
      expect(tool.styleFields, tool.type).toEqual(['line', 'text', 'labels']);
    expect(trianglePattern.styleFields).toEqual(['line', 'fill', 'labels']);
  });
});

describe('XABCD pattern', () => {
  // XB 0.618 of XA, AC 0.618 of AB, BD 1.44 of BC, XD 0.786 of XA.
  const points = [
    anchor(0, 100),
    anchor(10, 200),
    anchor(20, 138.2),
    anchor(30, 176.4),
    anchor(40, 121.4),
  ];
  const d = drawingOf(xabcdPattern, points);

  it('labels the points and the harmonic ratios', () => {
    expect(texts(xabcdPattern, d)).toEqual(
      expect.arrayContaining(['X', 'A', 'B', 'C', 'D', '0.618', '1.44', '0.786']),
    );
    expect(texts(xabcdPattern, d).filter((t) => t === '0.618')).toHaveLength(2);
  });

  it('hits its legs and, when filled, the inside of its triangles', () => {
    expect(near(xabcdPattern, d, 5, 150)).toBeLessThan(1); // on X–A
    expect(near(xabcdPattern, d, 35, 148.9)).toBeLessThan(1); // on C–D
    expect(near(xabcdPattern, d, 10, 146)).toBe(0); // inside X–A–B
    const hollow = drawingOf(xabcdPattern, points, { fillColor: 'transparent' });
    expect(near(xabcdPattern, hollow, 10, 146)).toBeGreaterThan(5);
  });

  it('draws while it is being placed, with the ratios it has so far', () => {
    const partial = drawingOf(xabcdPattern, points.slice(0, 3));
    expect(texts(xabcdPattern, partial)).toEqual(expect.arrayContaining(['X', 'A', 'B', '0.618']));
    expect(texts(xabcdPattern, partial)).not.toContain('0.786');
    expect(near(xabcdPattern, partial, 5, 150)).toBeLessThan(1);
  });

  it('draws numbers and letters left to right and with the chart digits', () => {
    const persian = String.fromCodePoint(0x6f0, 0x66b, 0x6f7, 0x6f8, 0x6f6); // 0.786
    const digits = '0123456789';
    const rtl: DrawingView = {
      ...view,
      direction: 'rtl',
      localizeDigits: (text) =>
        text.replace(/[0-9.]/g, (c) =>
          c === '.' ? String.fromCodePoint(0x66b) : String.fromCodePoint(0x6f0 + digits.indexOf(c)),
        ),
    };
    const labels = drawn(xabcdPattern, d, rtl);
    expect(labels.map((t) => t.text)).toContain(persian);
    expect(labels.every((t) => t.direction === 'ltr')).toBe(true);
  });
});

describe('cypher pattern', () => {
  // XB 0.5 of XA, XC 1.272 of XA, CD 0.786 of XC.
  const d = drawingOf(cypherPattern, [
    anchor(0, 100),
    anchor(10, 200),
    anchor(20, 150),
    anchor(30, 227.2),
    anchor(40, 127.22),
  ]);

  it('labels B, C and D against XA and XC', () => {
    expect(texts(cypherPattern, d)).toEqual(
      expect.arrayContaining(['X', 'A', 'B', 'C', 'D', '0.5', '1.272', '0.786']),
    );
  });
});

describe('ABCD pattern', () => {
  const d = drawingOf(abcdPattern, [
    anchor(0, 100),
    anchor(10, 200),
    anchor(20, 138.2),
    anchor(30, 238.19),
  ]);

  it('labels BC/AB and CD/BC', () => {
    expect(texts(abcdPattern, d)).toEqual(
      expect.arrayContaining(['A', 'B', 'C', 'D', '0.618', '1.618']),
    );
    expect(near(abcdPattern, d, 25, 188.2)).toBeLessThan(1);
  });
});

describe('three drives pattern', () => {
  const d = drawingOf(threeDrives, [
    anchor(0, 100),
    anchor(10, 200),
    anchor(15, 161.8),
    anchor(25, 223.6),
    anchor(30, 185.41),
    anchor(40, 233.99),
  ]);

  it('labels the drives and corrections with their ratios', () => {
    const labels = texts(threeDrives, d);
    expect(labels).toEqual(expect.arrayContaining(['1', '2', '3', 'A', 'B']));
    expect(labels).toEqual(expect.arrayContaining(['0.382', '1.618', '0.618', '1.272']));
    expect(near(threeDrives, d, 20, 192.7)).toBeLessThan(1);
  });
});

describe('head and shoulders', () => {
  const points = [
    anchor(0, 100),
    anchor(10, 150),
    anchor(15, 120),
    anchor(25, 180),
    anchor(35, 120),
    anchor(40, 150),
    anchor(50, 100),
  ];
  const d = drawingOf(headAndShoulders, points);

  it('draws the neckline across the pattern', () => {
    expect(near(headAndShoulders, d, 5, 120)).toBeLessThan(1);
    expect(near(headAndShoulders, d, 45, 120)).toBeLessThan(1);
    expect(near(headAndShoulders, d, 60, 120)).toBeGreaterThan(5);
  });

  it('fills the head', () => {
    expect(near(headAndShoulders, d, 25, 150)).toBe(0);
    const hollow = drawingOf(headAndShoulders, points, { fillColor: 'transparent' });
    expect(near(headAndShoulders, hollow, 25, 150)).toBeGreaterThan(5);
  });

  it('names its parts with the view texts, laid out for the chart direction', () => {
    expect(texts(headAndShoulders, d)).toEqual(
      expect.arrayContaining(['Left Shoulder', 'Head', 'Right Shoulder']),
    );
    const head = String.fromCodePoint(0x633, 0x631);
    const rtl: DrawingView = {
      ...view,
      direction: 'rtl',
      texts: { ...defaultDrawingTexts, head },
    };
    const labels = drawn(headAndShoulders, d, rtl);
    expect(labels.find((t) => t.text === head)?.direction).toBe('rtl');
  });
});

describe('triangle pattern', () => {
  // Upper side A–C falls 1 per bar, lower side B–D rises 1 per bar: they meet at bar 55, price 145.
  const points = [anchor(0, 200), anchor(10, 100), anchor(20, 180), anchor(30, 120)];
  const d = drawingOf(trianglePattern, points);

  it('extends both sides to where they meet, and no further', () => {
    expect(near(trianglePattern, d, 40, 160)).toBeLessThan(1);
    expect(near(trianglePattern, d, 50, 140)).toBeLessThan(1);
    expect(near(trianglePattern, d, 60, 140)).toBeGreaterThan(5);
  });

  it('fills between its sides', () => {
    expect(near(trianglePattern, d, 30, 150)).toBe(0);
    const hollow = drawingOf(trianglePattern, points, { fillColor: 'transparent' });
    expect(near(trianglePattern, hollow, 30, 150)).toBeGreaterThan(5);
  });

  it('stops sides that do not meet a quarter of its width after the last point', () => {
    const wide = drawingOf(trianglePattern, [
      anchor(0, 150),
      anchor(10, 140),
      anchor(20, 170),
      anchor(30, 120),
    ]);
    expect(near(trianglePattern, wide, 37, 187)).toBeLessThan(1); // upper side, ends at bar 37.5
    expect(near(trianglePattern, wide, 45, 195)).toBeGreaterThan(5);
  });
});
