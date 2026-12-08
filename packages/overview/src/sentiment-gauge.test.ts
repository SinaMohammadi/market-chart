// @vitest-environment jsdom
// Sentiment bands, comparisons from a history, and the gauge view. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { parseColor, resolveTheme } from '@market-chart/core';
import { createI18n } from '@market-chart/i18n';
import { SENTIMENT_BANDS, sentimentBand, sentimentComparisons } from './sentiment.js';
import { createSentimentGauge } from './sentiment-gauge.js';
import type {
  SentimentGauge,
  SentimentGaugeData,
  SentimentGaugeOptions,
} from './sentiment-gauge.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);

describe('sentimentBand', () => {
  it('splits 0 to 100 into five equal bands; a bound belongs to the band above it', () => {
    expect(SENTIMENT_BANDS).toEqual(['extremeFear', 'fear', 'neutral', 'greed', 'extremeGreed']);
    expect([0, 19.9, 20, 40, 59.9, 60, 79.9, 80, 100].map((v) => sentimentBand(v))).toEqual([
      'extremeFear',
      'extremeFear',
      'fear',
      'neutral',
      'neutral',
      'greed',
      'greed',
      'extremeGreed',
      'extremeGreed',
    ]);
  });

  it('takes own bounds and has no band for values that are not 0 to 100', () => {
    expect(sentimentBand(30, [35, 45, 55, 65])).toBe('extremeFear');
    for (const v of [null, undefined, NaN, Infinity, -1, 101]) expect(sentimentBand(v)).toBeNull();
    // Rounding noise of a computed index is not an error.
    expect(sentimentBand(100 + 1e-9)).toBe('extremeGreed');
    expect(() => sentimentBand(5, [20, 20, 60, 80])).toThrow(/bounds/);
    expect(() => sentimentBand(5, [0, 20, 60, 80])).toThrow(/bounds/);
    expect(() => sentimentBand(5, [20, 40, 60, NaN])).toThrow(/bounds/);
  });
});

describe('sentimentComparisons', () => {
  const at = (daysAgo: number, value: number, shift = 0) => ({
    time: NOW - daysAgo * DAY + shift,
    value,
  });

  it('finds the values of a day, a week and a month ago and the high and low of the year', () => {
    const history = [at(400, 99), at(365, 12), at(200, 91), at(30, 40), at(7, 55), at(1, 64)];
    const result = sentimentComparisons([...history, at(0, 70)]);
    expect(result).toEqual([
      { key: 'yesterday', value: 64, time: NOW - DAY },
      { key: 'lastWeek', value: 55, time: NOW - 7 * DAY },
      { key: 'lastMonth', value: 40, time: NOW - 30 * DAY },
      { key: 'yearHigh', value: 91, time: NOW - 200 * DAY },
      { key: 'yearLow', value: 12, time: NOW - 365 * DAY },
    ]);
  });

  it('compares UTC days, so readings taken a little later in the day still count', () => {
    const result = sentimentComparisons([at(2, 10), at(1, 64, 300_000), at(0, 70)]);
    expect(result.find((c) => c.key === 'yesterday')!.value).toBe(64);
  });

  it('bridges a weekend but not a longer gap, skips bad points and accepts any order', () => {
    const weekend = sentimentComparisons([
      at(0, 70),
      at(3, 50),
      { time: NaN, value: 5 },
      at(1, 900),
    ]);
    expect(weekend.find((c) => c.key === 'yesterday')!.value).toBe(50);
    const gap = sentimentComparisons([at(20, 50), at(0, 70)]);
    expect(gap.map((c) => c.key)).toEqual(['yearHigh', 'yearLow']);
    expect(sentimentComparisons([])).toEqual([]);
  });
});

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const views: SentimentGauge[] = [];

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const view of views.splice(0)) view.destroy();
  container.remove();
  restore();
});

