// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnTexts, installCanvasMock } from '@market-chart/testing';
import { correlationMatrix } from './correlation.js';
import { createCorrelationMatrix } from './correlation-matrix.js';
import { createHeatMapGrid } from './heat-map-grid.js';
import type { HeatMapItem } from './heat-map-grid.js';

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

const texts = (root: HTMLElement) =>
  drawnTexts(
    root.querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!,
  ).map((t) => t.text);
const click = (root: HTMLElement, x: number, y: number) =>
  root
    .querySelector('canvas[data-layer="overlay"]')!
    .dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
const key = (root: HTMLElement, k: string) =>
  root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

// SIMULATED watchlist.
const watchlist: HeatMapItem[] = [
  { symbol: 'SYN.A', group: 'Tech', change: 1.5, value: 120.5 },
  { symbol: 'SYN.B', group: 'Tech', change: -0.5 },
  { symbol: 'SYN.C', group: 'Energy', change: -2 },
  { symbol: 'SYN.D', group: 'Energy', change: 3 },
  { symbol: 'SYN.E', change: null },
];

describe('heat map grid', () => {
  it('shows equal tiles per symbol in data order, or sorted', () => {
    const view = createHeatMapGrid(container, { width: 500, height: 200 });
    views.push(view);
    view.setData(watchlist);
    view.render();
    const tiles = view.tiles();
    expect(tiles.map((t) => t.node.type === 'item' && t.node.item.symbol)).toEqual([
      'SYN.A',
      'SYN.B',
      'SYN.C',
      'SYN.D',
      'SYN.E',
    ]);
    const sizes = new Set(tiles.map((t) => `${t.rect.width}x${t.rect.height}`));
    expect(sizes.size).toBe(1);
    expect(texts(view.element())).toEqual(expect.arrayContaining(['SYN.A', '+1.50%']));
    view.applyOptions({ sort: 'change' });
    expect(view.tiles().map((t) => t.node.type === 'item' && t.node.item.symbol)).toEqual([
      'SYN.D',
      'SYN.A',
      'SYN.B',
      'SYN.C',
      'SYN.E',
    ]);
  });

  it('shows one tile per sector with its average change and opens a sector', () => {
    const view = createHeatMapGrid(container, { width: 500, height: 200, mode: 'groups' });
    views.push(view);
    view.setData(watchlist);
    const tiles = view.tiles();
    expect(
      tiles.map((t) => t.node.type === 'group' && [t.node.group.name, t.node.group.change]),
    ).toEqual([
      ['Tech', 0.5],
      ['Energy', 0.5],
    ]);
    const drill = vi.fn();
    view.on('drill', drill);
    const r = tiles[1]!.rect;
    click(view.element(), r.x + 5, r.y + 5);
    expect(drill).toHaveBeenCalledWith({ group: 'Energy' });
    expect(view.tiles().map((t) => t.node.type === 'item' && t.node.item.symbol)).toEqual([
      'SYN.C',
      'SYN.D',
    ]);
    key(view.element(), 'Escape');
    expect(view.currentGroup()).toBeNull();
  });

  it('starts tiles on the right in right-to-left layouts', () => {
    const view = createHeatMapGrid(container, { width: 500, height: 200, direction: 'rtl' });
    views.push(view);
    view.setData(watchlist);
    const [first, second] = view.tiles();
    expect(first!.rect.x).toBeGreaterThan(second!.rect.x);
    expect(first!.rect.x + first!.rect.width).toBeCloseTo(500, 6);
  });

  it('lists the symbols in a table and moves focus with the arrow keys', () => {
    const view = createHeatMapGrid(container, { width: 500, height: 200, columns: 5 });
    views.push(view);
    view.setData(watchlist);
    view.render();
    const root = view.element();
    expect(root.getAttribute('aria-label')).toBe('Heat map, 5 symbols');
    expect([...root.querySelectorAll('tbody tr')][0]!.textContent).toContain('SYN.A');
    root.focus();
    key(root, 'Home');
    key(root, 'ArrowRight');
    const focused = view.focusedItem();
    expect(focused?.type === 'item' && focused.item.symbol).toBe('SYN.B');
    expect(root.querySelector('[aria-live]')!.textContent).toBe('SYN.B, Tech, −0.50%');
  });
});

