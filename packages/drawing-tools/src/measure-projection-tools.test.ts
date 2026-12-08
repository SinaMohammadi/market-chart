import { describe, expect, it } from 'vitest';
import { createFakeContext, drawnTexts } from '@market-chart/testing';
import { createDefaultToolRegistry } from './registry.js';
import { resolveStyle } from './style.js';
import { resolveDrawingTexts } from './texts.js';
import { anchoredVolumeProfile, anchoredVwap } from './tools/anchored.js';
import { barsPattern, forecast, projection, projectionTarget } from './tools/projection.js';
import { datePriceRange, priceRange } from './tools/measure.js';
import { rangeVolumeProfile } from './tools/volume-profile.js';
import type {
  Anchor,
  Drawing,
  DrawingBar,
  DrawingDataAccess,
  DrawingToolDefinition,
  DrawingView,
} from './types.js';

/** Linear test view: x = 10 px per bar (1 bar per second), y = 400 − price. */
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
const at = (bar: number, price: number): Anchor => ({ time: bar * 1000, price });
const PERSIAN = (s: string) => s.replace(/\d/g, (c) => String.fromCharCode(0x6f0 + Number(c)));

type Bar = Omit<DrawingBar, 'time' | 'logical'>;
/** Data access over `bars`, bar i at time i·1000. */
function dataOf(bars: readonly Bar[]): DrawingDataAccess {
  const all = bars.map((b, i) => ({ ...b, time: i * 1000, logical: i }));
  const inRange = (from: number, to: number) => all.filter((b) => b.time >= from && b.time <= to);
  return {
    bars: inRange,
    values: (from, to) => {
      const list = inRange(from, to);
      return { logical: list.map((b) => b.logical), value: list.map((b) => b.close) };
    },
  };
}
/** Rising up bars: open 100 + i, close 101 + i, high close + 1, low open − 1, volume 10. */
const rising = (count: number): Bar[] =>
  Array.from({ length: count }, (_, i) => ({
    open: 100 + i,
    close: 101 + i,
    high: 102 + i,
    low: 99 + i,
    volume: 10,
  }));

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
    text: tool.defaultText ?? '',
    locked: false,
    visible: true,
    zIndex: 1,
    groupId: null,
  };
}

function texts(tool: DrawingToolDefinition, d: Drawing, derived: unknown, v: DrawingView = view) {
  const ctx = createFakeContext({} as HTMLCanvasElement);
  tool.draw(ctx, d, v, { selected: false, hovered: false }, derived);
  return drawnTexts(ctx);
}
const joined = (tool: DrawingToolDefinition, d: Drawing, derived: unknown, v = view) =>
  texts(tool, d, derived, v)
    .map((t) => t.text)
    .join('|');

describe('measure and projection batch: registry', () => {
  it('registers the five new tools in the measure group', () => {
    const registry = createDefaultToolRegistry();
    const expected: Record<string, number> = {
      'bars-pattern': 3,
      projection: 3,
      forecast: 2,
      'anchored-vwap': 1,
      'anchored-volume-profile': 1,
    };
    for (const [type, points] of Object.entries(expected)) {
      const tool = registry.get(type);
      expect(tool.category, type).toBe('measure');
      expect(tool.points, type).toBe(points);
    }
  });

  it('adds the reached and missed words to the drawing texts', () => {
    const t = resolveDrawingTexts({ reached: 'Hit', missed: 'Gone' });
    expect(t.reached).toBe('Hit');
    expect(t.missed).toBe('Gone');
    expect(resolveDrawingTexts({}).reached).toBe('Reached');
    expect(resolveDrawingTexts({}).missed).toBe('Missed');
  });
});

describe('range labels follow the chart language', () => {
  it('uses the bars text, the chart digits and reading order', () => {
    const d = drawingOf(datePriceRange, [at(0, 100), at(10, 150)]);
    const plain = joined(datePriceRange, d, undefined);
    expect(plain).toContain('+50.00 (+50.00%)');
    expect(plain).toContain('10 bars');
    const fa: DrawingView = {
      ...view,
      direction: 'rtl',
      localizeDigits: PERSIAN,
      texts: resolveDrawingTexts({ bars: '{count} کندل' }),
    };
    const local = joined(datePriceRange, d, undefined, fa);
    expect(local).toContain(PERSIAN('10') + ' کندل');
    expect(local).toContain(PERSIAN('50.00'));
    expect(local).not.toMatch(/\d/);
    expect(
      joined(priceRange, drawingOf(priceRange, [at(0, 100), at(10, 50)]), undefined),
    ).toContain('−50.00 (−50.00%)');
  });
});

