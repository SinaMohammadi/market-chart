// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart, createTradingSession } from '@market-chart/core';
import type { ChartApi, SeriesApi, TradingSession } from '@market-chart/core';
import { DrawingManager } from '@market-chart/drawing-tools';
import { IndicatorManager } from '@market-chart/indicators';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import { ChartUi, UiPreferencesStore, validateUiPreferences } from './index.js';
import type { LegendItem, MenuEntry } from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let ui: ChartUi;
let drawings: DrawingManager;
let indicators: IndicatorManager;
const bars = generateBars({ count: 200, interval: HOUR, seed: 21, startPrice: 100 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  drawings = new DrawingManager(chart);
  indicators = new IndicatorManager(chart);
  chart.render();
});

afterEach(() => {
  ui?.destroy();
  indicators.destroy();
  drawings.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

const overlay = () => [...chart.element().querySelectorAll('canvas')].pop()!;
function rightClick(x: number, y: number): MouseEvent {
  // Chart coordinates → viewport coordinates (jsdom puts everything at 0,0; real browsers do not).
  const rect = overlay().getBoundingClientRect();
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: rect.left + x,
    clientY: rect.top + y,
    button: 2,
  });
  overlay().dispatchEvent(event);
  return event;
}
const labels = (entries: readonly MenuEntry[]) =>
  entries.map((e) => (e.type === 'item' ? e.label : '—'));
const candleCentre = (index: number) => {
  const bar = bars[index]!;
  return {
    x: chart.timeScale().logicalToCoordinate(index),
    y: candles.priceToCoordinate((bar.high + bar.low) / 2)!,
    bar,
  };
};

describe('ChartUi context menu', () => {
  it('shows chart actions on the background and candle actions on a candle', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const range = chart.timeScale().getVisibleLogicalRange()!;
    const index = Math.round((range.from + range.to) / 2);
    rightClick(chart.timeScale().logicalToCoordinate(index), 3);
    expect(ui.menu.state.open).toBe(true);
    expect(ui.menu.state.target?.kind).toBe('chart');
    const background = labels(ui.menu.state.entries);
    expect(background).toContain('Reset chart view');
    expect(background).toContain('Add indicator');
    expect(background).not.toContain('View OHLC');
    // Capabilities the app did not provide are not offered.
    expect(background).not.toContain('Timeframe');
    expect(background).not.toContain('Chart settings…');

    const { x, y, bar } = candleCentre(index);
    rightClick(x, y);
    expect(ui.menu.state.target?.kind).toBe('candlestick');
    const candle = labels(ui.menu.state.entries);
    expect(candle[0]).toBe('View OHLC');
    expect(candle).toContain('Reset chart view'); // general actions follow
    const ohlc = ui.menu.state.entries.find((e) => e.type === 'item' && e.label === 'View OHLC');
    expect(
      ohlc?.type === 'item' && ohlc.children?.map((c) => (c.type === 'item' ? c.label : ''))[3],
    ).toBe(`Close ${bar.close.toFixed(2)}`);
  });

  it('targets drawings, selects them, and runs drawing actions', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const a = candleCentre(120);
    const line = drawings.add({
      type: 'horizontal-line',
      seriesId: candles.id,
      points: [{ time: a.bar.time, price: a.bar.high + 5 }],
    });
    chart.render();
    const y = candles.priceToCoordinate(a.bar.high + 5)!;
    rightClick(a.x + 40, y);
    expect(ui.menu.state.target?.kind).toBe('drawing');
    expect(drawings.selection()).toEqual([line.id]);
    const entries = ui.menu.state.entries;
    expect(labels(entries)).toEqual(
      expect.arrayContaining(['Duplicate', 'Lock', 'Hide', 'Bring to front', 'Delete']),
    );
    const lock = entries.findIndex((e) => e.type === 'item' && e.label === 'Lock');
    ui.menu.activate(0, lock);
    expect(drawings.get(line.id)!.locked).toBe(true);
    rightClick(a.x + 40, y);
    expect(labels(ui.menu.state.entries)).toContain('Unlock');
    const del = ui.menu.state.entries.findIndex((e) => e.type === 'item' && e.label === 'Delete');
    ui.menu.activate(0, del);
    expect(drawings.list()).toEqual([]);
  });

  it('targets indicators and moves them between panes', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const rsi = indicators.add('rsi', candles);
    chart.render();
    expect(rsi.pane()).toBe(1);
    const series = [...rsi.series().values()][0]!;
    const index = 150;
    const value =
      rsi.valuesAt(bars[index]!.time)['rsi'] ?? Object.values(rsi.valuesAt(bars[index]!.time))[0]!;
    const paneTop = chart.panes()[0]!.height() + chart.options().panes.separatorHeight;
    rightClick(
      chart.timeScale().logicalToCoordinate(index),
      paneTop + series.priceToCoordinate(value!)!,
    );
    expect(ui.menu.state.target?.kind).toBe('indicator');
    expect(ui.menu.state.target?.indicator).toBe(rsi);
    expect(labels(ui.menu.state.entries)).toEqual(
      expect.arrayContaining(['Duplicate', 'Hide', 'Move to', 'Reset settings', 'Remove']),
    );
    const move = ui.menu.state.entries.findIndex((e) => e.type === 'item' && e.label === 'Move to');
    ui.menu.activate(0, move);
    const level = ui.menu.levelEntries(1);
    expect(labels(level)).toEqual(['Main pane', 'Pane 2', '—', 'New pane below']);
    ui.menu.activate(1, 0);
    expect(rsi.pane()).toBe(0);
  });

  it('shows axis actions and changes scales', () => {
    ui = new ChartUi(chart, { capabilities: {} });
    rightClick(790, 100);
    expect(ui.menu.state.target?.kind).toBe('priceAxis');
    expect(labels(ui.menu.state.entries)).toEqual([
      'Reset scale',
      'Auto scale',
      'Invert scale',
      'Scale mode',
      'Move the scale to the left',
      '—',
      'Price labels on the chart',
    ]);
    ui.menu.activate(0, 2);
    expect(chart.priceScale('right').options().invertScale).toBe(true);
    rightClick(300, 395);
    expect(ui.menu.state.target?.kind).toBe('timeAxis');
    expect(labels(ui.menu.state.entries)).toContain('Reset time scale');
  });

  it('registers custom actions, respects visibility, enabled state and user-hidden items', () => {
    const run = vi.fn();
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    ui.contextMenu.register({
      id: 'custom.copy-price',
      label: 'Copy price!',
      icon: 'copy',
      targets: ['candlestick'],
      category: 'point',
      order: 1,
      run,
    });
    ui.contextMenu.register({
      id: 'custom.only-up',
      label: 'Only up bars',
      targets: ['candlestick'],
      isVisible: (ctx) =>
        (ctx.target?.point as { close: number }).close >
        (ctx.target?.point as { open: number }).open,
      run,
    });
    const range = chart.timeScale().getVisibleLogicalRange()!;
    const index = bars.findIndex(
      (b, i) => i > range.from + 5 && i < range.to - 5 && b.close < b.open && b.high - b.low > 0.5,
    );
    const { x, y } = candleCentre(index);
    rightClick(x, y);
    expect(labels(ui.menu.state.entries)[0]).toBe('Copy price!');
    expect(labels(ui.menu.state.entries)).not.toContain('Only up bars');
    ui.contextMenu.setEnabled('custom.copy-price', false);
    rightClick(x, y);
    expect(ui.menu.state.entries[0]).toMatchObject({ disabled: true });
    ui.contextMenu.setHidden('custom.copy-price', true);
    rightClick(x, y);
    expect(labels(ui.menu.state.entries)).not.toContain('Copy price!');
    expect(ui.preferences.get().contextMenu.hidden).toEqual(['custom.copy-price']);
    expect(ui.contextMenu.getActions('candlestick').map((a) => a.id)).toContain(
      'custom.copy-price',
    );
    expect(ui.contextMenu.unregister('custom.copy-price')).toBe(true);
  });
});

