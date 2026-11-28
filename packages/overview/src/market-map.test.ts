// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '@market-chart/i18n';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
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

// SIMULATED market: invented symbols, sizes and changes.
const items: MarketMapItem[] = [
  { symbol: 'SYN.A', name: 'Alpha', group: 'Tech', size: 900, change: 2.5 },
  { symbol: 'SYN.B', name: 'Bravo', group: 'Tech', size: 500, change: -1.2 },
  { symbol: 'SYN.C', group: 'Tech', size: 100, change: 0.3 },
  { symbol: 'SYN.D', name: 'Delta', group: 'Energy', size: 400, change: -3.4 },
  { symbol: 'SYN.E', group: 'Energy', size: 200, change: null },
  { symbol: 'SYN.F', group: 'Health', size: 300, change: 1 },
];

function make(options: Parameters<typeof createMarketMap>[1] = {}): MarketMap {
  const view = createMarketMap(container, { width: 600, height: 400, ...options });
  views.push(view);
  return view;
}
const mainContext = (view: MarketMap) =>
  view.element().querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!;
const texts = (view: MarketMap) => drawnTexts(mainContext(view)).map((t) => t.text);
const overlayCanvas = (view: MarketMap) =>
  view.element().querySelector<HTMLCanvasElement>('canvas[data-layer="overlay"]')!;