describe('correlation matrix', () => {
  const DAY = 86_400_000;
  // SIMULATED closes.
  const a = [100, 102, 101, 104, 103, 107, 106, 110, 108, 112, 111, 115];
  const series = (values: number[]) => values.map((value, i) => ({ time: i * DAY, value }));
  const inputs = [
    { symbol: 'AAA', data: series(a) },
    { symbol: 'BBB', data: series(a.map((v) => v * 2)) },
    { symbol: 'CCC', data: series(a.map((v) => 300 - v)) },
  ];

  it('draws an n × n grid of coloured cells with values and labels', () => {
    const view = createCorrelationMatrix(container, { width: 400, height: 400 });
    views.push(view);
    view.setMatrix(correlationMatrix(inputs, { returns: 'simple', minOverlap: 3 }));
    view.render();
    const cells = view.cells();
    expect(cells).toHaveLength(9);
    const cell = (r: number, c: number) => cells.find((x) => x.row === r && x.column === c)!;
    expect(cell(0, 1).value).toBeGreaterThan(0.99);
    expect(cell(0, 2).value).toBeLessThan(-0.99);
    expect(cell(0, 0).rect.width).toBeCloseTo(cell(0, 0).rect.height, 6);
    expect(cell(0, 1).rect.x).toBeGreaterThan(cell(0, 0).rect.x);
    const drawn = texts(view.element());
    expect(drawn).toEqual(expect.arrayContaining(['AAA', 'BBB', 'CCC', '1.00', '−1.00']));
    expect(view.element().getAttribute('aria-label')).toBe('Correlation matrix, 3 symbols');
  });

  it('computes the matrix from series and describes cells', () => {
    const view = createCorrelationMatrix(container, { width: 400, height: 400 });
    views.push(view);
    view.setSeries(inputs, { returns: 'simple', minOverlap: 3 });
    view.render();
    const root = view.element();
    root.focus();
    view.focusItem((c) => c.row === 0 && c.column === 2);
    expect(root.querySelector('[aria-live]')!.textContent).toBe(
      'Correlation of AAA and CCC: −1.00',
    );
    const rows = [...root.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows[0]).toEqual(['AAA', '1.00', '1.00', '−1.00']);
    expect([...root.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual([
      'Symbol',
      'AAA',
      'BBB',
      'CCC',
    ]);
  });

  it('can show only the lower triangle and mirrors columns from right to left', () => {
    const lower = createCorrelationMatrix(container, {
      width: 400,
      height: 400,
      triangle: 'lower',
    });
    views.push(lower);
    lower.setSeries(inputs, { returns: 'simple', minOverlap: 3 });
    expect(lower.cells().map((c) => [c.row, c.column])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 0],
      [2, 1],
      [2, 2],
    ]);
    const rtl = createCorrelationMatrix(container, { width: 400, height: 400, locale: 'ar' });
    views.push(rtl);
    rtl.setSeries(inputs, { returns: 'simple', minOverlap: 3 });
    const cells = rtl.cells();
    const c0 = cells.find((c) => c.row === 0 && c.column === 0)!;
    const c1 = cells.find((c) => c.row === 0 && c.column === 1)!;
    expect(c1.rect.x).toBeLessThan(c0.rect.x);
  });

  it('rejects a malformed matrix', () => {
    const view = createCorrelationMatrix(container, { width: 100, height: 100 });
    views.push(view);
    expect(() => view.setMatrix({ symbols: ['A', 'B'], values: [[1]], overlap: [[1]] })).toThrow(
      /square/,
    );
  });
});
