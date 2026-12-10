// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { DrawingManager } from '@market-chart/drawing-tools';
import { IndicatorManager } from '@market-chart/indicators';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import { ChartUi, validateUiPreferences } from './index.js';
import type {
  ChartUiOptions,
  ContextTarget,
  ContextTargetKind,
  MenuEntry,
  MenuItemEntry,
} from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let drawings: DrawingManager;
let indicators: IndicatorManager;
let ui: ChartUi | null = null;
let openSettings: ReturnType<typeof vi.fn<(category?: string) => void>>;
let createAlert: ReturnType<typeof vi.fn>;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 13, startPrice: 250 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  drawings = new DrawingManager(chart);
  indicators = new IndicatorManager(chart);
  openSettings = vi.fn<(category?: string) => void>();
  createAlert = vi.fn();
  chart.render();
});

afterEach(() => {
  ui?.destroy();
  ui = null;
  indicators.destroy();
  drawings.destroy();
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

function create(options: ChartUiOptions = {}): ChartUi {
  ui = new ChartUi(chart, {
    i18n: createI18n({ locale: 'en' }),
    capabilities: {
      drawings,
      indicators,
      openSettings,
      alerts: { create: createAlert, list: () => [] } as never,
    },
    ...options,
  });
  return ui;
}

const bar = bars[100]!;
function target(kind: ContextTargetKind, extra: Partial<ContextTarget> = {}): ContextTarget {
  return {
    kind,
    event: {} as never,
    pane: 0,
    time: bar.time,
    price: bar.close,
    ...(kind === 'candlestick' ? { series: candles, point: bar } : {}),
    ...(kind === 'priceAxis' ? { side: 'right', priceScaleId: 'right', time: null } : {}),
    ...extra,
  } as ContextTarget;
}

const items = (entries: readonly MenuEntry[]): MenuItemEntry[] =>
  entries.filter((e): e is MenuItemEntry => e.type === 'item');
const ids = (u: ChartUi, t: ContextTarget) => items(u.contextMenu.entriesFor(t)).map((e) => e.key);
const entry = (u: ChartUi, t: ContextTarget, id: string) =>
  items(u.contextMenu.entriesFor(t)).find((e) => e.key === id);
const run = async (u: ChartUi, t: ContextTarget, id: string) => {
  const e = entry(u, t, id);
  expect(e, id).toBeDefined();
  expect(e!.disabled, `${id} disabled`).toBe(false);
  await e!.run!();
};

describe('a menu for each target', () => {
  it('chart background: copy the price, alert, horizontal line and lock the vertical line', async () => {
    const u = create();
    const chartIds = ids(u, target('chart'));
    for (const id of [
      'point.copyPrice',
      'point.createAlert',
      'point.horizontalLine',
      'crosshair.lockTime',
      'chart.settings',
    ])
      expect(chartIds).toContain(id);

    await run(u, target('chart'), 'crosshair.lockTime');
    expect(chart.lockedCrosshairTime()).toBe(bar.time);
    const lock = entry(u, target('chart'), 'crosshair.lockTime')!;
    expect(lock.checked).toBe(true);
    expect(lock.label).toMatch(/unlock/i);
    await run(u, target('chart'), 'crosshair.lockTime');
    expect(chart.lockedCrosshairTime()).toBeNull();

    await run(u, target('chart'), 'point.createAlert');
    expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({ price: bar.close }));
  });

  it('price scale: reset, mode as radio entries, and move to the other side', async () => {
    const u = create();
    const axis = target('priceAxis');
    expect(ids(u, axis)).toEqual(
      expect.arrayContaining(['axis.resetScale', 'axis.scaleMode', 'axis.moveSide']),
    );
    const mode = entry(u, axis, 'axis.scaleMode')!;
    expect(mode.children!.every((c) => c.type === 'item' && c.radio)).toBe(true);
    expect(items(mode.children!).find((c) => c.checked)?.key).toBe('axis.scaleMode:normal');

    expect(entry(u, axis, 'axis.moveSide')!.label).toMatch(/left/i);
    await run(u, axis, 'axis.moveSide');
    expect(u.preferences.get().scales.scalePosition).toBe('left');
    expect(chart.options().layout.priceScaleSide).toBe('left');
    // Now on the left, it offers the right.
    expect(entry(u, target('priceAxis', { side: 'left' }), 'axis.moveSide')!.label).toMatch(
      /right/i,
    );
  });

  it('time axis: lock the vertical line too', () => {
    const u = create();
    expect(ids(u, target('timeAxis', { price: null }))).toContain('crosshair.lockTime');
  });

  it('a series: hide, duplicate, move to a pane, forward and back, lock and delete', async () => {
    const u = create();
    const extra = chart.addSeries('line', { color: '#aa00aa' });
    extra.setData(bars.map((b) => ({ time: b.time, value: b.close })));
    const t = target('series', { series: extra, point: { time: bar.time, value: bar.close } });
    expect(ids(u, t)).toEqual(
      expect.arrayContaining([
        'series.visibility',
        'series.duplicate',
        'series.moveToPane',
        'series.bringForward',
        'series.sendBackward',
        'series.lock',
        'series.delete',
      ]),
    );
    // On top already: it can only go back.
    expect(entry(u, t, 'series.bringForward')!.disabled).toBe(true);
    await run(u, t, 'series.sendBackward');
    expect(chart.paneSeries(0)).toEqual([extra, candles]);
    await run(u, t, 'series.bringForward');
    expect(chart.paneSeries(0)).toEqual([candles, extra]);

    await run(u, t, 'series.visibility');
    expect(extra.options().visible).toBe(false);
    expect(entry(u, t, 'series.visibility')!.label).toMatch(/show/i);
    await run(u, t, 'series.visibility');

    await run(u, t, 'series.duplicate');
    const copy = chart.series().at(-1)!;
    expect(copy).not.toBe(extra);
    expect(copy.type).toBe('line');
    expect(copy.length()).toBe(extra.length());
    expect((copy.options() as { color?: string }).color).toBe('#aa00aa');

    const move = entry(u, t, 'series.moveToPane')!;
    const newPane = items(move.children!).find((c) => c.key.endsWith(':new'))!;
    await newPane.run!();
    expect(extra.options().pane).toBe(1);

    // Locked: it cannot be hidden, moved, reordered or deleted until unlocked.
    const t1 = { ...t, pane: 1 };
    await run(u, t1, 'series.lock');
    expect(u.locks.isLocked(extra)).toBe(true);
    for (const id of [
      'series.visibility',
      'series.moveToPane',
      'series.sendBackward',
      'series.delete',
    ])
      expect(entry(u, t1, id)!.disabled, id).toBe(true);
    await run(u, t1, 'series.lock');
    expect(u.locks.isLocked(extra)).toBe(false);

    const del = entry(u, t1, 'series.delete')!;
    expect(del.confirm).toBeTruthy();
    await del.run!();
    expect(chart.series()).not.toContain(extra);
  });

  it('the main series is not deleted from its menu, and its settings open the Symbol section', async () => {
    const u = create();
    const t = target('candlestick');
    expect(ids(u, t)).not.toContain('series.delete');
    expect(entry(u, t, 'chart.settings')!.label).toBe('Symbol settings…');
    await run(u, t, 'chart.settings');
    expect(openSettings).toHaveBeenLastCalledWith('series');
  });

  it('an indicator: forward and back, lock and delete', async () => {
    const u = create();
    const sma = indicators.add('sma', candles);
    const series = [...sma.series().values()][0]!;
    const t = target('indicator', { indicator: sma, series });
    expect(ids(u, t)).toEqual(
      expect.arrayContaining([
        'indicator.visibility',
        'indicator.duplicate',
        'indicator.moveToPane',
        'indicator.bringForward',
        'indicator.sendBackward',
        'indicator.lock',
        'indicator.remove',
      ]),
    );
    await run(u, t, 'indicator.sendBackward');
    expect(chart.paneSeries(0)[0]).toBe(series);
    await run(u, t, 'indicator.lock');
    expect(entry(u, t, 'indicator.remove')!.disabled).toBe(true);
    expect(entry(u, t, 'indicator.moveToPane')!.disabled).toBe(true);
    await run(u, t, 'indicator.lock');
    await run(u, t, 'indicator.remove');
    expect(indicators.list()).toHaveLength(0);
  });

  it('a drawing: move to another pane', async () => {
    const u = create();
    const rsiLine = chart.addSeries('line', { pane: 1 });
    rsiLine.setData(bars.map((b) => ({ time: b.time, value: 50 })));
    const d = drawings.add({
      type: 'horizontal-line',
      seriesId: candles.id,
      points: [{ time: bar.time, price: bar.close }],
    });
    const t = target('drawing', { drawing: d });
    const move = entry(u, t, 'drawing.moveToPane')!;
    const pane2 = items(move.children!).find((c) => c.key.endsWith(':pane-1'))!;
    await pane2.run!();
    expect(drawings.get(d.id)!.seriesId).toBe(rsiLine.id);
  });

  it('the legend: when values show, which values, hide the legend and its settings', async () => {
    const u = create();
    const t = target('legend', { series: candles, time: null, price: null });
    expect(ids(u, t)).toEqual(
      expect.arrayContaining(['legend.mode', 'legend.values', 'chart.legend', 'chart.settings']),
    );
    const mode = entry(u, t, 'legend.mode')!;
    const hover = items(mode.children!).find((c) => c.key === 'legend.mode:hover')!;
    expect(hover.radio).toBe(true);
    await hover.run!();
    expect(u.preferences.get().legend.mode).toBe('hover');

    const values = entry(u, t, 'legend.values')!;
    const volume = items(values.children!).find((c) => c.key === 'legend.values:volume')!;
    expect(volume.checked).toBe(true);
    expect(volume.radio).toBe(false);
    await volume.run!();
    expect(u.preferences.get().legend.fields.volume).toBe(false);

    expect(entry(u, t, 'chart.settings')!.label).toBe('Legend settings…');
    await run(u, t, 'chart.settings');
    expect(openSettings).toHaveBeenLastCalledWith('legend');
  });

  it('"Settings…" opens the section of the object', async () => {
    const u = create();
    expect(entry(u, target('chart'), 'chart.settings')!.label).toBe('Chart settings…');
    await run(u, target('chart'), 'chart.settings');
    expect(openSettings).toHaveBeenLastCalledWith('canvas');
    await run(u, target('priceAxis'), 'axis.settings');
    expect(openSettings).toHaveBeenLastCalledWith('scales');
  });
});

describe('users show, hide and reorder entries', () => {
  it('hides an entry for one target only and keeps the global switch', () => {
    const u = create();
    u.contextMenu.setHidden('point.horizontalLine', true, 'chart');
    expect(ids(u, target('chart'))).not.toContain('point.horizontalLine');
    expect(ids(u, target('candlestick'))).toContain('point.horizontalLine');
    expect(u.contextMenu.isHidden('point.horizontalLine', 'chart')).toBe(true);
    expect(u.contextMenu.isHidden('point.horizontalLine', 'candlestick')).toBe(false);
    expect(u.preferences.get().contextMenu.hiddenIn).toEqual({ chart: ['point.horizontalLine'] });
    u.contextMenu.setHidden('point.horizontalLine', false, 'chart');
    expect(ids(u, target('chart'))).toContain('point.horizontalLine');
    // Without a target it is hidden everywhere, as before.
    u.contextMenu.setHidden('point.horizontalLine', true);
    expect(ids(u, target('candlestick'))).not.toContain('point.horizontalLine');
  });

  it('moves entries up and down per target, saved in the preferences', () => {
    const u = create();
    const before = ids(u, target('priceAxis'));
    const last = before.at(-1)!;
    u.contextMenu.moveEntry('priceAxis', last, -1);
    const after = ids(u, target('priceAxis'));
    expect(after.indexOf(last)).toBe(before.length - 2);
    expect(u.contextMenu.order('priceAxis')).toEqual(after);
    expect(u.preferences.get().contextMenu.order['priceAxis']).toEqual(after);
    // Other targets keep their order.
    expect(u.preferences.get().contextMenu.order['chart']).toBeUndefined();
    u.contextMenu.setOrder('priceAxis', null);
    expect(ids(u, target('priceAxis'))).toEqual(before);
  });

  it('keeps the default order and entries while nothing is set', () => {
    const u = create();
    expect(u.preferences.get().contextMenu).toEqual({ hidden: [], hiddenIn: {}, order: {} });
    // The order lists every entry the target can have; those shown now keep it.
    const shown = ids(u, target('chart'));
    expect(u.contextMenu.order('chart').filter((id) => shown.includes(id))).toEqual(shown);
  });

  it('drops bad order and hidden values one by one when loading', () => {
    const p = validateUiPreferences({
      version: 5,
      contextMenu: {
        hidden: ['chart.theme', 42, 'bad id!'],
        hiddenIn: { chart: ['point.copyPrice', null], 'no such/target': ['x'], legend: 'x' },
        order: {
          priceAxis: ['axis.invert', 'axis.invert', 'axis.resetScale', '<b>'],
          timeAxis: 7,
        },
      },
    });
    expect(p.contextMenu.hidden).toEqual(['chart.theme']);
    expect(p.contextMenu.hiddenIn).toEqual({ chart: ['point.copyPrice'] });
    expect(p.contextMenu.order).toEqual({ priceAxis: ['axis.invert', 'axis.resetScale'] });
  });
});

describe('developers add, remove and replace entries per target', () => {
  it('removes an entry from one target and restores it', () => {
    const u = create();
    u.contextMenu.remove('point.copyPrice', 'chart');
    expect(ids(u, target('chart'))).not.toContain('point.copyPrice');
    expect(ids(u, target('candlestick'))).toContain('point.copyPrice');
    u.contextMenu.restore('point.copyPrice', 'chart');
    expect(ids(u, target('chart'))).toContain('point.copyPrice');
    u.contextMenu.remove('point.copyPrice');
    expect(ids(u, target('candlestick'))).not.toContain('point.copyPrice');
    expect(u.actions.get('point.copyPrice')).toBeDefined();
  });

  it('replaces an entry for one target, in its place', async () => {
    const u = create();
    const mine = vi.fn();
    const before = ids(u, target('chart'));
    u.contextMenu.replace(
      'point.horizontalLine',
      { id: 'app.hline', label: 'Add a level here', run: mine },
      'chart',
    );
    const after = ids(u, target('chart'));
    expect(after).not.toContain('point.horizontalLine');
    expect(after.indexOf('app.hline')).toBe(before.indexOf('point.horizontalLine'));
    expect(ids(u, target('candlestick'))).toContain('point.horizontalLine');
    expect(ids(u, target('candlestick'))).not.toContain('app.hline');
    await run(u, target('chart'), 'app.hline');
    expect(mine).toHaveBeenCalledTimes(1);
    u.contextMenu.restore('point.horizontalLine', 'chart');
    expect(ids(u, target('chart'))).toEqual(before);
  });

  it('adds an entry to a target', () => {
    const u = create();
    u.contextMenu.register({
      id: 'app.note',
      label: 'Note',
      targets: ['legend'],
      run: () => undefined,
    });
    expect(ids(u, target('legend', { series: candles }))).toContain('app.note');
    expect(ids(u, target('chart'))).not.toContain('app.note');
  });
});
