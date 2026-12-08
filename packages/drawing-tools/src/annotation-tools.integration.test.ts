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
import { DrawingManager } from './manager.js';

const NEW_TOOLS = [
  'anchored-text',
  'comment',
  'signpost',
  'flag-mark',
  'arrow-mark-up',
  'arrow-mark-down',
  'price-note',
] as const;

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 13 });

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
  manager.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

const overlay = (): HTMLElement => chart.element().querySelector('canvas[data-layer="overlay"]')!;
const mainContext = () =>
  chart.element().querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!;
const paneSize = () => {
  const rect = chart.panes()[0]!;
  return rect;
};

function at(bar: number, price: number): { x: number; y: number } {
  return { x: chart.timeScale().logicalToCoordinate(bar), y: candles.priceToCoordinate(price)! };
}

function pointer(type: string, p: { x: number; y: number }, pointerType = 'mouse'): void {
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
      pointerId: 3,
      pointerType,
    } as MouseEventInit),
  );
}

function tap(p: { x: number; y: number }, pointerType = 'mouse'): void {
  pointer('pointerdown', p, pointerType);
  pointer('pointerup', p, pointerType);
}

function key(k: string): void {
  overlay().dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
  );
}

const mid = (bar: number) => (bars[bar]!.high + bars[bar]!.low) / 2;
const placements = () => [at(150, mid(150)), at(160, mid(160) * 1.01)];
const anchors = (n: number) =>
  [150, 160].slice(0, n).map((b) => ({ time: bars[b]!.time, price: mid(b) }));
const pointsFor = (type: string) =>
  type === 'anchored-text' ? [{ time: 0.4, price: 0.3 }] : anchors(type === 'price-note' ? 2 : 1);

