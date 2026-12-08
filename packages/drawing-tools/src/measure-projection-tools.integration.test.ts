// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import {
  HOUR,
  clearDrawnTexts,
  drawnTexts,
  generateBars,
  installCanvasMock,
} from '@market-chart/testing';
import { DrawingManager, RULER_TOOL } from './manager.js';
import type { Measurement } from './manager.js';

const NEW_TOOLS = [
  'bars-pattern',
  'projection',
  'forecast',
  'anchored-vwap',
  'anchored-volume-profile',
] as const;

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 17 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 500 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  chart.timeScale().setVisibleLogicalRange({ from: 100, to: 199 });
  chart.render();
  manager = new DrawingManager(chart);
});

afterEach(() => {
  manager.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

const overlay = (): HTMLElement => chart.element().querySelector('canvas[data-layer="overlay"]')!;
const layerContext = (layer: 'main' | 'overlay') =>
  chart
    .element()
    .querySelector<HTMLCanvasElement>(`canvas[data-layer="${layer}"]`)!
    .getContext('2d')!;

function at(bar: number, price: number): { x: number; y: number } {
  return { x: chart.timeScale().logicalToCoordinate(bar), y: candles.priceToCoordinate(price)! };
}

function pointer(
  type: string,
  p: { x: number; y: number },
  options: { pointerType?: string; shiftKey?: boolean } = {},
): void {
  const el = overlay();
  const rect = el.getBoundingClientRect();
  const Ctor = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      clientX: rect.left + p.x,
      clientY: rect.top + p.y,
      bubbles: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 4,
      pointerType: options.pointerType ?? 'mouse',
      shiftKey: options.shiftKey ?? false,
    } as MouseEventInit),
  );
}

function drag(
  from: { x: number; y: number },
  to: { x: number; y: number },
  options: { pointerType?: string; shiftKey?: boolean } = {},
): void {
  pointer('pointerdown', from, options);
  pointer('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, options);
  pointer('pointermove', to, options);
  pointer('pointerup', to, options);
}

function tap(p: { x: number; y: number }, pointerType = 'mouse'): void {
  pointer('pointerdown', p, { pointerType });
  pointer('pointerup', p, { pointerType });
}

function key(k: string): void {
  overlay().dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
  );
}

const mid = (bar: number) => (bars[bar]!.high + bars[bar]!.low) / 2;
const anchor = (bar: number, price = mid(bar)) => ({ time: bars[bar]!.time, price });
const placements = () => [at(150, mid(150)), at(160, mid(160)), at(175, mid(170))];
const pointsFor = (type: string) =>
  ({
    'bars-pattern': [anchor(120), anchor(130), anchor(170)],
    projection: [anchor(150), anchor(160), anchor(170)],
    forecast: [anchor(150), anchor(190)],
    'anchored-vwap': [anchor(150)],
    'anchored-volume-profile': [anchor(150)],
  })[type]!;

describe('measure and projection batch in the manager', () => {
  for (const type of NEW_TOOLS) {
    for (const pointerType of ['mouse', 'touch']) {
      it(`${type}: placed with ${pointerType}, undone and redone`, () => {
        manager.setActiveTool(type);
        const tool = manager.tools().find((t) => t.type === type)!;
        for (const p of placements().slice(0, tool.points)) tap(p, pointerType);
        const [d] = manager.list();
        expect(d?.type).toBe(type);
        expect(d!.points).toHaveLength(tool.points);
        manager.undo();
        expect(manager.list()).toHaveLength(0);
        manager.redo();
        expect(manager.list()[0]!.id).toBe(d!.id);
      });
    }
  }

  it('round-trips all five through serialize and load', () => {
    for (const type of NEW_TOOLS) manager.add({ type, points: pointsFor(type) });
    const saved = JSON.parse(JSON.stringify(manager.serialize()));
    const other = new DrawingManager(chart);
    try {
      const result = other.load(saved);
      expect(result.errors).toEqual([]);
      expect(result.loaded).toBe(NEW_TOOLS.length);
      expect(other.serialize()).toEqual(saved);
    } finally {
      other.destroy();
    }
  });

  it('moves only the copy of a bars pattern when its body is dragged', () => {
    const d = manager.add({ type: 'bars-pattern', points: pointsFor('bars-pattern') });
    manager.select([d.id]);
    chart.render();
    // Copy bar 4 sits at logical 174; its prices are the source bar 124 shifted to the third point.
    const shift = d.points[2]!.price - bars[120]!.open;
    const start = at(174, mid(124) + shift);
    const barWidth = at(175, 0).x - at(174, 0).x;
    drag(start, { x: start.x + 5 * barWidth, y: start.y });
    const moved = manager.get(d.id)!.points;
    expect(moved[0]).toEqual(d.points[0]);
    expect(moved[1]).toEqual(d.points[1]);
    expect(moved[2]!.time).toBe(bars[175]!.time);
    manager.undo();
    expect(manager.get(d.id)!.points).toEqual(d.points);
  });

  it('pastes a bars pattern as a new copy of the same source', () => {
    const d = manager.add({ type: 'bars-pattern', points: pointsFor('bars-pattern') });
    manager.copy([d.id]);
    const [copy] = manager.paste();
    expect(copy!.points.slice(0, 2)).toEqual(d.points.slice(0, 2));
    expect(copy!.points[2]!.time).toBe(bars[175]!.time);
  });

  it('follows new bars: the anchored VWAP label and a forecast reaching its target', () => {
    const vwap = manager.add({ type: 'anchored-vwap', points: [anchor(190)] });
    const last = bars[bars.length - 1]!;
    const target = last.close * 1.05;
    manager.add({
      type: 'forecast',
      points: [
        { time: last.time, price: last.close },
        { time: last.time + 10 * HOUR, price: target },
      ],
    });
    const ctx = layerContext('main');
    const expected = (list: typeof bars) => {
      let pv = 0;
      let v = 0;
      for (const b of list.slice(190)) {
        pv += ((b.high + b.low + b.close) / 3) * b.volume!;
        v += b.volume!;
      }
      return (pv / v).toFixed(2);
    };
    clearDrawnTexts(ctx);
    chart.render();
    let drawn = drawnTexts(ctx).map((t) => t.text);
    expect(drawn).toContain(expected(bars));
    expect(drawn.join('|')).not.toMatch(/Reached|Missed/);
    const next = {
      time: last.time + HOUR,
      open: last.close,
      high: target + 1,
      low: last.close - 1,
      close: target,
      volume: 5000,
    };
    candles.update(next);
    clearDrawnTexts(ctx);
    chart.render();
    drawn = drawnTexts(ctx).map((t) => t.text);
    expect(drawn).toContain(expected([...bars, next]));
    expect(drawn.join('|')).toContain('Reached');
    expect(manager.get(vwap.id)).toBeDefined();
  });

  it('hit-tests the anchored VWAP on its line', () => {
    const d = manager.add({ type: 'anchored-vwap', points: [anchor(150)] });
    chart.render();
    const b = bars[150]!;
    const p = at(150, (b.high + b.low + b.close) / 3);
    expect(manager.drawingAt({ pane: 0, paneX: p.x, paneY: p.y })?.drawing.id).toBe(d.id);
  });
});

