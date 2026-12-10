// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import {
  ChartUi,
  MAX_RECENT_COLORS,
  MAX_SERIES_STYLE_TYPES,
  PRICE_SOURCES,
  UiPreferencesStore,
  contrastRatio,
  formatColorValue,
  isColor,
  legendData,
  parseColorValue,
  priceFromBar,
  validateUiPreferences,
} from './index.js';
import type {
  ChartUiCapabilities,
  ChartUiOptions,
  PriceSource,
  ResolvedSettingsField,
  ResolvedSettingsSection,
} from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let main: SeriesApi;
let ui: ChartUi | null = null;

/** Options of a series of any type, for reading colours in assertions. */
const opts = (s: SeriesApi) => s.options() as unknown as { upColor?: string; downColor?: string };
// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 11, startPrice: 100 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  main = chart.addSeries('candlestick', { upColor: '#118811' });
  main.setData(bars);
  chart.render();
});

afterEach(() => {
  ui?.destroy();
  ui = null;
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

function create(options: ChartUiOptions = {}): ChartUi {
  ui = new ChartUi(chart, { i18n: createI18n({ locale: 'en' }), ...options });
  return ui;
}

const section = (u: ChartUi, id = 'series'): ResolvedSettingsSection | undefined =>
  u.settings.list().find((s) => s.id === id);
const field = (u: ChartUi, id: string): ResolvedSettingsField =>
  section(u)!.fields.find((f) => f.id === id)!;
const ids = (u: ChartUi) => section(u)?.fields.map((f) => f.id) ?? [];

/** A chart-type switcher the way an application writes one: it owns and replaces the main series. */
function chartTypes(initial = 'candlestick') {
  let type = initial;
  const sources: PriceSource[] = [];
  const capability: NonNullable<ChartUiCapabilities['chartType']> = {
    value: () => type,
    options: ['candlestick', 'heikinAshi', 'bar', 'line', 'area', 'baseline', 'histogram'],
    set: (next) => {
      type = next;
      chart.removeSeries(main);
      const kind = next === 'heikinAshi' ? 'candlestick' : next;
      main = chart.addSeries(kind as 'line');
      main.setData(
        (['line', 'area', 'baseline', 'histogram'].includes(kind)
          ? bars.map((b) => ({ time: b.time, value: b.close }))
          : bars) as never,
      );
    },
    setPriceSource: (source) => sources.push(source),
  };
  return { capability, sources };
}

describe('colour values', () => {
  it('accepts #rgb, #rrggbb, rgb() and rgba() and refuses everything else', () => {
    for (const ok of [
      '#abc',
      '#A1B2C3',
      'rgb(0, 128, 255)',
      'rgba(41, 98, 255, 0.4)',
      'rgba(0,0,0,0)',
    ])
      expect(isColor(ok), ok).toBe(true);
    for (const bad of [
      'red',
      'transparent',
      '#abcd',
      '#11223344',
      'rgb(256, 0, 0)',
      'rgba(0, 0, 0, 1.5)',
      'rgb(0, 0, 0, 0.5)',
      'url(https://example.com/x.png)',
      'rgb(0,0,0); background: url(x)',
      'expression(alert(1))',
      'var(--x)',
      '',
      42,
      null,
    ])
      expect(isColor(bad), String(bad)).toBe(false);
  });

  it('parses, formats and measures contrast', () => {
    expect(parseColorValue('#0af')).toEqual({ r: 0, g: 170, b: 255, a: 1 });
    expect(parseColorValue('rgba(1, 2, 3, 0.25)')).toEqual({ r: 1, g: 2, b: 3, a: 0.25 });
    expect(formatColorValue({ r: 0, g: 170, b: 255, a: 1 })).toBe('#00aaff');
    expect(formatColorValue({ r: 0, g: 170, b: 255, a: 0.5 })).toBe('rgba(0, 170, 255, 0.5)');
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777777', '#808080')).toBeLessThan(1.5);
  });
});

describe('series style preferences', () => {
  it('drops bad values one by one and keeps the good ones', () => {
    const p = validateUiPreferences({
      version: 5,
      seriesStyle: {
        byType: {
          candlestick: {
            upColor: '#00ff00',
            downColor: 'url(x)',
            wickVisible: false,
            bodyVisible: 'no',
            lineWidth: 99,
            colorByPreviousClose: true,
            unknown: 1,
          },
          'bad id!': { upColor: '#fff' },
          line: { color: 'rgba(1, 2, 3, 0.5)', lineStyle: 'wavy', lineType: 'step' },
        },
        lastPrice: { color: 'javascript:1', lineStyle: 'dotted' },
        priceSource: 'median',
      },
      recentColors: ['#123456', 'blue', '#123456', 'rgb(1, 2, 3)'],
    });
    expect(p.seriesStyle.byType).toEqual({
      candlestick: { upColor: '#00ff00', wickVisible: false, colorByPreviousClose: true },
      line: { color: 'rgba(1, 2, 3, 0.5)', lineType: 'step' },
    });
    expect(p.seriesStyle.lastPrice).toEqual({ lineStyle: 'dotted' });
    expect(p.seriesStyle.priceSource).toBe('close');
    expect(p.recentColors).toEqual(['#123456', 'rgb(1, 2, 3)']);
  });

  it('is bounded in size', () => {
    const byType = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`type${i}`, { upColor: '#fff' }]),
    );
    const p = validateUiPreferences({
      version: 5,
      seriesStyle: { byType },
      recentColors: Array.from({ length: 40 }, (_, i) => `rgb(${i}, 0, 0)`),
    });
    expect(Object.keys(p.seriesStyle.byType)).toHaveLength(MAX_SERIES_STYLE_TYPES);
    expect(p.recentColors).toHaveLength(MAX_RECENT_COLORS);
  });

  it('checks colours a developer sets through the API too', () => {
    const store = new UiPreferencesStore();
    store.update({
      seriesStyle: { byType: { candlestick: { upColor: 'red', downColor: '#ff0000' } } },
    });
    expect(store.get().seriesStyle.byType['candlestick']).toEqual({ downColor: '#ff0000' });
    store.destroy();
  });

  it('migrates version 4 preferences without a series style', () => {
    const p = validateUiPreferences({ version: 4, density: 'compact' });
    expect(p.seriesStyle).toEqual({ byType: {}, lastPrice: {}, priceSource: 'close' });
    expect(p.recentColors).toEqual([]);
  });
});

