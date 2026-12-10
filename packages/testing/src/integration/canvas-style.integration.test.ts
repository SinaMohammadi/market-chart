// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, ChartOptionsInput } from '@market-chart/core';
import { DAY, generateBars } from '../synthetic.js';
import { CANVAS_DEFAULT_RENDER } from './__fixtures__/canvas-default-render.js';

/**
 * Every call and style change on every canvas of a chart, as text. Numbers are rounded to 1/1000 so the log
 * does not depend on float noise.
 */
interface Recorder {
  readonly log: string[];
  restore(): void;
}

function record(): Recorder {
  const proto = HTMLCanvasElement.prototype;
  const original = proto.getContext;
  const log: string[] = [];
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  let next = 0;
  const ids = new WeakMap<HTMLCanvasElement, number>();
  const show = (v: unknown): string =>
    typeof v === 'number'
      ? String(Math.round(v * 1000) / 1000)
      : typeof v === 'object'
        ? '{}'
        : String(v);
  proto.getContext = function getContext(this: HTMLCanvasElement, type: string) {
    if (type !== '2d') return null;
    let context = contexts.get(this);
    if (context) return context;
    if (!ids.has(this)) ids.set(this, next++);
    const id = ids.get(this)!;
    const state: Record<string | symbol, unknown> = {
      canvas: this,
      direction: 'inherit',
      font: '10px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      textAlign: 'start',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
    };
    const special: Record<string, (...args: unknown[]) => unknown> = {
      measureText: (text) => ({ width: String(text).length * 6 }),
      createLinearGradient: (...args) => {
        log.push(`${id} createLinearGradient ${args.map(show).join(' ')}`);
        return {
          addColorStop: (...stop: unknown[]) =>
            log.push(`${id} addColorStop ${stop.map(show).join(' ')}`),
        };
      },
      getLineDash: () => [],
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    };
    context = new Proxy(state, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key !== 'string') return undefined;
        if (key in special) return special[key];
        return (...args: unknown[]) => {
          log.push(`${id} ${key} ${args.map(show).join(' ')}`);
        };
      },
      set(target, key, value) {
        target[key] = value;
        log.push(`${id} ${String(key)}=${show(value)}`);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    contexts.set(this, context);
    return context;
  } as typeof proto.getContext;
  return {
    log,
    restore: () => {
      proto.getContext = original;
    },
  };
}

