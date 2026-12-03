// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeContext, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { sparklinePoints } from './sparkline-geometry.js';
import { createSparkline, drawSparkline } from './sparkline.js';
import type { Sparkline, SparklineHover } from './sparkline.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const views: Sparkline[] = [];

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  container.remove();
  restore();
});

// SIMULATED daily closes from 1 January 2024 (UTC).
const DAY = 86_400_000;
const START = Date.UTC(2024, 0, 1);
const closes = [100, 102, 101, 104, 103, 106];
const points = closes.map((value, i) => ({ time: START + i * DAY, value }));
const bars = closes.map((close, i) => ({
  time: START + i * DAY,
  open: close - 1,
  high: close + 2,
  low: close - 3,
  close,
  volume: 1500 + i,
}));

/** A fake 2D context whose drawing calls are recorded (the fake is a proxy: assign the methods). */
function recordingContext() {
  const ctx = createFakeContext(document.createElement('canvas'));
  const calls: { name: string; args: unknown[]; fill?: unknown; stroke?: unknown }[] = [];
  for (const name of [
    'moveTo',
    'lineTo',
    'bezierCurveTo',
    'fillRect',
    'arc',
    'clip',
    'stroke',
    'fill',
    'rect',
  ]) {
    (ctx as unknown as Record<string, unknown>)[name] = (...args: unknown[]) =>
      calls.push({ name, args, fill: ctx.fillStyle, stroke: ctx.strokeStyle });
  }
  const of = (name: string) => calls.filter((c) => c.name === name);
  return { ctx, calls, of };
}

function make(options: Parameters<typeof createSparkline>[1]) {
  const view = createSparkline(container, { width: 200, height: 40, timeZone: 'UTC', ...options });
  views.push(view);
  view.render();
  return view;
}

const overlayOf = (view: Sparkline) =>
  view.element().querySelector<HTMLCanvasElement>('canvas[data-layer="overlay"]')!;
const pointer = (view: Sparkline, type: string, x: number, y = 20) =>
  overlayOf(view).dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
const tooltip = () => document.body.querySelector<HTMLElement>('.mc-sparkline-tooltip');
const key = (view: Sparkline, k: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

describe('sparkline geometry', () => {
  it('keeps each point with its data index, time, value and bar', () => {
    const g = sparklinePoints(bars, { width: 100, height: 20, padding: 0 });
    expect(g.items).toHaveLength(6);
    expect(g.items[1]).toMatchObject({ index: 1, time: START + DAY, value: 102, x: 20 });
    expect(g.items[1]!.bar).toEqual(bars[1]);
    expect(g.items[2]!.bar?.volume).toBe(1502);
    expect(g.highIndex).toBe(5);
    expect(g.lowIndex).toBe(0);
    // Nearest point by x, for hovering.
    expect(g.nearest(29)).toBe(1);
    expect(g.nearest(31)).toBe(2);
    expect(g.nearest(-50)).toBe(0);
    expect(g.nearest(500)).toBe(5);
    expect(g.valueToY(g.yToValue(7))).toBeCloseTo(7, 9);
  });

  it('can include the highs and lows of bars in the vertical range', () => {
    const closeOnly = sparklinePoints(bars, { width: 100, height: 20, padding: 0 });
    const highLow = sparklinePoints(bars, { width: 100, height: 20, padding: 0, range: 'highLow' });
    expect(closeOnly.valueToY(106)).toBe(0);
    expect(highLow.valueToY(108)).toBe(0);
    expect(highLow.valueToY(97)).toBe(20);
  });

  it('has no nearest point without data', () => {
    expect(sparklinePoints([], { width: 10, height: 10 }).nearest(5)).toBe(-1);
  });
});

describe('drawSparkline styles', () => {
  const rect = { x: 0, y: 0, width: 100, height: 20 };

  it('draws a smooth curve through the points', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, closes, rect, { curve: 'smooth', fill: false, markers: [] });
    expect(of('bezierCurveTo')).toHaveLength(closes.length - 1);
    // The curve passes through the last point.
    const last = of('bezierCurveTo').at(-1)!.args;
    expect(last.slice(4)).toEqual([98, 2]);
  });

  it('draws steps with a horizontal then a vertical segment per point', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, closes, rect, { curve: 'step', fill: false, markers: [] });
    expect(of('lineTo')).toHaveLength((closes.length - 1) * 2);
  });

  it('draws columns coloured by the move from the previous value', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, closes, rect, { type: 'columns', markers: [] });
    const columns = of('fillRect');
    expect(columns).toHaveLength(closes.length);
    // 100 (first: up), 102 up, 101 down, 104 up, 103 down, 106 up.
    expect(columns.map((c) => c.fill)).toEqual([
      '#26a69a',
      '#26a69a',
      '#ef5350',
      '#26a69a',
      '#ef5350',
      '#26a69a',
    ]);
  });

  it('draws mini candles from bars (wick and body each)', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, bars, rect, { type: 'candles', markers: [] });
    expect(of('fillRect')).toHaveLength(bars.length * 2);
  });

  it('draws win/loss bars of equal height above or below the middle', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, closes, rect, { type: 'winloss', markers: [] });
    const cells = of('fillRect');
    // One per change: 5 changes.
    expect(cells).toHaveLength(5);
    expect(new Set(cells.map((c) => c.args[3]))).toEqual(new Set([cells[0]!.args[3]]));
    expect(cells[0]!.args[1]).toBeLessThan(cells[1]!.args[1] as number);
  });

  it('colours the line above and below the baseline differently', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(ctx, closes, rect, {
      colorMode: 'baseline',
      baseline: 103,
      fill: false,
      markers: [],
    });
    expect(of('clip')).toHaveLength(2);
    const strokes = of('stroke').map((c) => c.stroke);
    expect(strokes).toContain('#26a69a');
    expect(strokes).toContain('#ef5350');
  });

  it('marks the high, the low and the last value, with labels when asked', () => {
    const { ctx, of } = recordingContext();
    drawSparkline(
      ctx,
      closes,
      { x: 0, y: 0, width: 160, height: 40 },
      {
        markers: ['high', 'low', 'last'],
        markerLabels: true,
        fill: false,
      },
    );
    expect(of('arc')).toHaveLength(3);
    expect(drawnTexts(ctx).map((t) => t.text)).toEqual(['106.00', '100.00']);
  });
});

