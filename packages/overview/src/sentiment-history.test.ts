// @vitest-environment jsdom
// Sentiment history over time, and the time-plot parts it is built on. All values are SIMULATED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDrawnTexts, drawnTexts, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import { createSentimentHistory } from './sentiment-history.js';
import type {
  SentimentHistory,
  SentimentHistoryData,
  SentimentHistoryOptions,
} from './sentiment-history.js';
import { niceStep, timeTicks } from './ticks.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 5);
/** `count` daily values up to 5 December 2026; the last is 72, the one before 65. */
const daily = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    time: NOW - (count - 1 - i) * DAY,
    value: i === count - 1 ? 72 : i === count - 2 ? 65 : (i * 7) % 60,
  }));
const prices = (count: number) =>
  daily(count).map(({ time }, i) => ({ time, value: 1000 + (count - 1 - i) }));

describe('time ticks', () => {
  it('puts ticks on UTC days, months and years, never more than asked for', () => {
    const days = timeTicks(NOW - 30 * DAY, NOW, 6);
    expect(days.unit).toBe('day');
    for (const t of days.times) expect(t % DAY).toBe(0);
    const months = timeTicks(NOW - 365 * DAY, NOW, 6);
    expect(months.unit).toBe('month');
    for (const t of months.times) expect(new Date(t).getUTCDate()).toBe(1);
    const years = timeTicks(Date.UTC(2000, 5, 1), NOW, 6);
    expect(years.unit).toBe('year');
    for (const t of years.times) expect(new Date(t).toISOString()).toMatch(/-01-01T00:00/);
    expect(timeTicks(NOW, NOW + 12 * HOUR, 6).unit).toBe('hour');
    for (const span of [HOUR, DAY, 40 * DAY, 800 * DAY, 400_000 * DAY])
      for (const count of [1, 3, 10]) {
        const { times } = timeTicks(NOW - span, NOW, count);
        expect(times.length).toBeLessThanOrEqual(count + 1);
        for (const t of times) expect(t >= NOW - span && t <= NOW).toBe(true);
      }
    expect(timeTicks(NOW, NOW, 5).times).toHaveLength(1);
  });

  it('never leaves a year or more with a single tick when there is room for two', () => {
    for (let span = 364; span < 9000; span += 49)
      for (let end = 0; end < 365; end += 30) {
        const to = NOW - end * DAY;
        expect(timeTicks(to - span * DAY, to, 2).times.length).toBeGreaterThanOrEqual(2);
        expect(timeTicks(to - span * DAY, to, 2).times.length).toBeLessThanOrEqual(3);
      }
  });

  it('rounds steps to 1, 2 or 5 times a power of ten', () => {
    expect([niceStep(100, 5), niceStep(7, 5), niceStep(0.9, 3)]).toEqual([20, 2, 0.5]);
    expect(niceStep(0, 5)).toBe(1);
  });
});

let restore: () => void = () => undefined;
let container: HTMLDivElement;
const views: SentimentHistory[] = [];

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

function history(
  options: SentimentHistoryOptions = {},
  data: SentimentHistoryData = { points: daily(800), price: prices(800) },
): SentimentHistory {
  const view = createSentimentHistory(container, { width: 800, height: 360, ...options });
  views.push(view);
  view.setData(data);
  view.render();
  return view;
}
const layer = (view: SentimentHistory, name: 'main' | 'overlay') =>
  view.element().querySelector<HTMLCanvasElement>(`canvas[data-layer="${name}"]`)!;
const drawn = (view: SentimentHistory, name: 'main' | 'overlay' = 'main') =>
  drawnTexts(layer(view, name).getContext('2d')!);
const texts = (view: SentimentHistory, name: 'main' | 'overlay' = 'main') =>
  drawn(view, name).map((t) => t.text);
const buttons = (view: SentimentHistory) => [...view.element().querySelectorAll('button')];
const card = (view: SentimentHistory) =>
  view.element().querySelector<HTMLElement>('.mc-overview-card');
const hover = (view: SentimentHistory, x: number, y = 180) =>
  layer(view, 'overlay').dispatchEvent(
    new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
  );