describe('applying the series style', () => {
  it('defaults leave the application’s series exactly as it was', () => {
    const before = JSON.stringify(main.options());
    const spy = vi.spyOn(main, 'setStyleOverrides');
    create();
    expect(JSON.stringify(main.options())).toBe(before);
    expect(main.styleOverrides()).toEqual({});
    expect(spy).not.toHaveBeenCalled();
  });

  it('puts the user’s style on top and gives the application’s options back on reset', () => {
    const u = create();
    u.preferences.update({
      seriesStyle: { byType: { candlestick: { upColor: '#00ff00', wickVisible: false } } },
    });
    expect(main.options()).toMatchObject({ upColor: '#00ff00', wickVisible: false });
    u.preferences.update({ seriesStyle: { byType: { candlestick: undefined } } });
    expect(main.options()).toMatchObject({ upColor: '#118811', wickVisible: true });
  });

  it('does not touch the series again when nothing changed', () => {
    const u = create();
    u.preferences.update({ seriesStyle: { byType: { candlestick: { downColor: '#ff0000' } } } });
    const spy = vi.spyOn(main, 'setStyleOverrides');
    u.preferences.update({ density: 'compact' });
    u.markers.update();
    expect(spy).not.toHaveBeenCalled();
  });

  it('styles each chart type separately and the last price for all of them', async () => {
    const types = chartTypes();
    const u = create({ capabilities: { chartType: types.capability } });
    u.preferences.update({
      seriesStyle: {
        byType: { candlestick: { upColor: '#00ff00' }, line: { color: '#ff00ff', lineWidth: 3 } },
        lastPrice: { color: '#0000ff', lineStyle: 'solid' },
      },
    });
    expect(main.options()).toMatchObject({ upColor: '#00ff00', priceLineColor: '#0000ff' });
    types.capability.set('line');
    await Promise.resolve();
    expect(main.options()).toMatchObject({
      color: '#ff00ff',
      lineWidth: 3,
      priceLineColor: '#0000ff',
      priceLineStyle: 'solid',
    });
    // A Heikin-Ashi chart has a style of its own, even though it is drawn as candles.
    types.capability.set('heikinAshi');
    await Promise.resolve();
    expect(opts(main).upColor).not.toBe('#00ff00');
  });

  it('tells the application the price source only when it changes', () => {
    const types = chartTypes('line');
    types.capability.set('line');
    const u = create({ capabilities: { chartType: types.capability } });
    expect(types.sources).toEqual([]);
    u.preferences.update({ seriesStyle: { priceSource: 'hlc3' } });
    u.preferences.update({ density: 'compact' });
    expect(types.sources).toEqual(['hlc3']);
    expect(PRICE_SOURCES).toEqual(['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4']);
    const bar = { open: 1, high: 4, low: 1, close: 3 };
    expect(priceFromBar(bar, 'hl2')).toBe(2.5);
    expect(priceFromBar(bar, 'hlc3')).toBeCloseTo(8 / 3);
    expect(priceFromBar(bar, 'ohlc4')).toBe(2.25);
  });
});

