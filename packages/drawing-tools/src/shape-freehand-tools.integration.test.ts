// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { DrawingManager, ERASER_TOOL } from './manager.js';
import type { Anchor } from './types.js';

const CLICK_TOOLS = ['triangle', 'rotated-rectangle', 'arc', 'curve', 'double-curve'] as const;
const NEW_TOOLS = [...CLICK_TOOLS, 'polyline', 'path', 'brush', 'highlighter'] as const;

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let manager: DrawingManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 11 });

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
      pointerId: 7,
      pointerType,
    } as MouseEventInit),
  );
}

function tap(p: { x: number; y: number }, pointerType = 'mouse'): void {
  pointer('pointerdown', p, pointerType);
  pointer('pointerup', p, pointerType);
}

/** Press at the first point, move through the others, release at the last. */
function drag(points: readonly { x: number; y: number }[], pointerType = 'mouse'): void {
  pointer('pointerdown', points[0]!, pointerType);
  for (const p of points.slice(1)) pointer('pointermove', p, pointerType);
  pointer('pointerup', points[points.length - 1]!, pointerType);
}

function key(k: string): void {
  overlay().dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
  );
}

const mid = (bar: number) => (bars[bar]!.high + bars[bar]!.low) / 2;
const BARS = [110, 120, 130, 140, 150];
const priceAt = (i: number) => mid(BARS[i]!) * (i % 2 ? 1.01 : 0.99);
const placements = () => BARS.map((b, i) => at(b, priceAt(i)));
const anchors = (n: number): Anchor[] =>
  BARS.slice(0, n).map((b, i) => ({ time: bars[b]!.time, price: priceAt(i) }));
/** A wavy stroke across bars 110–150, sampled every 2 px. */
function wave(): { x: number; y: number }[] {
  const from = at(110, mid(110));
  const to = at(150, mid(110));
  const out: { x: number; y: number }[] = [];
  for (let x = from.x; x <= to.x; x += 2) out.push({ x, y: from.y + 20 * Math.sin(x / 15) });
  return out;
}

describe('click tools of the shapes batch', () => {
  for (const type of CLICK_TOOLS) {
    for (const pointerType of ['mouse', 'touch']) {
      it(`${type}: placed with three ${pointerType} clicks, undone and redone`, () => {
        manager.setActiveTool(type);
        for (const p of placements().slice(0, 3)) {
          pointer('pointermove', p, pointerType);
          tap(p, pointerType);
        }
        const [d] = manager.list();
        expect(d?.type).toBe(type);
        expect(d!.points).toHaveLength(3);
        expect(d!.points[0]!.time).toBe(bars[110]!.time);
        manager.undo();
        expect(manager.list()).toHaveLength(0);
        manager.redo();
        expect(manager.list()[0]!.id).toBe(d!.id);
      });
    }
  }

  it('snaps the click tools to OHLC with the strong magnet', () => {
    manager.setMagnet('strong');
    for (const type of CLICK_TOOLS) {
      manager.setActiveTool(type);
      for (const p of placements().slice(0, 3)) tap(p);
    }
    expect(manager.list()).toHaveLength(CLICK_TOOLS.length);
    for (const d of manager.list()) {
      const bar = bars.find((b) => b.time === d.points[1]!.time)!;
      expect([bar.open, bar.high, bar.low, bar.close]).toContain(d.points[1]!.price);
    }
  });
});