describe('ChartUi drawing tools: lines batch', () => {
  it('offers the new tools in the sidebar, translated, and passes drawing texts to the manager', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const group = (id: string) => ui.sidebar().find((g) => g.id === id)!.items;
    const ids = (id: string) => group(id).map((i) => i.action.id);
    expect(ids('tools.lines')).toEqual(
      expect.arrayContaining(['tool.info-line', 'tool.trend-angle', 'tool.cross-line']),
    );
    expect(ids('tools.shapes')).toEqual(
      expect.arrayContaining(['tool.flat-top-bottom', 'tool.disjoint-channel']),
    );
    expect(ids('tools.patterns')).toEqual(
      expect.arrayContaining(['tool.inside-pitchfork', 'tool.pitchfan']),
    );
    const infoLine = () => group('tools.lines').find((i) => i.action.id === 'tool.info-line')!;
    expect(ui.label(infoLine().action)).toBe('Info Line');
    expect(drawings.texts().bars).toBe('{count} bars');
    preferences.update({ locale: 'fa' });
    expect(ui.label(infoLine().action)).toBe(i18n.t('tool.info-line'));
    expect(ui.label(infoLine().action)).not.toBe('Info Line');
    expect(drawings.texts().bars).toBe(i18n.t('drawingText.bars'));
    expect(drawings.texts().bars).toContain('{count}');
    expect(drawings.texts().bars).not.toBe('{count} bars');
    preferences.update({ locale: 'ar' });
    expect(drawings.texts().bars).toBe(i18n.t('drawingText.bars'));
    preferences.update({ locale: 'en' });
    expect(drawings.texts().bars).toBe('{count} bars');
  });
});

describe('ChartUi drawing tools: Fibonacci and cycles batch', () => {
  it('offers the new tools in the sidebar with icons, translated', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const group = (id: string) => ui.sidebar().find((g) => g.id === id)!.items;
    const ids = (id: string) => group(id).map((i) => i.action.id);
    const fib = [
      'tool.speed-resistance-fan',
      'tool.speed-resistance-arcs',
      'tool.fib-circles',
      'tool.fib-spiral',
      'tool.fib-trend-time',
    ];
    expect(ids('tools.fibonacci')).toEqual(expect.arrayContaining(fib));
    expect(ids('tools.patterns')).toEqual(
      expect.arrayContaining(['tool.time-cycles', 'tool.sine-line']),
    );
    const item = (groupId: string, id: string) => group(groupId).find((i) => i.action.id === id)!;
    const icons = new Set(
      [
        ...fib.map((id) => item('tools.fibonacci', id)),
        item('tools.patterns', 'tool.time-cycles'),
        item('tools.patterns', 'tool.sine-line'),
      ].map((i) => i.action.icon),
    );
    expect(icons.size).toBe(7);
    expect(ui.label(item('tools.patterns', 'tool.sine-line').action)).toBe('Sine Line');
    preferences.update({ locale: 'fa' });
    expect(ui.label(item('tools.patterns', 'tool.sine-line').action)).toBe(
      i18n.t('tool.sine-line'),
    );
    expect(ui.label(item('tools.patterns', 'tool.sine-line').action)).not.toBe('Sine Line');
  });
});