describe('the "Symbol" settings section', () => {
  it('shows the settings of the current chart type, with the last price', () => {
    const u = create();
    expect(
      u.settings
        .list()
        .map((s) => s.id)
        .slice(0, 3),
    ).toEqual(['general', 'series', 'appearance']);
    expect(ids(u)).toEqual([
      'bodySection',
      'style.bodyVisible',
      'style.upColor',
      'style.downColor',
      'borderSection',
      'style.borderVisible',
      'style.borderUpColor',
      'style.borderDownColor',
      'wickSection',
      'style.wickVisible',
      'style.wickUpColor',
      'style.wickDownColor',
      'style.colorByPreviousClose',
      'lastPriceSection',
      'lastPriceLine',
      'lastValueLabel',
      'lastPriceColorMode',
      'lastPriceStyle',
    ]);
    // The last-price switches moved here from the legend section.
    expect(section(u, 'legend')!.fields.map((f) => f.id)).not.toContain('markers.lastPriceLine');
    const up = field(u, 'style.upColor');
    expect(up.kind).toBe('color');
    expect((up as { value(): string }).value()).toBe('#118811');
  });

  it('marks, changes and resets the style; the application’s colour comes back', () => {
    const u = create();
    const up = () => field(u, 'style.upColor') as Extract<ResolvedSettingsField, { kind: 'color' }>;
    expect(u.settings.isChanged(up())).toBe(false);
    up().set('#00ff00');
    expect(opts(main).upColor).toBe('#00ff00');
    expect(u.settings.isChanged(up())).toBe(true);
    expect(u.settings.sectionChanged('series')).toBe(true);
    // Not a colour: refused.
    up().set('url(evil)');
    expect(opts(main).upColor).toBe('#00ff00');
    u.settings.resetSection('series');
    expect(opts(main).upColor).toBe('#118811');
    expect(u.preferences.get().seriesStyle.byType).toEqual({});
  });

  it('edits another chart type’s style without switching the chart', () => {
    const types = chartTypes();
    const u = create({ capabilities: { chartType: types.capability } });
    const styleFor = field(u, 'styleFor') as Extract<ResolvedSettingsField, { kind: 'select' }>;
    expect(styleFor.options().map((o) => o.value)).toEqual(types.capability.options);
    expect(styleFor.value()).toBe('candlestick');
    styleFor.set('area');
    expect(ids(u)).toEqual(
      expect.arrayContaining([
        'style.lineColor',
        'style.topColor',
        'style.bottomColor',
        'style.lineWidth',
        'style.lineStyle',
        'style.lineType',
        'priceSource',
      ]),
    );
    (field(u, 'style.topColor') as { set(v: string): void }).set('rgba(0, 0, 255, 0.3)');
    expect(types.capability.value()).toBe('candlestick');
    expect(u.preferences.get().seriesStyle.byType['area']).toEqual({
      topColor: 'rgba(0, 0, 255, 0.3)',
    });
    expect(opts(main).upColor).toBe('#118811');
  });

  it('offers the price source only to applications that can use it', () => {
    const types = chartTypes('line');
    types.capability.set('line');
    const { setPriceSource: _omit, ...withoutSource } = types.capability;
    const u = create({ capabilities: { chartType: withoutSource } });
    expect(ids(u)).not.toContain('priceSource');
    u.setCapabilities({ chartType: types.capability });
    expect(ids(u)).toContain('priceSource');
  });

  it('finds style settings by name and undoes colour changes in the dialog', () => {
    const u = create();
    const found = u.settings.search('wick');
    expect(found.map((s) => s.id)).toEqual(['series']);
    const session = u.settings.begin();
    session.change('style.upColor', () =>
      (field(u, 'style.upColor') as { set(v: string): void }).set('#00ff00'),
    );
    expect(opts(main).upColor).toBe('#00ff00');
    session.undo();
    expect(opts(main).upColor).toBe('#118811');
    session.cancel();
  });

  it('remembers recent colours, newest first, without repeats', () => {
    const u = create();
    u.settings.rememberColor('#00ff00');
    u.settings.rememberColor('#0000ff');
    u.settings.rememberColor('#00ff00');
    u.settings.rememberColor('not a colour');
    expect(u.preferences.get().recentColors).toEqual(['#00ff00', '#0000ff']);
  });
});

describe('the legend title of a chart type', () => {
  it('names plugin chart types by the chart-type choice, never by a translation key', () => {
    chart.removeSeries(main);
    main = chart.addCustomSeries(
      { kind: 'ohlc', color: () => '#888888', paint: () => undefined } as never,
      {},
    );
    main.setData(bars as never);
    const types = chartTypes('hollowCandles');
    const u = create({
      capabilities: { chartType: { ...types.capability, value: () => 'hollowCandles' } },
    });
    expect(legendData(u).title).toBe('Hollow candles');
    u.setCapabilities({ chartType: { ...types.capability, value: () => 'myOwnType' } });
    expect(legendData(u).title).not.toMatch(/chartType./);
  });
});