describe('bars pattern', () => {
  const data = dataOf(rising(60));
  // Source: bars 10–14; copy from bar 30, its first open at 200 (shift +90).
  const d = drawingOf(barsPattern, [at(10, 105), at(14, 115), at(30, 200)]);
  const derived = barsPattern.compute!(d, data) as readonly DrawingBar[];

  it('copies the source bars and places the first open at the third point', () => {
    expect(derived).toHaveLength(5);
    expect(derived[0]!.open).toBe(110);
    // Copy bar 2 (logical 32): low 111 + 90 = 201, high 114 + 90 = 204.
    expect(barsPattern.distance(d, view, 320, 400 - 202.5, derived)).toBe(0);
    expect(barsPattern.distance(d, view, 120, 400 - 113, derived)).toBeGreaterThan(6);
    expect(barsPattern.distance(d, view, -5000, -5000, derived)).toBeGreaterThan(20);
  });

  it('has a handle on each source end and on the copy, and moves only the copy as a whole', () => {
    expect(barsPattern.handles!(d, view, derived)).toEqual([
      { x: 100, y: 295 },
      { x: 140, y: 285 },
      { x: 300, y: 200 },
    ]);
    const shift = (a: Anchor): Anchor => ({ time: a.time + 5000, price: a.price + 10 });
    expect(barsPattern.moveBody!(d.points, shift)).toEqual([at(10, 105), at(14, 115), at(35, 210)]);
  });

  it('copies at most 500 bars and draws an empty source without errors', () => {
    const many = dataOf(rising(2000));
    const wide = drawingOf(barsPattern, [at(0, 100), at(1999, 100), at(10, 100)]);
    expect(barsPattern.compute!(wide, many) as readonly DrawingBar[]).toHaveLength(500);
    const empty = drawingOf(barsPattern, [at(100, 100), at(110, 100), at(120, 100)]);
    const none = barsPattern.compute!(empty, data) as readonly DrawingBar[];
    expect(none).toEqual([]);
    expect(() => texts(barsPattern, empty, none)).not.toThrow();
    expect(barsPattern.distance(empty, view, 1050, 300, none)).toBeCloseTo(0, 6);
  });
});

describe('projection', () => {
  // A(0, 100) → B(10, 150); projected from C(20, 130) to D(30, 180).
  const d = drawingOf(projection, [at(0, 100), at(10, 150), at(20, 130)]);

  it('repeats the first move from the third point', () => {
    expect(projectionTarget(d.points, view)).toEqual(at(30, 180));
    const all = joined(projection, d, undefined);
    expect(all).toContain('180.00');
    expect(all).toContain('+50.00 (+38.46%)');
    expect(all).toContain('10 bars');
  });

  it('is hit at the target and inside the projected box', () => {
    expect(projection.distance(d, view, 300, 220, undefined)).toBe(0);
    expect(projection.distance(d, view, 250, 245, undefined)).toBe(0);
    expect(projection.distance(d, view, 50, 275, undefined)).toBeLessThan(1); // on A–B
    expect(projection.distance(d, view, -5000, -5000, undefined)).toBeGreaterThan(20);
  });

  it('labels in the chart digits', () => {
    const local = joined(projection, d, undefined, { ...view, localizeDigits: PERSIAN });
    expect(local).toContain(PERSIAN('180.00'));
    expect(local).not.toMatch(/\d/);
  });
});

describe('forecast', () => {
  const run = (bars: Bar[], target: Anchor) => {
    const d = drawingOf(forecast, [at(10, 111), target]);
    const result = forecast.compute!(d, dataOf(bars));
    return { d, result, text: joined(forecast, d, result) };
  };

  it('is reached at the first bar that touches the target', () => {
    // Highs are 102 + i: 118 is touched at bar 16.
    const { result, text } = run(rising(40), at(20, 118));
    expect(result).toEqual({ status: 'reached', time: 16_000 });
    expect(text).toContain('118.00');
    expect(text).toContain('Reached');
  });

  it('is missed when the data passes its time without touching it, open before that', () => {
    expect(run(rising(40), at(20, 300)).result).toEqual({ status: 'missed', time: null });
    expect(run(rising(40), at(20, 300)).text).toContain('Missed');
    const open = run(rising(15), at(20, 300));
    expect(open.result).toEqual({ status: 'open', time: null });
    expect(open.text).not.toMatch(/Reached|Missed/);
    // A target below the start needs a low at or under it.
    expect(run(rising(40), at(20, 95)).result).toEqual({ status: 'missed', time: null });
  });

  it('uses the translated words and is hit on its line and at its target', () => {
    const { d, result } = run(rising(40), at(20, 118));
    const fa = { ...view, texts: resolveDrawingTexts({ reached: 'رسید' }) };
    expect(joined(forecast, d, result, fa)).toContain('رسید');
    expect(forecast.distance(d, view, 150, 400 - 114.5, result)).toBeLessThan(1);
    expect(forecast.distance(d, view, 200, 282, result)).toBe(0);
  });
});

