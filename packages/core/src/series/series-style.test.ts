import { describe, expect, it } from 'vitest';
import { ColumnStore, OHLC_FIELDS } from '../model/column-store.js';
import { defaultSeriesOptions } from '../options/series-options.js';
import type { BarSeriesOptions, CandlestickSeriesOptions } from '../options/series-options.js';
import { darkTheme } from '../theme/themes.js';
import type { SeriesPaintContext } from './paint-context.js';
import { paintBars } from './painters/bar.js';
import { paintCandlesticks } from './painters/candlestick.js';
import { SeriesModel } from './series-model.js';

// SIMULATED bars: the second one closes above its open but below the first one's close.
const BARS = [
  { time: 1, open: 10, high: 13, low: 9, close: 12 },
  { time: 2, open: 9, high: 12, low: 8, close: 11 },
];

interface Fill {
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function paint(
  painter: (c: SeriesPaintContext, o: never) => void,
  options: CandlestickSeriesOptions | BarSeriesOptions,
): Fill[] {
  const store = new ColumnStore(OHLC_FIELDS, ['volume']);
  store.replace(BARS);
  const fills: Fill[] = [];
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ color: String(this.fillStyle), x, y, w, h });
    },
  };
  const context = {
    ctx,
    pixelRatio: 1,
    width: 200,
    height: 200,
    timeScale: { barSpacing: 20, indexToX: (i: number) => 20 + i * 40 },
    priceScale: { priceToCoordinate: (p: number) => 200 - p * 10 },
    store,
    mapping: Int32Array.from([0, 1]),
    from: 0,
    to: 1,
  } as unknown as SeriesPaintContext;
  painter(context, options as never);
  return fills;
}

const candles = (patch: Partial<CandlestickSeriesOptions> = {}): CandlestickSeriesOptions => ({
  ...defaultSeriesOptions('candlestick', darkTheme),
  ...patch,
});

describe('candle and bar style options', () => {
  it('defaults keep today’s look: body shown, colours by the bar’s own open', () => {
    expect(defaultSeriesOptions('candlestick', darkTheme)).toMatchObject({
      bodyVisible: true,
      colorByPreviousClose: false,
    });
    expect(defaultSeriesOptions('bar', darkTheme)).toMatchObject({ colorByPreviousClose: false });
  });

  it('hides the candle body but keeps its outline', () => {
    const o = candles({
      upColor: '#00ff00',
      wickUpColor: '#999999',
      borderUpColor: '#0000ff',
      bodyVisible: false,
    });
    const fills = paint(paintCandlesticks, o);
    expect(fills.some((f) => f.color === '#00ff00')).toBe(false);
    expect(fills.filter((f) => f.color === '#0000ff').length).toBeGreaterThan(0);
  });

  it('draws nothing of the body when both the body and its outline are off', () => {
    const o = candles({ upColor: '#00ff00', bodyVisible: false, borderVisible: false });
    const fills = paint(paintCandlesticks, o);
    // Only the two wicks remain.
    expect(fills).toHaveLength(2);
  });

  it('colours candles and bars by the previous close when asked', () => {
    const up = '#00ff00';
    const down = '#ff0000';
    const plain = paint(paintCandlesticks, candles({ upColor: up, downColor: down }));
    expect(plain.filter((f) => f.color === down)).toHaveLength(0);
    const byPrevious = paint(
      paintCandlesticks,
      candles({ upColor: up, downColor: down, colorByPreviousClose: true }),
    );
    expect(byPrevious.filter((f) => f.color === down).length).toBeGreaterThan(0);
    const bars = paint(paintBars, {
      ...defaultSeriesOptions('bar', darkTheme),
      upColor: up,
      downColor: down,
      colorByPreviousClose: true,
    });
    expect(bars.filter((f) => f.color === down).length).toBeGreaterThan(0);
  });

  it('reports the previous-close colour for the last-value label', () => {
    const model = new SeriesModel('s', 'candlestick', {}, darkTheme);
    model.setData(BARS as never);
    expect(model.colorAt(1)).toBe(darkTheme.upColor);
    model.applyOptions({ colorByPreviousClose: true }, darkTheme);
    expect(model.colorAt(1)).toBe(darkTheme.downColor);
    expect(model.colorAt(0)).toBe(darkTheme.upColor);
  });
});

