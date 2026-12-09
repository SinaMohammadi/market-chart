// @vitest-environment jsdom
// Others lead views: the scale, the bars against the benchmark and the history. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createOutperformanceBars } from './outperformance-bars.js';
import type { OutperformanceBarsData, OutperformanceBarsOptions } from './outperformance-bars.js';
import {
  outperformanceBands,
  createOutperformanceHistory,
  createOutperformanceScale,
} from './outperformance-views.js';
import type { OutperformanceScaleOptions } from './outperformance-views.js';
import { createSentimentGauge } from './sentiment-gauge.js';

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
  render(): void;
  destroy(): void;
}
const keep = <V extends View>(view: V): V => {
  open.push(view);
  return view;
};
const layer = (view: View, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const context = (view: View) => layer(view, 'main').getContext('2d')!;
const drawn = (view: View) => drawnTexts(context(view));
const texts = (view: View) => drawn(view).map((t) => t.text);
/** Rectangles filled in a fresh frame, with their colours. */
function rects(view: View & { applyOptions(patch: object): void }) {
  const ctx = context(view);
  const found: { x: number; y: number; width: number; height: number; color: unknown }[] = [];
  Object.assign(ctx, {
    fillRect: (x: number, y: number, width: number, height: number) =>
      found.push({ x, y, width, height, color: ctx.fillStyle }),
  });
  clearDrawnTexts(ctx);
  view.applyOptions({});
  view.render();
  return found;
}
const press = (view: View, key: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const live = (view: View) => view.element().querySelector('[aria-live]')!.textContent;

describe('outperformance scale', () => {
  function scale(options: OutperformanceScaleOptions = {}, value: number | null = 62) {
    const view = keep(
      createOutperformanceScale(container, { width: 800, height: 160, ...options }),
    );
    view.setData({ value, time: NOW, comparisons: [{ key: 'lastMonth', value: 20 }] });
    view.render();
    return view;
  }

  it("is a line from the benchmark's zone to the others' zone with the value and its zone", () => {
    const t = texts(scale({ comparisonPosition: 'none' }));
    for (const text of ['62', 'Mixed', 'Benchmark leads', 'Others lead', '0', '25', '75', '100'])
      expect(t).toContain(text);
    // Bands lie next to each other on one line, the lowest at the left.
    const view = scale({ comparisonPosition: 'none' });
    const bar = rects(view).filter((r) => r.height > 4 && r.y > 10 && r.width < 700);
    expect(bar).toHaveLength(3);
    expect(new Set(bar.map((r) => r.y)).size).toBe(1);
    expect(bar[0]!.x).toBeLessThan(bar[1]!.x);
    expect(bar[1]!.width / bar[0]!.width).toBeCloseTo(2, 1);
  });

  it("counts exactly 25 as the benchmark's zone and exactly 75 as the others' zone", () => {
    const zone = (value: number) => scale({}, value).items()[0]!.item.band;
    expect([25, 26, 74, 75].map(zone)).toEqual(['benchmark', 'mixed', 'mixed', 'others']);
  });

  it('is a meter with comparisons, like the gauge', () => {
    const view = scale({}, 80);
    expect(view.element().getAttribute('aria-label')).toBe('Outperformance index, 80, Others lead');
    expect(view.element().querySelector('[role="meter"]')!.getAttribute('aria-valuetext')).toBe(
      '80, Others lead',
    );
    expect(texts(view)).toContain('Last month');
    expect(view.items()[1]!.item.band).toBe('benchmark');
  });

  it('can be changed completely, and goes back to the three zones', () => {
    const view = scale({
      outperformanceBounds: [40, 60],
      outperformanceColors: ['#111111', '#222222', '#333333'],
    });
    expect(view.items()[0]!.item.band).toBe('others');
    expect(rects(view).map((r) => r.color)).toContain('#333333');
    view.applyOptions({ bands: [{ key: 'a' }, { key: 'b' }], shape: 'arc' });
    expect(view.items()[0]!.item.band).toBe('b');
    view.applyOptions({
      bands: undefined,
      outperformanceBounds: undefined,
      outperformanceColors: undefined,
    });
    expect(view.items()[0]!.item.band).toBe('mixed');
    view.applyOptions({
      messages: { 'overview.outperformance.othersLead': 'Coins lead' },
      shape: undefined,
    });
    view.render();
    expect(texts(view)).toContain('Coins lead');
    expect(() => view.applyOptions({ outperformanceBounds: [75, 25] })).toThrow(/bounds/);
    expect(() => scale({ outperformanceColors: ['red', '#222222', '#333333'] })).toThrow(/bands/);
  });

  it('draws every ring and pointer on the line, and keeps 0 at the left in Persian', () => {
    for (const ring of ['bands', 'gradient', 'progress'] as const)
      for (const pointer of ['needle', 'marker', 'none'] as const)
        expect(texts(scale({ ring, pointer }))).toContain('62');
    const fa = drawn(scale({ locale: 'fa', comparisonPosition: 'none' }));
    const x = (text: string) => fa.find((t) => t.text === text)!.x;
    expect(x('برتری معیار')).toBeLessThan(x('برتری دیگر دارایی‌ها'));
  });

  it('leaves out what does not fit, never the value', () => {
    const t = texts(scale({ width: 200, height: 60, comparisonPosition: 'none' }));
    expect(t).toContain('62');
    expect(t).not.toContain('25');
    expect(texts(scale({}, null))).toContain('No data');
  });

  it('lends its bands to the sentiment gauge, which can be a line too', () => {
    const view = keep(
      createSentimentGauge(container, { width: 400, height: 240, bands: outperformanceBands() }),
    );
    view.setData({ value: 90 });
    view.render();
    expect(texts(view)).toContain('Others lead');
    view.applyOptions({ bands: undefined, shape: 'line' });
    view.render();
    expect(texts(view)).toContain('Very high');
  });
});

describe('outperformance history', () => {
  it('shades the three zones behind the index', () => {
    const points = Array.from({ length: 60 }, (_, i) => ({
      time: NOW - (59 - i) * DAY,
      value: i === 59 ? 75 : i === 58 ? 25 : 50,
    }));
    const view = keep(createOutperformanceHistory(container, { width: 800, height: 360 }));
    view.setData({ points, price: points });
    view.render();
    expect(texts(view)).toEqual(
      expect.arrayContaining(['Benchmark leads', 'Mixed', 'Others lead', '25', '75']),
    );
    expect(texts(view)).toContain('Outperformance index');
    expect(view.element().getAttribute('aria-label')).toBe(
      'Outperformance history, 75, Others lead',
    );
    expect(
      view
        .items()
        .slice(-3)
        .map((i) => i.item.band),
    ).toEqual(['mixed', 'benchmark', 'others']);
    view.applyOptions({ outperformanceBounds: [10, 90] });
    expect(view.items().at(-1)!.item.band).toBe('mixed');
  });
});

describe('outperformance bars', () => {
  it('refuses colours that could load something from a card', () => {
    const url = 'url(https://example.invalid/x)';
    for (const key of ['beatColor', 'lagColor'])
      expect(() => createOutperformanceBars(container, { [key]: url })).toThrow(key);
    const view = keep(createOutperformanceBars(container, { width: 400, height: 200 }));
    expect(() => view.applyOptions({ beatColor: url })).toThrow('beatColor');
  });

  const DATA: OutperformanceBarsData = {
    benchmarkChange: 10,
    assets: [
      { symbol: 'B', change: 5, beats: false },
      { symbol: 'A', name: 'Alpha', change: 40, beats: true },
      { symbol: 'C', change: -20, beats: false },
      { symbol: 'D', change: 12 },
    ],
  };
  function bars(options: OutperformanceBarsOptions = {}, data = DATA) {
    const view = keep(createOutperformanceBars(container, { width: 600, height: 300, ...options }));
    view.setData(data);
    view.render();
    return view;
  }
  const symbols = (view: ReturnType<typeof bars>) => view.items().map((i) => i.item.symbol);

  it('sorts the assets and draws them against the benchmark line', () => {
    const view = bars();
    expect(symbols(view)).toEqual(['A', 'D', 'B', 'C']);
    expect(view.items().map((i) => i.item.beats)).toEqual([true, true, false, false]);
    const t = texts(view);
    expect(t).toEqual(expect.arrayContaining(['A', 'B', 'C', 'D', 'Benchmark  +10.00%']));
    expect(t).toEqual(expect.arrayContaining(['Beats the benchmark  2', 'Does not beat it  2']));
    // A gain stands above zero, a loss below it.
    const zero = view.valueToY(0);
    expect(view.valueToY(10)).toBeLessThan(zero);
    const tall = rects(bars({ beatColor: '#111111', lagColor: '#222222' }));
    const gain = tall.filter((r) => r.color === '#111111' && r.width > 30);
    const rest = tall.filter((r) => r.color === '#222222' && r.width > 30);
    expect(gain).toHaveLength(2);
    expect(gain[0]!.y + gain[0]!.height).toBeCloseTo(zero, 0);
    expect(rest.at(-1)!.y).toBeCloseTo(zero, 0);
  });

  it('can measure from the benchmark, keep your order, or start with the worst', () => {
    expect(symbols(bars({ order: 'worst' }))).toEqual(['C', 'B', 'D', 'A']);
    expect(symbols(bars({ order: 'given' }))).toEqual(['B', 'A', 'C', 'D']);
    const view = bars({ baseline: 'benchmark', lagColor: '#222222' });
    const rest = rects(view).filter((r) => r.color === '#222222' && r.width > 30);
    // Both of them hang from the benchmark line.
    for (const r of rest) expect(r.y).toBeCloseTo(view.valueToY(10), 0);
  });

  it('puts the benchmark label where it covers no bars', () => {
    const assets = Array.from({ length: 40 }, (_, i) => ({
      symbol: `SYN:${i}`,
      change: 90 - i * 4,
    }));
    for (const benchmarkChange of [-25, 25])
      for (const order of ['best', 'worst'] as const)
        for (const locale of ['en', 'fa']) {
          const look = { order, locale, beatColor: '#111111', lagColor: '#222222' };
          const view = bars(look, { benchmarkChange, assets });
          const boxes = rects(view).filter((r) => /^#(111111|222222)$/.test(String(r.color)));
          const label = drawn(view).find((t) => t.text.includes('25'))!;
          const covered = boxes.filter(
            (r) =>
              r.height > 12 &&
              Math.abs(r.x + r.width / 2 - label.x) < 40 &&
              r.y < label.y + 4 &&
              r.y + r.height > label.y - 4,
          );
          expect(covered, `${benchmarkChange} ${order} ${locale}`).toEqual([]);
        }
  });

  it('cuts extreme bars at maxChange, but not their numbers', () => {
    const data = { ...DATA, assets: [...DATA.assets, { symbol: 'X', change: 900 }] };
    const free = bars({}, data);
    const cut = bars({ maxChange: 50 }, data);
    expect(cut.valueToY(50) - cut.valueToY(40)).toBeLessThan(
      (free.valueToY(50) - free.valueToY(40)) * 5,
    );
    expect(cut.element().querySelector('table')!.textContent).toContain('+900.00%');
    expect(() => bars({ maxChange: 0 })).toThrow(/maxChange/);
  });

  it('shows a card with change, benchmark, difference and rank', () => {
    const view = bars();
    const r = view.items()[0]!.rect;
    layer(view, 'overlay').dispatchEvent(
      new MouseEvent('pointermove', { clientX: r.x + r.width / 2, clientY: 100, bubbles: true }),
    );
    const card = view.element().querySelector('.mc-overview-card')!.textContent!;
    for (const text of [
      'A',
      'Alpha',
      '+40.00%',
      '+10.00%',
      '+30.00',
      '1 / 4',
      'Beats the benchmark',
    ])
      expect(card).toContain(text);
  });

  it('steps through the bars by key, announces them, and mirrors right to left', () => {
    const view = bars();
    const seen = vi.fn();
    view.on('select', seen);
    press(view, 'ArrowRight');
    press(view, 'ArrowRight');
    expect(live(view)).toBe('D, +12.00%, Beats the benchmark');
    press(view, 'Enter');
    expect(seen.mock.calls[0]![0].item.symbol).toBe('D');
    const fa = bars({ locale: 'fa', nativeDigits: true });
    expect(fa.items()[0]!.rect.x).toBeGreaterThan(fa.items()[3]!.rect.x);
    press(fa, 'ArrowLeft');
    press(fa, 'ArrowLeft');
    expect(live(fa)).toContain('D');
    expect(live(fa)).toContain('۱۲');
  });

  it('keeps every one of 1,000 narrow bars reachable, and skips invalid changes', () => {
    const assets = Array.from({ length: 1200 }, (_, i) => ({
      symbol: `S${i}`,
      change: i % 100 === 99 ? NaN : i,
    }));
    const view = bars({ width: 300 }, { benchmarkChange: 3, assets });
    expect(view.items()).toHaveLength(1000);
    expect(texts(view)).not.toContain('S5');
    press(view, 'Home');
    const first = view.focusedItem()!.symbol;
    press(view, 'ArrowRight');
    expect(view.focusedItem()!.symbol).not.toBe(first);
  });

  it('hides its parts, takes own texts and shows when there is no data', () => {
    const plain = texts(bars({ labels: false, legend: false, benchmarkLabel: 'SYN:BASE' }));
    expect(plain).not.toContain('A');
    expect(plain).not.toContain('Beats the benchmark  2');
    expect(plain).toContain('SYN:BASE  +10.00%');
    const own = bars({ messages: { 'overview.outperformance.beats': 'Ahead' }, decimals: 0 });
    expect(texts(own)).toEqual(expect.arrayContaining(['Ahead  2', 'Benchmark  +10%']));
    expect(texts(bars({}, { benchmarkChange: 1, assets: [] }))).toContain('No data');
    expect(texts(bars({}, { ...DATA, benchmarkChange: NaN }))).toContain('No data');
    expect(texts(bars({}, { ...DATA, benchmarkChange: -5 }))).toContain(`Benchmark  ${MINUS}5.00%`);
  });
});