const data: SentimentGaugeData = {
  value: 72,
  time: NOW,
  comparisons: [
    { key: 'yesterday', value: 65, time: NOW - DAY },
    { key: 'lastWeek', value: 48, time: NOW - 7 * DAY },
    { key: 'lastMonth', value: 31, time: NOW - 30 * DAY },
    { key: 'yearHigh', value: 93, time: NOW - 90 * DAY },
    { key: 'yearLow', value: 9, time: NOW - 200 * DAY },
  ],
};

function gauge(options: SentimentGaugeOptions = {}, input = data): SentimentGauge {
  const view = createSentimentGauge(container, { width: 600, height: 260, ...options });
  views.push(view);
  view.setData(input);
  view.render();
  return view;
}
const layer = (view: SentimentGauge, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const drawn = (view: SentimentGauge) => drawnTexts(layer(view, 'main').getContext('2d')!);
const texts = (view: SentimentGauge) => drawn(view).map((t) => t.text);
const redraw = (view: SentimentGauge) => {
  clearDrawnTexts(layer(view, 'main').getContext('2d')!);
  view.render();
};
const meter = (view: SentimentGauge) =>
  view.element().querySelector<HTMLElement>('[role="meter"]')!;
const card = (view: SentimentGauge) =>
  view.element().querySelector<HTMLElement>('.mc-overview-card');
const centreOf = (view: SentimentGauge, key: string) => {
  const r = view.items().find((t) => t.item.key === key)!.rect;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const hover = (view: SentimentGauge, key: string) => {
  const { x, y } = centreOf(view, key);
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
  );
};
const press = (view: SentimentGauge, key: string) =>
  view.element().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const live = (view: SentimentGauge) =>
  view.element().querySelector<HTMLElement>('[aria-live]')!.textContent;

describe('sentiment gauge', () => {
  it('draws the value, its band, the scale and every comparison', () => {
    const t = texts(gauge());
    for (const text of ['72', 'Greed', '0', '20', '80', '100', 'Yesterday', '65', 'Last week'])
      expect(t).toContain(text);
    for (const text of ['Last month', 'Highest in a year', '93', 'Lowest in a year', '9'])
      expect(t).toContain(text);
  });

  it('is a meter for assistive technology, outside the focusable group semantics', () => {
    const view = gauge();
    const el = meter(view);
    // A meter hides its children from assistive technology, so it must not be the view's root.
    expect(view.element().getAttribute('role')).toBe('group');
    expect(el.childElementCount).toBe(0);
    expect(el.getAttribute('aria-valuemin')).toBe('0');
    expect(el.getAttribute('aria-valuemax')).toBe('100');
    expect(el.getAttribute('aria-valuenow')).toBe('72');
    expect(el.getAttribute('aria-valuetext')).toBe('72, Greed');
    expect(el.getAttribute('aria-label')).toBe('Sentiment gauge');
    expect(view.element().getAttribute('aria-label')).toBe('Sentiment gauge, 72, Greed');
    view.setData({ value: 12.4 });
    view.render();
    expect(el.getAttribute('aria-valuenow')).toBe('12');
    expect(el.getAttribute('aria-valuetext')).toBe('12, Extreme fear');
  });

  it('names the band of the number it shows, not of the hidden decimals', () => {
    const view = gauge({}, { value: 79.6 });
    expect(texts(view)).toEqual(expect.arrayContaining(['80', 'Extreme greed']));
    view.applyOptions({ decimals: 1 });
    redraw(view);
    expect(texts(view)).toEqual(expect.arrayContaining(['79.6', 'Greed']));
  });

  it('shows no data for missing and out-of-range values', () => {
    for (const value of [null, NaN, 5000]) {
      const view = gauge({}, { value });
      expect(texts(view)).toContain('No data');
      expect(meter(view).hidden).toBe(true);
      expect(meter(view).hasAttribute('aria-valuenow')).toBe(false);
      expect(view.needle()).toBeNull();
    }
  });

  it('shows a card per comparison with its date, band and the change since then', () => {
    const view = gauge();
    hover(view, 'lastWeek');
    const text = card(view)!.textContent!;
    expect(text).toContain('Last week');
    expect(text).toContain('48');
    expect(text).toContain('Neutral');
    expect(text).toContain('Nov 28, 2026');
    expect(text).toContain('Change since then');
    expect(text).toContain('+24');
    hover(view, 'yearHigh');
    expect(card(view)!.textContent).toContain(`${String.fromCharCode(0x2212)}21`);
    hover(view, 'current');
    expect(card(view)!.textContent).toContain('Now');
    expect(card(view)!.textContent).toContain('60–80');
  });

  it('moves with the keyboard, announces readings and keeps focus when new data arrives', () => {
    const view = gauge();
    press(view, 'Home');
    expect(live(view)).toBe('Now, 72, Greed, Dec 5, 2026');
    press(view, 'End');
    expect(live(view)).toBe(
      'Lowest in a year, 9, Extreme fear, May 19, 2026, Change since then +63',
    );
    view.setData({ ...data, value: 74, comparisons: data.comparisons!.map((c) => ({ ...c })) });
    view.render();
    expect(view.focusedItem()?.key).toBe('yearLow');
  });

  it('lists the same readings in the hidden table', () => {
    const rows = [...gauge().element().querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual(['Now', '72', 'Greed', 'Dec 5, 2026', '']);
    expect(rows[1]).toEqual(['Yesterday', '65', 'Greed', 'Dec 4, 2026', '+7']);
  });

  it('moves the needle to a new value, and finishes on render()', () => {
    vi.useFakeTimers();
    const view = createSentimentGauge(container, { width: 600, height: 260 });
    views.push(view);
    view.setData({ value: 80 });
    vi.advanceTimersByTime(200);
    expect(view.needle()).toBeGreaterThan(0);
    expect(view.needle()).toBeLessThan(80);
    vi.advanceTimersByTime(2000);
    expect(view.needle()).toBe(80);
    view.setData({ value: 20 });
    vi.advanceTimersByTime(100);
    expect(view.needle()).toBeGreaterThan(20);
    view.render();
    expect(view.needle()).toBe(20);
  });

  it('does not animate with reduced motion or animate: false', () => {
    vi.useFakeTimers();
    const still = createSentimentGauge(container, { width: 600, height: 260, animate: false });
    views.push(still);
    still.setData({ value: 80 });
    expect(still.needle()).toBe(80);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const reduced = createSentimentGauge(container, { width: 600, height: 260 });
    views.push(reduced);
    reduced.setData({ value: 80 });
    expect(reduced.needle()).toBe(80);
  });

  it('puts comparisons beside the dial when wide, mirrored right to left, and below when narrow', () => {
    const rect = (view: SentimentGauge, key: string) =>
      view.items().find((t) => t.item.key === key)!.rect;
    const wide = gauge();
    expect(rect(wide, 'yesterday').x).toBeGreaterThan(rect(wide, 'current').x);
    const rtl = gauge({ locale: 'fa' });
    expect(rect(rtl, 'yesterday').x).toBeLessThan(rect(rtl, 'current').x);
    const narrow = gauge({ width: 260, height: 340 });
    expect(rect(narrow, 'yesterday').y).toBeGreaterThanOrEqual(
      rect(narrow, 'current').y + rect(narrow, 'current').height,
    );
    for (const { rect: r } of narrow.items()) expect(r.y + r.height).toBeLessThanOrEqual(340);
  });

  it('speaks Persian and Arabic with their digits; the scale still rises to the right', () => {
    const fa = gauge({ locale: 'fa', nativeDigits: true });
    expect(fa.element().dir).toBe('rtl');
    expect(texts(fa)).toEqual(expect.arrayContaining(['۷۲', 'طمع', 'دیروز', '۶۵']));
    expect(meter(fa).getAttribute('aria-valuetext')).toBe('۷۲، طمع');
    expect(meter(fa).getAttribute('aria-valuenow')).toBe('72');
    const tick = (text: string) => drawn(fa).find((t) => t.text === text)!.x;
    expect(tick('۰')).toBeLessThan(tick('۱۰۰'));
    const ar = gauge({ locale: 'ar', nativeDigits: true });
    expect(texts(ar)).toEqual(expect.arrayContaining(['٧٢', 'طمع', 'أمس']));
  });

  it('writes dates in the digits of the language, UTC by default', () => {
    const date = (options: SentimentGaugeOptions) =>
      gauge(options).element().querySelector('tbody tr')!.children[3]!.textContent!;
    expect(date({ locale: 'fa', nativeDigits: true })).toContain('۲۰۲۶');
    expect(date({ locale: 'ar', nativeDigits: true })).toContain('٢٠٢٦');
    expect(date({ locale: 'ar' })).toContain('2026');
    expect(date({ timeZone: 'America/New_York' })).toBe('Dec 4, 2026');
    expect(date({ timeZone: 'not/a-zone' })).toBe('2026-12-05');
    expect(date({ formatTime: (t) => `day ${t / DAY}` })).toBe(`day ${NOW / DAY}`);
  });

  it('keeps the sign of a change in front of its digits in a right-to-left card', () => {
    const view = gauge({ locale: 'fa', nativeDigits: true });
    hover(view, 'lastWeek');
    const value = [...card(view)!.querySelectorAll('bdi')].find((b) => b.textContent === '+۲۴')!;
    expect(value.dir).toBe('ltr');
  });

  it('follows an i18n language change', () => {
    const i18n = createI18n({ locale: 'en' });
    const view = gauge({ i18n });
    i18n.setLocale('fa');
    redraw(view);
    expect(texts(view)).toContain('طمع');
    expect(meter(view).getAttribute('aria-label')).toBe('نشانگر احساسات بازار');
  });

  it('cleans custom labels, bounds their number and draws no prototype key', () => {
    const rlo = String.fromCharCode(0x202e);
    const view = gauge(
      { height: 600 },
      {
        value: 50,
        comparisons: [
          { key: 'a', label: `Launch${rlo}day`, value: 40 },
          { key: 'constructor', value: 41 },
          ...Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, value: i })),
        ],
      },
    );
    expect(texts(view)).toContain('Launch day');
    expect(texts(view)).toContain('constructor');
    expect(view.items().length).toBeLessThanOrEqual(13);
  });

  it('rejects invalid bounds and colours and keeps the previous options', () => {
    expect(() => gauge({ bounds: [80, 60, 40, 20] })).toThrow(/bounds/);
    expect(container.childElementCount).toBe(0);
    const view = gauge();
    expect(() => view.applyOptions({ colors: ['red', '#000', '#000', '#000', '#000'] })).toThrow(
      /colors/,
    );
    view.applyOptions({ decimals: 0 });
    redraw(view);
    expect(texts(view)).toContain('Greed');
  });

  it('draws the neutral band in a grey that shows on the dark and the light background', () => {
    const luminance = (color: string) =>
      parseColor(color)!
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
    for (const theme of ['dark', 'light'] as const) {
      const view = gauge({ theme }, { value: 50 });
      hover(view, 'current');
      const badge = card(view)!.querySelector<HTMLElement>('[data-part="change"]')!;
      const [a, b] = [badge.style.background, resolveTheme(theme).background].map(luminance);
      const contrast = (Math.max(a!, b!) + 0.05) / (Math.min(a!, b!) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(3);
    }
  });

  it('draws the keyboard outline in a colour that shows on the light theme', () => {
    const view = gauge({ theme: 'light' });
    view.element().focus();
    press(view, 'End');
    const ctx = layer(view, 'overlay').getContext('2d')!;
    const colors: unknown[] = [];
    Object.assign(ctx, { strokeRect: () => colors.push(ctx.strokeStyle) });
    press(view, 'Home');
    expect(colors.length).toBeGreaterThan(0);
    expect(colors).not.toContain('#ffffff');
  });
});