describe('ChartUi drawing tools: chart patterns batch', () => {
  it('offers the patterns in the sidebar and passes their part names to the manager', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const items = ui.sidebar().find((g) => g.id === 'tools.patterns')!.items;
    const types = [
      'xabcd-pattern',
      'cypher-pattern',
      'abcd-pattern',
      'three-drives-pattern',
      'head-and-shoulders',
      'triangle-pattern',
    ];
    const found = types.map((type) => items.find((i) => i.action.id === `tool.${type}`));
    expect(found.every(Boolean)).toBe(true);
    expect(new Set(found.map((i) => i!.action.icon)).size).toBe(types.length);
    expect(drawings.texts().head).toBe('Head');
    preferences.update({ locale: 'fa' });
    expect(drawings.texts().head).toBe(i18n.t('drawingText.head'));
    expect(drawings.texts().leftShoulder).toBe(i18n.t('drawingText.leftShoulder'));
    expect(drawings.texts().head).not.toBe('Head');
  });
});

describe('ChartUi drawing tools: shapes and freehand batch', () => {
  it('offers the shapes, the path, the freehand group and the eraser with their own icons', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const sidebar = ui.sidebar();
    const ids = (group: string) =>
      sidebar.find((g) => g.id === group)!.items.map((i) => i.action.id);
    expect(ids('tools.shapes')).toEqual(
      expect.arrayContaining([
        'tool.triangle',
        'tool.rotated-rectangle',
        'tool.polyline',
        'tool.arc',
        'tool.curve',
        'tool.double-curve',
      ]),
    );
    expect(ids('tools.lines')).toContain('tool.path');
    expect(ids('tools.freehand')).toEqual(['tool.brush', 'tool.highlighter', 'tool.eraser']);
    const actions = sidebar.flatMap((g) => g.items.map((i) => i.action));
    const types = [
      'triangle',
      'rotated-rectangle',
      'polyline',
      'path',
      'arc',
      'curve',
      'double-curve',
      'brush',
      'highlighter',
      'eraser',
    ];
    const icons = types.map((t) => actions.find((a) => a.id === `tool.${t}`)!.icon);
    expect(new Set(icons).size).toBe(types.length);
    expect(icons).not.toContain('pencil');
    expect(icons).not.toContain('tool-triangle');

    const eraser = actions.find((a) => a.id === 'tool.eraser')!;
    expect(ui.label(eraser)).toBe('Eraser');
    eraser.run!(ui.context());
    expect(drawings.activeTool()).toBe('eraser');
    expect(ui.isActive(eraser)).toBe(true);
    eraser.run!(ui.context());
    expect(drawings.activeTool()).toBeNull();
    preferences.update({ locale: 'fa' });
    expect(ui.label(eraser)).toBe(i18n.t('tool.eraser'));
  });
});

describe('ChartUi drawing tools: annotations batch', () => {
  it('offers the new marks in the annotations group with their own icons', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const sidebar = ui.sidebar();
    const types = [
      'anchored-text',
      'comment',
      'signpost',
      'flag-mark',
      'arrow-mark-up',
      'arrow-mark-down',
      'price-note',
    ];
    const group = sidebar.find((g) => g.id === 'tools.annotations')!.items.map((i) => i.action);
    expect(group.map((a) => a.id)).toEqual(expect.arrayContaining(types.map((t) => `tool.${t}`)));
    const icons = types.map((t) => group.find((a) => a.id === `tool.${t}`)!.icon);
    expect(new Set(icons).size).toBe(types.length);
    for (const old of ['text', 'note', 'pencil']) expect(icons).not.toContain(old);

    const signpost = group.find((a) => a.id === 'tool.signpost')!;
    expect(ui.label(signpost)).toBe('Signpost');
    signpost.run!(ui.context());
    expect(drawings.activeTool()).toBe('signpost');
    preferences.update({ locale: 'ar' });
    expect(ui.label(signpost)).toBe(i18n.t('tool.signpost'));
    expect(ui.label(signpost)).not.toBe('Signpost');
  });
});

describe('ChartUi drawing tools: measure and projection batch', () => {
  it('offers the new measure tools and the ruler, and passes the forecast words on', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const group = ui
      .sidebar()
      .find((g) => g.id === 'tools.measure')!
      .items.map((i) => i.action);
    const types = [
      'bars-pattern',
      'projection',
      'forecast',
      'anchored-vwap',
      'anchored-volume-profile',
      'ruler',
    ];
    expect(group.map((a) => a.id)).toEqual(expect.arrayContaining(types.map((t) => `tool.${t}`)));
    const icons = types.map((t) => group.find((a) => a.id === `tool.${t}`)!.icon);
    expect(new Set(icons).size).toBe(types.length);
    expect(icons).not.toContain('ruler');
    expect(icons).not.toContain('pencil');

    const ruler = group.find((a) => a.id === 'tool.ruler')!;
    expect(ui.label(ruler)).toBe('Measure Ruler');
    ruler.run!(ui.context());
    expect(drawings.activeTool()).toBe('ruler');
    expect(ui.isActive(ruler)).toBe(true);
    ruler.run!(ui.context());
    expect(drawings.activeTool()).toBeNull();

    expect(drawings.texts().reached).toBe('Reached');
    preferences.update({ locale: 'fa' });
    expect(drawings.texts().reached).toBe(i18n.t('drawingText.reached'));
    expect(drawings.texts().missed).toBe(i18n.t('drawingText.missed'));
    expect(drawings.texts().reached).not.toBe('Reached');
    expect(ui.label(ruler)).not.toBe('Measure Ruler');
  });
});