describe('interactive sparkline', () => {
  it('follows the pointer: hover event, crosshair and a floating tooltip with date, price and change', () => {
    const view = make({ data: points, label: 'SYN.A' });
    const hovers: (SparklineHover | null)[] = [];
    view.on('hover', (e) => hovers.push(e.point));
    pointer(view, 'pointermove', 79);
    const hovered = hovers.at(-1)!;
    expect(hovered).toMatchObject({ index: 2, value: 101, time: START + 2 * DAY });
    expect(hovered.change).toBeCloseTo(1, 9);
    expect(view.hoverIndex()).toBe(2);
    const tip = tooltip()!;
    expect(tip.style.display).toBe('block');
    expect([...tip.children].map((c) => c.textContent)).toEqual([
      'Jan 3, 2024',
      '101.00',
      '+1.00 (+1.00%)',
    ]);
    expect(tip.getAttribute('aria-hidden')).toBe('true');
    pointer(view, 'pointerleave', 0);
    expect(hovers.at(-1)).toBeNull();
    expect(view.hoverIndex()).toBe(-1);
    expect(tip.style.display).toBe('none');
  });

  it('shows OHLC and volume for bars, and custom tooltip lines', () => {
    const view = make({ data: bars });
    pointer(view, 'pointermove', 199);
    expect([...tooltip()!.children].map((c) => c.textContent)).toEqual([
      'Jan 6, 2024',
      '106.00',
      '+6.00 (+6.00%)',
      'O 105.00  H 108.00  L 103.00  C 106.00',
      'Vol 1.5K',
    ]);
    view.applyOptions({ tooltipFormat: (p) => [`#${p.index}`, `${p.value}`] });
    pointer(view, 'pointermove', 0);
    expect([...tooltip()!.children].map((c) => c.textContent)).toEqual(['#0', '100']);
  });

  it('shows the hovered value in the value label while scrubbing', () => {
    const view = make({ data: points, valueLabel: true });
    const ctx = view
      .element()
      .querySelector<HTMLCanvasElement>('canvas[data-layer="overlay"]')!
      .getContext('2d')!;
    expect(drawnTexts(ctx).at(-1)!.text).toBe('106.00');
    pointer(view, 'pointermove', 0);
    expect(drawnTexts(ctx).at(-1)!.text).toBe('100.00');
  });

  it('keeps scrubbing across data updates and reports the updated point', () => {
    const view = make({ data: points });
    const hovers: (SparklineHover | null)[] = [];
    view.on('hover', (e) => hovers.push(e.point));
    pointer(view, 'pointermove', 79);
    // New data (a realtime update of the last point): the scrub stays on index 2 with its new value.
    view.setData(points.map((p, i) => (i === 2 ? { ...p, value: 150 } : p)));
    view.render();
    expect(view.hoverIndex()).toBe(2);
    expect(hovers.at(-1)).toMatchObject({ index: 2, value: 150 });
    // Fewer points than the scrubbed index: the scrub ends, and the application is told.
    view.setData(points.slice(0, 2));
    view.render();
    expect(view.hoverIndex()).toBe(-1);
    expect(hovers.at(-1)).toBeNull();
  });

  it('selects the hovered point on click', () => {
    const view = make({ data: points });
    const select = vi.fn();
    view.on('select', select);
    pointer(view, 'pointermove', 40);
    overlayOf(view).dispatchEvent(
      new MouseEvent('click', { clientX: 40, clientY: 20, bubbles: true }),
    );
    expect(select).toHaveBeenCalledWith({
      point: expect.objectContaining({ index: 1, value: 102 }),
    });
  });

  it('can be focused and scrubbed with the keyboard, announcing each point', () => {
    const view = make({ data: points, focusable: true, label: 'SYN.A' });
    const root = view.element();
    expect(root.tabIndex).toBe(0);
    root.focus();
    key(view, 'End');
    expect(view.hoverIndex()).toBe(5);
    key(view, 'ArrowLeft');
    expect(view.hoverIndex()).toBe(4);
    const live = root.querySelector('[aria-live]')!;
    expect(live.textContent).toBe('Jan 5, 2024, 103.00, +3.00 (+3.00%)');
    key(view, 'Home');
    expect(view.hoverIndex()).toBe(0);
    key(view, 'Escape');
    expect(view.hoverIndex()).toBe(-1);
  });

  it('stays out of the tab order and still describes itself by default', () => {
    const view = make({ data: points, label: 'SYN.A' });
    expect(view.element().hasAttribute('tabindex')).toBe(false);
    expect(view.element().getAttribute('role')).toBe('img');
    expect(view.element().getAttribute('aria-label')).toBe(
      'SYN.A: up +6.00%, low 100.00, high 106.00',
    );
  });

  it('formats the tooltip in the language, with its digits and direction', () => {
    const view = make({ data: points, locale: 'fa', nativeDigits: true });
    pointer(view, 'pointermove', 0);
    const tip = tooltip()!;
    expect(tip.dir).toBe('rtl');
    expect(tip.children[1]!.textContent).toBe('۱۰۰٫۰۰');
    expect(tip.children[0]!.textContent).toMatch(/[۰-۹]/);
    // Gregorian dates, like the chart axes, unless a calendar is chosen.
    expect(tip.children[0]!.textContent).toContain('۲۰۲۴');
    view.applyOptions({ calendar: 'persian' });
    pointer(view, 'pointermove', 50);
    expect(tooltip()!.children[0]!.textContent).toContain('۱۴۰۲');
  });

  it('can turn interaction off, and removes its tooltip when destroyed', () => {
    const still = make({ data: points, interactive: false });
    pointer(still, 'pointermove', 50);
    expect(still.hoverIndex()).toBe(-1);
    const view = make({ data: points });
    pointer(view, 'pointermove', 50);
    expect(tooltip()).not.toBeNull();
    view.destroy();
    still.destroy();
    expect(tooltip()).toBeNull();
  });

  it('is transparent by default (it sits on tables and cards) and can fill a background', () => {
    const proto = HTMLCanvasElement.prototype;
    const original = proto.getContext;
    const requested: unknown[] = [];
    proto.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      requested.push(args[1]);
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof proto.getContext;
    try {
      const view = make({ data: points });
      expect(requested).toHaveLength(2);
      for (const options of requested) expect(options).toMatchObject({ alpha: true });
      const ctx = view
        .element()
        .querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!
        .getContext('2d')!;
      const fills: unknown[] = [];
      Object.assign(ctx, { fillRect: () => fills.push(ctx.fillStyle) });
      view.applyOptions({ background: '#123456' });
      view.render();
      expect(fills[0]).toBe('#123456');
    } finally {
      proto.getContext = original;
    }
  });

  it('finishes its entry animation on render', () => {
    const view = make({ data: points, animate: true });
    expect(view.progress()).toBe(1);
  });
});
