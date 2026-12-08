// @vitest-environment jsdom
// RSI views: the scatter of all assets and the gauge of their average. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createMarketRsiGauge, marketRsiBands } from './market-rsi-gauge.js';
import { createMarketRsiScatter } from './market-rsi-scatter.js';
import type { MarketRsiScatterData, MarketRsiScatterOptions } from './market-rsi-scatter.js';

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
  destroy(): void;
}
const layer = (view: View, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const texts = (view: View) => drawnTexts(layer(view, 'main').getContext('2d')!).map((t) => t.text);
const press = (view: View, key: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const live = (view: View) => view.element().querySelector('[aria-live]')!.textContent;

const DATA: MarketRsiScatterData = {
  average: 51.25,
  assets: [
    { symbol: 'AAA', name: 'Coin A', rsi: 75, previous: 71.5, marketCap: 1e12 },
    { symbol: 'BBB', rsi: 50, previous: 52, marketCap: 1e11 },
    { symbol: 'CCC', rsi: 28, marketCap: 1e10 },
    { symbol: 'DDD', rsi: 52, marketCap: 1e9 },
  ],
};

function scatter(options: MarketRsiScatterOptions = {}, data: MarketRsiScatterData = DATA) {
  const view = createMarketRsiScatter(container, { width: 600, height: 360, ...options });
  open.push(view);
  view.setData(data);
  view.render();
  return view;
}
type Scatter = ReturnType<typeof scatter>;
const centre = (view: Scatter, symbol: string) => {
  const { rect } = view.items().find((t) => t.item.symbol === symbol)!;
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};
const cardText = (view: Scatter, symbol: string) => {
  const { x, y } = centre(view, symbol);
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
  );
  return view.element().querySelector('.mc-overview-card')!.textContent!;
};

describe('market RSI scatter', () => {
  it('places assets by market cap (logarithmic) and RSI', () => {
    const view = scatter();
    const [a, b, c, d] = ['AAA', 'BBB', 'CCC', 'DDD'].map((s) => centre(view, s));
    expect(a!.x - b!.x).toBeCloseTo(b!.x - c!.x, 3);
    expect(b!.x - c!.x).toBeCloseTo(c!.x - d!.x, 3);
    expect(d!.x).toBeLessThan(c!.x);
    expect(a!.y).toBeLessThan(d!.y);
    expect(c!.y - b!.y).toBeCloseTo(((50 - 28) / (75 - 50)) * (b!.y - a!.y), 3);
    expect(view.items().map((t) => t.item.band)).toEqual([
      'neutral',
      'oversold',
      'neutral',
      'overbought',
    ]);
  });

  it('names the zones with their counts, the bounds, the average and the symbols', () => {
    const t = texts(scatter());
    for (const text of ['Oversold', 'Neutral', 'Overbought', '30', '70', 'Average  51.3', 'AAA'])
      expect(t).toContain(text);
    expect(t.filter((text) => text === '1' || text === '2')).toEqual(['1', '2', '1']);
    expect(t).toContain('100B');
    expect(texts(scatter({ labels: false }))).not.toContain('AAA');
    expect(texts(scatter({}, { assets: DATA.assets })).join()).not.toContain('Average');
  });

  it('spreads the assets evenly when one has no market cap, or by your own value', () => {
    const some = { assets: [...DATA.assets, { symbol: 'EEE', rsi: 40 }] };
    const xs = (view: Scatter) => view.items().map((t) => t.item.symbol);
    const even = scatter({}, some);
    expect(xs(even)).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    expect(centre(even, 'BBB').x - centre(even, 'AAA').x).toBeCloseTo(
      centre(even, 'EEE').x - centre(even, 'DDD').x,
      3,
    );
    // Asked for, the market cap leaves out those without one.
    expect(xs(scatter({ x: 'marketCap' }, some))).toEqual(['DDD', 'CCC', 'BBB', 'AAA']);
    const own = scatter({ x: (a) => a.rsi - 40, xLabel: 'Distance', xFormat: (v) => `${v} pt` });
    expect(xs(own)).toEqual(['CCC', 'BBB', 'DDD', 'AAA']);
    expect(texts(own)).toContain('Distance');
    expect(cardText(own, 'CCC')).toContain('-12 pt');
  });

  it('shows the value, its zone, its change and the market cap in the card', () => {
    const text = cardText(scatter(), 'AAA');
    for (const part of ['AAA', 'Coin A', '75.0', 'Overbought', 'Change', '+3.5', '1T'])
      expect(text).toContain(part);
    expect(cardText(scatter(), 'BBB')).toContain(`${MINUS}2.0`);
    expect(cardText(scatter(), 'CCC')).not.toContain('Change');
  });

  it('picks the nearest of overlapping dots', () => {
    const view = scatter(
      { x: (a) => a.marketCap ?? null, xScale: 'linear', dotSize: 30 },
      {
        assets: [
          { symbol: 'A', rsi: 50, marketCap: 100 },
          { symbol: 'B', rsi: 50, marketCap: 102 },
          { symbol: 'C', rsi: 50, marketCap: 200 },
        ],
      },
    );
    const a = centre(view, 'A');
    const b = centre(view, 'B');
    expect(b.x - a.x).toBeLessThan(15);
    expect(view.itemAt(a.x - 1, a.y)!.symbol).toBe('A');
    expect(view.itemAt(b.x + 1, b.y)!.symbol).toBe('B');
    expect(view.itemAt(a.x, a.y - 60)).toBeNull();
  });

  it('moves along the market cap with left and right, along the RSI with up and down', () => {
    const view = scatter();
    const onSelect = vi.fn();
    view.on('select', onSelect);
    press(view, 'ArrowRight');
    expect(live(view)).toBe('DDD, 52.0, Neutral');
    press(view, 'ArrowRight');
    expect(view.focusedItem()!.symbol).toBe('CCC');
    press(view, 'ArrowUp');
    expect(view.focusedItem()!.symbol).toBe('BBB');
    press(view, 'ArrowUp');
    press(view, 'ArrowUp');
    press(view, 'ArrowUp');
    expect(live(view)).toBe('AAA, Coin A, 75.0, Overbought');
    press(view, 'Enter');
    expect(onSelect.mock.calls[0]![0].item.symbol).toBe('AAA');
  });

  it('describes itself and lists the highest values first', () => {
    const view = scatter();
    expect(view.element().getAttribute('aria-label')).toBe(
      'RSI of the market, 4 symbols, Average 51.3, Oversold 1, Neutral 2, Overbought 1',
    );
    const rows = [...view.element().querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows[0]).toBe('AAA75.0Overbought+3.51T');
    expect(rows).toHaveLength(4);
  });

  it('names the zone of the value as shown', () => {
    const data = { assets: [{ symbol: 'A', rsi: 69.96 }] };
    expect(scatter({}, data).items()[0]!.item.band).toBe('overbought');
    expect(scatter({ decimals: 2 }, data).items()[0]!.item.band).toBe('neutral');
  });

  it('can change its bounds, bands, range, texts and colours', () => {
    const bounds = scatter({ rsiBounds: [20, 80] });
    expect(new Set(bounds.items().map((t) => t.item.band))).toEqual(new Set(['neutral']));
    const own = scatter(
      {
        range: [-100, 100],
        bands: [
          { key: 'cold', label: 'Cold', color: '#123456' },
          { key: 'hot', label: 'Hot', from: 0 },
        ],
        valueFormat: (v) => `${v} u`,
        averageLabel: 'Middle',
      },
      { average: 5, assets: [{ symbol: 'A', rsi: -40 }] },
    );
    const t = texts(own);
    for (const text of ['Cold', 'Hot', 'Middle  5 u']) expect(t).toContain(text);
    expect(own.items()[0]!.item.band).toBe('cold');
    own.applyOptions({ averageLabel: undefined });
    own.render();
    expect(texts(own)).toContain('Average  5 u');
    expect(() => scatter({ rsiBounds: [70, 30] })).toThrow('bounds');
    expect(() => scatter({ dotSize: 0 })).toThrow('dotSize');
    expect(() => bounds.applyOptions({ rsiColors: ['red', 'x', 'y'] })).toThrow('colours');
  });

  it('cleans what it is given and shows when there is nothing', () => {
    const view = scatter(
      {},
      {
        average: NaN,
        assets: [
          { symbol: 'A', rsi: NaN },
          { symbol: 'B', rsi: 120 },
          { symbol: 'C', rsi: 40 },
        ],
      },
    );
    expect(view.items().map((t) => t.item.symbol)).toEqual(['C']);
    view.setData({ assets: [] });
    view.render();
    expect(texts(view)).toContain('No data');
    expect(view.element().getAttribute('aria-label')).toBe('RSI of the market, No data');
    expect(scatter({ width: 40, height: 30 }).items()).toBeDefined();
  });

  it('keeps labels inside the plot and off each other', () => {
    const assets = Array.from({ length: 60 }, (_, i) => ({
      symbol: `SYN:${i}`,
      rsi: 35 + ((i * 37) % 30),
      marketCap: 1e9 * 1.1 ** i,
    }));
    const view = scatter({}, { assets });
    const names = drawnTexts(layer(view, 'main').getContext('2d')!).filter((t) =>
      t.text.startsWith('SYN:'),
    );
    expect(names.length).toBeGreaterThan(5);
    for (const a of names)
      for (const b of names)
        if (a !== b) expect(Math.abs(a.y - b.y) > 8 || Math.abs(a.x - b.x) > 20).toBe(true);
  });

  it('keeps labels off the line of the average', () => {
    const view = scatter({}, { average: 56, assets: [{ symbol: 'AAA', rsi: 56 }] });
    const name = drawnTexts(layer(view, 'main').getContext('2d')!).find((t) => t.text === 'AAA')!;
    expect(Math.abs(name.y - centre(view, 'AAA').y)).toBeGreaterThan(8);
  });

  it('reads right to left with native digits', () => {
    const view = scatter({ locale: 'fa', nativeDigits: true });
    const t = texts(view);
    for (const text of ['اشباع خرید', 'اشباع فروش', '۷۰', '۵۱٫۳']) expect(t).toContain(text);
    expect(view.element().dir).toBe('rtl');
    // The plot itself is not mirrored.
    expect(centre(view, 'DDD').x).toBeLessThan(centre(view, 'AAA').x);
  });
});

describe('market RSI gauge', () => {
  it('shows the average on the three zones', () => {
    const view = createMarketRsiGauge(container, { width: 400, height: 260 });
    open.push(view);
    const band = (value: number) => {
      view.setData({ value });
      view.render();
      return view.items()[0]!.item.band;
    };
    expect([30, 31, 69, 70].map(band)).toEqual(['oversold', 'neutral', 'neutral', 'overbought']);
    expect(view.element().getAttribute('aria-label')).toBe('Average RSI, 70, Overbought');
    expect(view.element().querySelector('[role="meter"]')!.getAttribute('aria-valuenow')).toBe(
      '70',
    );
    view.applyOptions({ rsiBounds: [20, 80] });
    view.render();
    expect(view.items()[0]!.item.band).toBe('neutral');
    view.applyOptions({ rsiBounds: undefined });
    view.render();
    expect(view.items()[0]!.item.band).toBe('overbought');
  });

  it('offers its zones as bands for the other views', () => {
    expect(marketRsiBands([25, 75], ['#111111', '#222222', '#333333'])).toEqual([
      { key: 'oversold', color: '#111111' },
      { key: 'neutral', from: 25, fromExclusive: true, color: '#222222' },
      { key: 'overbought', from: 75, color: '#333333' },
    ]);
  });
});
