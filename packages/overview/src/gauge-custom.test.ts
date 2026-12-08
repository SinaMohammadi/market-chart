// @vitest-environment jsdom
// Own texts, bands, scales and looks of the sentiment views. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import { createMarketMap } from './market-map.js';
import { createSentimentGauge } from './sentiment-gauge.js';
import type { SentimentGaugeOptions } from './sentiment-gauge.js';
import { createSentimentHistory } from './sentiment-history.js';
import { sentimentComparisons } from './sentiment.js';

/** Right-to-left override. */
const OVERRIDE = String.fromCharCode(0x202e);
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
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
function gauge(options: SentimentGaugeOptions = {}, value: number | null = 72) {
  const view = keep(createSentimentGauge(container, { width: 600, height: 300, ...options }));
  view.setData({ value, comparisons: [{ key: 'yesterday', value: 65 }] });
  view.render();
  return view;
}
const context = (view: View) =>
  view.element().querySelector<HTMLCanvasElement>('canvas[data-layer="main"]')!.getContext('2d')!;
const texts = (view: View) => drawnTexts(context(view)).map((t) => t.text);
/** Texts and fill colours of a fresh frame. */
function repaint(view: ReturnType<typeof gauge>) {
  const ctx = context(view);
  const fills: unknown[] = [];
  Object.assign(ctx, { fill: () => fills.push(ctx.fillStyle) });
  clearDrawnTexts(ctx);
  view.applyOptions({});
  view.render();
  return { fills, texts: texts(view) };
}
const meter = (view: View) => view.element().querySelector('[role="meter"]')!;
const RSI = [
  { key: 'oversold', label: 'Oversold', color: '#118844' },
  { key: 'middle', from: 30, label: 'Middle', color: '#777777' },
  { key: 'overbought', from: 70, label: 'Overbought', color: '#cc2222' },
] as const;

describe('own texts', () => {
  it('replaces any text of a view, and only that one', () => {
    const view = gauge({
      messages: {
        'overview.sentiment.greed': 'Hot',
        'overview.sentiment.yesterday': 'The day before',
        'overview.sentiment': 'Mood',
      },
    });
    expect(texts(view)).toContain('Hot');
    expect(texts(view)).not.toContain('Greed');
    expect(texts(view)).toContain('The day before');
    expect(view.element().getAttribute('aria-label')).toBe('Mood, 72, Hot');
    expect(meter(view).getAttribute('aria-valuetext')).toBe('72, Hot');
    view.applyOptions({ messages: {} });
    view.render();
    expect(view.element().getAttribute('aria-label')).toBe('Sentiment gauge, 72, Greed');
  });

  it('wins over the translations of an I18n, cleans the text and fills in values', () => {
    const i18n = createI18n({ locale: 'fa' });
    const view = gauge({ i18n, messages: { 'overview.sentiment.greed': `داغ${OVERRIDE}` } });
    expect(meter(view).getAttribute('aria-valuetext')).toContain('داغ');
    expect(meter(view).getAttribute('aria-valuetext')).not.toContain(OVERRIDE);
    const history = keep(
      createSentimentHistory(container, {
        width: 600,
        height: 300,
        messages: { 'overview.period.days': 'Last {count}' },
      }),
    );
    history.setData({ points: [{ time: NOW, value: 5 }] });
    history.render();
    expect(history.element().querySelector('button')!.textContent).toBe('Last 30');
  });

  it('works in the other overview views', () => {
    const map = keep(
      createMarketMap(container, {
        width: 400,
        height: 300,
        messages: { 'overview.marketMap': 'Board' },
      }),
    );
    map.render();
    expect(map.element().getAttribute('aria-label')).toContain('Board');
  });
});

describe('own bands and scale', () => {
  it('draws any number of bands with their names and colours', () => {
    const view = gauge({ bands: RSI });
    const frame = repaint(view);
    expect(frame.texts).toContain('Overbought');
    expect(frame.texts).toContain('30');
    expect(frame.texts).toContain('70');
    expect(frame.texts).not.toContain('40');
    expect(frame.fills).toContain('#cc2222');
    expect(view.items()[0]!.item.band).toBe('overbought');
    expect(view.items()[1]!.item.band).toBe('middle');
    view.applyOptions({ bands: undefined });
    expect(view.items()[0]!.item.band).toBe('greed');
  });

  it('shares the scale evenly and colours from the theme without `from` and `color`', () => {
    const view = gauge({ bands: [{ key: 'low' }, { key: 'high' }] }, 50);
    expect(view.items()[0]!.item.band).toBe('high');
    expect(texts(view)).toContain('50');
    // Without a label, the key is the name.
    expect(texts(view)).toContain('high');
  });

  it('keeps the built-in names for the built-in keys', () => {
    const view = gauge({ locale: 'ar', bands: [{ key: 'fear' }, { key: 'greed' }] }, 90);
    expect(texts(view)).toContain('طمع');
  });

  it('takes any range, spreading the default bands over it', () => {
    const view = gauge({ range: [-100, 100] }, -90);
    expect(view.items()[0]!.item.band).toBe('extremeFear');
    expect(texts(view)).toContain('−90');
    expect(texts(view)).toContain('−60');
    expect(meter(view).getAttribute('aria-valuemin')).toBe('-100');
    expect(meter(view).getAttribute('aria-valuemax')).toBe('100');
    expect(meter(view).getAttribute('aria-valuenow')).toBe('-90');
    view.setData({ value: 101 });
    view.render();
    expect(view.items()).toHaveLength(0);
  });

  it('formats values your way, in the language digits', () => {
    const percent = (v: number) => `${v.toFixed(0)}%`;
    expect(texts(gauge({ valueFormat: percent }))).toEqual(
      expect.arrayContaining(['72%', '65%', '0%', '100%']),
    );
    const native = gauge({ valueFormat: percent, locale: 'fa', nativeDigits: true });
    expect(meter(native).getAttribute('aria-valuetext')).toContain('۷۲');
    expect(texts(gauge({ range: [0, 0.01], decimals: 4 }, 0.0072))).toContain('0.0072');
  });

  it('gives the history the same scale', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({
      time: NOW - (39 - i) * DAY,
      value: i === 39 ? 150 : 10 + i,
    }));
    const view = keep(
      createSentimentHistory(container, {
        width: 800,
        height: 300,
        range: [0, 200],
        bands: [
          { key: 'calm', label: 'Calm' },
          { key: 'busy', from: 120, label: 'Busy' },
        ],
      }),
    );
    view.setData({ points });
    view.render();
    expect(texts(view)).toEqual(expect.arrayContaining(['Calm', 'Busy', '120', '200']));
    expect(view.items().at(-1)!.item.band).toBe('busy');
    const plot = view.items()[0]!.rect;
    expect(view.valueToY(100)).toBeCloseTo(plot.y + plot.height / 2);
    // Back to 0 to 100: the value of 150 is no longer valid.
    view.applyOptions({ range: undefined, bands: undefined });
    expect(view.items()).toHaveLength(39);
    expect(view.items()[0]!.item.band).toBe('extremeFear');
  });

  it('finds comparisons in a history with another range', () => {
    const points = [
      { time: NOW - DAY, value: -50 },
      { time: NOW, value: 20 },
    ];
    expect(sentimentComparisons(points, [-100, 100])[0]).toMatchObject({
      key: 'yesterday',
      value: -50,
    });
    expect(sentimentComparisons(points).find((c) => c.key === 'yesterday')).toBeUndefined();
  });
});