describe('ChartUi language and preferences', () => {
  it('switches language from preferences: menus, chart locale and direction follow without recreating the chart', () => {
    const i18n = createI18n();
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { i18n, preferences, capabilities: { drawings, indicators } });
    const element = chart.element();
    preferences.update({ locale: 'fa', localDigits: true });
    expect(i18n.locale).toBe('fa');
    expect(chart.getLocale()).toBe('fa-IR');
    expect(chart.getDirection()).toBe('rtl');
    expect(chart.options().localization.localizeNumbers).toBe(true);
    expect(chart.element()).toBe(element);
    rightClick(400, 3);
    expect(labels(ui.menu.state.entries)).toContain('بازنشانی نمای نمودار');
    expect(ui.menu.state.direction).toBe('rtl');
    preferences.update({ direction: 'ltr' });
    expect(chart.getDirection()).toBe('ltr');
    preferences.update({ locale: 'ar', direction: 'auto' });
    expect(chart.getDirection()).toBe('rtl');
    preferences.update({ theme: 'light' });
    expect(chart.theme().name).toBe('light');
  });

  it('lays out the header and sidebar, and moves actions on request', () => {
    ui = new ChartUi(chart, {
      capabilities: {
        drawings,
        indicators,
        timeframe: { value: () => '1h', options: ['15m', '1h', '1D'], set: () => undefined },
      },
    });
    const header = ui.header();
    const ids = (groups: typeof header.left) =>
      groups.flatMap((g) => g.items.map((i) => i.action.id));
    expect(ids(header.left)).toEqual([
      'chart.timeframe',
      'header.indicators',
      'header.undo',
      'header.redo',
    ]);
    expect(ids(header.right)).toEqual(
      expect.arrayContaining(['chart.theme', 'header.language', 'header.screenshot']),
    );
    const sidebar = ui.sidebar();
    expect(sidebar.map((g) => g.id).slice(0, 4)).toEqual([
      'cursors',
      'favorites',
      'tools.lines',
      'tools.shapes',
    ]);
    expect(sidebar.find((g) => g.id === 'tools.fibonacci')!.items).toHaveLength(12);
    ui.setActionVisible('header.undo', false);
    expect(ids(ui.header().left)).not.toContain('header.undo');
    ui.moveAction('header.indicators', { location: 'sidebar', index: 0 });
    expect(ids(ui.header().left)).not.toContain('header.indicators');
    expect(ui.sidebar()[0]!.items[0]!.action.id).toBe('header.indicators');
    // Hidden items keep their place (the settings list shows them): shifting moves past them one by one.
    const order = () =>
      ui
        .placements()
        .filter((i) => i.location === 'header' && i.section === 'left')
        .map((i) => i.action.id);
    expect(order()).toEqual([
      'chart.timeframe',
      'header.drawingTools',
      'header.undo',
      'header.redo',
    ]);
    ui.shiftAction('chart.timeframe', 1);
    expect(order()).toEqual([
      'header.drawingTools',
      'chart.timeframe',
      'header.undo',
      'header.redo',
    ]);
    ui.moveAction('chart.timeframe', { location: 'header', section: 'left', index: 99 });
    expect(ids(ui.header().left)).toEqual(['header.redo', 'chart.timeframe']);
    expect(() => ui.moveAction('header.undo', { location: 'sidebar' })).toThrow(/cannot be placed/);
    ui.preferences.reset();
    expect(ids(ui.header().left)).toEqual([
      'chart.timeframe',
      'header.indicators',
      'header.undo',
      'header.redo',
    ]);
  });

  it('runs shortcuts, respecting enabled state and user overrides', async () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const a = candleCentre(120);
    drawings.add({
      type: 'horizontal-line',
      seriesId: candles.id,
      points: [{ time: a.bar.time, price: a.bar.close }],
    });
    const key = (
      k: string,
      mods: Partial<{
        ctrlKey: boolean;
        shiftKey: boolean;
        altKey: boolean;
        metaKey: boolean;
      }> = {},
    ) =>
      ui.handleKeyDown({
        key: k,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        ...mods,
      });
    expect(key('z', { ctrlKey: true })).toBe(true);
    await Promise.resolve();
    expect(drawings.list()).toHaveLength(0);
    expect(key('z', { ctrlKey: true, shiftKey: true })).toBe(true);
    await Promise.resolve();
    expect(drawings.list()).toHaveLength(1);
    ui.preferences.update({ shortcuts: { 'header.undo': 'Alt+U' } });
    expect(key('z', { ctrlKey: true })).toBe(false);
    expect(key('u', { altKey: true })).toBe(true);
    expect(key('q')).toBe(false);
  });

  it('cleans up on destroy', () => {
    ui = new ChartUi(chart, { capabilities: { drawings } });
    ui.destroy();
    rightClick(400, 3);
    expect(ui.menu.state.open).toBe(false);
  });
});

