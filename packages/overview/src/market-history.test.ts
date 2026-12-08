// @vitest-environment jsdom
// Charts of the total market and the market index. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createMarketIndex, createTotalMarket } from './market-history.js';
import type {
  MarketHistoryOptions,
  MarketHistoryPoint,
  MarketIndexChart,
  TotalMarketChart,
} from './market-history.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
const MINUS = String.fromCharCode(0x2212);
let restore: () => void = () => undefined;
let container: HTMLDivElement;
const open: { destroy(): void }[] = [];

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  for (const view of open.splice(0)) view.destroy();
  container.remove();
  restore();
});

interface View {
  element(): HTMLElement;
}
const layer = (view: View, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const texts = (view: View) => drawnTexts(layer(view, 'main').getContext('2d')!).map((t) => t.text);
const live = (view: View) => view.element().querySelector('[aria-live]')!.textContent;
const label = (view: View) => view.element().getAttribute('aria-label');
const press = (view: View, key: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const cardText = (view: TotalMarketChart | MarketIndexChart, index: number) => {
  const { rect } = view.items()[index]!;
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent('pointermove', {
      clientX: rect.x + rect.width / 2,
      clientY: rect.y + 5,
      bubbles: true,
    }),
  );
  return view.element().querySelector('.mc-overview-card')!.textContent!;
};

const POINTS: MarketHistoryPoint[] = Array.from({ length: 60 }, (_, i) => ({
  time: NOW - (59 - i) * DAY,
  value: 2e12 + i * 1e10,
  volume: 5e10 + i * 1e9,
}));
function total(options: MarketHistoryOptions = {}, points: readonly MarketHistoryPoint[] = POINTS) {
  const view = createTotalMarket(container, { width: 700, height: 300, ...options });
  open.push(view);
  view.setData({ points });
  view.render();
  return view;
}

describe('total market chart', () => {
  it('draws the total with its volume bars below and names both', () => {
    const view = total();
    expect(texts(view)).toEqual(
      expect.arrayContaining(['Total market cap  2.59T', 'Volume  109B', '2.2T', '2.4T']),
    );
    expect(label(view)).toBe(`Total market cap, 2.59T, +0.39%`);
    expect(view.valueToY(2.5e12)).toBeLessThan(view.valueToY(2.1e12));
    view.setPeriod(30);
    expect(view.items()).toHaveLength(30);
  });

  it('shows the value, its change, the volume and the change since the start in the card', () => {
    const text = cardText(total(), 1);
    for (const part of ['Oct 8, 2026', '2.01T', '+0.50%', 'Volume', '51B', 'Since Oct 7, 2026'])
      expect(text).toContain(part);
  });

  it('announces points by key and lists them newest first', () => {
    const view = total();
    press(view, 'ArrowLeft');
    expect(live(view)).toBe('Dec 5, 2026, 2.59T, +0.39%, Volume 109B');
    const rows = [...view.element().querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows[0]).toBe('Dec 5, 20262.59T+0.39%109B');
    expect(rows).toHaveLength(60);
  });

  it('gives the plot the whole height without volumes', () => {
    const bars = total();
    const plain = total(
      {},
      POINTS.map(({ time, value }) => ({ time, value })),
    );
    expect(texts(plain).join()).not.toContain('Volume');
    expect(plain.valueToY(2e12)).toBeGreaterThan(bars.valueToY(2e12) + 30);
    expect(texts(total({ volumeHeight: 0 })).join()).not.toContain('Volume');
  });

  it('can use a logarithmic scale, which needs positive values', () => {
    const points = [1, 10, 100, 1000].map((value, i) => ({ time: NOW + i * DAY, value }));
    const view = total({ scale: 'log', volumeHeight: 0 }, points);
    const [a, b, c] = [1, 10, 100].map((v) => view.valueToY(v)) as [number, number, number];
    expect(a - b).toBeCloseTo(b - c, 5);
    expect(texts(view)).toEqual(expect.arrayContaining(['10', '100', '1K']));
    view.setData({ points: [{ time: NOW, value: -5 }, ...points.slice(1)] });
    expect(view.items()).toHaveLength(3);
  });

  it('never repeats a number on its scale', () => {
    const points = [0, 1, 2, 3].map((i) => ({ time: NOW + i * DAY, value: 2.31e12 + i * 1e9 }));
    const axis = texts(total({}, points)).filter((t) => /^[\d.]+T$/.test(t));
    expect(axis.length).toBeGreaterThan(1);
    expect(new Set(axis).size).toBe(axis.length);
  });

  it('can change its texts, numbers and look', () => {
    const view = total({
      type: 'line',
      valueLabel: 'Everything',
      volumeLabel: 'Traded',
      valueFormat: (v) => `$${(v / 1e12).toFixed(1)}`,
      volumeFormat: (v) => `${v / 1e9} bn`,
    });
    expect(texts(view)).toEqual(expect.arrayContaining(['Everything  $2.6', 'Traded  109 bn']));
    expect(texts(total({ legend: false })).join()).not.toContain('Volume');
    expect(() => total({ color: 'nope!' })).toThrow(/color/);
    expect(() => total({ volumeHeight: 0.9 })).toThrow(/volumeHeight/);
    expect(() => view.applyOptions({ volumeHeight: -1 })).toThrow(/volumeHeight/);
  });

  it('never cuts off a number in a narrow legend', () => {
    const drawn = texts(total({ width: 200 }));
    expect(drawn).toContain('Total market cap  2.59T');
    expect(drawn).toContain('Volume  109B');
  });

  it('cleans what it is given and shows when there is nothing', () => {
    const view = total({}, [
      { time: NOW, value: 5, volume: -1 },
      { time: NOW - DAY, value: 10 },
      { time: NaN, value: 1 },
      { time: NOW + DAY, value: Infinity },
    ]);
    expect(view.items().map((i) => i.item)).toMatchObject([
      { time: NOW - DAY, value: 10, change: null, volume: null },
      { time: NOW, value: 5, change: -50, volume: null },
    ]);
    expect(label(view)).toContain(`${MINUS}50.00%`);
    expect(texts(total({}, []))).toContain('No data');
  });

  it('reads right to left with native digits', () => {
    const view = total({ locale: 'fa', nativeDigits: true });
    expect(view.element().dir).toBe('rtl');
    expect(texts(view)).toEqual(expect.arrayContaining(['ارزش کل بازار', 'حجم']));
    expect(label(view)).toContain('۲٫۵۹T');
  });
});

describe('market index chart', () => {
  const data = {
    points: POINTS.map(({ time }, i) => ({ time, value: 100 + i })),
    rebalances: [
      { time: NOW - 59 * DAY, added: ['A', 'B'], removed: [] },
      { time: NOW - DAY, added: ['C', 'D', 'E', 'F', 'G'], removed: ['B'] },
    ],
  };
  function index(options: MarketHistoryOptions = {}) {
    const view = createMarketIndex(container, { width: 700, height: 300, ...options });
    open.push(view);
    view.setData(data);
    view.render();
    return view;
  }

  it('shows the index and what changed on rebalancing days', () => {
    const view = index();
    expect(texts(view)).toContain('Market index  159.00');
    expect(view.items().filter((i) => i.item.rebalance)).toHaveLength(2);
    const text = cardText(view, 58);
    for (const part of ['Rebalanced', 'Added', 'C, D, E +2', 'Removed', 'B'])
      expect(text).toContain(part);
    expect(cardText(view, 57)).not.toContain('Rebalanced');
    press(view, 'End');
    press(view, 'ArrowLeft');
    expect(live(view)).toBe(
      'Dec 4, 2026, 158.00, +0.64%, Rebalanced, Added C, D, E, F, G, Removed B',
    );
  });

  it('uses Persian texts and can leave the marks out', () => {
    expect(cardText(index({ locale: 'fa' }), 58)).toContain('بازتنظیم');
    expect(index({ markers: false }).items()[58]!.item.rebalance).not.toBeNull();
  });
});
