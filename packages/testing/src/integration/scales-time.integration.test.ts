// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, ChartOptionsInput, ContextMenuEvent } from '@market-chart/core';
import { drawnTexts, installCanvasMock } from '../canvas-mock.js';
import { HOUR, generateBars } from '../synthetic.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const charts: ChartApi[] = [];

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  for (const chart of charts.splice(0)) if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

// SIMULATED hourly bars.
const bars = generateBars({ count: 200, interval: HOUR, seed: 21, startPrice: 1500 });

function make(options: ChartOptionsInput = {}): ChartApi {
  const chart = createChart(container, { autoSize: false, width: 640, height: 360, ...options });
  charts.push(chart);
  chart.addSeries('candlestick').setData(bars);
  chart.render();
  return chart;
}

const canvases = (chart: ChartApi) =>
  [...chart.element().querySelectorAll('canvas')] as HTMLCanvasElement[];
/** Every text drawn on the chart's canvases since it was created. */
const texts = (chart: ChartApi) => canvases(chart).flatMap((c) => drawnTexts(c.getContext('2d')!));

/** The crosshair's time label at a bar. */
function crosshairLabel(chart: ChartApi, index: number): string {
  chart.setCrosshairPosition(bars[index]!.time, bars[index]!.close);
  chart.render();
  const year = String(new Date(bars[index]!.time).getUTCFullYear());
  const label = texts(chart)
    .map((t) => t.text)
    .reverse()
    .find((t) => t.includes(year) || /\b1[34]\d\d\b/.test(t));
  return label ?? '';
}

const pad = (n: number) => String(n).padStart(2, '0');

describe('clock', () => {
  it('draws times on the 24-hour clock by default and on the 12-hour clock when asked', () => {
    const plain = texts(make()).map((t) => t.text);
    expect(plain.some((t) => /^\d{2}:\d{2}$/.test(t))).toBe(true);
    expect(plain.some((t) => /AM|PM/.test(t))).toBe(false);

    const twelve = texts(make({ localization: { hourCycle: 'h12' } })).map((t) => t.text);
    expect(twelve.some((t) => /^\d{1,2}(:\d{2})?\s?(AM|PM)$/.test(t))).toBe(true);
    expect(twelve.some((t) => /^(1[3-9]|2\d):\d{2}$/.test(t))).toBe(false);
  });

  it('uses the 12-hour clock in the crosshair label', () => {
    const at = 150;
    const d = new Date(bars[at]!.time);
    const label = crosshairLabel(make({ localization: { hourCycle: 'h12' } }), at);
    const hour = d.getUTCHours() % 12 || 12;
    expect(label).toContain(`${hour}:${pad(d.getUTCMinutes())}`);
    expect(label).toMatch(d.getUTCHours() < 12 ? /AM/ : /PM/);
  });
});

describe('date format', () => {
  const at = 120;
  const d = new Date(bars[at]!.time);
  const y = d.getUTCFullYear();
  const m = pad(d.getUTCMonth() + 1);
  const day = pad(d.getUTCDate());

  it('writes the crosshair date in the chosen order', () => {
    expect(crosshairLabel(make({ localization: { dateFormat: 'ymd' } }), at)).toMatch(
      new RegExp(`^${y}-${m}-${day}  \\d{2}:\\d{2}$`),
    );
    expect(crosshairLabel(make({ localization: { dateFormat: 'dmy' } }), at)).toMatch(
      new RegExp(`^${day}/${m}/${y}  `),
    );
    expect(crosshairLabel(make({ localization: { dateFormat: 'mdy' } }), at)).toMatch(
      new RegExp(`^${m}/${day}/${y}  `),
    );
    const text = crosshairLabel(make({ localization: { dateFormat: 'text' } }), at);
    expect(text).toContain(String(y));
    expect(text).not.toMatch(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/);
  });

  it('follows the calendar', () => {
    const label = crosshairLabel(
      make({ localization: { dateFormat: 'ymd', calendar: 'persian', locale: 'fa-IR' } }),
      at,
    );
    expect(label).toMatch(/^14\d\d-\d\d-\d\d {2}/);
  });
});

