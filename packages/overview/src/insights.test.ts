// @vitest-environment jsdom
// Hover cards, colour legends, in-tile sparklines, drill zoom, heat map periods and correlation clustering.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createColorScale } from './color-scale.js';
import { clusterOrder } from './correlation.js';
import { createCorrelationMatrix } from './correlation-matrix.js';
import type { CorrelationMatrix } from './correlation-matrix.js';
import { createHeatMapGrid } from './heat-map-grid.js';
import type { HeatMapGrid, HeatMapItem } from './heat-map-grid.js';
import { createMarketMap } from './market-map.js';
import type { MarketMap, MarketMapItem } from './market-map.js';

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

type AnyView = MarketMap | HeatMapGrid | CorrelationMatrix;
const layer = (view: AnyView, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const ctxOf = (view: AnyView, name: 'main' | 'overlay') => layer(view, name).getContext('2d')!;
const texts = (view: AnyView, name: 'main' | 'overlay' = 'main') =>
  drawnTexts(ctxOf(view, name)).map((t) => t.text);
const hover = (view: AnyView, x: number, y: number) =>
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
  );
const card = (view: AnyView) => view.element().querySelector<HTMLElement>('.mc-overview-card');
/** Records the calls of a context method (the fake context is a proxy: `vi.spyOn` does not work on it). */
function record(ctx: CanvasRenderingContext2D, method: string): unknown[][] {
  const calls: unknown[][] = [];
  Object.assign(ctx, { [method]: (...args: unknown[]) => void calls.push(args) });
  return calls;
}
const wave = (start: number, n: number, drift: number) =>
  Array.from({ length: n }, (_, i) => start + i * drift + Math.sin(i) * 0.5);

// SIMULATED market: invented symbols, prices, sizes and histories.
const items: MarketMapItem[] = [
  {
    symbol: 'SYN.A',
    name: 'Alpha',
    group: 'Tech',
    size: 600,
    change: 1.4,
    price: 182.3,
    history: wave(170, 30, 0.4),
  },
  { symbol: 'SYN.B', group: 'Tech', size: 300, change: -0.6, price: 41.07 },
  { symbol: 'SYN.C', group: 'Tech', size: 100, change: 0.2 },
  { symbol: 'SYN.D', group: 'Energy', size: 500, change: -2.1, history: wave(90, 30, -0.3) },
  { symbol: 'SYN.E', group: 'Energy', size: 500, change: 0 },
];