describe('own looks', () => {
  it('hides or replaces the parts', () => {
    expect(texts(gauge({ showValue: false }))).not.toContain('72');
    // Only the comparison's row keeps its band name.
    const named = texts(gauge()).filter((t) => t === 'Greed').length;
    expect(texts(gauge({ showBand: false })).filter((t) => t === 'Greed')).toHaveLength(named - 1);
    expect(texts(gauge({ ticks: false }))).not.toContain('100');
    const own = texts(gauge({ ticks: [25, 50] }));
    expect(own).toEqual(expect.arrayContaining(['25', '50']));
    expect(own).not.toContain('20');
    expect(texts(gauge({ caption: 'SYN:AAA' }))).toContain('SYN:AAA');
    const tiny = { arc: 260, width: 140, height: 90, comparisonPosition: 'none' } as const;
    expect(texts(gauge({ caption: 'SYN:AAA', ...tiny }))).not.toContain('SYN:AAA');
  });

  it('places the comparisons, or leaves them to the table', () => {
    const rect = (options: SentimentGaugeOptions) => gauge(options).items()[1]?.rect;
    expect(rect({})!.x).toBeGreaterThan(300);
    expect(rect({ comparisonPosition: 'below' })!.x).toBeLessThan(50);
    expect(rect({ comparisonPosition: 'side', width: 300 })!.x).toBeGreaterThan(150);
    const hidden = gauge({ comparisonPosition: 'none' });
    expect(hidden.items()).toHaveLength(1);
    expect(hidden.element().querySelector('table')!.textContent).toContain('Yesterday');
  });

  it('colours the value and the pointer, and draws a marker or no pointer', () => {
    const fills = (options: SentimentGaugeOptions) => repaint(gauge(options)).fills;
    expect(fills({ pointerColor: '#123456' })).toContain('#123456');
    expect(fills({ pointerColor: '#123456', pointer: 'marker' })).toContain('#123456');
    expect(fills({ pointerColor: '#123456', pointer: 'none' })).not.toContain('#123456');
  });

  it('draws the ring as bands, a gradient or progress, over up to 300 degrees', () => {
    const count = (options: SentimentGaugeOptions) => repaint(gauge(options)).fills.length;
    expect(count({ ring: 'gradient' })).toBeGreaterThan(count({}) + 20);
    expect(count({ ring: 'progress' })).toBeLessThan(count({}));
    for (const ring of ['bands', 'gradient', 'progress'] as const)
      expect(texts(gauge({ ring, arc: 300, thickness: 0.3, bandGap: 0 }))).toContain('72');
  });

  it('rejects options that cannot be drawn and keeps the previous ones', () => {
    const view = gauge();
    const bad: SentimentGaugeOptions[] = [
      { range: [100, 0] },
      { range: [0, Infinity] },
      { bands: [] },
      { bands: Array.from({ length: 13 }, (_, i) => ({ key: `b${i}` })) },
      { bands: [{ key: 'a' }, { key: 'a' }] },
      { bands: [{ key: 'a' }, { key: 'b', from: 120 }] },
      { bands: [{ key: 'a' }, { key: 'b', from: 50 }, { key: 'c' }] },
      { bands: [{ key: 'a', color: 'red' }] },
      { arc: 100 },
      { arc: 360 },
      { thickness: 0 },
      { inactiveOpacity: 2 },
      { bandGap: -1 },
    ];
    for (const options of bad) {
      expect(() => view.applyOptions(options), JSON.stringify(options)).toThrow();
      expect(() => createSentimentGauge(container, options)).toThrow();
    }
    expect(view.items()[0]!.item.band).toBe('greed');
    // A range that no longer holds the own bands is refused as well.
    view.applyOptions({ bands: RSI });
    expect(() => view.applyOptions({ range: [0, 50] })).toThrow(/bands/);
  });
});
