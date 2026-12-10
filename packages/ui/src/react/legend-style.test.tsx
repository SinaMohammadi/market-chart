// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi } from '@market-chart/core';
import { createI18n } from '@market-chart/i18n';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { ChartUi } from '../chart-ui.js';
import { cleanLegendStyle, validateUiPreferences } from '../index.js';
import type { SettingsField } from '../index.js';
import { ChartLegend } from './index.js';
import { UI_CSS } from './styles.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 12, startPrice: 100 });
let restore: () => void = () => undefined;
let container: HTMLDivElement;
let host: HTMLDivElement;
let root: Root;
let chart: ChartApi;
let ui: ChartUi;

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  host = document.createElement('div');
  document.body.append(container, host);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  chart.addSeries('candlestick').setData(bars);
  chart.render();
  ui = new ChartUi(chart, { i18n: createI18n({ locale: 'en' }) });
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  ui.destroy();
  chart.destroy();
  container.remove();
  host.remove();
  restore();
});

const legend = () => host.querySelector<HTMLElement>('.mc-ui-legend')!;
const render = async () => {
  await act(async () => root.render(<ChartLegend ui={ui} />));
};
const update = async (patch: Parameters<ChartUi['preferences']['update']>[0]) => {
  await act(async () => void ui.preferences.update(patch));
};
const hover = async (index: number | null) => {
  await act(async () => {
    if (index === null) chart.clearCrosshair();
    else chart.setCrosshairPosition(bars[index]!.time, bars[index]!.close);
    chart.render();
    await new Promise((r) => setTimeout(r, 30));
  });
};
const keys = () =>
  [...legend().querySelectorAll('[data-key]')].map((n) => n.getAttribute('data-key'));
const field = (id: string) =>
  ui.settings
    .list()
    .find((s) => s.id === 'legend')!
    .fields.find((f) => f.id === id) as
    | (SettingsField & { value(): unknown; set(v: unknown): void; options?(): { value: string }[] })
    | undefined;

describe('legend preferences', () => {
  it('keep good colours and choices and drop the others one by one', () => {
    expect(
      cleanLegendStyle({
        upColor: '#0a0',
        downColor: 'url(x)',
        textColor: 'rgb(1, 2, 3)',
        labelColor: 'red; background: url(x)',
        background: 'rgba(0, 0, 0, 0.4)',
        trendColors: false,
        indicatorColors: 'no',
        other: 1,
      }),
    ).toEqual({
      upColor: '#0a0',
      textColor: 'rgb(1, 2, 3)',
      background: 'rgba(0, 0, 0, 0.4)',
      trendColors: false,
    });
    const p = validateUiPreferences({
      version: 5,
      legend: { mode: 'hover', style: { downColor: '#f00', upColor: 'blue' } },
    });
    expect(p.legend.mode).toBe('hover');
    expect(p.legend.style).toEqual({ downColor: '#f00' });
    expect(validateUiPreferences({ version: 5, legend: { mode: 'sometimes' } }).legend.mode).toBe(
      'always',
    );
    const old = validateUiPreferences({ version: 4, legend: { visible: true } });
    expect(old.legend.mode).toBe('always');
    expect(old.legend.style).toEqual({});
  });
});

