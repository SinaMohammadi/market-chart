// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart, createTradingSession } from '@market-chart/core';
import type { ChartApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import {
  ChartUi,
  TIME_ZONE_CHOICES,
  cleanScaleSettings,
  legendData,
  scaleOverrides,
  validateUiPreferences,
} from './index.js';
import type { ChartUiOptions, ContextTarget, ResolvedSettingsSection } from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let ui: ChartUi | null = null;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 9, startPrice: 100 });

function makeChart(options: Parameters<typeof createChart>[1] = {}): void {
  chart = createChart(container, { autoSize: false, width: 800, height: 400, ...options });
  chart.addSeries('candlestick').setData(bars);
  chart.render();
}

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  makeChart();
});

afterEach(() => {
  ui?.destroy();
  ui = null;
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

function create(options: ChartUiOptions = {}, locale = 'en'): ChartUi {
  ui = new ChartUi(chart, { i18n: createI18n({ locale }), ...options });
  return ui;
}

const section = (u: ChartUi, id: string): ResolvedSettingsSection | undefined =>
  u.settings.list().find((s) => s.id === id);
/** A field of the Scales section, as a plain field: select options, value and disabled are read below. */
interface AnyField {
  readonly id: string;
  options(): readonly { value: string; label: string }[];
  disabled(): boolean;
  value(): unknown;
  set(value: unknown): void;
}
const field = (u: ChartUi, id: string): AnyField | undefined =>
  section(u, 'scales')?.fields.find((f) => f.id === id) as unknown as AnyField | undefined;
const axisTarget = (side: 'left' | 'right' = 'right'): ContextTarget =>
  ({
    kind: 'priceAxis',
    event: {} as never,
    pane: 0,
    time: null,
    price: null,
    side,
  }) as ContextTarget;

describe('scale preferences', () => {
  it('keep good values and drop bad ones one by one', () => {
    expect(
      cleanScaleSettings({
        priceScaleMode: 'logarithmic',
        invertScale: 'yes',
        scalePosition: 'left',
        crosshairPriceLabel: false,
        crosshairTimeLabel: 0,
        timeZone: 'Asia/Tokyo',
        clock: '12',
        dateFormat: 'ymd',
        closedTime: true,
        sessionBreaks: 1,
        closedShading: false,
        extra: 'dropped',
      }),
    ).toEqual({
      priceScaleMode: 'logarithmic',
      scalePosition: 'left',
      crosshairPriceLabel: false,
      timeZone: 'Asia/Tokyo',
      clock: '12',
      dateFormat: 'ymd',
      closedTime: true,
      closedShading: false,
    });
    expect(cleanScaleSettings({ timeZone: 'Nowhere/Never' })).toEqual({});
    expect(cleanScaleSettings({ timeZone: 'x'.repeat(200) })).toEqual({});
    expect(cleanScaleSettings({ timeZone: 'exchange', priceScaleMode: 'wavy' })).toEqual({
      timeZone: 'exchange',
    });
    expect(cleanScaleSettings(null)).toEqual({});
  });

  it('are part of version 5: older data gains empty scale settings', () => {
    expect(validateUiPreferences({ version: 4 }).scales).toEqual({});
    expect(
      validateUiPreferences({ version: 5, scales: { clock: '12', dateFormat: 'long' } }).scales,
    ).toEqual({ clock: '12' });
  });
});

describe('scale settings on the chart', () => {
  it('leave the chart exactly as the application set it by default', () => {
    const options = chart.options();
    const scale = chart.priceScale('right').options();
    const overrides = vi.spyOn(chart, 'setStyleOverrides');
    const changes = vi.fn();
    chart.on('priceScaleChange', changes);
    const u = create();
    expect(overrides).not.toHaveBeenCalled();
    expect(changes).not.toHaveBeenCalled();
    expect(chart.options().localization).toBe(options.localization);
    expect(chart.options().timeScale).toBe(options.timeScale);
    expect(chart.priceScale('right').options()).toBe(scale);
    expect(u.preferences.get().scales).toEqual({});
  });

  it('map every setting onto the chart and take it away again', () => {
    const u = create();
    u.preferences.update({
      canvas: { crosshairColor: '#ff0000' },
      scales: {
        scalePosition: 'left',
        crosshairPriceLabel: false,
        crosshairTimeLabel: false,
        timeZone: 'Asia/Tokyo',
        clock: '12',
        dateFormat: 'dmy',
        closedTime: true,
        sessionBreaks: true,
        closedShading: true,
      },
    });
    const o = chart.options();
    expect(o.layout.priceScaleSide).toBe('left');
    expect(o.crosshair.horzLine).toMatchObject({ labelVisible: false, color: '#ff0000' });
    expect(o.crosshair.vertLine.labelVisible).toBe(false);
    expect(o.localization).toMatchObject({
      timeZone: 'Asia/Tokyo',
      hourCycle: 'h12',
      dateFormat: 'dmy',
    });
    expect(o.timeScale).toMatchObject({ calendar: true, sessionBreaks: true, closedShading: true });

    u.preferences.update({ scales: {} });
    expect(chart.options().localization).toMatchObject({
      timeZone: 'UTC',
      hourCycle: 'h23',
      dateFormat: 'default',
    });
    expect(chart.options().layout.priceScaleSide).toBe('right');
    expect(chart.options().crosshair.horzLine.labelVisible).toBe(true);
    // The canvas settings stay.
    expect(chart.options().crosshair.horzLine.color).toBe('#ff0000');
    expect(scaleOverrides({}, null)).toEqual({});
  });

  it('set the mode and direction of the main price scale, and give back the application’s own', () => {
    chart.priceScale('right').applyOptions({ mode: 'percentage' });
    const u = create();
    u.preferences.update({ scales: { priceScaleMode: 'logarithmic', invertScale: true } });
    expect(chart.priceScale('right').options()).toMatchObject({
      mode: 'logarithmic',
      invertScale: true,
    });
    u.preferences.update({ scales: {} });
    expect(chart.priceScale('right').options()).toMatchObject({
      mode: 'percentage',
      invertScale: false,
    });
  });

  it('keep what the price axis menu chooses for the main scale', () => {
    const u = create();
    u.actions.get('axis.scaleMode')!.select!(u.context(axisTarget()), 'indexed');
    expect(u.preferences.get().scales.priceScaleMode).toBe('indexed');
    expect(chart.priceScale('right').options().mode).toBe('indexed');
    void u.actions.get('axis.invert')!.run!(u.context(axisTarget(), 'contextMenu'));
    expect(u.preferences.get().scales.invertScale).toBe(true);
    expect(chart.priceScale('right').options().invertScale).toBe(true);
  });

  it('keep what the time axis menu chooses, also over a value set in the dialog', () => {
    const u = create();
    const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });
    u.setCapabilities({ session: { value: () => nyse } });
    u.preferences.update({ scales: { closedShading: true } });
    const time = { ...axisTarget(), kind: 'timeAxis' } as ContextTarget;
    const run = (id: string) => void u.actions.get(id)!.run!(u.context(time, 'contextMenu'));
    run('axis.closedShading');
    expect(u.preferences.get().scales.closedShading).toBe(false);
    expect(chart.options().timeScale.closedShading).toBe(false);
    run('axis.sessionBreaks');
    run('axis.calendar');
    expect(u.preferences.get().scales).toMatchObject({ sessionBreaks: true, closedTime: true });
    expect(chart.options().timeScale).toMatchObject({ sessionBreaks: true, calendar: true });
  });

  it('open the Scales section from the axis menu', () => {
    const open = vi.fn();
    const u = create();
    u.setCapabilities({ openSettings: open });
    void u.actions.get('axis.settings')!.run!(u.context(axisTarget(), 'contextMenu'));
    expect(open).toHaveBeenCalledWith('scales');
  });

  it('use the exchange time zone of the session, offered only when there is one', () => {
    const u = create();
    const zones = () =>
      field(u, 'scales.timeZone')!
        .options()
        .map((o) => o.value);
    expect(zones()).not.toContain('exchange');
    const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });
    u.setCapabilities({ session: { value: () => nyse } });
    expect(zones()).toContain('exchange');
    u.preferences.update({ scales: { timeZone: 'exchange' } });
    expect(chart.options().localization.timeZone).toBe('America/New_York');
  });
});