function map(options: Parameters<typeof createMarketMap>[1] = {}): MarketMap {
  const view = createMarketMap(container, { width: 800, height: 500, ...options });
  views.push(view);
  view.setData(items);
  view.render();
  return view;
}
const centreOf = (view: MarketMap, symbol: string) => {
  const r = view.tiles().find((t) => t.item.symbol === symbol)!.rect;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

describe('hover cards', () => {
  it('market map tile: price, change, size, share of its sector and of the total, and a sparkline', () => {
    const view = map({ sizeLabel: 'Market cap' });
    const { x, y } = centreOf(view, 'SYN.A');
    hover(view, x, y);
    const el = card(view)!;
    expect(el).not.toBeNull();
    expect(el.parentElement!.style.display).toBe('block');
    const text = el.textContent!;
    expect(text).toContain('SYN.A');
    expect(text).toContain('Alpha');
    expect(text).toContain('Tech');
    expect(text).toContain('182.30');
    expect(text).toContain('+1.40%');
    expect(text).toContain('Market cap');
    // 600 of Tech's 1,000 and of the market's 2,000.
    expect(text).toContain('Share of Tech');
    expect(text).toContain('60.00%');
    expect(text).toContain('Share of total');
    expect(text).toContain('30.00%');
    expect(el.querySelector('canvas')).not.toBeNull();
    expect(el.querySelector<HTMLElement>('[data-part="share"] > div')!.style.width).toBe('60%');
    expect(el.querySelector<HTMLElement>('[data-part="change"]')!.dataset['tone']).toBe('up');
  });

  it('market map sector header: breadth, best and worst symbol and how to open it', () => {
    const view = map();
    const tech = view.groups().find((g) => g.name === 'Tech')!;
    hover(view, tech.rect.x + 20, tech.rect.y + tech.headerHeight / 2);
    const text = card(view)!.textContent!;
    expect(text).toContain('2 up, 1 down, 0 unchanged');
    expect(text).toContain('Best');
    expect(text).toContain('SYN.A');
    expect(text).toContain('Worst');
    expect(text).toContain('SYN.B');
    expect(text).toContain('Click or press Enter to open Tech');
    const breadth = card(view)!.querySelector<HTMLElement>('[data-part="breadth"]')!;
    expect([...breadth.children].map((c) => (c as HTMLElement).style.flexGrow)).toEqual([
      '2',
      '0',
      '1',
    ]);
  });

  it('puts the symbol count of a sector under its name, not in a row', () => {
    const view = map();
    const tech = view.groups().find((g) => g.name === 'Tech')!;
    hover(view, tech.rect.x + 20, tech.rect.y + tech.headerHeight / 2);
    const el = card(view)!;
    expect(el.querySelector('[data-part="subtitle"]')!.textContent).toBe('3 symbols');
    expect(el.querySelector('[data-part="rows"]')!.textContent).not.toContain('3 symbols');

    const grid = createHeatMapGrid(container, { width: 900, height: 400, mode: 'groups' });
    views.push(grid);
    grid.setData(items.map((i) => ({ symbol: i.symbol, group: i.group, change: i.change })));
    grid.render();
    const group = grid
      .tiles()
      .find((t) => t.node.type === 'group' && t.node.group.name === 'Tech')!;
    hover(grid, group.rect.x + 5, group.rect.y + 5);
    expect(card(grid)!.querySelector('[data-part="subtitle"]')!.textContent).toBe('3 symbols');
  });

  it('keeps plain text lines when a view has no card, and none with tooltip: false', () => {
    const view = map({ tooltip: false });
    const { x, y } = centreOf(view, 'SYN.A');
    hover(view, x, y);
    expect(card(view)?.parentElement?.style.display ?? 'none').toBe('none');
  });

  it('localizes the card: Persian texts and digits, right to left', () => {
    const view = map({ locale: 'fa', nativeDigits: true });
    const { x, y } = centreOf(view, 'SYN.A');
    hover(view, x, y);
    const el = card(view)!;
    expect(el.parentElement!.dir).toBe('rtl');
    expect(el.textContent).toMatch(/۱۸۲[.٫]۳۰/);
    expect(el.textContent).toContain('سهم از Tech');
  });
});

describe('market map tiles', () => {
  it('draws the price and a sparkline on large tiles, with depth shading', () => {
    const view = createMarketMap(container, { width: 800, height: 500 });
    views.push(view);
    const ctx = ctxOf(view, 'main');
    const gradients: unknown[] = [];
    Object.assign(ctx, {
      createLinearGradient: (...a: unknown[]) => {
        gradients.push(a);
        return { addColorStop: () => undefined };
      },
    });
    const lines = record(ctx, 'bezierCurveTo');
    const straight = record(ctx, 'lineTo');
    view.setData(items);
    view.render();
    expect(texts(view)).toEqual(expect.arrayContaining(['SYN.A', '+1.40%', '182.30']));
    expect(gradients.length).toBeGreaterThanOrEqual(items.length);
    expect(lines.length + straight.length).toBeGreaterThan(0);

    const flat = createMarketMap(container, {
      width: 800,
      height: 500,
      shading: 'flat',
      tileSparklines: false,
    });
    views.push(flat);
    const flatCtx = ctxOf(flat, 'main');
    const flatGradients: unknown[] = [];
    Object.assign(flatCtx, {
      createLinearGradient: (...a: unknown[]) => {
        flatGradients.push(a);
        return { addColorStop: () => undefined };
      },
    });
    const flatLines = record(flatCtx, 'lineTo');
    const flatCurves = record(flatCtx, 'bezierCurveTo');
    flat.setData(items);
    flat.render();
    expect(flatGradients).toEqual([]);
    expect(flatLines.length + flatCurves.length).toBe(0);
  });

  it('shows each sector header with a breadth bar of rising and falling symbols', () => {
    const view = createMarketMap(container, { width: 800, height: 500 });
    views.push(view);
    const ctx = ctxOf(view, 'main');
    const rects = record(ctx, 'fillRect');
    view.setData(items);
    view.render();
    const tech = view.groups().find((g) => g.name === 'Tech')!;
    // Up and down segments drawn inside the header strip.
    const inHeader = rects.filter(([x, y, w, h]) => {
      const [rx, ry, rw, rh] = [x, y, w, h] as number[];
      return (
        ry! >= tech.rect.y &&
        ry! + rh! <= tech.rect.y + tech.headerHeight &&
        rx! >= tech.rect.x &&
        rx! + rw! <= tech.rect.x + tech.rect.width &&
        rh! < tech.headerHeight
      );
    });
    expect(inHeader.length).toBeGreaterThanOrEqual(2);
  });

  it('zooms into a sector when drilling, unless animate is false; render() finishes the zoom', async () => {
    const view = map();
    const scales = record(ctxOf(view, 'main'), 'scale');
    view.drillDown('Tech');
    // Hit-testing uses the final layout at once.
    expect(view.tiles().every((t) => t.item.group === 'Tech')).toBe(true);
    scales.length = 0;
    view.drillUp();
    await new Promise((r) => setTimeout(r, 60));
    expect(scales.some(([sx]) => sx !== 1)).toBe(true);

    const still = map({ animate: false });
    const stillScales = record(ctxOf(still, 'main'), 'scale');
    still.drillDown('Tech');
    await new Promise((r) => setTimeout(r, 60));
    expect(stillScales.filter(([sx]) => sx !== 1)).toEqual([]);
  });
});

describe('colour legend', () => {
  it('reserves a strip under the tiles with the scale from −range to +range', () => {
    const view = map({ colorScale: { range: 3 } });
    const { height } = { height: 500 };
    const bottom = Math.max(...view.tiles().map((t) => t.rect.y + t.rect.height));
    expect(bottom).toBeLessThanOrEqual(height - 18);
    expect(texts(view)).toEqual(expect.arrayContaining(['−3%', '0%', '+3%']));
    const plain = map({ legend: false });
    const plainBottom = Math.max(...plain.tiles().map((t) => t.rect.y + t.rect.height));
    expect(plainBottom).toBeGreaterThan(bottom);
  });

  it('highlights the tiles near the hovered value of the legend', () => {
    const view = map({ colorScale: { range: 3 } });
    const overlay = ctxOf(view, 'overlay');
    const dims = record(overlay, 'fillRect');
    // Far right end of the legend: +3 %; only tiles near +3 % stay lit (none here), others are dimmed.
    hover(view, 800 / 2 + 140, 500 - 8);
    expect(dims.length).toBe(items.length);
    dims.length = 0;
    // The middle: 0 %; SYN.C (+0.2) and SYN.E (0) stay lit.
    hover(view, 800 / 2, 500 - 8);
    expect(dims.length).toBe(items.length - 2);
  });

  it('a click on the legend selects nothing; a click on a tile ends the legend highlight', () => {
    const view = map({ colorScale: { range: 3 } });
    const selected: unknown[] = [];
    view.on('select', (event) => void selected.push(event));
    const dims = record(ctxOf(view, 'overlay'), 'fillRect');
    const click = (x: number, y: number) =>
      layer(view, 'overlay').dispatchEvent(
        new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }),
      );
    hover(view, 800 / 2, 500 - 8);
    click(800 / 2, 500 - 8);
    expect(selected).toEqual([]);
    // A tap on a touch screen clicks without moving the pointer first.
    const { x, y } = centreOf(view, 'SYN.A');
    dims.length = 0;
    click(x, y);
    expect(selected).toHaveLength(1);
    expect(dims).toEqual([]);
  });

  it('heat map and correlation matrix have their own legends', () => {
    const grid = createHeatMapGrid(container, { width: 600, height: 300 });
    views.push(grid);
    grid.setData([{ symbol: 'SYN.A', change: 1 }]);
    grid.render();
    expect(texts(grid)).toEqual(expect.arrayContaining(['−3%', '+3%']));
    const matrix = createCorrelationMatrix(container, { width: 400, height: 400 });
    views.push(matrix);
    matrix.setMatrix({
      symbols: ['A', 'B'],
      values: [
        [1, 0.3],
        [0.3, 1],
      ],
      overlap: [
        [9, 9],
        [9, 9],
      ],
    });
    matrix.render();
    expect(texts(matrix)).toEqual(expect.arrayContaining(['−1', '0', '+1']));
  });
});