/** The SHA-256 of a drawing log, as hex (Web Crypto, so the package needs no Node types). */
async function sha256(log: readonly string[]): Promise<string> {
  const text = new TextEncoder().encode(log.join('\n'));
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', text));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let recorder: Recorder;
let container: HTMLDivElement;
const charts: ChartApi[] = [];

beforeEach(() => {
  recorder = record();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  for (const chart of charts.splice(0)) chart.destroy();
  container.remove();
  recorder.restore();
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
});

// SIMULATED data.
const bars = generateBars({ count: 240, interval: DAY, seed: 11 });

/** Draws a chart with two panes, an overlay volume scale and a crosshair, and returns its drawing log. */
function draw(options: ChartOptionsInput, pixelRatio: number): string[] {
  Object.defineProperty(window, 'devicePixelRatio', { value: pixelRatio, configurable: true });
  const chart = createChart(container, { autoSize: false, width: 640, height: 420, ...options });
  charts.push(chart);
  chart.addSeries('candlestick').setData(bars);
  chart
    .addSeries('histogram', { priceScaleId: 'volume' })
    .setData(bars.map((b) => ({ time: b.time, value: b.volume ?? 0 })));
  chart.addSeries('line', { pane: 1 }).setData(bars.map((b) => ({ time: b.time, value: b.close })));
  chart.render();
  chart.setCrosshairPosition(bars[200]!.time, bars[200]!.close);
  chart.render();
  return recorder.log.splice(0);
}

const CASES: ReadonlyArray<readonly [string, ChartOptionsInput, number]> = [
  ['dark, ratio 1', { theme: 'dark' }, 1],
  ['light, ratio 1', { theme: 'light' }, 1],
  ['dark, ratio 2', { theme: 'dark' }, 2],
  ['light, ratio 2, rtl', { theme: 'light', localization: { direction: 'rtl' } }, 2],
];

describe('canvas defaults', () => {
  it('draw exactly what the chart drew before canvas style settings existed', async () => {
    const now: Record<string, { calls: number; sha256: string }> = {};
    for (const [name, options, ratio] of CASES) {
      const log = draw(options, ratio);
      now[name] = { calls: log.length, sha256: await sha256(log) };
    }
    expect(now).toEqual(CANVAS_DEFAULT_RENDER);
  });
});

function chartWithData(options: ChartOptionsInput = {}): ChartApi {
  const chart = createChart(container, { autoSize: false, width: 640, height: 420, ...options });
  charts.push(chart);
  chart.addSeries('candlestick').setData(bars);
  chart.render();
  recorder.log.length = 0;
  return chart;
}

function frame(chart: ChartApi): string[] {
  chart.render();
  return recorder.log.splice(0);
}

describe('chart style overrides', () => {
  it('put canvas colours on top of the theme and take them away again', () => {
    const chart = chartWithData();
    chart.applyOptions({ grid: { vertLines: { visible: false } } });
    const before = frame(chart);
    const themeChanged: string[] = [];
    chart.on('themeChanged', ({ theme }) => themeChanged.push(theme.background));
    chart.setStyleOverrides({ theme: { background: '#123456', textColor: '#fedcba' } });
    const styled = frame(chart);
    expect(styled).toContain('0 fillStyle=#123456');
    expect(styled).toContain('0 fillStyle=#fedcba');
    expect(chart.theme().background).toBe('#123456');
    expect(chart.theme().upColor).toBe('#26a69a');
    expect(chart.options().theme).toBe('dark');
    expect(chart.styleOverrides()).toEqual({
      theme: { background: '#123456', textColor: '#fedcba' },
    });
    expect(themeChanged).toEqual(['#123456']);
    // The application keeps changing its own options underneath.
    chart.applyOptions({ grid: { vertLines: { visible: true } } });
    chart.setStyleOverrides(null);
    chart.applyOptions({ grid: { vertLines: { visible: false } } });
    expect(frame(chart)).toEqual(before);
    expect(chart.styleOverrides()).toEqual({});
    expect(themeChanged).toEqual(['#123456', '#0f1117']);
  });

  it('follow theme changes for everything they do not set', () => {
    const chart = chartWithData();
    chart.setStyleOverrides({ theme: { gridColor: '#333333' } });
    chart.setTheme('light');
    expect(chart.theme().gridColor).toBe('#333333');
    expect(chart.theme().background).toBe('#ffffff');
  });

  it('set grid, crosshair, text size, separators, margins and the right offset', () => {
    const chart = chartWithData();
    chart.setStyleOverrides({
      layout: { fontSize: 14 },
      grid: { horzLines: { style: 'dotted', color: '#445566' } },
      crosshair: { vertLine: { width: 2, color: '#778899' } },
      panes: { separatorHeight: 3 },
      rightPriceScale: { scaleMargins: { top: 0.2, bottom: 0.05 } },
      timeScale: { rightOffset: 12 },
    });
    const o = chart.options();
    expect(o.layout.fontSize).toBe(14);
    expect(o.grid.horzLines).toEqual({ visible: true, color: '#445566', style: 'dotted' });
    expect(o.crosshair.vertLine.width).toBe(2);
    expect(o.crosshair.mode).toBe('normal');
    expect(o.panes.separatorHeight).toBe(3);
    expect(o.rightPriceScale.scaleMargins).toEqual({ top: 0.2, bottom: 0.05 });
    expect(chart.timeScale().rightOffset()).toBe(12);
    chart.setStyleOverrides(null);
    expect(chart.options().layout.fontSize).toBe(12);
    expect(chart.options().rightPriceScale.scaleMargins).toEqual({ top: 0.1, bottom: 0.1 });
  });

  it('draw a vertical gradient background, an outline and a watermark', () => {
    const chart = chartWithData();
    chart.setStyleOverrides({
      layout: {
        backgroundGradient: { top: '#101820', bottom: '#203040' },
        border: { visible: true, color: '#abcdef', width: 2 },
      },
      watermark: { visible: true, text: 'BTCUSDT\n1D\u202e', color: '#ffffff' },
    });
    const log = frame(chart);
    expect(log).toContain('0 createLinearGradient 0 0 0 420');
    expect(log).toContain('0 addColorStop 0 #101820');
    expect(log).toContain('0 addColorStop 1 #203040');
    expect(log).toContain('0 fillStyle=#abcdef');
    expect(log.filter((l) => l.startsWith('0 fillText BTCUSDT'))).toHaveLength(1);
    expect(log.filter((l) => l.startsWith('0 fillText 1D '))).toHaveLength(1);
    expect(log.some((l) => l.includes('\u202e'))).toBe(false);
  });

  it('refuse a gradient colour the canvas cannot read, so no frame can throw', () => {
    const chart = chartWithData();
    // addColorStop throws on a colour it cannot parse: a saved layout with one would break every frame.
    for (const bad of ['nonsense', 'url(x)', '#ggg', '#11223344', 'rgb(1, 2)', 'hsl(0 0% 0%)', ''])
      expect(() =>
        chart.applyOptions({ layout: { backgroundGradient: { top: bad, bottom: '#203040' } } }),
      ).toThrow(/backgroundGradient/);
    expect(() =>
      chart.setStyleOverrides({
        layout: { backgroundGradient: { top: '#101820', bottom: 'red; x' } },
      }),
    ).toThrow(/backgroundGradient/);
    chart.applyOptions({
      layout: { backgroundGradient: { top: 'rgba(16, 24, 32, 0.5)', bottom: '#234' } },
    });
    const log = frame(chart);
    expect(log).toContain('0 addColorStop 0 rgba(16, 24, 32, 0.5)');
    expect(log).toContain('0 addColorStop 1 #234');
  });

  it('refuse settings that are not about the look, and do not redraw when nothing changed', () => {
    const chart = chartWithData();
    expect(() => chart.setStyleOverrides({ interaction: { keyboard: false } } as never)).toThrow();
    expect(() => chart.setStyleOverrides({ crosshair: { mode: 'hidden' } } as never)).toThrow();
    expect(() => chart.setStyleOverrides({ theme: { upColor: '#000000' } } as never)).toThrow();
    expect(() => chart.setStyleOverrides({ layout: { fontSize: -1 } })).toThrow();
    expect(() =>
      chart.setStyleOverrides({ watermark: { horzAlign: 'middle' } } as never),
    ).toThrow();
    expect(chart.styleOverrides()).toEqual({});
    const changed: unknown[] = [];
    chart.on('optionsChanged', (e) => changed.push(e));
    chart.setStyleOverrides({ panes: { separatorHeight: 2 } });
    chart.setStyleOverrides({ panes: { separatorHeight: 2 } });
    expect(changed).toHaveLength(1);
    chart.setStyleOverrides(null);
    chart.setStyleOverrides({});
    expect(changed).toHaveLength(2);
  });
});
