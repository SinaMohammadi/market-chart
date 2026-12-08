// @vitest-environment jsdom
// Dominance views: the stacked shares over time and the donut. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createDominanceDonut } from './dominance-donut.js';
import type { DominanceDonutData, DominanceDonutOptions } from './dominance-donut.js';
import { createDominanceHistory } from './dominance-history.js';
import type { DominanceHistoryData, DominanceHistoryOptions } from './dominance-history.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
const MINUS = String.fromCharCode(0x2212);
const OVERRIDE = String.fromCharCode(0x202e);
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
const table = (view: View) => view.element().querySelector('table')!.textContent;
const card = (view: View) => view.element().querySelector('.mc-overview-card');
const label = (view: View) => view.element().getAttribute('aria-label');
const press = (view: View, key: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const pointer = (view: View, type: string, x: number, y: number) =>
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }),
  );

describe('dominance history', () => {
  const DATA: DominanceHistoryData = {
    assets: [{ symbol: 'A', name: 'Alpha' }, { symbol: 'B' }],
    points: Array.from({ length: 60 }, (_, i) => ({
      time: NOW - (59 - i) * DAY,
      shares: [50 + i / 10, 30],
      others: 20 - i / 10,
      total: 2.5e12,
    })),
  };
  function history(options: DominanceHistoryOptions = {}, data = DATA) {
    const view = createDominanceHistory(container, { width: 700, height: 300, ...options });
    open.push(view);
    view.setData(data);
    view.render();
    return view;
  }

  it('stacks the shares up to 100 and names them with their newest value', () => {
    const view = history();
    expect(texts(view)).toEqual(
      expect.arrayContaining(['0%', '40%', '100%', 'A  55.9%', 'B  30.0%', 'Others  14.1%']),
    );
    expect(view.valueToY(100)).toBeLessThan(view.valueToY(0));
    expect(label(view)).toBe('Dominance history, A 55.9%, B 30.0%');
    expect(view.items()).toHaveLength(60);
    view.setPeriod(30);
    expect(view.items()).toHaveLength(30);
  });

  it('shows every share and the total in the card, with their colours', () => {
    const view = history({ colors: ['#111111', '#222222'], othersColor: '#333333' });
    const { rect } = view.items()[0]!;
    pointer(view, 'pointermove', rect.x + 1, rect.y + 5);
    const text = card(view)!.textContent!;
    for (const part of ['Oct 7, 2026', 'A', '50.0%', 'B', '30.0%', 'Others', '20.0%', '2.5T'])
      expect(text).toContain(part);
    const swatches = [...card(view)!.querySelectorAll<HTMLElement>('[data-part="swatch"]')];
    expect(swatches.map((s) => s.style.background)).toEqual([
      'rgb(17, 17, 17)',
      'rgb(34, 34, 34)',
      'rgb(51, 51, 51)',
    ]);
  });

  it('announces days by key and lists them newest first', () => {
    const view = history();
    press(view, 'ArrowLeft');
    expect(live(view)).toBe('Dec 5, 2026, A 55.9%, B 30.0%, Others 14.1%');
    press(view, 'ArrowLeft');
    expect(live(view)).toContain('Dec 4, 2026');
    const rows = [...view.element().querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows).toHaveLength(60);
    expect(rows[0]).toContain('Dec 5, 2026');
  });

  it('draws lines on a scale that fits them, if asked', () => {
    const view = history({ type: 'lines' });
    expect(texts(view)).not.toContain('100%');
    expect(view.valueToY(55)).toBeGreaterThanOrEqual(0);
    view.applyOptions({ type: undefined });
    view.render();
    expect(view.valueToY(100) - view.valueToY(0)).toBeLessThan(-150);
  });

  it('can change its texts, numbers and parts', () => {
    const view = history({
      othersLabel: 'Rest',
      valueFormat: (share) => `${share.toFixed(0)} pts`,
      labels: false,
    });
    expect(texts(view)).toEqual(expect.arrayContaining(['A  56 pts', 'Rest  14 pts']));
    expect(texts(view)).not.toContain('A');
    expect(texts(history())).toContain('A');
    expect(texts(history({ legend: false }))).not.toContain('A  55.9%');
    expect(texts(history({ decimals: 0 }))).toContain('A  56%');
    expect(() => history({ colors: ['nope!'] })).toThrow(/colors/);
  });

  it('cleans what it is given: order, missing and broken shares, hidden characters', () => {
    const points = [
      { time: NOW, shares: [40] },
      { time: NOW - DAY, shares: [NaN, 300], others: 100 },
      { time: NaN, shares: [1, 1] },
      { time: NOW - 2 * DAY, shares: [0, 0], others: 0 },
    ];
    const assets = [{ symbol: `A${OVERRIDE}` }, { symbol: 'B' }];
    const view = history({}, { assets, points });
    expect(view.items().map((i) => i.item)).toEqual([
      { time: NOW - DAY, shares: [0, 75], others: 25, total: null },
      { time: NOW, shares: [40, 0], others: 60, total: null },
    ]);
    expect(texts(view).join('')).not.toContain(OVERRIDE);
    expect(texts(history({}, { assets: [], points: [] }))).toContain('No data');
  });

  it('wraps its legend in narrow views instead of cutting it off', () => {
    const assets = Array.from({ length: 8 }, (_, i) => ({ symbol: `SYN:${i}` }));
    const points = [NOW - DAY, NOW].map((time) => ({ time, shares: assets.map(() => 10) }));
    const view = history({ width: 320, height: 400 }, { assets, points });
    const drawn = drawnTexts(layer(view, 'main').getContext('2d')!);
    const names = drawn.filter((t) => /^(SYN:\d|Others) {2}/.test(t.text));
    expect(names).toHaveLength(9);
    expect(new Set(names.map((t) => t.y)).size).toBeGreaterThan(1);
    for (const t of names) expect(t.x).toBeLessThan(300);
  });

  it('keeps each name next to its colour right to left, and the share after it', () => {
    const view = history({ locale: 'fa' });
    const drawn = drawnTexts(layer(view, 'main').getContext('2d')!);
    const name = drawn.find((t) => t.text === 'B' && t.y < view.valueToY(100) - 5)!;
    const share = drawn.find((t) => t.text === '30.0%')!;
    expect(name.y).toBe(share.y);
    expect(name.x).toBeGreaterThan(share.x);
  });

  it('reads right to left with native digits', () => {
    const view = history({ locale: 'fa', nativeDigits: true });
    expect(view.element().dir).toBe('rtl');
    expect(label(view)).toContain('۵۵');
    expect(texts(view).join(' ')).toContain('بقیه');
  });
});