describe('heat map grid', () => {
  const watchlist: HeatMapItem[] = [
    {
      symbol: 'SYN.A',
      group: 'Tech',
      change: 1,
      changes: { '1W': -2, '1M': 5 },
      value: 120.5,
      history: wave(110, 30, 0.3),
    },
    { symbol: 'SYN.B', group: 'Tech', change: -1, changes: { '1W': 4, '1M': null } },
    { symbol: 'SYN.C', group: 'Energy', change: 0.5, changes: { '1W': 1 } },
  ];
  function grid(options: Parameters<typeof createHeatMapGrid>[1] = {}): HeatMapGrid {
    const view = createHeatMapGrid(container, { width: 900, height: 400, ...options });
    views.push(view);
    view.setData(watchlist);
    view.render();
    return view;
  }
  const symbols = (view: HeatMapGrid) =>
    view.tiles().map((t) => (t.node.type === 'item' ? t.node.item.symbol : ''));

  it('switches the change to a period, for colours, sorting, labels and groups', () => {
    const view = grid({ sort: 'change' });
    expect(symbols(view)).toEqual(['SYN.A', 'SYN.C', 'SYN.B']);
    view.applyOptions({ period: '1W' });
    expect(symbols(view)).toEqual(['SYN.B', 'SYN.C', 'SYN.A']);
    expect(texts(view)).toEqual(expect.arrayContaining(['−2.00%', '+4.00%']));
    // A missing period value is no change (neutral), not the 1-day value.
    view.applyOptions({ period: '1M' });
    expect(symbols(view)).toEqual(['SYN.A', 'SYN.B', 'SYN.C']);
    view.applyOptions({ mode: 'groups', period: '1W' });
    const tech = view.tiles().find((t) => t.node.type === 'group' && t.node.group.name === 'Tech')!;
    expect(tech.node.type === 'group' && tech.node.group.change).toBe(1);
  });

  it('ignores inherited period names', () => {
    const view = createHeatMapGrid(container, { width: 400, height: 200, period: 'toString' });
    views.push(view);
    view.setData([
      JSON.parse('{"symbol":"SYN.X","change":2,"changes":{"__proto__":{"toString":9}}}'),
    ]);
    view.render();
    const tile = view.tiles()[0]!;
    expect(tile.node.type === 'item' && tile.node.item.changes).toEqual({});
    expect(texts(view)).not.toContain('+9.00%');
  });

  it('lays out large tiles like cards: symbol, change, price and a sparkline', () => {
    const view = createHeatMapGrid(container, { width: 900, height: 400 });
    views.push(view);
    const ctx = ctxOf(view, 'main');
    const curves = record(ctx, 'bezierCurveTo');
    const straight = record(ctx, 'lineTo');
    view.setData(watchlist);
    view.render();
    expect(texts(view)).toEqual(expect.arrayContaining(['SYN.A', '+1.00%', '120.50']));
    expect(curves.length + straight.length).toBeGreaterThan(0);
  });

  it('card: price, the change of every period, range of the history and a sparkline', () => {
    const view = grid({ period: '1W', changeLabel: '1D' });
    const tile = view.tiles()[0]!;
    hover(view, tile.rect.x + 5, tile.rect.y + 5);
    const el = card(view)!;
    const text = el.textContent!;
    expect(text).toContain('SYN.A');
    expect(text).toContain('120.50');
    expect(text).toContain('1D');
    expect(text).toContain('+1.00%');
    expect(text).toContain('1W');
    expect(text).toContain('−2.00%');
    expect(text).toContain('1M');
    expect(text).toContain('+5.00%');
    expect(text).toContain('Range');
    expect(el.querySelector('canvas')).not.toBeNull();
    expect(el.querySelector<HTMLElement>('[data-part="change"]')!.dataset['tone']).toBe('down');
  });

  it('group tiles and cards show the breadth of the sector', () => {
    const view = grid({ mode: 'groups' });
    const tech = view.tiles().find((t) => t.node.type === 'group' && t.node.group.name === 'Tech')!;
    expect(tech.node.type === 'group' && tech.node.group.breadth).toEqual({
      up: 1,
      down: 1,
      flat: 0,
    });
    hover(view, tech.rect.x + 5, tech.rect.y + 5);
    expect(card(view)!.textContent).toContain('1 up, 1 down, 0 unchanged');
  });

  it('outlines the breadth bar of a group tile so it shows on a tile of the same colour', () => {
    const view = createHeatMapGrid(container, { width: 900, height: 400, mode: 'groups' });
    views.push(view);
    const outlines = record(ctxOf(view, 'main'), 'strokeRect');
    view.setData(watchlist);
    view.render();
    const groups = view.tiles().filter((t) => t.node.type === 'group');
    expect(outlines).toHaveLength(groups.length);
  });
});