describe('the rest of the price scale settings', () => {
  it('draw the main scale on both sides or hide the price scales', () => {
    const u = create();
    u.preferences.update({ scales: { scalePosition: 'both' } });
    expect(chart.options().layout.priceScaleSide).toBe('both');
    u.preferences.update({ scales: { scalePosition: 'none' } });
    expect(chart.options().layout.priceScaleSide).toBe('right');
    expect(chart.options().rightPriceScale.visible).toBe(false);
    expect(chart.options().leftPriceScale.visible).toBe(false);
    u.preferences.update({ scales: {} });
    expect(chart.options().rightPriceScale.visible).toBe(true);
    expect(cleanScaleSettings({ scalePosition: 'middle' })).toEqual({});
  });

  it('turn auto scaling of the main scale on and off, also from the menu', () => {
    const u = create();
    u.preferences.update({ scales: { autoScale: false } });
    expect(chart.priceScale('right').options().autoScale).toBe(false);
    void u.actions.get('axis.autoScale')!.run!(u.context(axisTarget(), 'contextMenu'));
    expect(u.preferences.get().scales.autoScale).toBe(true);
    expect(chart.priceScale('right').options().autoScale).toBe(true);
    expect(field(u, 'scales.autoScale')!.value()).toBe(true);
  });

  it('show the countdown to bar close on the main series', () => {
    const u = create();
    const main = chart.series()[0]!;
    expect(main.options().countdownVisible).toBe(false);
    u.preferences.update({ scales: { countdown: true } });
    expect(main.options().countdownVisible).toBe(true);
    expect(main.styleOverrides()).toEqual({ countdownVisible: true });
    u.preferences.update({ scales: {} });
    expect(main.options().countdownVisible).toBe(false);
  });
});