describe('the measure ruler', () => {
  it('measures with Shift+drag on empty chart space, without a drawing or panning', () => {
    const events: (Measurement | null)[] = [];
    manager.on('measure', ({ measurement }) => events.push(measurement));
    const range = chart.timeScale().getVisibleLogicalRange();
    const from = at(150, mid(150));
    const to = at(160, mid(160));
    pointer('pointerdown', from, { shiftKey: true });
    pointer('pointermove', to, { shiftKey: true });
    const ctx = layerContext('overlay');
    clearDrawnTexts(ctx);
    chart.render();
    expect(
      drawnTexts(ctx)
        .map((t) => t.text)
        .join('|'),
    ).toContain('10 bars');
    pointer('pointerup', to, { shiftKey: true });
    const m = manager.measurement()!;
    expect(m.bars).toBe(10);
    expect(m.from.time).toBe(bars[150]!.time);
    expect(m.to.time).toBe(bars[160]!.time);
    expect(m.change).toBeCloseTo(m.to.price - m.from.price, 9);
    expect(m.percent).toBeCloseTo(((m.to.price - m.from.price) / m.from.price) * 100, 9);
    expect(m.duration).toBe(10 * HOUR);
    expect(manager.list()).toHaveLength(0);
    expect(manager.canUndo()).toBe(false);
    expect(chart.timeScale().getVisibleLogicalRange()).toEqual(range);
    expect(events.at(-1)).toEqual(m);
    // It stays until the next press, or Escape.
    tap(at(120, mid(120)));
    expect(manager.measurement()).toBeNull();
    expect(events.at(-1)).toBeNull();
    drag(from, to, { shiftKey: true });
    expect(manager.measurement()).not.toBeNull();
    key('Escape');
    expect(manager.measurement()).toBeNull();
  });

  it('keeps Shift+click on a drawing for the selection', () => {
    const d = manager.add({ type: 'trend-line', points: [anchor(150), anchor(160)] });
    chart.render();
    tap(at(150, mid(150)));
    pointer('pointerdown', at(155, (mid(150) + mid(160)) / 2), { shiftKey: true });
    pointer('pointerup', at(155, (mid(150) + mid(160)) / 2), { shiftKey: true });
    expect(manager.measurement()).toBeNull();
    expect(manager.selection()).not.toContain(d.id);
  });

  it('measures by touch with the ruler tool, snapping with the magnet, then returns to the cursor', () => {
    const changes = vi.fn();
    manager.on('toolChange', changes);
    manager.setMagnet('strong');
    manager.setActiveTool(RULER_TOOL);
    expect(manager.activeTool()).toBe(RULER_TOOL);
    drag(at(150, mid(150)), at(155, mid(155)), { pointerType: 'touch' });
    const m = manager.measurement()!;
    expect(m.bars).toBe(5);
    const b = bars[155]!;
    expect([b.open, b.high, b.low, b.close]).toContain(m.to.price);
    expect(manager.activeTool()).toBeNull();
    expect(manager.list()).toHaveLength(0);
    manager.setActiveTool('trend-line');
    expect(manager.measurement()).toBeNull();
  });
});
