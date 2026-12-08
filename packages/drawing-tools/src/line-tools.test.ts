import { describe, expect, it } from 'vitest';
import { createFakeContext, drawnTexts } from '@market-chart/testing';
import { lineAngle } from './geometry.js';
import { createDefaultToolRegistry } from './registry.js';
import { resolveStyle } from './style.js';
import { defaultDrawingTexts, resolveDrawingTexts } from './texts.js';
import { formatDuration } from './tools/common.js';
import {
  crossLine,
  disjointChannel,
  flatTopBottom,
  infoLine,
  infoLineStats,
  trendAngle,
} from './tools/lines.js';
import { insidePitchfork, pitchfan } from './tools/patterns.js';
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

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const persianView: DrawingView = {
  ...view,
  texts: { ...defaultDrawingTexts, bars: '{count} میله' },
  localizeDigits: (text) => text.replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]!),
};

const anchor = (bar: number, price: number): Anchor => ({ time: bar * 1000, price });
const at = (bar: number, price: number) => ({ x: bar * 10, y: view.priceToY(price) });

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

function texts(tool: DrawingToolDefinition, d: Drawing, v: DrawingView = view): string[] {
  const ctx = createFakeContext({} as HTMLCanvasElement);
  tool.draw(ctx, d, v, { selected: false, hovered: false }, undefined);
  return drawnTexts(ctx).map((t) => t.text);
}

const near = (tool: DrawingToolDefinition, d: Drawing, bar: number, price: number) => {
  const p = at(bar, price);
  return tool.distance(d, view, p.x, p.y, undefined);
};

describe('line tools batch: registry', () => {
  it('registers the seven new tools in their categories', () => {
    const registry = createDefaultToolRegistry();
    const category = (type: string) => registry.get(type).category;
    expect(category('info-line')).toBe('lines');
    expect(category('trend-angle')).toBe('lines');
    expect(category('cross-line')).toBe('lines');
    expect(category('flat-top-bottom')).toBe('shapes');
    expect(category('disjoint-channel')).toBe('shapes');
    expect(category('inside-pitchfork')).toBe('patterns');
    expect(category('pitchfan')).toBe('patterns');
  });

  it('declares the style dialog fields each tool uses', () => {
    expect(infoLine.styleFields).toEqual(expect.arrayContaining(['line', 'text', 'labels']));
    expect(infoLine.styleFields).not.toContain('fill');
    expect(flatTopBottom.styleFields).toEqual(expect.arrayContaining(['fill', 'extend']));
    expect(crossLine.styleFields).not.toContain('extend');
    expect(pitchfan.styleFields).toContain('levels');
  });
});

describe('info line', () => {
  // A at bar 10, price 100 → B at bar 30, price 150: 200 px right, 50 px up.
  const d = drawingOf(infoLine, [anchor(10, 100), anchor(30, 150)]);

  it('measures change, bars, time, angle and length', () => {
    const s = infoLineStats(d, view);
    expect(s.change).toBe(50);
    expect(s.percent).toBeCloseTo(50, 9);
    expect(s.bars).toBe(20);
    expect(s.duration).toBe(20_000);
    expect(s.angle).toBeCloseTo((Math.atan2(50, 200) * 180) / Math.PI, 9);
    expect(s.length).toBeCloseTo(Math.hypot(200, 50), 9);
  });

  it('draws the measurements as a label', () => {
    const drawn = texts(infoLine, d).join('\n');
    expect(drawn).toContain('+50.00 (+50.00%)');
    expect(drawn).toContain('20 bars');
    expect(drawn).toContain('14.0°');
    expect(
      texts(infoLine, drawingOf(infoLine, d.points as Anchor[], { showLabels: false })),
    ).toEqual([]);
  });

  it('uses the view texts and digits (Persian)', () => {
    const drawn = texts(infoLine, d, persianView).join('\n');
    expect(drawn).toContain('۲۰ میله');
    expect(drawn).not.toMatch(/[0-9]/);
  });

  it('right to left: parts in reading order, numbers drawn left to right so signs stay in front', () => {
    const rtl: DrawingView = { ...persianView, direction: 'rtl' };
    const ctx = createFakeContext({} as HTMLCanvasElement);
    infoLine.draw(ctx, d, rtl, { selected: false, hovered: false }, undefined);
    const drawn = drawnTexts(ctx);
    const change = drawn.find((t) => t.text.startsWith('+'))!;
    expect(change.text).toBe('+۵۰.۰۰ (+۵۰.۰۰%)');
    expect(change.direction).toBe('ltr');
    const bars = drawn.find((t) => t.text === '۲۰ میله')!;
    const angle = drawn.find((t) => t.text.endsWith('°'))!;
    const length = drawn.find((t) => t.text.endsWith('px'))!;
    expect(bars.direction).toBe('rtl');
    expect(angle.direction).toBe('ltr');
    // The first part of a line is read first: on the right in right-to-left text.
    expect(angle.x).toBeGreaterThan(length.x);
    // Left to right keeps each line whole.
    const ltr = texts(infoLine, d, persianView);
    expect(ltr).toContain('۲۰ میله · ۰m');
  });

  it('is hit on the segment, not beyond it', () => {
    expect(near(infoLine, d, 20, 125)).toBeLessThan(1);
    expect(near(infoLine, d, 50, 200)).toBeGreaterThan(20);
  });
});

