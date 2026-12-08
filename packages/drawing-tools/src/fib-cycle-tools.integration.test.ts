// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import {
  HOUR,
  clearDrawnTexts,
  drawnTexts,
  generateBars,
  installCanvasMock,
} from '@market-chart/testing';
import { DrawingManager } from './manager.js';

const NEW_TOOLS = [
  'speed-resistance-fan',
  'speed-resistance-arcs',
  'fib-circles',
  'fib-spiral',
  'fib-trend-time',
  'time-cycles',
  'sine-line',
] as const;

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 9 });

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
const mainContext = () =>
  chart.element().querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!;

function at(bar: number, price: number): { x: number; y: number } {
  return { x: chart.timeScale().logicalToCoordinate(bar), y: candles.priceToCoordinate(price)! };
}

function pointer(type: string, p: { x: number; y: number }, pointerType = 'mouse'): void {
  const el = overlay();
  const rect = el.getBoundingClientRect();
  const Ctor = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      clientX: rect.left + p.x,
      clientY: rect.top + p.y,
      bubbles: true,
      button: 0,
      pointerId: 5,
      pointerType,
    } as MouseEventInit),
  );
}

function tap(p: { x: number; y: number }, pointerType = 'mouse'): void {
  pointer('pointerdown', p, pointerType);
  pointer('pointerup', p, pointerType);
}

const mid = (bar: number) => (bars[bar]!.high + bars[bar]!.low) / 2;
const placements = () =>
  [120, 135, 150].map((b) => (b === 135 ? at(b, mid(b) * 1.01) : at(b, mid(b))));

describe('fibonacci and cycles batch in the manager', () => {
  for (const type of NEW_TOOLS) {
    for (const pointerType of ['mouse', 'touch']) {
      it(`${type}: placed with ${pointerType} clicks, then undone and redone`, () => {
        manager.setActiveTool(type);
        const tool = manager.tools().find((t) => t.type === type)!;
        for (const p of placements().slice(0, tool.points)) {
          pointer('pointermove', p, pointerType);
          tap(p, pointerType);
        }
        const [d] = manager.list();
        expect(d?.type).toBe(type);
        expect(d!.points).toHaveLength(tool.points);
        expect(d!.points[0]!.time).toBe(bars[120]!.time);
        manager.undo();
        expect(manager.list()).toHaveLength(0);
        manager.redo();
        expect(manager.list()[0]!.id).toBe(d!.id);
      });
    }
  }

  it('hit-tests each new tool at its first point', () => {
    for (const type of NEW_TOOLS) {
      const tool = manager.tools().find((t) => t.type === type)!;
      const d = manager.add({
        type,
        points: [120, 135, 150].slice(0, tool.points).map((b) => ({
          time: bars[b]!.time,
          price: mid(b),
        })),
      });
      chart.render();
      const first = at(120, mid(120));
      expect(manager.drawingAt({ pane: 0, paneX: first.x, paneY: first.y })?.drawing.id, type).toBe(
        d.id,
      );
      manager.remove(d.id);
    }
  });

  it('snaps every new tool to OHLC with the strong magnet', () => {
    manager.setMagnet('strong');
    for (const type of NEW_TOOLS) {
      manager.setActiveTool(type);
      const tool = manager.tools().find((t) => t.type === type)!;
      for (const p of placements().slice(0, tool.points)) tap(p);
    }
    for (const d of manager.list()) {
      const bar = bars.find((b) => b.time === d.points[0]!.time)!;
      expect([bar.open, bar.high, bar.low, bar.close]).toContain(d.points[0]!.price);
    }
    expect(manager.list()).toHaveLength(NEW_TOOLS.length);
  });

  it('round-trips through serialize and load, hidden levels included', () => {
    for (const type of NEW_TOOLS) {
      const tool = manager.tools().find((t) => t.type === type)!;
      const levels = tool.defaultStyle?.levels?.map((l, i) =>
        i === 1 ? { ...l, visible: false } : l,
      );
      manager.add({
        type,
        points: [120, 135, 150].slice(0, tool.points).map((b) => ({
          time: bars[b]!.time,
          price: mid(b),
        })),
        style: { lineColor: '#ff9800', ...(levels ? { levels } : {}) },
      });
    }
    const saved = JSON.parse(JSON.stringify(manager.serialize()));
    manager.clear();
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

  it('draws level labels with the chart locale digits', () => {
    manager.add({
      type: 'fib-trend-time',
      points: [120, 130, 140].map((b) => ({ time: bars[b]!.time, price: mid(b) })),
    });
    const ctx = mainContext();
    clearDrawnTexts(ctx);
    chart.render();
    expect(drawnTexts(ctx).map((t) => t.text)).toContain('4.236');
    chart.applyOptions({ localization: { locale: 'fa-IR', localizeNumbers: true } });
    clearDrawnTexts(ctx);
    chart.render();
    const persian = String.fromCodePoint(0x6f4, 0x66b, 0x6f2, 0x6f3, 0x6f6); // 4.236
    expect(drawnTexts(ctx).map((t) => t.text)).toContain(persian);
  });
});
