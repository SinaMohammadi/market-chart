// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import {
  HOUR,
  clearDrawnTexts,
  drawnTexts,
  generateBars,
  installCanvasMock,
} from '@market-chart/testing';
import { DrawingManager, ERASER_TOOL } from './manager.js';
import type { Drawing } from './types.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 23 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 500 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  chart.timeScale().setVisibleLogicalRange({ from: 100, to: 199 });
  chart.render();
  manager = new DrawingManager(chart);
});

afterEach(() => {
  vi.restoreAllMocks();
  manager.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

const overlay = (): HTMLElement => chart.element().querySelector('canvas[data-layer="overlay"]')!;
const mainContext = () =>
  chart.element().querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!;

function at(bar: number, price: number): { x: number; y: number } {
  return { x: chart.timeScale().logicalToCoordinate(bar), y: candles.priceToCoordinate(price)! };
}

type Modifiers = { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean };

function pointer(type: string, p: { x: number; y: number }, modifiers: Modifiers = {}): void {
  const el = overlay();
  const rect = el.getBoundingClientRect();
  const Ctor = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  el.dispatchEvent(
    new Ctor(type, {
      clientX: rect.left + p.x,
      clientY: rect.top + p.y,
      bubbles: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 7,
      pointerType: 'mouse',
      ...modifiers,
    } as MouseEventInit),
  );
}

function drag(from: { x: number; y: number }, to: { x: number; y: number }, m: Modifiers = {}) {
  pointer('pointerdown', from, m);
  pointer('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, m);
  pointer('pointermove', to, m);
  pointer('pointerup', to, m);
}

function tap(p: { x: number; y: number }, m: Modifiers = {}): void {
  pointer('pointerdown', p, m);
  pointer('pointerup', p, m);
}

function key(k: string, m: Modifiers = {}): boolean {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...m });
  overlay().dispatchEvent(event);
  return event.defaultPrevented;
}

const mid = (bar: number) => (bars[bar]!.high + bars[bar]!.low) / 2;
const anchor = (bar: number, price = mid(bar)) => ({ time: bars[bar]!.time, price });
const line = (from: number, to: number, extra: Partial<Drawing> = {}) =>
  manager.add({ type: 'trend-line', points: [anchor(from), anchor(to)], ...extra });
const barOf = (time: number) => bars.findIndex((b) => b.time === time);
const yOf = (price: number) => candles.priceToCoordinate(price)!;

describe('keyboard nudge', () => {
  it('moves the selection a bar with the arrow keys, ten with Shift, and a pixel up or down', () => {
    const d = line(140, 150);
    manager.select([d.id]);
    expect(key('ArrowRight')).toBe(true);
    expect(manager.get(d.id)!.points.map((p) => barOf(p.time))).toEqual([141, 151]);
    key('ArrowLeft', { shiftKey: true });
    expect(manager.get(d.id)!.points.map((p) => barOf(p.time))).toEqual([131, 141]);
    const y = yOf(manager.get(d.id)!.points[0]!.price);
    key('ArrowUp');
    expect(yOf(manager.get(d.id)!.points[0]!.price)).toBeCloseTo(y - 1, 6);
    key('ArrowDown', { shiftKey: true });
    expect(yOf(manager.get(d.id)!.points[0]!.price)).toBeCloseTo(y + 9, 6);
  });

  it('makes quick presses one undo step, and a pause a new one', () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const d = line(140, 150);
    manager.select([d.id]);
    key('ArrowRight');
    key('ArrowRight');
    key('ArrowRight');
    now += 1500;
    key('ArrowRight');
    expect(barOf(manager.get(d.id)!.points[0]!.time)).toBe(144);
    manager.undo();
    expect(barOf(manager.get(d.id)!.points[0]!.time)).toBe(143);
    manager.undo();
    expect(manager.get(d.id)!.points).toEqual(d.points);
  });

  it('leaves locked drawings and an empty selection alone', () => {
    const locked = line(140, 150, { locked: true });
    manager.select([locked.id]);
    key('ArrowRight');
    expect(manager.get(locked.id)!.points).toEqual(locked.points);
    // With nothing selected the key is left to the chart (which scrolls).
    manager.select([]);
    key('ArrowRight');
    expect(manager.get(locked.id)!.points).toEqual(locked.points);
    expect(manager.canUndo()).toBe(true); // only the add
    manager.undo();
    expect(manager.canUndo()).toBe(false);
  });

  it('nudges through the API in bars and pixels', () => {
    const d = line(140, 150);
    manager.nudge(2, 0, [d.id]);
    expect(barOf(manager.get(d.id)!.points[1]!.time)).toBe(152);
    const y = yOf(manager.get(d.id)!.points[1]!.price);
    manager.nudge(0, 5, [d.id]);
    expect(yOf(manager.get(d.id)!.points[1]!.price)).toBeCloseTo(y + 5, 6);
  });
});