function clickAt(view: MarketMap, x: number, y: number) {
  overlayCanvas(view).dispatchEvent(
    new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }),
  );
}
const key = (view: MarketMap, k: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const centre = (view: MarketMap, symbol: string) => {
  const r = view.tiles().find((t) => t.item.symbol === symbol)!.rect;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

describe('market map', () => {
  it('lays out one tile per symbol, sized by value and grouped by sector', () => {
    const view = make();
    view.setData(items);
    view.render();
    const tiles = view.tiles();
    expect(tiles).toHaveLength(6);
    const area = (s: string) => {
      const r = tiles.find((t) => t.item.symbol === s)!.rect;
      return r.width * r.height;
    };
    expect(area('SYN.A')).toBeGreaterThan(area('SYN.B'));
    expect(area('SYN.B')).toBeGreaterThan(area('SYN.C'));
    const groups = view.groups();
    expect(groups.map((g) => g.name)).toEqual(['Tech', 'Energy', 'Health']);
    // Size-weighted change; symbols without a change are left out of the average.
    expect(groups[0]!.change).toBeCloseTo((900 * 2.5 - 500 * 1.2 + 100 * 0.3) / 1500, 9);
    expect(groups[1]!.change).toBeCloseTo(-3.4, 9);
    // Tiles of a group lie inside its rectangle, below the header.
    const tech = groups[0]!;
    for (const tile of tiles.filter((t) => t.item.group === 'Tech')) {
      expect(tile.rect.x).toBeGreaterThanOrEqual(tech.rect.x - 1e-6);
      expect(tile.rect.y).toBeGreaterThanOrEqual(tech.rect.y + tech.headerHeight - 1e-6);
      expect(tile.rect.x + tile.rect.width).toBeLessThanOrEqual(
        tech.rect.x + tech.rect.width + 1e-6,
      );
    }
    expect(texts(view)).toEqual(expect.arrayContaining(['SYN.A', '+2.50%']));
    // Group headers show the group's weighted change.
    expect(texts(view)).toContain('Tech  +1.12%');
  });

  it('colours tiles by change with the theme colours', () => {
    const view = make({ colorScale: { range: 2.5 } });
    view.setData(items);
    view.render();
    const fill = (s: string) => view.tiles().find((t) => t.item.symbol === s)!.color;
    expect(fill('SYN.A')).toBe('rgb(38, 166, 154)');
    expect(fill('SYN.D')).toBe('rgb(239, 83, 80)');
    // No change: the neutral colour.
    expect(fill('SYN.E')).toBe('rgb(58, 62, 74)');
  });

  it('drills into a sector from its header and back with Escape or the back bar', () => {
    const view = make();
    view.setData(items);
    view.render();
    const drill = vi.fn();
    view.on('drill', drill);
    const tech = view.groups()[0]!;
    clickAt(view, tech.rect.x + 10, tech.rect.y + tech.headerHeight / 2);
    expect(view.currentGroup()).toBe('Tech');
    expect(drill).toHaveBeenLastCalledWith({ group: 'Tech' });
    view.render();
    expect(view.tiles().map((t) => t.item.symbol)).toEqual(['SYN.A', 'SYN.B', 'SYN.C']);
    expect(texts(view).some((t) => t.includes('All / Tech'))).toBe(true);
    key(view, 'Escape');
    expect(view.currentGroup()).toBeNull();
    view.drillDown('Energy');
    view.render();
    // The back bar at the top returns to all sectors.
    clickAt(view, 20, 5);
    expect(view.currentGroup()).toBeNull();
    expect(drill).toHaveBeenLastCalledWith({ group: null });
    expect(() => view.drillDown('Nope')).toThrow(/unknown group/);
  });

  it('selects symbols by click and keyboard and announces the focused one', () => {
    const view = make();
    view.setData(items);
    view.render();
    const select = vi.fn();
    view.on('select', select);
    const a = centre(view, 'SYN.A');
    clickAt(view, a.x, a.y);
    expect(select).toHaveBeenLastCalledWith({
      item: { type: 'item', item: expect.objectContaining({ symbol: 'SYN.A' }) },
    });

    view.element().focus();
    view.focusItem((node) => node.type === 'item' && node.item.symbol === 'SYN.A');
    const live = view.element().querySelector('[aria-live]')!;
    expect(live.textContent).toBe('SYN.A, Alpha, Tech, +2.50%, Size 900');
    key(view, 'ArrowDown');
    const below = view.focusedItem();
    expect(below).not.toBeNull();
    key(view, 'Enter');
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('mirrors the layout from right to left and uses local digits', () => {
    const ltr = make();
    ltr.setData(items);
    ltr.render();
    const rtl = make({ locale: 'fa', nativeDigits: true });
    rtl.setData(items);
    rtl.render();
    expect(rtl.element().dir).toBe('rtl');
    const l = ltr.tiles().find((t) => t.item.symbol === 'SYN.A')!.rect;
    const r = rtl.tiles().find((t) => t.item.symbol === 'SYN.A')!.rect;
    expect(r.x).toBeCloseTo(600 - l.x - l.width, 6);
    expect(r.y).toBeCloseTo(l.y, 6);
    expect(texts(rtl)).toContain('+۲٫۵۰%');
    expect(rtl.element().getAttribute('aria-label')).toBe('نقشه بازار، ۶ نماد');
  });

  it('offers the data as a table and a label for screen readers', () => {
    const view = make({ sizeLabel: 'Market cap' });
    view.setData(items);
    view.render();
    const root = view.element();
    expect(root.getAttribute('role')).toBe('group');
    expect(root.getAttribute('aria-roledescription')).toBe('Market map');
    expect(root.getAttribute('aria-label')).toBe('Market map, 6 symbols');
    expect(root.tabIndex).toBe(0);
    const rows = [...root.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows[0]).toEqual(['SYN.A', 'Alpha', 'Tech', '+2.50%', '900']);
    expect(rows[4]).toEqual(['SYN.E', '', 'Energy', '', '200']);
    expect([...root.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'Symbol',
      'Name',
      'Sector',
      'Change',
      'Market cap',
    ]);
    expect(root.querySelectorAll('canvas[aria-hidden="true"]')).toHaveLength(2);
  });

  it('follows an I18n instance and its language changes', () => {
    const i18n = createI18n({ locale: 'en' });
    const view = make({ i18n });
    view.setData(items);
    view.render();
    expect(view.element().getAttribute('aria-label')).toBe('Market map, 6 symbols');
    i18n.setLocale('ar');
    view.render();
    expect(view.element().dir).toBe('rtl');
    expect(view.element().getAttribute('aria-roledescription')).toBe('خريطة السوق');
  });

  it('cleans labels, skips unusable entries and draws without groups', () => {
    const bidi = String.fromCharCode(0x202e);
    const view = make();
    view.setData([
      { symbol: `X${bidi}Y`, size: 10, change: 1 },
      { symbol: 'NOSIZE', size: 0, change: 1 },
      { symbol: '', size: 5, change: 1 },
      { symbol: 'BAD', size: Number.NaN, change: 1 },
      { symbol: 'OK', size: 5, change: Number.POSITIVE_INFINITY },
    ]);
    view.render();
    expect(view.tiles().map((t) => t.item.symbol)).toEqual(['X Y', 'OK']);
    expect(view.tiles()[1]!.item.change).toBeNull();
    expect(view.groups()).toEqual([]);
    clearDrawnTexts(mainContext(view));
    view.setData([]);
    view.render();
    expect(texts(view)).toEqual(['No data']);
  });

  it('rejects too many items and stops after destroy', () => {
    const view = make({ maxItems: 2 });
    expect(() => view.setData(items)).toThrow(/at most 2/);
    view.destroy();
    expect(view.destroyed).toBe(true);
    expect(container.children).toHaveLength(0);
    expect(() => view.setData(items)).toThrow(/destroyed/);
  });
});