describe('legend and price markers', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const item = (items: readonly LegendItem[], key: string): LegendItem =>
    items.find((i) => i.key === key)!;

  it('shows date, time, OHLC, change, volume and indicator values for the last or hovered bar', () => {
    const vol = chart.addSeries('histogram', {
      priceScaleId: 'volume',
      priceFormat: { type: 'volume' },
    });
    vol.setData(bars.map((b) => ({ time: b.time, value: b.volume ?? 1000 })));
    const sma = indicators.add('sma', candles, { params: { length: 5 } });
    ui = new ChartUi(chart, {
      capabilities: { drawings, indicators, symbol: { value: () => 'SYN:TEST', set: () => {} } },
    });
    const last = bars[bars.length - 1]!;
    const before = bars[bars.length - 2]!;
    const data = ui.legend();
    expect(data.hovered).toBe(false);
    expect(data.time).toBe(last.time);
    expect(data.title).toBe('SYN:TEST');
    expect(data.series).toBe(candles);
    expect(data.timeItems.map((i) => i.key)).toEqual(['date', 'time']);
    expect(item(data.items, 'open').value).toBe(last.open);
    expect(item(data.items, 'high').value).toBe(last.high);
    expect(item(data.items, 'low').value).toBe(last.low);
    expect(item(data.items, 'close').text).toBe(last.close.toFixed(2));
    expect(item(data.items, 'close').trend).toBe(
      last.close >= last.open ? (last.close > last.open ? 'up' : 'flat') : 'down',
    );
    expect(item(data.items, 'change').value).toBeCloseTo(last.close - before.close, 8);
    expect(item(data.items, 'change').text).toMatch(/%\)$/);
    expect(item(data.items, 'volume').value).toBe(last.volume ?? 1000);
    expect(data.indicators).toHaveLength(1);
    expect(data.indicators[0]!.indicator).toBe(sma);
    const expected = bars.slice(-5).reduce((s, b) => s + b.close, 0) / 5;
    expect(data.indicators[0]!.items[0]!.value).toBeCloseTo(expected, 8);

    // The hovered bar replaces the last one.
    const hovered = ui.legend(bars[50]!.time);
    expect(hovered.hovered).toBe(true);
    expect(item(hovered.items, 'open').value).toBe(bars[50]!.open);
  });

  it('lists compared symbols with their values and follows the comparison list', () => {
    // SIMULATED comparison: a rebased line next to the main candles.
    const series = chart.addSeries('line', { rebase: true, color: '#f5a623', title: 'Ether' });
    series.setData(bars.map((b) => ({ time: b.time, value: b.close * 20 })));
    let items = [{ symbol: 'ETHUSD', title: 'Ether', color: '#f5a623', series }];
    const listeners = new Set<() => void>();
    const compare = {
      add: vi.fn(),
      list: () => items,
      remove: vi.fn((symbol: string) => {
        items = items.filter((i) => i.symbol !== symbol);
        listeners.forEach((l) => l());
      }),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    ui = new ChartUi(chart, { capabilities: { indicators, compare } });
    const last = bars[bars.length - 1]!;
    let data = ui.legend();
    expect(data.series).toBe(candles);
    expect(data.comparisons).toEqual([
      {
        symbol: 'ETHUSD',
        title: 'Ether',
        color: '#f5a623',
        series,
        text: (last.close * 20).toFixed(2),
        value: last.close * 20,
      },
    ]);
    expect(ui.legend(bars[10]!.time).comparisons[0]!.value).toBeCloseTo(bars[10]!.close * 20, 8);
    const version = ui.version;
    compare.remove('ETHUSD');
    expect(ui.version).toBeGreaterThan(version);
    data = ui.legend();
    expect(data.comparisons).toEqual([]);
    // Without the legend field for indicators the comparisons still show: they are part of the price view.
    ui.preferences.update({ legend: { fields: { indicators: false } } });
    items = [{ symbol: 'ETHUSD', title: 'Ether', color: '#f5a623', series }];
    expect(ui.legend().comparisons).toHaveLength(1);
  });

  it('follows the legend preferences and the language', () => {
    ui = new ChartUi(chart, { capabilities: { indicators } });
    ui.preferences.update({ legend: { fields: { timestamp: true, open: false, date: false } } });
    let data = ui.legend();
    expect(data.timeItems.map((i) => i.key)).toEqual(['time', 'timestamp']);
    expect(item(data.timeItems, 'timestamp').text).toBe(String(bars[bars.length - 1]!.time));
    expect(data.items.find((i) => i.key === 'open')).toBeUndefined();
    // Translated labels; digits stay Latin, like the axes, until the user asks for local digits.
    ui.preferences.update({ locale: 'fa' });
    data = ui.legend();
    expect(data.items.find((i) => i.key === 'close')!.label).toBe('بسته');
    expect(item(data.items, 'change').text).toMatch(/^[+−]?[\d.,]+ \([+−]?[\d.,]+%\)$/);
    expect(item(data.timeItems, 'time').text).toMatch(/^[\d:]+$/);
    ui.preferences.update({ localDigits: true });
    data = ui.legend();
    expect(item(data.timeItems, 'time').text).toMatch(/^[۰-۹:]+$/);
    expect(item(data.items, 'high')).toMatchObject({ value: bars[bars.length - 1]!.high });
    expect(data.items.find((i) => i.key === 'high')!.label).toBe('سقف');
    expect(item(data.items, 'close').text).toMatch(/^[۰-۹٫٬]+$/);
    expect(item(data.timeItems, 'timestamp').text).toMatch(/^[۰-۹]+$/);
  });

  it('marks the visible high and low and the previous close with price lines', async () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    expect(candles.priceLines()).toHaveLength(0);
    ui.preferences.update({ markers: { highLow: true, previousClose: true } });
    await flush();
    const range = chart.timeScale().getVisibleLogicalRange()!;
    const visible = bars.slice(Math.max(0, Math.ceil(range.from)), Math.floor(range.to) + 1);
    const high = Math.max(...visible.map((b) => b.high));
    const low = Math.min(...visible.map((b) => b.low));
    const prices = candles.priceLines().map((l) => l.options().price);
    expect(prices).toContain(high);
    expect(prices).toContain(low);
    expect(prices).toContain(bars[bars.length - 2]!.close);
    expect(ui.markers.values()).toMatchObject({
      high: { price: high },
      low: { price: low },
      previousClose: bars[bars.length - 2]!.close,
    });
    // Scrolling to older bars moves the high/low lines.
    chart.timeScale().setVisibleLogicalRange({ from: 10, to: 40 });
    chart.render();
    await flush();
    const older = bars.slice(10, 41);
    expect(candles.priceLines().map((l) => l.options().price)).toContain(
      Math.max(...older.map((b) => b.high)),
    );
    // Titles follow the language.
    ui.preferences.update({ locale: 'fa' });
    await flush();
    expect(candles.priceLines().map((l) => l.options().title)).toContain('سقف');
    ui.preferences.update({ markers: { highLow: false, previousClose: false } });
    await flush();
    expect(candles.priceLines()).toHaveLength(0);
    ui.preferences.update({ markers: { highLow: true } });
    await flush();
    ui.destroy();
    expect(candles.priceLines()).toHaveLength(0);
  });

  it('switches the last-price line and axis labels only when the user changes them', async () => {
    candles.applyOptions({ lastValueVisible: false });
    const sma = indicators.add('sma', candles, { params: { length: 5 } });
    ui = new ChartUi(chart, { capabilities: { indicators } });
    await flush();
    // Defaults leave the application's own series options alone.
    expect(candles.options().lastValueVisible).toBe(false);
    expect(candles.options().priceLineVisible).toBe(true);
    ui.preferences.update({ markers: { lastPriceLine: false, indicatorLabels: false } });
    await flush();
    expect(candles.options().priceLineVisible).toBe(false);
    expect([...sma.series().values()].every((s) => !s.options().lastValueVisible)).toBe(true);
    const ema = indicators.add('ema', candles, { params: { length: 9 } });
    await flush();
    expect([...ema.series().values()].every((s) => !s.options().lastValueVisible)).toBe(true);
    ui.preferences.update({ markers: { lastPriceLine: true, indicatorLabels: true } });
    await flush();
    expect(candles.options().priceLineVisible).toBe(true);
    expect([...ema.series().values()].every((s) => s.options().lastValueVisible)).toBe(true);
  });

  it('offers legend and price-label toggles in the chart context menu', async () => {
    ui = new ChartUi(chart, { capabilities: { indicators } });
    rightClick(400, 3);
    const entries = ui.menu.state.entries;
    const legend = entries.find((e) => e.type === 'item' && e.actionId === 'chart.legend');
    const labelsEntry = entries.find(
      (e) => e.type === 'item' && e.actionId === 'chart.priceLabels',
    );
    expect(legend).toBeDefined();
    expect(labelsEntry).toBeDefined();
    ui.menu.close();
    await ui.actions.execute('chart.legend');
    expect(ui.preferences.get().legend.visible).toBe(false);
    const items = ui.registry.get('chart.priceLabels')!.submenu!(ui.context());
    expect(items.map((i) => i.id)).toEqual([
      'highLow',
      'previousClose',
      'lastPriceLine',
      'lastValueLabel',
      'indicatorLabels',
    ]);
    await items[0]!.run!();
    expect(ui.preferences.get().markers.highLow).toBe(true);
  });
});