describe('select all, align and clone', () => {
  it('selects every visible drawing with Ctrl/Cmd+A', () => {
    const a = line(120, 130);
    const b = line(140, 150);
    line(160, 170, { visible: false });
    expect(key('a', { ctrlKey: true })).toBe(true);
    expect([...manager.selection()].sort()).toEqual([a.id, b.id].sort());
    manager.select([]);
    key('a', { metaKey: true });
    expect(manager.selection()).toHaveLength(2);
  });

  it('aligns left, right, top, bottom and centres as one undo step, skipping locked drawings', () => {
    const a = line(120, 130);
    const b = line(140, 155);
    const c = line(150, 160, { locked: true });
    const ids = [a.id, b.id, c.id];
    manager.align('left', ids);
    expect(barOf(manager.get(a.id)!.points[0]!.time)).toBe(120);
    expect(barOf(manager.get(b.id)!.points[0]!.time)).toBe(120);
    expect(barOf(manager.get(b.id)!.points[1]!.time)).toBe(135);
    expect(manager.get(c.id)!.points).toEqual(c.points);
    manager.undo();
    expect(manager.get(b.id)!.points).toEqual(b.points);
    manager.align('right', [a.id, b.id]);
    expect(barOf(manager.get(a.id)!.points[1]!.time)).toBe(155);
    manager.undo();
    const top = (d: Drawing) => Math.min(...d.points.map((p) => yOf(p.price)));
    const bottom = (d: Drawing) => Math.max(...d.points.map((p) => yOf(p.price)));
    manager.align('top', [a.id, b.id]);
    expect(top(manager.get(a.id)!)).toBeCloseTo(top(manager.get(b.id)!), 4);
    expect(top(manager.get(a.id)!)).toBeCloseTo(Math.min(top(a), top(b)), 4);
    manager.undo();
    manager.align('bottom', [a.id, b.id]);
    expect(bottom(manager.get(a.id)!)).toBeCloseTo(bottom(manager.get(b.id)!), 4);
    manager.undo();
    manager.align('middle', [a.id, b.id]);
    const middle = (d: Drawing) => (top(d) + bottom(d)) / 2;
    expect(middle(manager.get(a.id)!)).toBeCloseTo(middle(manager.get(b.id)!), 4);
    manager.undo();
    manager.align('center', [a.id, b.id]);
    const centre = (d: Drawing) => (barOf(d.points[0]!.time) + barOf(d.points[1]!.time)) / 2;
    expect(Math.abs(centre(manager.get(a.id)!) - centre(manager.get(b.id)!))).toBeLessThanOrEqual(
      0.5,
    );
    // One drawing has nothing to align with.
    manager.undo();
    const before = manager.canRedo();
    manager.align('left', [a.id]);
    expect(manager.get(a.id)!.points).toEqual(a.points);
    expect(manager.canRedo()).toBe(before);
  });

  it('duplicates a few bars to the right without touching the clipboard', () => {
    const d = line(140, 150);
    const [copy] = manager.duplicate([d.id]);
    expect(copy!.id).not.toBe(d.id);
    expect(copy!.points.map((p) => barOf(p.time))).toEqual([145, 155]);
    expect(manager.selection()).toEqual([copy!.id]);
    expect(manager.canPaste()).toBe(false);
    manager.undo();
    expect(manager.get(copy!.id)).toBeUndefined();
    expect(manager.get(d.id)).toBeDefined();
  });

  it('clones with Alt+drag: the original stays, the copy moves, one undo step', () => {
    const d = line(140, 150);
    chart.render();
    // Pressed on the body (halfway along the line), dragged 5 bars to the right.
    const start = at(145, (mid(140) + mid(150)) / 2);
    drag(start, { x: at(150, 0).x, y: start.y }, { altKey: true });
    const list = manager.list();
    expect(list).toHaveLength(2);
    expect(manager.get(d.id)!.points).toEqual(d.points);
    const copy = list.find((x) => x.id !== d.id)!;
    expect(copy.points.map((p) => barOf(p.time))).toEqual([145, 155]);
    expect(manager.selection()).toEqual([copy.id]);
    manager.undo();
    expect(manager.list().map((x) => x.id)).toEqual([d.id]);
    // Alt+click without a drag makes no copy.
    tap(start, { altKey: true });
    expect(manager.list()).toHaveLength(1);
  });
});