describe('legend on the chart', () => {
  it('looks exactly as before by default', async () => {
    await render();
    expect(legend().getAttribute('style')).not.toMatch(/--mc-ui-legend/);
    expect(legend().dataset['mode']).toBeUndefined();
    expect(keys()).toEqual(['date', 'time', 'open', 'high', 'low', 'close', 'change', 'volume']);
    expect(
      legend().querySelector('[data-key="open"] .mc-ui-legend-num')!.getAttribute('data-trend'),
    ).toMatch(/up|down|flat/);
    // The stylesheet keeps the same colours when nothing is set.
    expect(UI_CSS).toContain('var(--mc-ui-legend-up, #089981)');
    expect(UI_CSS).toContain('var(--mc-ui-legend-down, #f23645)');
  });

  it('uses the colours the user chose', async () => {
    await update({
      legend: {
        style: {
          upColor: '#00aa00',
          downColor: '#aa0000',
          textColor: '#111111',
          labelColor: '#222222',
          background: 'rgba(0, 0, 0, 0.5)',
        },
      },
    });
    await render();
    const style = legend().style;
    expect(style.getPropertyValue('--mc-ui-legend-up')).toBe('#00aa00');
    expect(style.getPropertyValue('--mc-ui-legend-down')).toBe('#aa0000');
    expect(style.getPropertyValue('--mc-ui-legend-fg')).toBe('#111111');
    expect(style.getPropertyValue('--mc-ui-legend-key')).toBe('#222222');
    expect(style.getPropertyValue('--mc-ui-legend-bg')).toBe('rgba(0, 0, 0, 0.5)');
    expect(UI_CSS).toMatch(
      /\.mc-ui-legend-key \{ color: var\(--mc-ui-legend-key, var\(--mc-ui-muted\)\)/,
    );
    // The value colour is for values only: the symbol title keeps the interface text colour.
    expect(UI_CSS).toMatch(/\.mc-ui-legend \{[^}]*; color: var\(--mc-ui-fg\);/);
    expect(UI_CSS).toMatch(/\.mc-ui-legend-num \{[^}]*color: var\(--mc-ui-legend-fg, inherit\)/);
  });

  it('can draw values in one colour instead of the bar direction and the line colours', async () => {
    await update({ legend: { style: { trendColors: false, indicatorColors: false } } });
    await render();
    expect(legend().querySelector('[data-trend]')).toBeNull();
  });

  it('shows the values only while the crosshair is on a bar in the hover mode', async () => {
    await update({ legend: { mode: 'hover' } });
    await render();
    expect(legend().dataset['mode']).toBe('hover');
    expect(keys()).toEqual([]);
    // The title and its buttons stay, so the settings can still be opened.
    expect(legend().querySelector('.mc-ui-legend-title')!.textContent).not.toBe('');
    await hover(50);
    expect(keys()).toContain('close');
    await hover(null);
    expect(keys()).toEqual([]);
  });
});

describe('the Legend settings section', () => {
  it('has the mode, the values and the colours, and resets them', () => {
    const ids = ui.settings
      .list()
      .find((s) => s.id === 'legend')!
      .fields.map((f) => f.id);
    expect(ids).toEqual([
      'legendSection',
      'legend',
      'legend.mode',
      'legendValuesSection',
      'legend.date',
      'legend.time',
      'legend.timestamp',
      'legend.open',
      'legend.high',
      'legend.low',
      'legend.close',
      'legend.change',
      'legend.volume',
      'legend.indicators',
      'legendColorsSection',
      'legend.trendColors',
      'legend.upColor',
      'legend.downColor',
      'legend.textColor',
      'legend.labelColor',
      'legend.background',
      'legend.indicatorColors',
    ]);
    expect(field('legend.mode')!.options!().map((o) => o.value)).toEqual(['always', 'hover']);
    expect(field('legend.upColor')!.value()).toBe('#089981');
    field('legend.upColor')!.set('#123456');
    field('legend.upColor')!.set('url(evil)');
    field('legend.mode')!.set('hover');
    expect(ui.preferences.get().legend.style).toEqual({ upColor: '#123456' });
    expect(ui.preferences.get().legend.mode).toBe('hover');
    expect(ui.settings.sectionChanged('legend')).toBe(true);
    ui.settings.resetSection('legend');
    expect(ui.preferences.get().legend.style).toEqual({});
    expect(ui.preferences.get().legend.mode).toBe('always');
  });

  it('warns when the value colour is hard to read on the chart background', () => {
    const text = field('legend.textColor') as unknown as { contrastWith(): string | null };
    expect(text.contrastWith()).toBe(chart.theme().background);
  });
});