describe('session time zone', () => {
  const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });

  function sessionSource(initial: TradingSession | null) {
    let value = initial;
    const listeners = new Set<() => void>();
    return {
      capability: {
        value: () => value,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      set(next: TradingSession | null) {
        value = next;
        for (const l of listeners) l();
      },
    };
  }

  it("applies the symbol's session in the time zone the user chooses", () => {
    const source = sessionSource(nyse);
    chart.applyOptions({ localization: { timeZone: 'Europe/Berlin' } });
    ui = new ChartUi(chart, {
      capabilities: { indicators, session: source.capability },
      applicationTimeZone: 'Asia/Tehran',
    });
    expect(ui.session()).toBe(nyse);
    expect(indicators.session()).toBe(nyse);
    const zoneAfter = (choice: 'exchange' | 'chart' | 'local' | 'application') => {
      ui.preferences.update({ sessionTimeZone: choice });
      return indicators.session()?.timeZone;
    };
    expect(zoneAfter('chart')).toBe('Europe/Berlin');
    expect(zoneAfter('local')).toBe('local');
    expect(zoneAfter('application')).toBe('Asia/Tehran');
    // The same object while nothing changes, so indicators are not recomputed for nothing.
    expect(ui.session()).toBe(indicators.session());
    expect(indicators.session()!.hours).toBe('0930-1600:12345');
    // The chart's zone changes: "chart" follows it.
    ui.preferences.update({ sessionTimeZone: 'chart' });
    chart.applyOptions({ localization: { timeZone: 'Asia/Tokyo' } });
    expect(indicators.session()?.timeZone).toBe('Asia/Tokyo');
    // A new symbol (a continuous market): its days start at midnight of the chosen zone.
    source.set(null);
    expect(indicators.session()).toMatchObject({ timeZone: 'Asia/Tokyo', hours: '24x7' });
    zoneAfter('exchange');
    expect(indicators.session()).toBeNull();
  });

  it("leaves the application's own indicator session alone until the UI has a say", () => {
    const own = createTradingSession({ hours: '0900-1700', timeZone: 'Europe/London' });
    indicators.setSession(own);
    ui = new ChartUi(chart, { capabilities: { indicators } });
    expect(indicators.session()).toBe(own);
    ui.preferences.update({ sessionTimeZone: 'local' });
    expect(indicators.session()?.timeZone).toBe('local');
  });

  it('stores and validates the preference', () => {
    const store = new UiPreferencesStore();
    expect(store.get().sessionTimeZone).toBe('exchange');
    store.update({ sessionTimeZone: 'local' });
    expect(store.get().sessionTimeZone).toBe('local');
    expect(
      validateUiPreferences({ ...store.get(), sessionTimeZone: 'mars' as never }).sessionTimeZone,
    ).toBe('exchange');
  });
});