describe('lock all and hide all', () => {
  it('locks every drawing against moving, resizing, deleting, nudging and erasing', () => {
    const modes: unknown[] = [];
    manager.on('modeChange', (m) => modes.push(m));
    const d = line(140, 150);
    chart.render();
    manager.setDrawingsLocked(true);
    expect(manager.drawingsLocked()).toBe(true);
    expect(modes.at(-1)).toEqual({ locked: true, hidden: false });
    const start = at(145, (mid(140) + mid(150)) / 2);
    drag(start, { x: at(150, 0).x, y: start.y });
    expect(manager.get(d.id)!.points).toEqual(d.points);
    expect(manager.selection()).toEqual([d.id]); // still selectable
    drag(at(140, mid(140)), at(135, mid(135))); // its handle
    expect(manager.get(d.id)!.points).toEqual(d.points);
    key('ArrowRight');
    key('Delete');
    expect(manager.get(d.id)!.points).toEqual(d.points);
    manager.setActiveTool(ERASER_TOOL);
    tap(start);
    expect(manager.get(d.id)).toBeDefined();
    manager.setActiveTool(null);
    // New drawings can still be made.
    manager.setActiveTool('horizontal-line');
    tap(at(120, mid(120)));
    expect(manager.list()).toHaveLength(2);
    manager.setDrawingsLocked(false);
    manager.select([d.id]);
    key('ArrowRight');
    expect(barOf(manager.get(d.id)!.points[0]!.time)).toBe(141);
  });

  it('hides every drawing without changing them or the history, until a new one is drawn', () => {
    const d = manager.add({ type: 'text', points: [anchor(150)], text: 'Shown' });
    manager.select([d.id]);
    chart.render();
    const ctx = mainContext();
    clearDrawnTexts(ctx);
    chart.render();
    expect(drawnTexts(ctx).map((t) => t.text)).toContain('Shown');
    const canUndo = manager.canUndo();
    manager.setDrawingsHidden(true);
    expect(manager.drawingsHidden()).toBe(true);
    expect(manager.selection()).toEqual([]);
    clearDrawnTexts(ctx);
    chart.render();
    expect(drawnTexts(ctx).map((t) => t.text)).not.toContain('Shown');
    const p = at(150, mid(150));
    expect(manager.drawingAt({ pane: 0, paneX: p.x, paneY: p.y })).toBeNull();
    key('a', { ctrlKey: true });
    expect(manager.selection()).toEqual([]);
    expect(manager.get(d.id)!.visible).toBe(true);
    expect(manager.canUndo()).toBe(canUndo);
    manager.undo();
    manager.redo();
    // Drawing something shows them all again.
    manager.setActiveTool('horizontal-line');
    tap(at(120, mid(120)));
    expect(manager.drawingsHidden()).toBe(false);
  });
});

