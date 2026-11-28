// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, LinePoint, OhlcBar } from '@market-chart/core';
import { generateBars, installCanvasMock } from '@market-chart/testing';
import { compareCapability, createCompare } from './compare.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;

// SIMULATED data only.
const DAY = 86_400_000;
const bars = generateBars({ count: 120, interval: DAY, startPrice: 100, seed: 3 });
const other = generateBars({ count: 120, interval: DAY, startPrice: 2500, seed: 4 });
const line = (data: readonly OhlcBar[]): LinePoint[] =>
  data.map((b) => ({ time: b.time, value: b.close }));

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 640, height: 360 });
  chart.addSeries('candlestick').setData(bars);
});

afterEach(() => {
  chart.destroy();
  container.remove();
  restore();
});

describe('createCompare', () => {
  it('adds a rebased line series and switches the scale to percentage', () => {
    const compare = createCompare(chart);
    const item = compare.add('ETHUSD', other);
    expect(chart.series()).toHaveLength(2);
    expect(item.series.type).toBe('line');
    expect(item.series.options()).toMatchObject({ rebase: true, title: 'ETHUSD' });
    expect(chart.priceScale('right').options().mode).toBe('percentage');
    // OHLC input is plotted by its closes.
    expect(item.series.dataAt(other[5]!.time)).toEqual({
      time: other[5]!.time,
      value: other[5]!.close,
    });
  });

  it('restores the previous scale mode when the last comparison is removed', () => {
    chart.priceScale('right').applyOptions({ mode: 'logarithmic' });
    const compare = createCompare(chart);
    compare.add('A', line(other));
    compare.add('B', line(bars));
    expect(chart.priceScale('right').options().mode).toBe('percentage');
    expect(compare.remove('A')).toBe(true);
    expect(chart.priceScale('right').options().mode).toBe('percentage');
    compare.remove('B');
    expect(chart.priceScale('right').options().mode).toBe('logarithmic');
    expect(chart.series()).toHaveLength(1);
    expect(compare.remove('B')).toBe(false);
  });

  it('gives each comparison its own colour and keeps symbols unique', () => {
    const compare = createCompare(chart, { colors: ['#111111', '#222222'] });
    const a = compare.add('A', line(other));
    const b = compare.add('B', line(other));
    expect([a.color, b.color]).toEqual(['#111111', '#222222']);
    // Adding again replaces the data, not a second series.
    const again = compare.add('A', line(bars));
    expect(again.series).toBe(a.series);
    expect(chart.series()).toHaveLength(3);
    compare.remove('A');
    // Freed colours are reused before cycling.
    expect(compare.add('C', line(other)).color).toBe('#111111');
  });

  it('updates the forming bar and replaces data', () => {
    const compare = createCompare(chart);
    const item = compare.add('A', line(other));
    const lastTime = other[other.length - 1]!.time;
    compare.update('A', { time: lastTime, value: 1 });
    expect(item.series.dataAt(lastTime)).toEqual({ time: lastTime, value: 1 });
    compare.setData('A', line(bars));
    expect(item.series.dataAt(bars[0]!.time)).toEqual({
      time: bars[0]!.time,
      value: bars[0]!.close,
    });
    expect(() => compare.update('missing', { time: 1, value: 1 })).toThrow(/not compared/);
  });

  it('reports changes and lists comparisons in order', () => {
    const compare = createCompare(chart);
    const listener = vi.fn();
    const off = compare.on('change', listener);
    compare.add('A', line(other));
    compare.add('B', line(other), { title: 'Bravo' });
    expect(compare.list().map((c) => [c.symbol, c.title])).toEqual([
      ['A', 'A'],
      ['B', 'Bravo'],
    ]);
    compare.clear();
    expect(compare.list()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(3);
    off();
    compare.add('C', line(other));
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('rejects unusable symbols and too many comparisons', () => {
    const compare = createCompare(chart, { maxItems: 1 });
    expect(() => compare.add('', line(other))).toThrow(/symbol/);
    expect(() => compare.add('x'.repeat(200), line(other))).toThrow(/symbol/);
    compare.add('A', line(other));
    expect(() => compare.add('B', line(other))).toThrow(/at most 1/);
  });

  it('cleans titles taken from outside', () => {
    const compare = createCompare(chart);
    const title = ['Bad', 'name', ''].join(String.fromCharCode(0x202e)) + String.fromCharCode(0);
    const item = compare.add('A', line(other), { title });
    expect(item.title).toBe('Bad name');
  });

  it('removes its series on destroy and leaves the main series alone', () => {
    const compare = createCompare(chart);
    compare.add('A', line(other));
    compare.destroy();
    expect(chart.series()).toHaveLength(1);
    expect(chart.priceScale('right').options().mode).toBe('normal');
    expect(() => compare.add('B', line(other))).toThrow(/destroyed/);
  });

  it('forgets comparisons whose series the application removed', () => {
    const compare = createCompare(chart);
    const item = compare.add('A', line(other));
    chart.removeSeries(item.series);
    expect(compare.list()).toEqual([]);
    expect(chart.priceScale('right').options().mode).toBe('normal');
  });
});

describe('compareCapability', () => {
  it('loads the chosen symbol and adds it', async () => {
    const compare = createCompare(chart);
    const load = vi.fn(async (symbol: string) => (symbol === 'ETHUSD' ? line(other) : []));
    const capability = compareCapability(compare, load);
    await capability.add({ symbol: 'ETHUSD', name: 'Ether' });
    expect(load).toHaveBeenCalledWith('ETHUSD', { symbol: 'ETHUSD', name: 'Ether' });
    expect(capability.list().map((c) => c.symbol)).toEqual(['ETHUSD']);
    expect(capability.list()[0]!.title).toBe('ETHUSD');
    const listener = vi.fn();
    const off = capability.subscribe(listener);
    capability.remove('ETHUSD');
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  it('rejects when the symbol has no data, so the interface can say so', async () => {
    const compare = createCompare(chart);
    const capability = compareCapability(compare, async () => []);
    await expect(capability.add({ symbol: 'NONE' })).rejects.toThrow(/no data/);
    expect(compare.list()).toEqual([]);
  });

  it('ignores a slow load whose comparison was removed meanwhile', async () => {
    const compare = createCompare(chart);
    let resolve!: (data: LinePoint[]) => void;
    const capability = compareCapability(
      compare,
      () => new Promise<LinePoint[]>((r) => (resolve = r)),
    );
    const pending = capability.add({ symbol: 'SLOW' });
    compare.destroy();
    resolve(line(other));
    await pending;
    expect(chart.series()).toHaveLength(1);
  });
});