const press = (target: Element, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const live = (view: SentimentHistory) =>
  view.element().querySelector<HTMLElement>('[aria-live]')!.textContent;
const centre = (view: SentimentHistory, back = 0) => {
  const r = view.items().at(-1 - back)!.rect;
  return r.x + r.width / 2;
};

describe('sentiment history', () => {
  it('draws the bands with their names, both lines with a legend and both axes', () => {
    const t = texts(history());
    for (const text of ['Extreme fear', 'Fear', 'Neutral', 'Greed', 'Extreme greed'])
      expect(t).toContain(text);
    for (const text of ['0', '20', '40', '60', '80', '100']) expect(t).toContain(text);
    expect(t).toContain('Sentiment');
    expect(t).toContain('Price');
    expect(t).toContain('1200.00');
  });

  it('leaves out the band names in a narrow plot, and dates that would touch', () => {
    const t = drawn(history({ width: 280, height: 240 }));
    expect(t.map((d) => d.text)).not.toContain('Neutral');
    expect(t.filter((d) => /^\w{3} \d{4}$/.test(d.text)).length).toBeGreaterThanOrEqual(2);
  });

  it('leaves out the legend and the second scale without a price', () => {
    const view = history({}, { points: daily(40) });
    expect(texts(view)).not.toContain('Price');
    const plain = view.items().at(-1)!.rect;
    const priced = history({}, { points: daily(40), price: prices(40) })
      .items()
      .at(-1)!.rect;
    expect(plain.x + plain.width).toBeGreaterThan(priced.x + priced.width);
  });

  it('has buttons for 30 days, 1 year and all, as a labelled group of pressed buttons', () => {
    const view = history();
    const seen = vi.fn();
    view.on('period', seen);
    expect(buttons(view).map((b) => b.textContent)).toEqual(['30 days', '1 year', 'All']);
    expect(buttons(view)[0]!.parentElement!.getAttribute('aria-label')).toBe('Period');
    expect(buttons(view).map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(view.items()).toHaveLength(365);
    const [month, , all] = buttons(view);
    month!.click();
    expect(seen).toHaveBeenLastCalledWith({ period: 30 });
    expect(view.items()).toHaveLength(30);
    expect(buttons(view)[0]).toBe(month);
    expect(month!.getAttribute('aria-pressed')).toBe('true');
    all!.click();
    expect(view.items()).toHaveLength(800);
    expect(view.period()).toBe('all');
  });

  it('leaves the keys of its buttons to the buttons', () => {
    const view = history();
    const select = vi.fn();
    view.on('select', select);
    press(view.element(), 'End');
    for (const key of ['Enter', ' ', 'ArrowLeft'])
      expect(press(buttons(view)[0]!, key).defaultPrevented).toBe(false);
    expect(select).not.toHaveBeenCalled();
  });

  it('takes other periods, or none', () => {
    const view = history({ periods: [7, 90, 730], period: 90 });
    expect(buttons(view).map((b) => b.textContent)).toEqual(['7 days', '90 days', '2 years']);
    expect(view.items()).toHaveLength(90);
    view.applyOptions({ periods: [] });
    view.render();
    expect(buttons(view)).toHaveLength(0);
    view.setPeriod('all');
    expect(view.items()).toHaveLength(800);
    for (const bad of [0, -1, NaN, 1e9]) {
      expect(() => view.setPeriod(bad)).toThrow(/period/);
      expect(() => view.applyOptions({ periods: [bad] })).toThrow(/period/);
    }
    expect(view.period()).toBe('all');
  });

  it('shows a crosshair with both values and a card for the nearest day', () => {
    const view = history({ period: 30 });
    hover(view, centre(view, 1));
    const text = card(view)!.textContent!;
    expect(text).toContain('Dec 4, 2026');
    expect(text).toContain('65');
    expect(text).toContain('Greed');
    expect(text).toContain('1001.00');
    expect(texts(view, 'overlay')).toEqual(
      expect.arrayContaining(['Dec 4, 2026', '65', '1001.00']),
    );
  });

  it('maps 0 to the bottom and 100 to the top of the plot', () => {
    const view = history();
    const r = view.items()[0]!.rect;
    expect(view.valueToY(100)).toBeCloseTo(r.y);
    expect(view.valueToY(0)).toBeCloseTo(r.y + r.height);
  });

  it('moves the card with the arrow keys while the mouse rests on the chart', () => {
    const view = history();
    const hovered = vi.fn();
    view.on('hover', hovered);
    hover(view, centre(view, 100));
    expect(card(view)!.textContent).toContain('Aug 27, 2026');
    view.element().focus();
    press(view.element(), 'End');
    expect(hovered).toHaveBeenLastCalledWith({ item: null });
    expect(card(view)!.textContent).toContain('Dec 5, 2026');
    hover(view, centre(view, 100));
    expect(card(view)!.textContent).toContain('Aug 27, 2026');
  });

  it('starts keyboard users at the newest value and steps one value at a time', () => {
    const view = history({ period: 'all', width: 300 });
    press(view.element(), 'ArrowLeft');
    expect(live(view)).toBe('Dec 5, 2026, 72, Greed, Price 1000.00');
    press(view.element(), 'ArrowLeft');
    expect(live(view)).toBe('Dec 4, 2026, 65, Greed, Price 1001.00');
    press(view.element(), 'ArrowRight');
    press(view.element(), 'ArrowRight');
    expect(live(view)).toContain('Dec 5, 2026');
    press(view.element(), 'Home');
    expect(view.focusedItem()!.time).toBe(NOW - 799 * DAY);
    view.setData({ points: daily(800) });
    view.render();
    expect(view.focusedItem()!.time).toBe(NOW - 799 * DAY);
  });

  it('lists the newest values first in the table, within its limit', () => {
    const rows = [...history({ tableLimit: 3 }).element().querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual(['Dec 5, 2026', '72', 'Greed', '1000.00']);
    expect(rows[1]![0]).toBe('Dec 4, 2026');
  });

  it('takes the price of the same UTC day for daily values, the last known one for hourly values', () => {
    const points = daily(3);
    const price = [
      { time: NOW - DAY + 14 * HOUR, value: 5 },
      { time: NOW - 2 * DAY + 14 * HOUR, value: 4 },
    ];
    const prices = (data: SentimentHistoryData) =>
      history({}, data)
        .items()
        .map((t) => t.item.price);
    // 5 December has no price of its own: the one of the day before still counts.
    expect(prices({ points, price })).toEqual([4, 5, 5]);
    const hourly = [0, 1, 2].map((h) => ({ time: NOW + h * HOUR, value: 50 }));
    expect(
      prices({
        points: hourly,
        price: hourly.slice(1).map(({ time }, i) => ({ time, value: i })),
      }),
    ).toEqual([null, 0, 1]);
    const old = [{ time: NOW - 30 * DAY, value: 1 }];
    expect(prices({ points, price: old })).toEqual([null, null, null]);
  });

  it('accepts OHLC bars, any order and bad points, and shows no data for an empty history', () => {
    const view = history(
      {},
      {
        points: [...daily(5).reverse(), { time: NaN, value: 5 }, { time: NOW + DAY, value: 900 }],
        price: [{ time: NOW, open: 1, high: 3, low: 1, close: 2 }],
      },
    );
    expect(view.items()).toHaveLength(5);
    expect(view.items().at(-1)!.item.price).toBe(2);
    const empty = history({}, { points: [] });
    expect(texts(empty)).toContain('No data');
    expect(buttons(empty)).toHaveLength(3);
    press(empty.element(), 'End');
    const single = history({}, { points: daily(1), price: prices(1) });
    expect(single.items()).toHaveLength(1);
  });

  it('keeps the newest 20,000 points', () => {
    const view = history({ period: 'all' }, { points: daily(21_000) });
    expect(view.items()).toHaveLength(20_000);
    expect(view.items().at(-1)!.item.time).toBe(NOW);
  });

  it('breaks the line at long gaps instead of inventing values', () => {
    const points = [...daily(20).slice(0, 5), ...daily(20).slice(15)];
    const view = createSentimentHistory(container, { width: 800, height: 360 });
    views.push(view);
    const ctx = layer(view, 'main').getContext('2d')!;
    let moves = 0;
    const count = (data: SentimentHistoryData) => {
      moves = 0;
      Object.assign(ctx, { moveTo: () => void moves++ });
      view.setData(data);
      view.render();
      return moves;
    };
    expect(count({ points }) - count({ points: daily(20) })).toBe(1);
  });

  it('follows the language; time still runs to the right in right-to-left layouts', () => {
    const view = history({ locale: 'fa', nativeDigits: true, period: 30 });
    expect(view.element().dir).toBe('rtl');
    expect(buttons(view).map((b) => b.textContent)).toEqual(['۳۰ روز', '۱ سال', 'همه']);
    expect(texts(view)).toEqual(expect.arrayContaining(['طمع', 'قیمت', '۱۰۰']));
    const items = view.items();
    expect(items[0]!.rect.x).toBeLessThan(items.at(-1)!.rect.x);
    hover(view, centre(view));
    expect(card(view)!.textContent).toContain('۲۰۲۶');
    const ar = history({ locale: 'ar', nativeDigits: true });
    expect(buttons(ar).map((b) => b.textContent)).toEqual(['٣٠ يومًا', 'سنة واحدة', 'الكل']);

    const i18n = createI18n({ locale: 'en' });
    const switching = history({ i18n });
    const first = buttons(switching)[0]!;
    i18n.setLocale('fa');
    clearDrawnTexts(layer(switching, 'main').getContext('2d')!);
    switching.render();
    expect(buttons(switching)[0]).toBe(first);
    expect(first.textContent).toContain('روز');
    expect(texts(switching)).toContain('طمع');
  });

  it('cleans the price label and names the view', () => {
    const rlo = String.fromCharCode(0x202e);
    const view = history({ priceLabel: `SYN${rlo}X` });
    expect(texts(view)).toContain('SYN X');
    expect(view.element().getAttribute('aria-roledescription')).toBe('Sentiment history');
    expect(view.element().getAttribute('aria-label')).toBe('Sentiment history, 72, Greed');
  });
});