describe('style overrides', () => {
  it('sit on top of the application’s options and come off as a whole', () => {
    const model = new SeriesModel('s', 'candlestick', { upColor: '#111111' }, darkTheme);
    model.setStyleOverrides({ upColor: '#222222', wickVisible: false }, darkTheme);
    expect(model.options).toMatchObject({ upColor: '#222222', wickVisible: false });
    // The application can still change its own options underneath.
    model.applyOptions({ upColor: '#333333' }, darkTheme);
    expect(model.options.upColor).toBe('#222222');
    expect(model.styleOverrides).toEqual({ upColor: '#222222', wickVisible: false });
    model.setStyleOverrides(null, darkTheme);
    expect(model.options).toMatchObject({ upColor: '#333333', wickVisible: true });
    expect(model.styleOverrides).toEqual({});
  });

  it('keep following the theme for colours they do not set', () => {
    const light = { ...darkTheme, name: 'light', downColor: '#abcdef' };
    const model = new SeriesModel('s', 'candlestick', {}, darkTheme);
    model.setStyleOverrides({ upColor: '#222222' }, darkTheme);
    model.resolve(light);
    expect(model.options).toMatchObject({ upColor: '#222222', downColor: '#abcdef' });
  });
});

describe('default drawing is unchanged', () => {
  it('candles and bars paint exactly what 0.7.0 painted, at any bar width', async () => {
    const { paintCandlesticksBefore } = await import('./__fixtures__/candlestick-before.js');
    const { paintBarsBefore } = await import('./__fixtures__/bar-before.js');
    // SIMULATED random walk, with flat and gapped bars.
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let price = 100;
    const bars = Array.from({ length: 60 }, (_, i) => {
      const open = price;
      const close = i % 9 === 0 ? open : open + (random() - 0.5) * 4;
      price = close + (random() - 0.5) * 2;
      return {
        time: i + 1,
        open,
        high: Math.max(open, close) + random() * 2,
        low: Math.min(open, close) - random() * 2,
        close,
      };
    });
    const run = (
      painter: (c: SeriesPaintContext, o: never) => void,
      options: unknown,
      spacing: number,
      ratio: number,
    ): string => {
      const store = new ColumnStore(OHLC_FIELDS, ['volume']);
      store.replace(bars);
      const calls: string[] = [];
      const ctx = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
          calls.push(`${String(this.fillStyle)} ${x} ${y} ${w} ${h}`);
        },
      };
      painter(
        {
          ctx,
          pixelRatio: ratio,
          width: 4000,
          height: 600,
          timeScale: { barSpacing: spacing, indexToX: (i: number) => 10 + i * spacing },
          priceScale: { priceToCoordinate: (p: number) => 600 - (p - 80) * 12 },
          store,
          mapping: Int32Array.from(bars.map((_, i) => i)),
          from: 0,
          to: bars.length - 1,
        } as unknown as SeriesPaintContext,
        options as never,
      );
      return calls.join('\n');
    };
    for (const spacing of [1, 2.5, 6, 13, 40])
      for (const ratio of [1, 2]) {
        const candleOptions = [
          defaultSeriesOptions('candlestick', darkTheme),
          { ...defaultSeriesOptions('candlestick', darkTheme), borderUpColor: '#123456' },
          { ...defaultSeriesOptions('candlestick', darkTheme), borderVisible: false },
          { ...defaultSeriesOptions('candlestick', darkTheme), wickVisible: false },
        ];
        for (const o of candleOptions)
          expect(run(paintCandlesticks, o, spacing, ratio)).toBe(
            run(paintCandlesticksBefore, o, spacing, ratio),
          );
        for (const thinBars of [true, false]) {
          const o = { ...defaultSeriesOptions('bar', darkTheme), thinBars };
          expect(run(paintBars, o, spacing, ratio)).toBe(run(paintBarsBefore, o, spacing, ratio));
        }
      }
  });
});