describe('anchored VWAP', () => {
  const two: Bar[] = [
    { open: 10, high: 12, low: 8, close: 10, volume: 1 },
    { open: 20, high: 22, low: 18, close: 20, volume: 3 },
  ];

  it('weights the typical price by volume from the anchor bar on', () => {
    const d = drawingOf(anchoredVwap, [at(0, 50)]);
    const r = anchoredVwap.compute!(d, dataOf(two));
    expect(r.logical).toEqual([0, 1]);
    expect(r.vwap).toEqual([10, 17.5]);
    expect(r.deviation[1]).toBeCloseTo(Math.sqrt(18.75), 9);
    const noVolume = two.map((b) => ({ ...b, volume: Number.NaN }));
    expect(anchoredVwap.compute!(d, dataOf(noVolume)).vwap).toEqual([10, 15]);
    const later = drawingOf(anchoredVwap, [at(1, 50)]);
    expect(anchoredVwap.compute!(later, dataOf(two)).vwap).toEqual([20]);
  });

  it('puts its handle on the line, labels the last value and draws bands when asked', () => {
    const d = drawingOf(anchoredVwap, [at(0, 50)]);
    const r = anchoredVwap.compute!(d, dataOf(two));
    expect(anchoredVwap.handles!(d, view, r)).toEqual([{ x: 0, y: 390 }]);
    expect(anchoredVwap.distance(d, view, 10, 400 - 17.5, r)).toBeCloseTo(0, 6);
    expect(joined(anchoredVwap, d, r)).toContain('17.50');
    const upper = 400 - (17.5 + Math.sqrt(18.75));
    expect(anchoredVwap.distance(d, view, 10, upper, r)).toBeGreaterThan(2);
    const banded = drawingOf(anchoredVwap, [at(0, 50)], { levels: [{ value: 1, visible: true }] });
    expect(anchoredVwap.distance(banded, view, 10, upper, r)).toBeCloseTo(0, 6);
  });

  it('strokes the line and each visible band', () => {
    const banded = drawingOf(anchoredVwap, [at(0, 50)], { levels: [{ value: 1, visible: true }] });
    const r = anchoredVwap.compute!(banded, dataOf(two));
    const ctx = createFakeContext({} as HTMLCanvasElement);
    let strokes = 0;
    const original = ctx.stroke.bind(ctx);
    ctx.stroke = ((...args: Parameters<typeof ctx.stroke>) => {
      strokes++;
      return original(...args);
    }) as typeof ctx.stroke;
    anchoredVwap.draw(ctx, banded, view, { selected: false, hovered: false }, r);
    expect(strokes).toBe(3);
  });
});

describe('labels near the right edge', () => {
  /** Right edge of every drawn text (the fake context measures 6 px per character). */
  const rightEdges = (tool: DrawingToolDefinition, d: Drawing, derived: unknown, v: DrawingView) =>
    texts(tool, d, derived, v).map((t) =>
      t.textAlign === 'right' || t.textAlign === 'end' ? t.x : t.x + t.text.length * 6,
    );

  it('keep the anchored VWAP, forecast and projection labels inside the pane', () => {
    const narrow = { ...view, width: 300 };
    const vwap = drawingOf(anchoredVwap, [at(0, 50)]);
    const bars = rising(30);
    const r = anchoredVwap.compute!(vwap, dataOf(bars));
    for (const x of rightEdges(anchoredVwap, vwap, r, narrow)) expect(x).toBeLessThanOrEqual(300);
    const f = drawingOf(forecast, [at(10, 111), at(29, 150)]);
    const result = forecast.compute!(f, dataOf(bars));
    for (const x of rightEdges(forecast, f, result, narrow)) expect(x).toBeLessThanOrEqual(300);
    const p = drawingOf(projection, [at(0, 100), at(10, 150), at(19, 120)]);
    for (const x of rightEdges(projection, p, undefined, narrow))
      expect(x).toBeLessThanOrEqual(300);
  });
});

describe('anchored volume profile', () => {
  it('profiles every bar from the anchor to the last one', () => {
    const data = dataOf(rising(30));
    const d = drawingOf(anchoredVolumeProfile, [at(10, 0)]);
    const r = anchoredVolumeProfile.compute!(d, data) as {
      profile: ReturnType<typeof rangeVolumeProfile>;
      end: number;
    };
    expect(r.profile).toEqual(rangeVolumeProfile(data.bars(10_000, 29_000)));
    expect(r.end).toBe(29_000);
    const p = r.profile!;
    const mid = 400 - (p.low + p.high) / 2;
    expect(anchoredVolumeProfile.handles!(d, view, r)).toEqual([{ x: 100, y: mid }]);
    expect(anchoredVolumeProfile.distance(d, view, 200, mid, r)).toBe(0);
    expect(anchoredVolumeProfile.distance(d, view, -5000, -5000, r)).toBeGreaterThan(20);
  });
});
