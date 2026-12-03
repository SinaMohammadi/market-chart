// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeContext, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createDepthChart } from './depth-chart.js';
import { createSparkline, drawSparkline } from './sparkline.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const views: { destroy(): void }[] = [];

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

const mainTexts = (root: HTMLElement) =>
  drawnTexts(
    root.querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!,
  ).map((t) => t.text);

// SIMULATED order book.
const book = {
  bids: [
    [100, 2],
    [99, 3],
    [98, 5],
  ] as [number, number][],
  asks: [
    [101, 1],
    [102, 4],
    [103, 2],
  ] as [number, number][],
};

describe('depth chart', () => {
  it('draws cumulative bids and asks around the mid price with axes', () => {
    const view = createDepthChart(container, { width: 600, height: 300 });
    views.push(view);
    view.setBook(book);
    view.render();
    const depth = view.depth();
    expect(depth.mid).toBe(100.5);
    expect(depth.maxTotal).toBe(10);
    const texts = mainTexts(view.element());
    expect(texts.some((t) => t.includes('100.50'))).toBe(true);
    // Price ticks along the bottom.
    expect(texts).toEqual(expect.arrayContaining(['99.00', '101.00']));
    // Bids left of the mid price, asks right of it.
    const levels = view.levels();
    const bid = levels.find((l) => l.side === 'bid' && l.level.price === 100)!;
    const ask = levels.find((l) => l.side === 'ask' && l.level.price === 101)!;
    expect(bid.rect.x + bid.rect.width).toBeLessThanOrEqual(view.priceToX(100.5) + 1e-6);
    expect(ask.rect.x).toBeGreaterThanOrEqual(view.priceToX(100.5) - 1e-6);
    // Deeper levels are taller (larger totals).
    const deep = levels.find((l) => l.side === 'bid' && l.level.price === 98)!;
    expect(deep.rect.height).toBeGreaterThan(bid.rect.height);
  });

  it('describes levels for the keyboard and lists them in a table', () => {
    const view = createDepthChart(container, { width: 600, height: 300 });
    views.push(view);
    view.setBook(book);
    view.render();
    const root = view.element();
    root.focus();
    view.focusItem((l) => l.side === 'ask' && l.level.price === 102);
    expect(root.querySelector('[aria-live]')!.textContent).toBe(
      'Asks, Price 102.00, Size 4, Total 5',
    );
    const rows = [...root.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows).toContainEqual(['Bids', '98.00', '5', '10']);
    expect(root.getAttribute('aria-label')).toBe('Depth chart, Mid price 100.50, Spread 1.00');
  });

  it('updates with new books, keeps a range around the mid price and handles an empty book', () => {
    const view = createDepthChart(container, { width: 600, height: 300, range: 0.012 });
    views.push(view);
    view.setBook(book);
    expect(view.depth().bids.map((l) => l.price)).toEqual([100]);
    view.setBook({ bids: [], asks: [] });
    view.render();
    expect(mainTexts(view.element())).toContain('No data');
    expect(view.levels()).toEqual([]);
  });

  it('uses local digits for labels', () => {
    const view = createDepthChart(container, {
      width: 600,
      height: 300,
      locale: 'fa',
      nativeDigits: true,
    });
    views.push(view);
    view.setBook(book);
    view.render();
    expect(mainTexts(view.element())).toContain('۱۰۱٫۰۰');
  });
});

describe('sparkline', () => {
  const up = [10, 11, 10.5, 12];

  it('draws a line coloured by trend and labels itself for screen readers', () => {
    const view = createSparkline(container, { width: 120, height: 32, data: up, label: 'SYN.A' });
    views.push(view);
    view.render();
    const root = view.element();
    expect(root.getAttribute('role')).toBe('img');
    expect(root.getAttribute('aria-label')).toBe('SYN.A: up +20.00%, low 10.00, high 12.00');
    expect(root.hasAttribute('tabindex')).toBe(false);
    expect(view.color()).toBe('#26a69a');
    view.setData([12, 11]);
    view.render();
    expect(view.color()).toBe('#ef5350');
    expect(root.getAttribute('aria-label')).toBe('SYN.A: down −8.33%, low 11.00, high 12.00');
  });

  it('accepts a fixed colour, a baseline and local digits', () => {
    const view = createSparkline(container, {
      width: 100,
      height: 30,
      data: up,
      color: '#123456',
      baseline: 12,
      locale: 'ar',
      nativeDigits: true,
    });
    views.push(view);
    view.render();
    expect(view.color()).toBe('#123456');
    expect(view.element().getAttribute('aria-label')).toBe(
      'مخطط مصغر: دون تغير، الأدنى ١٠٫٠٠، الأعلى ١٢٫٠٠',
    );
  });

  it('draws into an existing context for many rows on one canvas', () => {
    const canvas = document.createElement('canvas');
    const ctx = createFakeContext(canvas);
    // The fake context is a proxy: record calls by assigning the methods.
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    Object.assign(ctx, { moveTo, lineTo });
    const result = drawSparkline(
      ctx,
      up,
      { x: 10, y: 40, width: 100, height: 20 },
      { fill: false },
    );
    expect(result.trend).toBe('up');
    expect(moveTo).toHaveBeenCalledWith(12, 58);
    expect(lineTo).toHaveBeenCalledTimes(3);
    expect(lineTo).toHaveBeenLastCalledWith(108, 42);
  });
});