describe('trend angle', () => {
  const d = drawingOf(trendAngle, [anchor(10, 100), anchor(30, 150)]);

  it('labels the angle against the horizontal', () => {
    expect(lineAngle(at(10, 100), at(30, 150))).toBeCloseTo(14.036, 3);
    expect(lineAngle(at(10, 100), at(0, 100))).toBeCloseTo(180, 9);
    expect(texts(trendAngle, d).join(' ')).toContain('14.0°');
  });

  it('extends to the right only when asked', () => {
    expect(near(trendAngle, d, 50, 200)).toBeGreaterThan(20);
    const extended = drawingOf(trendAngle, d.points as Anchor[], { extendRight: true });
    expect(near(trendAngle, extended, 50, 200)).toBeLessThan(1);
  });
});

describe('cross line', () => {
  const d = drawingOf(crossLine, [anchor(20, 150)]);

  it('is hit anywhere along both lines and labels its price', () => {
    expect(near(crossLine, d, 75, 150)).toBeLessThan(1);
    expect(near(crossLine, d, 20, 390)).toBeLessThan(1);
    expect(near(crossLine, d, 70, 380)).toBeGreaterThan(20);
    expect(texts(crossLine, d)).toContain('150.00');
  });
});

describe('flat top/bottom', () => {
  // Trend line A–B, flat side at C's price (C's time does not matter).
  const d = drawingOf(flatTopBottom, [anchor(10, 100), anchor(30, 150), anchor(99, 80)]);

  it('draws the flat side at the third price between the first two times', () => {
    expect(near(flatTopBottom, d, 20, 80)).toBeLessThan(1);
    expect(near(flatTopBottom, d, 20, 100)).toBe(0); // inside the filled zone
    expect(near(flatTopBottom, d, 20, 300)).toBeGreaterThan(20);
    const outline = drawingOf(flatTopBottom, d.points as Anchor[], { fillColor: 'transparent' });
    expect(near(flatTopBottom, outline, 20, 100)).toBeGreaterThan(5);
  });

  it('puts the third handle on the flat side and keeps it there', () => {
    const handles = flatTopBottom.handles!(d, view);
    expect(handles[2]).toEqual({ x: 200, y: view.priceToY(80) });
    const moved = flatTopBottom.moveHandle!(d.points, 2, anchor(70, 60), view);
    expect(moved[2]!.price).toBe(60);
    expect(moved.slice(0, 2)).toEqual(d.points.slice(0, 2));
  });
});

describe('disjoint channel', () => {
  // Second line starts at C's price at A's time and mirrors the slope of A–B.
  const d = drawingOf(disjointChannel, [anchor(10, 100), anchor(30, 150), anchor(10, 60)]);

  it('mirrors the first line from the third point', () => {
    expect(near(disjointChannel, d, 30, 10)).toBeLessThan(1);
    expect(near(disjointChannel, d, 20, 35)).toBeLessThan(1);
  });
});

describe('inside pitchfork and pitchfan', () => {
  // A(0, 100), B(10, 200), C(20, 100): the median runs from A to (15, 150).
  const points = [anchor(0, 100), anchor(10, 200), anchor(20, 100)];

  it('inside pitchfork: tines start halfway from A to B and from A to C', () => {
    const d = drawingOf(insidePitchfork, points);
    // Upper tine from (5, 150), parallel to the median (+50 per 15 bars).
    expect(near(insidePitchfork, d, 20, 200)).toBeLessThan(1);
    // Lower tine from (10, 100).
    expect(near(insidePitchfork, d, 25, 150)).toBeLessThan(1);
    expect(near(insidePitchfork, d, 30, 200)).toBeLessThan(1); // median, extended
    // Andrews' upper tine would pass (25, 250); the inside fork does not.
    expect(near(insidePitchfork, d, 25, 250)).toBeGreaterThan(20);
  });

  it('pitchfan: rays from A through the levels along B–C', () => {
    const d = drawingOf(pitchfan, [anchor(0, 100), anchor(10, 200), anchor(10, 100)]);
    expect(near(pitchfan, d, 20, 300)).toBeLessThan(1); // through B
    expect(near(pitchfan, d, 20, 200)).toBeLessThan(1); // through the middle
    expect(near(pitchfan, d, 20, 250)).toBeLessThan(1); // 0.25
    const hidden = drawingOf(pitchfan, d.points as Anchor[], {
      levels: resolveStyle(pitchfan).levels.map((l) =>
        l.value === 0.25 ? { ...l, visible: false } : l,
      ),
    });
    expect(near(pitchfan, hidden, 20, 250)).toBeGreaterThan(5);
  });
});

describe('drawing texts', () => {
  it('cleans application texts: control and bidi characters, length, unknown keys', () => {
    const rlo = String.fromCharCode(0x202e);
    const t = resolveDrawingTexts({
      bars: `${rlo}{count}\nbars`,
      angle: 42,
      bogus: 'x',
      length: 'x'.repeat(200),
    });
    expect(t.bars).toBe('{count} bars');
    expect(t.angle).toBe(defaultDrawingTexts.angle);
    expect(t.length.length).toBeLessThanOrEqual(40);
    expect(Object.keys(t)).not.toContain('bogus');
  });

  it('formats durations with the given texts', () => {
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe('3d 4h');
    expect(
      formatDuration(3 * 86_400_000 + 4 * 3_600_000, {
        ...defaultDrawingTexts,
        days: '{n} روز',
        hours: '{n} ساعت',
      }),
    ).toBe('3 روز 4 ساعت');
  });
});
