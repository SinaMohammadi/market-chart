// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, CrosshairMoveEvent } from '@market-chart/core';
import { HOUR, generateBars } from '../synthetic.js';

/**
 * Core support for the context menus of `@market-chart/ui`: the draw order of the series in a pane
 * ("bring forward", "send back") and a vertical cursor line locked at a time.
 */

/** Records every `strokeStyle` set on the chart's canvases, in order. */
function recordStrokes(): { readonly log: string[]; restore(): void } {
  const proto = HTMLCanvasElement.prototype;
  const original = proto.getContext;
  const log: string[] = [];
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  proto.getContext = function getContext(this: HTMLCanvasElement, type: string) {
    if (type !== '2d') return null;
    let context = contexts.get(this);
    if (context) return context;
    const state: Record<string | symbol, unknown> = {
      canvas: this,
      direction: 'inherit',
      font: '10px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      textAlign: 'start',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
    };
    const special: Record<string, (...args: unknown[]) => unknown> = {
      measureText: (text) => ({ width: String(text).length * 6 }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      getLineDash: () => [],
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    };
    context = new Proxy(state, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key === 'string' && key in special) return special[key];
        return () => undefined;
      },
      set(target, key, value) {
        if (key === 'strokeStyle') log.push(String(value));
        target[key] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    contexts.set(this, context);
    return context;
  } as typeof proto.getContext;
  return {
    log,
    restore: () => {
      proto.getContext = original;
    },
  };
}

let strokes: ReturnType<typeof recordStrokes>;
let container: HTMLDivElement;
const charts: ChartApi[] = [];

beforeEach(() => {
  strokes = recordStrokes();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  for (const chart of charts.splice(0)) if (!chart.destroyed) chart.destroy();
  container.remove();
  strokes.restore();
});

// SIMULATED hourly bars.
const bars = generateBars({ count: 120, interval: HOUR, seed: 5, startPrice: 900 });
const line = (shift: number) => bars.map((b) => ({ time: b.time, value: b.close + shift }));

function make(): ChartApi {
  const chart = createChart(container, { autoSize: false, width: 640, height: 360 });
  charts.push(chart);
  return chart;
}

/** Order in which the given colours are first stroked in the next frame. */
function strokeOrder(chart: ChartApi, colours: readonly string[]): string[] {
  strokes.log.length = 0;
  chart.render();
  const seen: string[] = [];
  for (const colour of strokes.log)
    if (colours.includes(colour) && !seen.includes(colour)) seen.push(colour);
  return seen;
}

describe('series draw order', () => {
  it('lists the series of a pane back to front and moves one to another place', () => {
    const chart = make();
    const a = chart.addSeries('line', { color: '#aa0000' });
    const b = chart.addSeries('line', { color: '#00aa00' });
    const c = chart.addSeries('line', { color: '#0000aa' });
    const other = chart.addSeries('line', { color: '#777777', pane: 1 });
    a.setData(line(0));
    b.setData(line(5));
    c.setData(line(10));
    other.setData(line(0));
    const colours = ['#aa0000', '#00aa00', '#0000aa'];

    expect(chart.paneSeries(0)).toEqual([a, b, c]);
    expect(chart.paneSeries(1)).toEqual([other]);
    expect(strokeOrder(chart, colours)).toEqual(colours);

    // Bring to the front: drawn last.
    chart.moveSeries(a, 2);
    expect(chart.paneSeries(0)).toEqual([b, c, a]);
    expect(strokeOrder(chart, colours)).toEqual(['#00aa00', '#0000aa', '#aa0000']);
    // Send one step back; indexes outside the pane are clamped.
    chart.moveSeries(a, 1);
    expect(chart.paneSeries(0)).toEqual([b, a, c]);
    chart.moveSeries(c, -5);
    expect(chart.paneSeries(0)).toEqual([c, b, a]);
    chart.moveSeries(c, 99);
    expect(chart.paneSeries(0)).toEqual([b, a, c]);
    // The list of all series keeps the order they were added in.
    expect(chart.series()).toEqual([a, b, c, other]);
    expect(chart.paneSeries(7)).toEqual([]);
    expect(() => chart.moveSeries(a, Number.NaN)).toThrow();
  });

  it('asks for no frame when the series is already in that place', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = [g['requestAnimationFrame'], g['cancelAnimationFrame']];
    let requested = 0;
    g['requestAnimationFrame'] = () => ++requested;
    g['cancelAnimationFrame'] = () => undefined;
    try {
      const chart = make();
      const a = chart.addSeries('line');
      a.setData(line(0));
      chart.addSeries('line').setData(line(3));
      chart.render();
      requested = 0;
      chart.moveSeries(a, 0);
      expect(requested).toBe(0);
      chart.moveSeries(a, 1);
      expect(requested).toBe(1);
      // Locking the vertical line at the time it is already locked at: no frame either.
      chart.render();
      chart.lockCrosshairTime(bars[50]!.time);
      chart.render();
      requested = 0;
      chart.lockCrosshairTime(bars[50]!.time);
      expect(requested).toBe(0);
    } finally {
      [g['requestAnimationFrame'], g['cancelAnimationFrame']] = saved;
    }
  });
});

describe('locked vertical cursor line', () => {
  it('is off by default, keeps the line at a time while the pointer moves, and unlocks', () => {
    const chart = make();
    chart.addSeries('candlestick').setData(bars);
    chart.render();
    expect(chart.lockedCrosshairTime()).toBeNull();

    const events: CrosshairMoveEvent[] = [];
    chart.on('crosshairMove', (e) => events.push(e));
    const at = bars[60]!.time;
    chart.lockCrosshairTime(at);
    chart.render();
    expect(chart.lockedCrosshairTime()).toBe(at);
    // Shown without a pointer, at the locked bar.
    expect(events.at(-1)?.time).toBe(at);

    // The pointer moves to another bar: the time stays, the price follows the pointer.
    chart.setCrosshairPosition(bars[110]!.time, bars[110]!.close);
    chart.render();
    expect(events.at(-1)?.time).toBe(at);
    expect(events.at(-1)?.price).not.toBeNull();

    // The pointer leaves: the locked line stays.
    chart.clearCrosshair();
    chart.render();
    expect(events.at(-1)?.time).toBe(at);

    chart.lockCrosshairTime(null);
    chart.render();
    expect(chart.lockedCrosshairTime()).toBeNull();
    expect(events.at(-1)?.time).toBeNull();
  });

  it('refuses a time that is not a number', () => {
    const chart = make();
    expect(() => chart.lockCrosshairTime(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => chart.lockCrosshairTime('x' as unknown as number)).toThrow();
  });
});
