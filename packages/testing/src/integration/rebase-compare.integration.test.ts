// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, LinePoint } from '@market-chart/core';
import { installCanvasMock } from '../canvas-mock.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const charts: ChartApi[] = [];

function make(): ChartApi {
  const chart = createChart(container, { autoSize: false, width: 600, height: 400 });
  charts.push(chart);
  return chart;
}

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  for (const chart of charts.splice(0)) chart.destroy();
  container.remove();
  restore();
});

// SIMULATED prices: the main symbol near 100, the compared one near 2000.
const main: LinePoint[] = [100, 110, 120, 105, 130].map((value, i) => ({ time: i + 1, value }));
const other: LinePoint[] = [2000, 2100, 1900, 2200, 2400].map((value, i) => ({
  time: i + 1,
  value,
}));

describe('rebased series (compare symbols)', () => {
  it('measures a rebased series from its own first visible value on a percentage scale', () => {
    const chart = make();
    chart.priceScale('right').applyOptions({ mode: 'percentage' });
    const a = chart.addSeries('line');
    const b = chart.addSeries('line', { rebase: true });
    a.setData(main);
    b.setData(other);
    chart.timeScale().fitContent();
    chart.render();
    // Both start at 0 %: the same y at the first bar.
    expect(b.priceToCoordinate(2000)!).toBeCloseTo(a.priceToCoordinate(100)!, 6);
    // +20 % for both (120 and 2400) is the same height.
    expect(b.priceToCoordinate(2400)!).toBeCloseTo(a.priceToCoordinate(120)!, 6);
    // And back: the y of a 20 % rise reads as 2400 on the compared series.
    expect(b.coordinateToPrice(a.priceToCoordinate(120)!)!).toBeCloseTo(2400, 6);
  });

  it('auto-scales a rebased series in its own percent terms', () => {
    const chart = make();
    chart.priceScale('right').applyOptions({ mode: 'percentage' });
    const a = chart.addSeries('line');
    const b = chart.addSeries('line', { rebase: true });
    a.setData(main);
    b.setData(other);
    chart.timeScale().fitContent();
    chart.render();
    // +30 % (a's 130) and +20 % (b's 2400) are the top values; -5 % (b's 1900) the lowest.
    const top = a.priceToCoordinate(130)!;
    const low = b.priceToCoordinate(1900)!;
    for (const y of [top, low]) {
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(400);
    }
    // Without the rebase, 2000 would be +1900 % and squash the main series into a flat line.
    expect(Math.abs(a.priceToCoordinate(100)! - top)).toBeGreaterThan(200);
  });

  it('follows the first visible bar when the view scrolls', () => {
    const chart = make();
    chart.priceScale('right').applyOptions({ mode: 'percentage' });
    const a = chart.addSeries('line');
    const b = chart.addSeries('line', { rebase: true });
    const long = (start: number, step: number): LinePoint[] =>
      Array.from({ length: 200 }, (_, i) => ({ time: i + 1, value: start + step * i }));
    const mainLong = long(100, 1);
    const otherLong = long(2000, 7);
    a.setData(mainLong);
    b.setData(otherLong);
    chart.timeScale().setVisibleLogicalRange({ from: 100.2, to: 150 });
    chart.render();
    const first = Math.max(0, Math.floor(chart.timeScale().getVisibleLogicalRange()!.from));
    expect(first).toBeGreaterThan(50);
    // The first visible bar's values (not the first bar's) are 0 % for both series.
    expect(b.priceToCoordinate(otherLong[first]!.value)!).toBeCloseTo(
      a.priceToCoordinate(mainLong[first]!.value)!,
      6,
    );
  });

  it('is ignored on a normal price scale', () => {
    const chart = make();
    const a = chart.addSeries('line');
    const b = chart.addSeries('line', { rebase: true, autoscale: false });
    a.setData(main);
    b.setData(main.map((p) => ({ ...p, value: p.value * 2 })));
    chart.timeScale().fitContent();
    chart.render();
    expect(b.priceToCoordinate(120)!).toBeCloseTo(a.priceToCoordinate(120)!, 6);
    expect(b.options().rebase).toBe(true);
  });

  it('defaults to off, so overlays such as moving averages share the main base', () => {
    const chart = make();
    chart.priceScale('right').applyOptions({ mode: 'percentage' });
    const a = chart.addSeries('line');
    const sma = chart.addSeries('line');
    a.setData(main);
    sma.setData(main.map((p) => ({ ...p, value: p.value + 10 })));
    chart.timeScale().fitContent();
    chart.render();
    expect(sma.options().rebase).toBe(false);
    expect(sma.priceToCoordinate(120)!).toBeCloseTo(a.priceToCoordinate(120)!, 6);
  });
});