describe('dominance donut', () => {
  const DATA: DominanceDonutData = {
    time: NOW,
    changeDays: 30,
    assets: [
      { symbol: 'A', name: 'Alpha', marketCap: 5e11, change: -1.25 },
      { symbol: 'B', marketCap: 3e11, change: null },
    ],
    others: { marketCap: 2e11, change: 2 },
  };
  function donut(options: DominanceDonutOptions = {}, data = DATA) {
    const view = createDominanceDonut(container, { width: 500, height: 260, ...options });
    open.push(view);
    view.setData(data);
    view.render();
    return view;
  }

  it('shows the share of each asset and the largest one in the middle', () => {
    const view = donut();
    expect(view.items().map((i) => [i.item.symbol, i.item.share])).toEqual([
      ['A', 50],
      ['B', 30],
      ['', 20],
    ]);
    const t = texts(view);
    expect(t.filter((x) => x === '50.0%')).toHaveLength(2);
    expect(t).toEqual(expect.arrayContaining(['A', 'B', 'Others', '30.0%', '20.0%']));
    expect(label(view)).toBe('Market dominance, A 50.0%, B 30.0%');
    expect(table(view)).toContain('Others20.0%200B');
  });

  it('finds the slice under the pointer, not the hole or the corners', () => {
    const view = donut({ legend: false, width: 260 });
    const onSelect = vi.fn();
    view.on('select', onSelect);
    const at = (x: number, y: number) => view.itemAt(x, y)?.symbol ?? null;
    // A runs clockwise from the top to the bottom, B to about ten o'clock, the others back to the top.
    expect(at(230, 130)).toBe('A');
    expect(at(40, 160)).toBe('B');
    expect(at(90, 40)).toBe('');
    expect(at(130, 130)).toBeNull();
    expect(at(3, 3)).toBeNull();
    pointer(view, 'pointermove', 230, 130);
    const text = card(view)!.textContent!;
    for (const part of ['A', 'Alpha', '50.0%', '500B', `${MINUS}1.3`]) expect(text).toContain(part);
    pointer(view, 'click', 40, 160);
    expect(onSelect).toHaveBeenCalledWith({ item: expect.objectContaining({ symbol: 'B' }) });
  });

  it('also reacts to its list, and steps through the slices by key', () => {
    const view = donut();
    const { rect } = view.items()[1]!;
    expect(view.itemAt(rect.x + 5, rect.y + 5)?.symbol).toBe('B');
    press(view, 'ArrowRight');
    expect(live(view)).toBe('A, Alpha, 50.0%, Market cap 500B');
    press(view, 'ArrowDown');
    press(view, 'ArrowRight');
    expect(live(view)).toBe('Others, 20.0%, Market cap 200B');
    press(view, 'ArrowRight');
    expect(view.focusedItem()!.others).toBe(false);
  });

  it('can be a pie with your own texts, colours and start', () => {
    const view = donut({
      hole: 0,
      startAngle: 180,
      othersLabel: 'Rest',
      width: 260,
      legend: false,
    });
    expect(view.itemAt(131, 120)).not.toBeNull();
    expect(view.itemAt(230, 130)?.symbol).toBe('B');
    expect(texts(view)).not.toContain('50.0%');
    const own = donut({ centerText: '1T', centerCaption: 'All of it' });
    expect(texts(own)).toEqual(expect.arrayContaining(['1T', 'All of it']));
    expect(() => donut({ hole: 1 })).toThrow(/hole/);
    expect(() => donut({ gap: -1 })).toThrow(/gap/);
    expect(() => donut({ startAngle: NaN })).toThrow(/startAngle/);
    expect(() => view.applyOptions({ hole: 2 })).toThrow(/hole/);
  });

  it('leaves a number out of the hole rather than cutting it off', () => {
    const tiny = donut({ width: 90, height: 90, legend: false, decimals: 8 });
    expect(texts(tiny)).toEqual([]);
  });

  it('skips broken values, draws a single asset and shows when there is no data', () => {
    const assets = [
      { symbol: 'A', marketCap: 5 },
      { symbol: 'X', marketCap: NaN },
      { symbol: 'Y', marketCap: -3 },
    ];
    const view = donut({ legend: false, width: 260 }, { assets });
    expect(view.items()).toHaveLength(1);
    for (const x of [40, 230]) expect(view.itemAt(x, 130)?.share).toBe(100);
    expect(texts(donut({}, { assets: [] }))).toContain('No data');
  });

  it('puts the list under the donut in narrow views, and on the left right to left', () => {
    const narrow = donut({ width: 220, height: 320 });
    expect(narrow.items()[0]!.rect.y).toBeGreaterThan(150);
    const ltr = donut().items()[0]!.rect;
    const rtl = donut({ locale: 'ar', nativeDigits: true });
    expect(rtl.items()[0]!.rect.x).toBeLessThan(ltr.x);
    expect(texts(rtl).join(' ')).toContain('٥٠');
  });
});