describe('price scale side', () => {
  const rightClick = (chart: ChartApi, x: number, y: number) => {
    const overlay = canvases(chart).at(-1)!;
    overlay.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 2,
      }),
    );
  };
  /** x of the price axis labels (numbers such as 1,512.30). */
  const axisXs = (chart: ChartApi) =>
    texts(chart)
      .filter((t) => /^\d[\d,]*\.\d+$/.test(t.text))
      .map((t) => t.x);

  it('keeps the main price scale on the right by default', () => {
    const chart = make();
    expect(Math.min(...axisXs(chart))).toBeGreaterThan(500);
  });

  it('draws the main price scale on the left and says so in context menu events', () => {
    const chart = make({ layout: { priceScaleSide: 'left' } });
    expect(Math.max(...axisXs(chart))).toBeLessThan(140);
    expect(chart.priceScale('right').width()).toBeGreaterThan(0);
    const events: ContextMenuEvent[] = [];
    chart.on('contextMenu', (e) => events.push(e));
    rightClick(chart, 5, 100);
    expect(events[0]).toMatchObject({ region: 'priceAxis', side: 'left', priceScaleId: 'right' });
  });

  it('draws the main price scale on both sides', () => {
    const chart = make({ layout: { priceScaleSide: 'both' } });
    const xs = axisXs(chart);
    expect(Math.min(...xs)).toBeLessThan(140);
    expect(Math.max(...xs)).toBeGreaterThan(500);
    // The last price label on both sides too.
    const last = bars.at(-1)!.close.toFixed(2);
    const lastXs = texts(chart)
      .filter((t) => t.text.replace(/,/g, '') === last)
      .map((t) => t.x);
    expect(Math.min(...lastXs)).toBeLessThan(140);
    expect(Math.max(...lastXs)).toBeGreaterThan(500);
    const events: ContextMenuEvent[] = [];
    chart.on('contextMenu', (e) => events.push(e));
    rightClick(chart, 5, 100);
    expect(events[0]).toMatchObject({ region: 'priceAxis', side: 'left', priceScaleId: 'right' });
  });

  it('hides the price scales through the override layer', () => {
    const chart = make();
    chart.setStyleOverrides({ rightPriceScale: { visible: false } });
    chart.render();
    expect(chart.priceScale('right').width()).toBe(0);
    chart.setStyleOverrides(null);
    chart.render();
    expect(chart.priceScale('right').width()).toBeGreaterThan(0);
  });
});

describe('countdown to bar close', () => {
  afterEach(() => vi.useRealTimers());

  it('is off by default and shows the time left under the last price when asked', () => {
    const last = bars.at(-1)!.time;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(last + 20 * 60_000);
    const plain = make();
    expect(texts(plain).some((t) => t.text === '40:00')).toBe(false);

    const chart = createChart(container, { autoSize: false, width: 640, height: 360 });
    charts.push(chart);
    chart.addSeries('candlestick', { countdownVisible: true }).setData(bars);
    chart.render();
    const label = texts(chart).find((t) => t.text === '40:00');
    expect(label).toBeDefined();
    expect(label!.x).toBeGreaterThan(500);
    // Redrawn once a second.
    vi.advanceTimersByTime(1000);
    chart.render();
    expect(texts(chart).some((t) => t.text === '39:59')).toBe(true);
    // Nothing once the bar has closed, and then no more frames.
    vi.setSystemTime(last + 2 * HOUR);
    const start = texts(chart).length;
    vi.advanceTimersByTime(1000);
    chart.render();
    const frame = texts(chart).slice(start);
    expect(frame.length).toBeGreaterThan(0);
    expect(frame.some((t) => t.x === label!.x && /^\d{2}:\d{2}$/.test(t.text))).toBe(false);
    for (const c of charts) if (c !== chart) c.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses a given bar length, hours when needed, and the chart digits', () => {
    const last = bars.at(-1)!.time;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(last + 30 * 60_000);
    const chart = createChart(container, {
      autoSize: false,
      width: 640,
      height: 360,
      localization: { locale: 'fa-IR', localizeNumbers: true },
    });
    charts.push(chart);
    chart
      .addSeries('candlestick', { countdownVisible: true, countdownInterval: 4 * HOUR })
      .setData(bars);
    chart.render();
    expect(texts(chart).some((t) => t.text === '۳:۳۰:۰۰')).toBe(true);
  });
});

describe('display settings in the override layer', () => {
  it('takes the time zone, clock, date format, axis and scale side, and gives them back', () => {
    const chart = make({ localization: { timeZone: 'UTC' } });
    chart.setStyleOverrides({
      localization: { timeZone: 'Asia/Tokyo', hourCycle: 'h12', dateFormat: 'ymd' },
      timeScale: { calendar: true, sessionBreaks: true, closedShading: true },
      layout: { priceScaleSide: 'left' },
    });
    const o = chart.options();
    expect(o.localization).toMatchObject({
      timeZone: 'Asia/Tokyo',
      hourCycle: 'h12',
      dateFormat: 'ymd',
    });
    expect(o.timeScale).toMatchObject({ calendar: true, sessionBreaks: true, closedShading: true });
    expect(o.layout.priceScaleSide).toBe('left');
    chart.setStyleOverrides(null);
    expect(chart.options().localization).toMatchObject({
      timeZone: 'UTC',
      hourCycle: 'h23',
      dateFormat: 'default',
    });
    expect(chart.options().layout.priceScaleSide).toBe('right');
    expect(chart.options().timeScale.calendar).toBe(false);
  });

  it('refuses an unknown time zone and the other localization options', () => {
    const chart = make();
    expect(() =>
      chart.setStyleOverrides({ localization: { timeZone: 'Nowhere/Never' } }),
    ).toThrow();
    expect(() => chart.setStyleOverrides({ localization: { locale: 'fa-IR' } } as never)).toThrow(
      /localization\.locale/,
    );
    expect(chart.options().localization.timeZone).toBe('UTC');
  });
});