describe('time axis: calendar axis and session marks', () => {
  it('offers the calendar axis, and session breaks and shading once a session is known', () => {
    ui = new ChartUi(chart, { capabilities: { indicators } });
    const axisLabels = () =>
      ui.contextMenu
        .entriesFor({ kind: 'timeAxis', event: null as never, pane: null, time: null, price: null })
        .filter((e): e is Extract<MenuEntry, { type: 'item' }> => e.type === 'item')
        .map((e) => e.label);
    expect(axisLabels()).toContain('Calendar time axis (show closed time)');
    expect(axisLabels()).not.toContain('Session breaks');
    // The UI gives the chart the same session as the indicators.
    const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });
    ui.setCapabilities({ session: { value: () => nyse } });
    expect(chart.timeScale().session()).toBe(nyse);
    expect(indicators.session()).toBe(nyse);
    expect(axisLabels()).toEqual(
      expect.arrayContaining(['Session breaks', 'Shade outside trading hours']),
    );
    void ui.actions.execute('axis.calendar', 'contextMenu');
    expect(chart.timeScale().options().calendar).toBe(true);
  });
});

describe('reserved areas', () => {
  it('reports overlaps per pane and survives a failing provider', () => {
    ui = new ChartUi(chart);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const off = ui.reservedAreas.register((pane) =>
      pane === 0 ? [{ left: 100, top: 50, width: 80, height: 20 }] : [],
    );
    ui.reservedAreas.register(() => {
      throw new Error('broken provider');
    });
    const at = (left: number, top: number, pane = 0) =>
      ui.reservedAreas.overlaps(pane, { left, top, width: 20, height: 20 });
    expect(at(170, 60)).toBe(true);
    expect(at(181, 60)).toBe(false); // just right of the area
    expect(at(170, 71)).toBe(false); // just below
    expect(at(170, 60, 1)).toBe(false); // another pane
    expect(errors).toHaveBeenCalled();
    off();
    expect(at(170, 60)).toBe(false);
    errors.mockRestore();
  });
});

describe('calendar preference', () => {
  it('applies the calendar to the chart and to dates in the interface', () => {
    ui = new ChartUi(chart);
    const nowruz = Date.UTC(2024, 2, 20, 12);
    // The default stays Gregorian, even for a language whose own default calendar is another one.
    ui.preferences.update({ locale: 'fa' });
    expect(chart.options().localization.calendar).toBe('gregory');
    expect(
      ui.i18n.formatDate(nowruz, { year: 'numeric', timeZone: 'UTC', numberingSystem: 'latn' }),
    ).toContain('2024');
    ui.preferences.update({ calendar: 'persian' });
    expect(chart.options().localization.calendar).toBe('persian');
    expect(
      ui.i18n.formatDate(nowruz, {
        year: 'numeric',
        timeZone: 'UTC',
        numberingSystem: 'latn',
        calendar: chart.options().localization.calendar,
      } as Intl.DateTimeFormatOptions),
    ).toContain('1403');
    // Stored preferences with an unknown calendar fall back to Gregorian.
    expect(
      validateUiPreferences({ ...ui.preferences.get(), calendar: 'mayan' as never }).calendar,
    ).toBe('gregory');
    ui.preferences.update({ calendar: 'gregory' });
    expect(chart.options().localization.calendar).toBe('gregory');
  });
});