describe('polyline and path placing', () => {
  it('adds a point per click and finishes on a second click on the last point', () => {
    manager.setActiveTool('polyline');
    const ps = placements();
    for (const p of ps.slice(0, 4)) tap(p);
    expect(manager.list()).toHaveLength(0);
    tap(ps[3]!);
    const [d] = manager.list();
    expect(d!.points).toHaveLength(4);
    expect(d!.points.map((a) => a.time)).toEqual(BARS.slice(0, 4).map((b) => bars[b]!.time));
    expect(manager.activeTool()).toBeNull();
    manager.undo();
    expect(manager.list()).toHaveLength(0);
  });

  it('closes the polyline when the first point is clicked again', () => {
    manager.setActiveTool('polyline');
    const ps = placements();
    for (const p of ps.slice(0, 3)) tap(p);
    tap(ps[0]!);
    const [d] = manager.list();
    expect(d!.points).toHaveLength(4);
    expect(d!.points[3]).toEqual(d!.points[0]);
  });

  it('finishes with Enter, removes the last point with Backspace and cancels with Escape', () => {
    manager.setActiveTool('path');
    const ps = placements();
    for (const p of ps.slice(0, 4)) tap(p);
    key('Backspace');
    key('Enter');
    const [d] = manager.list();
    expect(d!.type).toBe('path');
    expect(d!.points).toHaveLength(3);

    manager.setActiveTool('path');
    tap(ps[0]!);
    key('Enter'); // one point is not enough: keeps placing
    expect(manager.list()).toHaveLength(1);
    key('Escape');
    expect(manager.activeTool()).toBeNull();
    expect(manager.list()).toHaveLength(1);
  });

  it('finishes the path with a double-click and with a touch on the last point', () => {
    const ps = placements();
    manager.setActiveTool('path');
    for (const p of ps.slice(0, 3)) tap(p);
    tap(ps[2]!);
    overlay().dispatchEvent(
      new MouseEvent('dblclick', {
        bubbles: true,
        clientX: overlay().getBoundingClientRect().left + ps[2]!.x,
        clientY: overlay().getBoundingClientRect().top + ps[2]!.y,
      }),
    );
    expect(manager.list()[0]!.points).toHaveLength(3);

    manager.setActiveTool('polyline');
    for (const p of ps.slice(0, 2)) tap(p, 'touch');
    tap(ps[1]!, 'touch');
    expect(manager.list()).toHaveLength(2);
    expect(manager.list()[1]!.points).toHaveLength(2);
  });

  it('stops at the tool maximum of 100 points', () => {
    manager.setActiveTool('polyline');
    for (let i = 0; i < 100; i++) tap(at(100 + (i % 45) * 2, mid(110) * (1 + (i % 7) / 100)));
    const [d] = manager.list();
    expect(d!.points).toHaveLength(100);
  });
});

describe('brush and highlighter', () => {
  for (const type of ['brush', 'highlighter'] as const) {
    for (const pointerType of ['mouse', 'touch']) {
      it(`${type}: one ${pointerType} stroke is one drawing and one undo step`, () => {
        manager.setActiveTool(type);
        const stroke = wave();
        drag(stroke, pointerType);
        const list = manager.list();
        expect(list).toHaveLength(1);
        const d = list[0]!;
        expect(d.type).toBe(type);
        expect(d.points.length).toBeGreaterThan(5);
        // Simplified: far fewer anchors than pointer moves.
        expect(d.points.length).toBeLessThan(stroke.length / 2);
        expect(chart.timeScale().timeToLogical(d.points[0]!.time)).toBeCloseTo(110, 6);
        // Not snapped to bars: some anchors lie between two bars.
        const ts = chart.timeScale();
        expect(d.points.some((p) => !Number.isInteger(ts.timeToLogical(p.time)))).toBe(true);
        manager.undo();
        expect(manager.list()).toHaveLength(0);
        manager.redo();
        expect(manager.list()).toHaveLength(1);
      });
    }
  }

  it('ignores the magnet and keeps the pointer price', () => {
    manager.setMagnet('strong');
    manager.setActiveTool('brush');
    const stroke = wave();
    drag(stroke);
    const first = manager.list()[0]!.points[0]!;
    expect(first.price).toBeCloseTo(candles.coordinateToPrice(stroke[0]!.y)!, 6);
  });

  it('draws a dot for a press without movement', () => {
    manager.setActiveTool('brush');
    tap(at(120, mid(120)));
    const [d] = manager.list();
    expect(d!.points).toHaveLength(2);
    expect(d!.points[1]).toEqual(d!.points[0]);
  });

  it('keeps very long strokes within 1000 anchors', () => {
    manager.setActiveTool('brush');
    const start = at(105, mid(110));
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 6000; i++)
      points.push({ x: start.x + (i % 400) + i / 100, y: start.y + ((i * 7) % 60) - 30 });
    drag(points);
    const [d] = manager.list();
    expect(d!.points.length).toBeLessThanOrEqual(1000);
    expect(d!.points.length).toBeGreaterThan(100);
  });
});