describe('correlation matrix', () => {
  // A and B move together, X and Y move together, the two pairs are unrelated.
  const blocks = {
    symbols: ['A', 'X', 'B', 'Y'],
    values: [
      [1, 0.05, 0.9, 0.1],
      [0.05, 1, 0.0, 0.85],
      [0.9, 0.0, 1, 0.02],
      [0.1, 0.85, 0.02, 1],
    ],
    overlap: [
      [50, 50, 50, 50],
      [50, 50, 50, 50],
      [50, 50, 50, 50],
      [50, 50, 50, 50],
    ],
  };
  function matrix(options: Parameters<typeof createCorrelationMatrix>[1] = {}): CorrelationMatrix {
    const view = createCorrelationMatrix(container, { width: 500, height: 500, ...options });
    views.push(view);
    view.setMatrix(blocks);
    view.render();
    return view;
  }
  const rowOrder = (view: CorrelationMatrix) =>
    view
      .cells()
      .filter((c) => c.column === c.row)
      .map((c) => c.a);

  it('clusterOrder puts strongly correlated symbols next to each other', () => {
    const order = clusterOrder(blocks.values);
    expect(order.slice().sort()).toEqual([0, 1, 2, 3]);
    const position = (i: number) => order.indexOf(i);
    expect(Math.abs(position(0) - position(2))).toBe(1);
    expect(Math.abs(position(1) - position(3))).toBe(1);
    expect(clusterOrder([])).toEqual([]);
    expect(clusterOrder([[1]])).toEqual([0]);
    // Unknown correlations count as unrelated.
    expect(
      clusterOrder([
        [1, Number.NaN],
        [Number.NaN, 1],
      ])
        .slice()
        .sort(),
    ).toEqual([0, 1]);
  });

  it('orders rows and columns by cluster or name; the matrix itself is unchanged', () => {
    const view = matrix({ order: 'cluster' });
    const order = rowOrder(view);
    expect(Math.abs(order.indexOf('A') - order.indexOf('B'))).toBe(1);
    expect(Math.abs(order.indexOf('X') - order.indexOf('Y'))).toBe(1);
    const ab = view.cells().find((c) => c.a === 'A' && c.b === 'B')!;
    expect(ab.value).toBe(0.9);
    view.applyOptions({ order: 'alphabetical' });
    expect(rowOrder(view)).toEqual(['A', 'B', 'X', 'Y']);
    expect(view.matrix().symbols).toEqual(['A', 'X', 'B', 'Y']);
    const table = [...view.element().querySelectorAll('thead th')].map((t) => t.textContent);
    expect(table).toEqual(['Symbol', 'A', 'B', 'X', 'Y']);
  });

  it('highlights the hovered cell’s row and column and their labels', () => {
    const view = matrix();
    const overlay = ctxOf(view, 'overlay');
    const dims = record(overlay, 'fillRect');
    const cell = view.cells().find((c) => c.row === 1 && c.column === 2)!;
    hover(view, cell.rect.x + cell.rect.width / 2, cell.rect.y + cell.rect.height / 2);
    // Every cell outside row 1 and column 2 is dimmed; the two labels get a background each.
    const n = 4;
    expect(dims.length).toBe(n * n - (2 * n - 1) + 2);
    expect(texts(view, 'overlay')).toEqual(expect.arrayContaining(['X', 'B']));
  });

  it('draws circles sized by the strength of the correlation', () => {
    const view = createCorrelationMatrix(container, {
      width: 500,
      height: 500,
      cellShape: 'circle',
    });
    views.push(view);
    const arcs = record(ctxOf(view, 'main'), 'arc');
    view.setMatrix(blocks);
    view.render();
    expect(arcs).toHaveLength(16);
    const radius = (value: number) => {
      const cell = view.cells().find((c) => c.value === value)!;
      const arc = arcs.find(
        ([x, y]) =>
          Math.abs((x as number) - (cell.rect.x + cell.rect.width / 2)) < 0.01 &&
          Math.abs((y as number) - (cell.rect.y + cell.rect.height / 2)) < 0.01,
      )!;
      return arc[2] as number;
    };
    expect(radius(0.9)).toBeGreaterThan(radius(0.05) * 2);
    expect(radius(1)).toBeGreaterThan(radius(0.9));
  });

  it('card: value, strength in words and shared returns', () => {
    const view = matrix();
    const cell = view.cells().find((c) => c.row === 0 && c.column === 2)!;
    hover(view, cell.rect.x + 2, cell.rect.y + 2);
    const text = card(view)!.textContent!;
    expect(text).toContain('A and B');
    expect(text).toContain('0.90');
    expect(text).toContain('Strong positive');
    expect(text).toContain('50 shared returns');
    clearDrawnTexts(ctxOf(view, 'overlay'));
  });

  it('colours the strength badge like the cell, from the correlation scale', () => {
    const blue = 'rgb(10, 20, 200)';
    const view = matrix({
      colorScale: createColorScale({ domain: [-1, 0, 1], colors: [blue, blue, blue] }),
    });
    const strong = view.cells().find((c) => c.row === 0 && c.column === 2)!;
    hover(view, strong.rect.x + 2, strong.rect.y + 2);
    const badge = card(view)!.querySelector<HTMLElement>('[data-part="change"]')!;
    expect(badge.style.background).toBe('rgb(10, 20, 200)');
    // No correlation: a neutral badge.
    const none = view.cells().find((c) => c.a === 'X' && c.b === 'B')!;
    hover(view, none.rect.x + 2, none.rect.y + 2);
    const flat = card(view)!.querySelector<HTMLElement>('[data-part="change"]')!;
    expect(flat.dataset['tone']).toBe('flat');
    expect(flat.style.background).not.toBe('rgb(10, 20, 200)');
  });
});