describe('ChartUi drawing tools: workflow batch', () => {
  const sidebarAction = (id: string) =>
    ui
      .sidebar()
      .flatMap((g) => g.items)
      .find((i) => i.action.id === id)?.action;
  const item = (entries: readonly MenuEntry[], label: string) => {
    const found = entries.find((e) => e.type === 'item' && e.label === label);
    if (!found || found.type !== 'item') throw new Error(`no menu item "${label}"`);
    return found;
  };

  it('locks and hides every drawing from the sidebar', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const lockAll = sidebarAction('sidebar.lockAll')!;
    const hideAll = sidebarAction('sidebar.hideAll')!;
    expect(ui.label(lockAll)).toBe('Lock all drawings');
    expect(ui.label(hideAll)).toBe('Hide all drawings');
    expect(new Set([lockAll.icon, hideAll.icon, 'lock', 'eye-off']).size).toBe(4);
    expect(ui.isActive(lockAll)).toBe(false);
    lockAll.run!(ui.context());
    expect(drawings.drawingsLocked()).toBe(true);
    expect(ui.isActive(lockAll)).toBe(true);
    hideAll.run!(ui.context());
    expect(drawings.drawingsHidden()).toBe(true);
    expect(ui.isActive(hideAll)).toBe(true);
    // The toolbar re-renders when the mode changes elsewhere.
    let version = ui.version;
    drawings.setDrawingsLocked(false);
    expect(ui.version).toBeGreaterThan(version);
    version = ui.version;
    drawings.setDrawingsHidden(false);
    expect(ui.version).toBeGreaterThan(version);
    expect(ui.isActive(hideAll)).toBe(false);
  });

  it('keeps favourite tools as sidebar buttons and in the preferences', () => {
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { preferences, capabilities: { drawings, indicators } });
    const star = sidebarAction('sidebar.favorites')!;
    expect(ui.label(star)).toBe('Favorite tools');
    const lines = star.submenu!(ui.context(null, 'sidebar')).find(
      (c) => c.id === 'category-lines',
    )!;
    const ray = lines.children!.find((c) => c.id === 'ray')!;
    expect(ray.checked).toBe(false);
    ray.run!();
    expect(drawings.favoriteTools()).toEqual(['ray']);
    // A favourite is its own sidebar button next to the star, and runs the tool.
    const group = ui
      .sidebar()
      .find((g) => g.items.some((i) => i.action.id === 'sidebar.favorites'))!;
    expect(group.items.map((i) => i.action.id)).toEqual(['sidebar.favorites', 'favorite.ray']);
    const button = sidebarAction('favorite.ray')!;
    expect(ui.label(button)).toBe('Ray');
    button.run!(ui.context());
    expect(drawings.activeTool()).toBe('ray');
    expect(ui.isActive(button)).toBe(true);
    // Stored in the preferences, and back from them (a workspace or another tab).
    expect(preferences.get().drawingTools).toMatchObject({ favorites: ['ray'] });
    preferences.update({
      drawingTools: { version: 1, favorites: ['circle', 'ray'], styles: {}, templates: {} },
    });
    expect(drawings.favoriteTools()).toEqual(['circle', 'ray']);
    expect(sidebarAction('favorite.circle')).toBeDefined();
    preferences.update({ drawingTools: null });
    expect(drawings.favoriteTools()).toEqual([]);
    expect(sidebarAction('favorite.ray')).toBeUndefined();
  });

  it('adopts the manager favourites when nothing is stored yet, and loads stored ones over them', () => {
    drawings.setFavoriteTool('arrow', true);
    const preferences = new UiPreferencesStore({ autoSave: false });
    ui = new ChartUi(chart, { preferences, capabilities: { drawings, indicators } });
    expect(preferences.get().drawingTools).toMatchObject({ favorites: ['arrow'] });
    ui.destroy();
    const stored = new UiPreferencesStore({
      autoSave: false,
      defaults: {
        drawingTools: { version: 1, favorites: ['circle'], styles: {}, templates: {} },
      },
    });
    ui = new ChartUi(chart, { preferences: stored, capabilities: { drawings, indicators } });
    expect(drawings.favoriteTools()).toEqual(['circle']);
  });

  it('offers favourite, style template and align entries on drawings', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const a = candleCentre(120);
    const y = candles.priceToCoordinate(a.bar.high + 5)!;
    const line = drawings.add({
      type: 'horizontal-line',
      seriesId: candles.id,
      points: [{ time: a.bar.time, price: a.bar.high + 5 }],
    });
    chart.render();
    rightClick(a.x + 40, y);
    expect(ui.menu.state.target?.kind).toBe('drawing');
    let entries = ui.menu.state.entries;
    // One drawing: nothing to align.
    expect(labels(entries)).not.toContain('Align');
    ui.menu.activate(0, entries.indexOf(item(entries, 'Add tool to favorites')));
    expect(drawings.favoriteTools()).toEqual(['horizontal-line']);
    rightClick(a.x + 40, y);
    entries = ui.menu.state.entries;
    expect(labels(entries)).toContain('Remove tool from favorites');

    // Templates: the line's look becomes the default for new horizontal lines, and back.
    drawings.update(line.id, { style: { lineColor: '#ff0000' } });
    rightClick(a.x + 40, y);
    const templates = item(ui.menu.state.entries, 'Style templates');
    const setDefault = item(templates.children!, 'Use as default for new drawings');
    setDefault.run!();
    expect(drawings.toolStyle('horizontal-line').lineColor).toBe('#ff0000');
    drawings.saveStyleTemplate('horizontal-line', 'Blue', { lineColor: '#0000ff' });
    rightClick(a.x + 40, y);
    const again = item(ui.menu.state.entries, 'Style templates').children!;
    item(again, 'Blue').run!();
    expect(drawings.get(line.id)!.style.lineColor).toBe('#0000ff');
    item(again, 'Reset default style').run!();
    expect(drawings.toolStyle('horizontal-line')).toEqual({});

    // Two drawings selected: align them.
    const b = drawings.add({
      type: 'trend-line',
      seriesId: candles.id,
      points: [
        { time: bars[150]!.time, price: bars[150]!.close },
        { time: bars[160]!.time, price: bars[160]!.close },
      ],
    });
    const c = drawings.add({
      type: 'trend-line',
      seriesId: candles.id,
      points: [
        { time: bars[130]!.time, price: bars[130]!.close },
        { time: bars[140]!.time, price: bars[140]!.close },
      ],
    });
    drawings.select([b.id, c.id]);
    const menu = ui.contextMenu.entriesFor({
      kind: 'drawing',
      drawing: drawings.get(b.id)!,
      pane: 0,
      time: null,
      price: null,
    } as never);
    const align = item(menu, 'Align');
    expect(labels(align.children!)).toEqual([
      'Left edges',
      'Centers',
      'Right edges',
      'Top edges',
      'Middles',
      'Bottom edges',
    ]);
    item(align.children!, 'Left edges').run!();
    expect(drawings.get(b.id)!.points[0]!.time).toBe(bars[130]!.time);
  });

  it('duplicates through the manager without touching the clipboard', () => {
    ui = new ChartUi(chart, { capabilities: { drawings, indicators } });
    const line = drawings.add({
      type: 'trend-line',
      seriesId: candles.id,
      points: [
        { time: bars[150]!.time, price: bars[150]!.close },
        { time: bars[160]!.time, price: bars[160]!.close },
      ],
    });
    drawings.select([line.id]);
    const menu = ui.contextMenu.entriesFor({
      kind: 'drawing',
      drawing: line,
      pane: 0,
      time: null,
      price: null,
    } as never);
    item(menu, 'Duplicate').run!();
    expect(drawings.list()).toHaveLength(2);
    expect(drawings.canPaste()).toBe(false);
  });

  it('names the new entries in Persian and Arabic', () => {
    const i18n = createI18n();
    for (const locale of ['fa', 'ar']) {
      i18n.setLocale(locale);
      for (const key of [
        'sidebar.lockAll',
        'sidebar.hideAll',
        'sidebar.favorites',
        'drawing.favorite',
        'drawing.unfavorite',
        'drawing.templates',
        'drawing.align',
        'align.left',
        'align.center',
        'align.right',
        'align.top',
        'align.middle',
        'align.bottom',
        'template.title',
        'template.name',
        'template.save',
        'template.apply',
        'template.delete',
        'template.setDefault',
        'template.resetDefault',
      ]) {
        expect(i18n.has(key), `${locale} ${key}`).toBe(true);
      }
    }
  });
});
