// @vitest-environment jsdom
// Numbers and names in right-to-left text: signs stay in front of digits. All data is SIMULATED.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createCorrelationMatrix } from './correlation-matrix.js';
import { createDepthChart } from './depth-chart.js';
import { createHeatMapGrid } from './heat-map-grid.js';
import { createMarketMap } from './market-map.js';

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

interface AnyView {
  element(): HTMLElement;
  render(): void;
  destroy(): void;
}
const layer = (view: AnyView, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
function drawn(view: AnyView) {
  views.push(view);
  view.render();
  return drawnTexts(layer(view, 'main').getContext('2d')!);
}

const fa = { locale: 'fa', nativeDigits: true, width: 800, height: 500, legend: false } as const;
const percent = /[%٪]/;
const items = [
  { symbol: 'SYN.A', group: 'انرژی', size: 600, change: 1.5 },
  { symbol: 'SYN.B', group: 'انرژی', size: 300, change: -0.5 },
];

describe('right-to-left text on the canvas', () => {
  it('draws changes left to right on market map tiles and headers', () => {
    const view = createMarketMap(container, fa);
    view.setData(items);
    const texts = drawn(view);
    const changes = texts.filter((t) => percent.test(t.text));
    // Two tiles and the header.
    expect(changes).toHaveLength(3);
    for (const t of changes) expect(t.direction).toBe('ltr');
    // The header reads from the right: the name, then its change to the left of it.
    const name = texts.find((t) => t.text === 'انرژی')!;
    expect(name.direction).toBe('rtl');
    const change = changes.find((t) => t.y === name.y)!;
    expect(change.x).toBeLessThan(name.x);
  });

  it('draws changes left to right on both kinds of heat map tile', () => {
    for (const mode of ['symbols', 'groups'] as const) {
      const view = createHeatMapGrid(container, { ...fa, mode });
      view.setData(items);
      const changes = drawn(view).filter((t) => percent.test(t.text));
      expect(changes.length).toBeGreaterThan(0);
      for (const t of changes) expect(t.direction).toBe('ltr');
    }
  });

  it('draws correlation values left to right', () => {
    const view = createCorrelationMatrix(container, fa);
    view.setMatrix({
      symbols: ['A', 'B'],
      values: [
        [1, -0.5],
        [-0.5, 1],
      ],
      overlap: [
        [9, 9],
        [9, 9],
      ],
    });
    const value = drawn(view).find((t) => t.text.includes('۰٫۵۰'))!;
    expect(value.direction).toBe('ltr');
  });

  it('keeps the size axis of the depth chart beside the plot', () => {
    const view = createDepthChart(container, fa);
    view.setBook({ bids: [[99, 1000]], asks: [[101, 2000]] });
    const sizes = drawn(view).filter((t) => t.text.includes('K'));
    expect(sizes.length).toBeGreaterThan(0);
    for (const t of sizes) expect(t.textAlign).toBe('left');
  });

  it('separates a right-to-left name from its change in a left-to-right view too', () => {
    const view = createMarketMap(container, { width: 800, height: 500 });
    view.setData(items);
    const texts = drawn(view);
    const name = texts.find((t) => t.text === 'انرژی')!;
    const change = texts.find((t) => percent.test(t.text) && t.y === name.y)!;
    expect(change.direction).toBe('ltr');
    expect(change.x).toBeGreaterThan(name.x);
  });
});

describe('right-to-left text in hover cards', () => {
  it('isolates the change after a Persian symbol name', () => {
    const view = createMarketMap(container, fa);
    views.push(view);
    view.setData(items.map((i, n) => ({ ...i, symbol: n ? 'فولاد' : 'خودرو' })));
    view.render();
    const group = view.groups()[0]!;
    layer(view, 'overlay').dispatchEvent(
      new MouseEvent('pointermove', {
        clientX: group.rect.x + 20,
        clientY: group.rect.y + group.headerHeight / 2,
        bubbles: true,
      }),
    );
    const parts = [...view.element().querySelectorAll<HTMLElement>('[data-part="rows"] bdi')].map(
      (b) => [b.textContent, b.dir],
    );
    expect(parts).toContainEqual(['خودرو', 'rtl']);
    expect(parts).toContainEqual([expect.stringMatching(/^\+۱٫۵۰/), 'ltr']);
  });
});