describe('annotations batch in the manager', () => {
  for (const type of NEW_TOOLS) {
    for (const pointerType of ['mouse', 'touch']) {
      it(`${type}: placed with ${pointerType}, undone and redone`, () => {
        const edits = vi.fn();
        manager.on('textEdit', edits);
        manager.setActiveTool(type);
        const tool = manager.tools().find((t) => t.type === type)!;
        for (const p of placements().slice(0, tool.points)) tap(p, pointerType);
        const [d] = manager.list();
        expect(d?.type).toBe(type);
        expect(d!.points).toHaveLength(tool.points);
        expect(edits).toHaveBeenCalledTimes(tool.editableText ? 1 : 0);
        manager.undo();
        expect(manager.list()).toHaveLength(0);
        manager.redo();
        expect(manager.list()[0]!.id).toBe(d!.id);
      });
    }
  }

  it('stores anchored text as fractions of the pane and keeps it in place when the chart scrolls', () => {
    manager.setActiveTool('anchored-text');
    const p = placements()[0]!;
    tap(p);
    const [d] = manager.list();
    const pane = paneSize();
    const height = pane.height();
    const width = chart.timeScale().width();
    expect(d!.points[0]!.time).toBeCloseTo(p.x / width, 3);
    expect(d!.points[0]!.price).toBeCloseTo(p.y / height, 3);
    chart.timeScale().setVisibleLogicalRange({ from: 20, to: 80 });
    chart.render();
    expect(manager.drawingAt({ pane: 0, paneX: p.x + 4, paneY: p.y + 4 })?.drawing.id).toBe(d!.id);
  });

  it('moves anchored text by the dragged pixels and keeps it inside the pane', () => {
    const d = manager.add({
      type: 'anchored-text',
      points: [{ time: 0.4, price: 0.3 }],
      text: 'Plan',
    });
    manager.select([d.id]);
    chart.render();
    const width = chart.timeScale().width();
    const height = paneSize().height();
    // On the text, away from its handle (which sits at the anchor).
    const start = { x: 0.4 * width + 20, y: 0.3 * height + 8 };
    pointer('pointerdown', start);
    pointer('pointermove', { x: start.x + 80, y: start.y + 50 });
    pointer('pointerup', { x: start.x + 80, y: start.y + 50 });
    const moved = manager.get(d.id)!.points[0]!;
    expect(moved.time).toBeCloseTo(0.4 + 80 / width, 3);
    expect(moved.price).toBeCloseTo(0.3 + 50 / height, 3);
    pointer('pointerdown', { x: start.x + 80, y: start.y + 50 });
    pointer('pointermove', { x: start.x + 5000, y: start.y - 5000 });
    pointer('pointerup', { x: start.x + 5000, y: start.y - 5000 });
    expect(manager.get(d.id)!.points[0]).toEqual({ time: 1, price: 0 });
    manager.undo();
    manager.undo();
    expect(manager.get(d.id)!.points[0]).toEqual({ time: 0.4, price: 0.3 });
  });

  it('pastes anchored text a little to the right, inside the pane', () => {
    const d = manager.add({ type: 'anchored-text', points: [{ time: 0.99, price: 0.5 }] });
    manager.copy([d.id]);
    const [copy] = manager.paste();
    expect(copy!.points[0]!.time).toBeLessThanOrEqual(1);
    expect(copy!.points[0]!.price).toBe(0.5);
    const e = manager.add({ type: 'anchored-text', points: [{ time: 0.2, price: 0.5 }] });
    manager.copy([e.id]);
    expect(manager.paste()[0]!.points[0]!.time).toBeGreaterThan(0.2);
  });

  it('rejects pane anchors outside the pane in add() and load()', () => {
    expect(() =>
      manager.add({ type: 'anchored-text', points: [{ time: 1.5, price: 0.5 }] }),
    ).toThrow(/between 0 and 1/);
    const result = manager.load({
      version: 2,
      drawings: [
        {
          id: 'a',
          type: 'anchored-text',
          seriesId: candles.id,
          points: [{ time: 0.5, price: -2 }],
        },
      ],
    });
    expect(result.loaded).toBe(0);
    expect(result.errors[0]).toMatch(/between 0 and 1/);
  });

  it('opens the text editor with Enter for a selected text drawing', () => {
    const edits = vi.fn();
    manager.on('textEdit', edits);
    const c = manager.add({ type: 'comment', points: anchors(1), text: 'Hi' });
    manager.select([c.id]);
    key('Enter');
    expect(edits).toHaveBeenCalledWith({ id: c.id });
    const flag = manager.add({ type: 'flag-mark', points: anchors(1) });
    manager.select([flag.id]);
    key('Enter');
    expect(edits).toHaveBeenCalledTimes(1);
    manager.setLocked(true, [c.id]);
    manager.select([c.id]);
    key('Enter');
    expect(edits).toHaveBeenCalledTimes(1);
  });

  it('snaps the point tools to OHLC with the strong magnet, but not anchored text', () => {
    manager.setMagnet('strong');
    for (const type of ['comment', 'signpost', 'flag-mark', 'arrow-mark-up', 'price-note']) {
      manager.setActiveTool(type);
      const tool = manager.tools().find((t) => t.type === type)!;
      for (const p of placements().slice(0, tool.points)) tap(p);
    }
    for (const d of manager.list()) {
      const bar = bars.find((b) => b.time === d.points[0]!.time)!;
      expect([bar.open, bar.high, bar.low, bar.close], d.type).toContain(d.points[0]!.price);
    }
    manager.setActiveTool('anchored-text');
    const p = placements()[0]!;
    tap(p);
    const text = manager.list().find((d) => d.type === 'anchored-text')!;
    expect(text.points[0]!.price).toBeCloseTo(p.y / paneSize().height(), 3);
  });

  it('round-trips through serialize and load, and redraws edited text', () => {
    for (const type of NEW_TOOLS)
      manager.add({ type, points: pointsFor(type), text: `${type} text` });
    const saved = JSON.parse(JSON.stringify(manager.serialize()));
    const other = new DrawingManager(chart);
    try {
      const result = other.load(saved);
      expect(result.errors).toEqual([]);
      expect(result.loaded).toBe(NEW_TOOLS.length);
      expect(other.serialize()).toEqual(saved);
    } finally {
      other.destroy();
    }
    const c = manager.list().find((d) => d.type === 'comment')!;
    manager.setText(c.id, 'Changed');
    const ctx = mainContext();
    clearDrawnTexts(ctx);
    chart.render();
    expect(drawnTexts(ctx).map((t) => t.text)).toContain('Changed');
  });

  it('hit-tests each new tool at its point', () => {
    const width = chart.timeScale().width();
    const height = paneSize().height();
    for (const type of NEW_TOOLS) {
      const d = manager.add({ type, points: pointsFor(type), text: 'Note' });
      chart.render();
      const p =
        type === 'anchored-text' ? { x: 0.4 * width + 4, y: 0.3 * height + 4 } : at(150, mid(150));
      const y = type === 'arrow-mark-up' ? p.y + 8 : type === 'arrow-mark-down' ? p.y - 8 : p.y;
      expect(manager.drawingAt({ pane: 0, paneX: p.x, paneY: y })?.drawing.id, type).toBe(d.id);
      manager.remove(d.id);
    }
  });
});