describe('eraser', () => {
  function threeLines() {
    const line = (bar: number) =>
      manager.add({
        type: 'trend-line',
        points: [
          { time: bars[bar]!.time, price: mid(bar) * 0.5 },
          { time: bars[bar]!.time, price: mid(bar) * 1.5 },
        ],
      });
    return [line(120), line(130), line(140)];
  }

  it('is a mode of the manager, not a drawing tool', () => {
    expect(ERASER_TOOL).toBe('eraser');
    expect(manager.tools().some((t) => t.type === ERASER_TOOL)).toBe(false);
    manager.setActiveTool(ERASER_TOOL);
    expect(manager.activeTool()).toBe(ERASER_TOOL);
    key('Escape');
    expect(manager.activeTool()).toBeNull();
  });

  for (const pointerType of ['mouse', 'touch']) {
    it(`erases every drawing a ${pointerType} drag crosses, as one undo step`, () => {
      const [a, b, c] = threeLines();
      chart.render();
      manager.setActiveTool(ERASER_TOOL);
      const y = candles.priceToCoordinate(mid(120))!;
      drag([at(118, mid(120)), { x: at(125, 0).x, y }, { x: at(132, 0).x, y }], pointerType);
      expect(manager.list().map((d) => d.id)).toEqual([c!.id]);
      expect(manager.activeTool()).toBe(ERASER_TOOL);
      manager.undo();
      expect(
        manager
          .list()
          .map((d) => d.id)
          .sort(),
      ).toEqual([a!.id, b!.id, c!.id].sort());
    });
  }

  it('leaves locked drawings and erases the one under them', () => {
    const [a] = threeLines();
    const under = manager.add({ type: 'trend-line', points: a!.points.slice() });
    manager.update(under.id, { zIndex: -1 });
    manager.setLocked(true, [a!.id]);
    chart.render();
    manager.setActiveTool(ERASER_TOOL);
    tap(at(120, mid(120)));
    const ids = manager.list().map((d) => d.id);
    expect(ids).toContain(a!.id);
    expect(ids).not.toContain(under.id);
  });

  it('puts the drawings back when the gesture is cancelled', () => {
    threeLines();
    chart.render();
    manager.setActiveTool(ERASER_TOOL);
    pointer('pointerdown', at(120, mid(120)));
    expect(manager.list()).toHaveLength(2);
    pointer('pointercancel', at(120, mid(120)));
    expect(manager.list()).toHaveLength(3);
    expect(manager.canUndo()).toBe(true); // the three adds; no erase step
    manager.undo();
    expect(manager.list()).toHaveLength(2);
  });
});

describe('persistence of the new tools', () => {
  it('round-trips every new tool and loads version 1 snapshots', () => {
    const stroke = Array.from({ length: 40 }, (_, i) => ({
      time: bars[110]!.time + i * HOUR * 0.75,
      price: mid(110) + Math.sin(i / 3),
    }));
    for (const type of NEW_TOOLS) {
      const points =
        type === 'brush' || type === 'highlighter'
          ? stroke
          : type === 'polyline'
            ? [...anchors(4), anchors(1)[0]!]
            : anchors(type === 'path' ? 5 : 3);
      manager.add({ type, points, style: { lineColor: '#ff9800' } });
    }
    const saved = JSON.parse(JSON.stringify(manager.serialize()));
    expect(saved.version).toBe(2);
    const other = new DrawingManager(chart);
    try {
      const result = other.load(saved);
      expect(result.errors).toEqual([]);
      expect(result.loaded).toBe(NEW_TOOLS.length);
      expect(other.serialize()).toEqual(saved);
      const v1 = other.load({
        version: 1,
        drawings: [{ id: 'old', type: 'rectangle', seriesId: candles.id, points: anchors(2) }],
      });
      expect(v1).toEqual({ loaded: 1, errors: [] });
    } finally {
      other.destroy();
    }
  });

  it('rejects point counts outside the tool range in add() and load()', () => {
    expect(() => manager.add({ type: 'polyline', points: anchors(1) })).toThrow(/2–100 points/);
    const result = manager.load({
      version: 2,
      drawings: [{ id: 'p', type: 'path', seriesId: candles.id, points: anchors(1) }],
    });
    expect(result.loaded).toBe(0);
    expect(result.errors[0]).toMatch(/2–100 points/);
  });

  it('hit-tests each new tool on its first segment', () => {
    for (const type of NEW_TOOLS) {
      const points = type === 'brush' || type === 'highlighter' ? anchors(5) : anchors(3);
      const d = manager.add({ type, points });
      chart.render();
      const first = placements()[0]!;
      expect(manager.drawingAt({ pane: 0, paneX: first.x, paneY: first.y })?.drawing.id, type).toBe(
        d.id,
      );
      manager.remove(d.id);
    }
  });
});