describe('the Scales settings section', () => {
  it('comes after Chart area and holds the price scale, its labels and the time axis', () => {
    const u = create();
    const ids = u.settings.list().map((s) => s.id);
    expect(ids.indexOf('scales')).toBe(ids.indexOf('canvas') + 1);
    expect(section(u, 'scales')!.label).toBe('Scales and time');
    expect(section(u, 'scales')!.fields.map((f) => f.id)).toEqual([
      'scales.priceScaleSection',
      'scales.autoScale',
      'scales.priceScaleMode',
      'scales.invertScale',
      'scales.scalePosition',
      'scales.labelsSection',
      'markers.highLow',
      'markers.previousClose',
      'markers.indicatorLabels',
      'scales.countdown',
      'scales.crosshairPriceLabel',
      'scales.crosshairTimeLabel',
      'scales.timeAxisSection',
      'scales.timeZone',
      'sessionTimeZone',
      'scales.clock',
      'scales.dateFormat',
      'scales.closedTime',
      'scales.sessionBreaks',
      'scales.closedShading',
    ]);
    // The session time zone moved here from the language section.
    expect(section(u, 'language')!.fields.some((f) => f.id === 'sessionTimeZone')).toBe(false);
    // The price labels moved here from the legend section.
    expect(section(u, 'legend')!.label).toBe('Legend');
    expect(section(u, 'legend')!.fields.some((f) => f.id.startsWith('markers.'))).toBe(false);
  });

  it('shows what the chart shows, marks changes and resets the section', () => {
    const u = create();
    expect(field(u, 'scales.priceScaleMode')!.value()).toBe('normal');
    expect(field(u, 'scales.clock')!.value()).toBe('24');
    expect(field(u, 'scales.timeZone')!.value()).toBe('');
    field(u, 'scales.dateFormat')!.set('ymd');
    field(u, 'markers.highLow')!.set(true);
    expect(u.preferences.get().scales.dateFormat).toBe('ymd');
    expect(u.preferences.get().markers.highLow).toBe(true);
    expect(u.settings.sectionChanged('scales')).toBe(true);
    u.settings.resetSection('scales');
    expect(u.preferences.get().scales).toEqual({});
    expect(u.preferences.get().markers.highLow).toBe(false);
  });

  it('names time zones and date formats in the interface language', () => {
    const en = create();
    const labels = field(en, 'scales.timeZone')!
      .options()
      .map((o) => o.label);
    expect(labels.length).toBe(TIME_ZONE_CHOICES.length + 3);
    expect(labels.some((l) => /Japan/.test(l))).toBe(true);
    expect(
      field(en, 'scales.dateFormat')!
        .options()
        .find((o) => o.value === 'ymd')!.label,
    ).toMatch(/\d{4}-\d{2}-\d{2}/);
    en.destroy();
    ui = null;
    const fa = create({}, 'fa');
    const faLabels = field(fa, 'scales.timeZone')!
      .options()
      .map((o) => o.label);
    expect(faLabels.filter((l) => /[؀-ۿ]/.test(l)).length).toBeGreaterThan(10);
  });

  it('turns off session breaks and closed-time shading without a trading session', () => {
    const u = create();
    expect(field(u, 'scales.sessionBreaks')!.disabled()).toBe(true);
    const nyse = createTradingSession({ hours: '0930-1600:12345', timeZone: 'America/New_York' });
    u.setCapabilities({ session: { value: () => nyse } });
    expect(field(u, 'scales.sessionBreaks')!.disabled()).toBe(false);
  });
});

describe('legend dates', () => {
  it('follow the clock and date format once the user chose them', () => {
    const u = create();
    const at = bars[100]!.time;
    const text = (key: string) =>
      legendData(u, at).timeItems.find((i) => i.key === key)?.text ?? '';
    u.preferences.update({ legend: { fields: { date: true, time: true } } as never });
    const before = { date: text('date'), time: text('time') };
    // As before by default: the language's own clock (12-hour in English).
    expect(before.time).toMatch(/AM|PM/);
    u.preferences.update({ scales: { clock: '24', dateFormat: 'ymd' } });
    const d = new Date(at);
    expect(text('time')).toBe(
      `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
    );
    expect(text('date')).toBe(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    );
    u.preferences.update({ scales: {} });
    expect({ date: text('date'), time: text('time') }).toEqual(before);
  });
});