describe('favourite tools, default styles and style templates', () => {
  it('keeps favourite tools in the order they were added', () => {
    const changes: unknown[] = [];
    manager.on('preferencesChange', (e) => changes.push(e));
    manager.setFavoriteTool('fib-retracement', true);
    manager.setFavoriteTool('trend-line', true);
    manager.setFavoriteTool('fib-retracement', true);
    manager.setFavoriteTool(ERASER_TOOL, true);
    expect(manager.favoriteTools()).toEqual(['fib-retracement', 'trend-line', 'eraser']);
    manager.setFavoriteTool('fib-retracement', false);
    expect(manager.favoriteTools()).toEqual(['trend-line', 'eraser']);
    expect(changes).toHaveLength(4);
    expect(() => manager.setFavoriteTool('no-such-tool', true)).toThrow();
  });

  it('uses a tool default style for new drawings of that tool', () => {
    manager.setToolStyle('trend-line', { lineColor: '#ff0000', lineWidth: 3 });
    expect(manager.toolStyle('trend-line')).toEqual({ lineColor: '#ff0000', lineWidth: 3 });
    manager.setActiveTool('trend-line');
    tap(at(140, mid(140)));
    tap(at(150, mid(150)));
    const [drawn] = manager.list();
    expect(drawn!.style.lineColor).toBe('#ff0000');
    expect(drawn!.style.lineWidth).toBe(3);
    const explicit = manager.add({
      type: 'trend-line',
      points: [anchor(120), anchor(130)],
      style: { lineWidth: 1 },
    });
    expect(explicit.style).toMatchObject({ lineColor: '#ff0000', lineWidth: 1 });
    expect(line(100, 110).style.lineColor).toBe('#ff0000');
    expect(
      manager.add({ type: 'ray', points: [anchor(100), anchor(110)] }).style.lineColor,
    ).not.toBe('#ff0000');
    expect(() => manager.setToolStyle('trend-line', { lineWidth: 500 })).toThrow();
    manager.setToolStyle('trend-line', null);
    expect(manager.toolStyle('trend-line')).toEqual({});
  });

  it('saves, replaces, applies and removes named style templates', () => {
    manager.saveStyleTemplate('trend-line', 'Red', { lineColor: '#ff0000' });
    manager.saveStyleTemplate('trend-line', 'Wide', { lineWidth: 6, lineStyle: 'dashed' });
    manager.saveStyleTemplate('trend-line', 'Red', { lineColor: '#cc0000' });
    expect(manager.styleTemplates('trend-line')).toEqual([
      { name: 'Red', style: { lineColor: '#cc0000' } },
      { name: 'Wide', style: { lineWidth: 6, lineStyle: 'dashed' } },
    ]);
    const a = line(120, 130);
    const b = line(140, 150);
    manager.setStyle(manager.styleTemplates('trend-line')[1]!.style, [a.id, b.id]);
    expect(manager.get(a.id)!.style.lineWidth).toBe(6);
    expect(manager.get(b.id)!.style.lineStyle).toBe('dashed');
    manager.undo();
    expect(manager.get(a.id)!.style.lineWidth).toBe(a.style.lineWidth);
    expect(manager.get(b.id)!.style.lineWidth).toBe(b.style.lineWidth);
    // Names are cleaned (control and bidi-control characters) and must not be empty.
    manager.saveStyleTemplate('trend-line', ' Bold\u202E ', { lineWidth: 4 });
    expect(manager.styleTemplates('trend-line').map((t) => t.name)).toContain('Bold');
    expect(() => manager.saveStyleTemplate('trend-line', '   ', { lineWidth: 4 })).toThrow();
    expect(() => manager.saveStyleTemplate('trend-line', 'Bad', { lineWidth: -1 })).toThrow();
    manager.removeStyleTemplate('trend-line', 'Red');
    expect(manager.styleTemplates('trend-line').map((t) => t.name)).toEqual(['Wide', 'Bold']);
    for (let i = 0; i < 25; i++) manager.saveStyleTemplate('ray', `T${i}`, { lineWidth: 1 });
    expect(manager.styleTemplates('ray')).toHaveLength(20);
    expect(manager.styleTemplates('ray')[0]!.name).toBe('T5');
  });

  it('round-trips the tool preferences and validates untrusted ones', () => {
    manager.setFavoriteTool('trend-line', true);
    manager.setToolStyle('rectangle', { fillColor: 'rgba(1, 2, 3, 0.4)' });
    manager.saveStyleTemplate('trend-line', 'Red', { lineColor: '#ff0000' });
    const saved = JSON.parse(JSON.stringify(manager.toolPreferences()));
    const other = new DrawingManager(chart);
    try {
      expect(other.loadToolPreferences(saved)).toEqual({ errors: [] });
      expect(other.toolPreferences()).toEqual(saved);
      const result = other.loadToolPreferences({
        version: 1,
        favorites: ['trend-line', 'nope', 42, 'trend-line'],
        styles: {
          'no-tool': { lineWidth: 2 },
          ray: { lineWidth: 900 },
          rectangle: { lineWidth: 2 },
        },
        templates: {
          ray: [
            { name: 'ok', style: { lineWidth: 2 } },
            { name: '', style: {} },
            { name: 'bad', style: { lineColor: 5 } },
          ],
        },
      });
      expect(result.errors.length).toBeGreaterThanOrEqual(4);
      expect(other.favoriteTools()).toEqual(['trend-line']);
      expect(other.toolStyle('ray')).toEqual({});
      expect(other.toolStyle('rectangle')).toEqual({ lineWidth: 2 });
      expect(other.styleTemplates('ray')).toEqual([{ name: 'ok', style: { lineWidth: 2 } }]);
      expect(other.loadToolPreferences('nonsense').errors).toHaveLength(1);
      expect(other.favoriteTools()).toEqual([]);
    } finally {
      other.destroy();
    }
  });
});
