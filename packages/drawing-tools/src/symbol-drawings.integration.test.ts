// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { DrawingManager } from './manager.js';
import { SymbolDrawings, createSymbolDrawings } from './symbol-drawings.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
let store: SymbolDrawings;
const bars = generateBars({ count: 100, interval: HOUR, seed: 5 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 500 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  chart.render();
  manager = new DrawingManager(chart);
  store = createSymbolDrawings(manager);
});

afterEach(() => {
  store.destroy();
  manager.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

const anchor = (bar: number) => ({ time: bars[bar]!.time, price: bars[bar]!.close });
const line = (from: number, to: number) =>
  manager.add({ type: 'trend-line', points: [anchor(from), anchor(to)] });

describe('drawings per symbol', () => {
  it('keeps each symbol its own drawings and starts the history again on a switch', () => {
    const changes: unknown[] = [];
    store.on('change', (e) => changes.push(e));
    store.setSymbol('AAA');
    expect(store.symbol()).toBe('AAA');
    const a = line(10, 20);
    manager.select([a.id]);
    store.setSymbol('BBB');
    expect(manager.list()).toEqual([]);
    expect(manager.canUndo()).toBe(false);
    expect(manager.selection()).toEqual([]);
    const b = line(30, 40);
    store.setSymbol('AAA');
    expect(manager.list()).toEqual([a]);
    expect(manager.canUndo()).toBe(false);
    store.setSymbol('BBB');
    expect(manager.list()).toEqual([b]);
    expect(store.symbols().sort()).toEqual(['AAA', 'BBB']);
    expect(changes.length).toBeGreaterThan(0);
    // A symbol whose drawings were all removed is forgotten.
    manager.clear();
    expect(store.symbols()).toEqual(['AAA']);
  });

  it('round-trips through snapshot and load', () => {
    store.setSymbol('AAA');
    const a = line(10, 20);
    store.setSymbol('BBB');
    line(30, 40);
    const saved = JSON.parse(JSON.stringify(store.snapshot()));
    expect(saved.version).toBe(1);
    const otherManager = new DrawingManager(chart);
    const other = createSymbolDrawings(otherManager);
    try {
      expect(other.load(saved)).toEqual({ errors: [] });
      other.setSymbol('AAA');
      expect(otherManager.list()).toEqual([a]);
      expect(other.snapshot()).toEqual(saved);
    } finally {
      other.destroy();
      otherManager.destroy();
    }
  });

  it('loads the current symbol at once, maps stored series and validates untrusted input', () => {
    store.setSymbol('AAA');
    const valid = {
      id: 'trend-line-9',
      type: 'trend-line',
      seriesId: 'gone-series',
      points: [anchor(1), anchor(2)],
      style: {},
      text: '',
      locked: false,
      visible: true,
      zIndex: 1,
      groupId: null,
    };
    const result = store.load({
      version: 1,
      symbols: {
        AAA: { version: 2, drawings: [valid, { type: 'nope' }] },
        ['B\u202EB']: { version: 2, drawings: [valid] },
        CCC: 'not a snapshot',
        ['x'.repeat(80)]: { version: 2, drawings: [valid] },
      },
    });
    expect(result.errors.length).toBe(4);
    expect(store.symbols()).toEqual(['AAA']);
    // The stored series is gone: the drawing goes on the chart's main series.
    expect(manager.list().map((d) => [d.id, d.seriesId])).toEqual([['trend-line-9', candles.id]]);
    expect(store.load('nonsense').errors).toHaveLength(1);
    expect(store.symbols()).toEqual([]);
    expect(manager.list()).toEqual([]);
  });

  it('keeps at most maxSymbols symbols, dropping the oldest', () => {
    const small = new SymbolDrawings(manager, { maxSymbols: 2 });
    try {
      for (const s of ['A', 'B', 'C']) {
        small.setSymbol(s);
        line(10, 20);
      }
      expect(small.symbols().sort()).toEqual(['B', 'C']);
      expect(() => small.setSymbol('')).toThrow();
    } finally {
      small.destroy();
    }
  });

  it('stops following the manager when destroyed', () => {
    store.setSymbol('AAA');
    store.destroy();
    line(10, 20);
    expect(store.symbols()).toEqual([]);
  });
});
