// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { createI18n } from '@market-chart/i18n';
import { IndicatorManager } from '@market-chart/indicators';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { ChartUi } from '../chart-ui.js';
import type { ContextTarget } from '../index.js';
import { iconPath } from '../icons.js';
import { ChartContextMenu, ChartLegend, ChartSettings } from './index.js';
import { UI_CSS } from './styles.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 31, startPrice: 80 });
let restore: () => void = () => undefined;
let container: HTMLDivElement;
let host: HTMLDivElement;
let root: Root;
let chart: ChartApi;
let candles: SeriesApi<'candlestick'>;
let indicators: IndicatorManager;
let ui: ChartUi;

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  host = document.createElement('div');
  document.body.append(container, host);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  candles = chart.addSeries('candlestick');
  candles.setData(bars);
  indicators = new IndicatorManager(chart);
  chart.render();
  ui = new ChartUi(chart, {
    i18n: createI18n({ locale: 'en' }),
    capabilities: { indicators, openSettings: () => undefined },
  });
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  ui.destroy();
  indicators.destroy();
  chart.destroy();
  container.remove();
  host.remove();
  document.querySelectorAll('.mc-ui-menu').forEach((n) => n.remove());
  restore();
});

const flush = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
};
const menuItems = (level = 0) =>
  [
    ...(document.querySelectorAll('.mc-ui-menu')[level]?.querySelectorAll('[role^="menuitem"]') ??
      []),
  ] as HTMLElement[];
const itemNamed = (name: string, level = 0) =>
  menuItems(level).find((i) => i.textContent?.startsWith(name))!;

function contextMenuOn(element: Element, x = 40, y = 20): MouseEvent {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  });
  act(() => void element.dispatchEvent(event));
  return event;
}

describe('menu entries', () => {
  it('shows choices of one kind as radio entries and switches as check entries', async () => {
    await act(async () => root.render(<ChartContextMenu ui={ui} />));
    const axis = {
      kind: 'priceAxis',
      event: {} as never,
      pane: 0,
      time: null,
      price: null,
      side: 'right',
      priceScaleId: 'right',
    } as ContextTarget;
    await act(async () => ui.contextMenu.open({ x: 700, y: 100, target: axis }));
    const auto = itemNamed('Auto scale');
    expect(auto.getAttribute('role')).toBe('menuitemcheckbox');
    expect(auto.getAttribute('aria-checked')).toBe('true');
    const mode = itemNamed('Scale mode');
    await act(async () => mode.click());
    const choices = menuItems(1);
    expect(choices.length).toBe(4);
    expect(choices.every((c) => c.getAttribute('role') === 'menuitemradio')).toBe(true);
    expect(choices.map((c) => c.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
    // A chosen radio entry shows a dot, a check entry a tick.
    expect(choices[0]!.querySelector('.mc-ui-menu-check')!.getAttribute('data-mark')).toBe('radio');
    expect(auto.querySelector('.mc-ui-menu-check')!.getAttribute('data-mark')).toBe('check');
    // The radio mark is a filled circle large enough to see (not the 2 px point of the dot icon).
    expect(choices[0]!.querySelector('path')!.getAttribute('d')).toBe(iconPath('radio'));
    expect(iconPath('radio')).not.toBe(iconPath('dot'));
    expect(UI_CSS).toContain(
      '.mc-ui-menu-check[data-mark="radio"] .mc-ui-icon { fill: currentColor;',
    );
    // Long entry names are cut with an ellipsis and never widen the settings list past a narrow window.
    expect(UI_CSS).toContain(
      '.mc-ui-list-item > .mc-ui-menu-label { min-width: 0; width: 0; flex: 1;',
    );
  });
});

describe('legend menus', () => {
  it('opens the legend menu from its main row, and an indicator menu from its row', async () => {
    const sma = indicators.add('sma', candles);
    await act(async () =>
      root.render(
        <>
          <ChartLegend ui={ui} />
          <ChartContextMenu ui={ui} />
        </>,
      ),
    );
    await flush();
    const rows = [...host.querySelectorAll('.mc-ui-legend-row')];
    const event = contextMenuOn(rows[0]!);
    expect(event.defaultPrevented).toBe(true);
    expect(ui.menu.state.open).toBe(true);
    expect(ui.menu.state.target?.kind).toBe('legend');
    expect(ui.menu.state.target?.series).toBe(candles);
    expect(ui.menu.state.x).toBe(40);
    expect(itemNamed('Show the values')).toBeDefined();

    act(() => ui.menu.close());
    const indicatorRow = rows.find((r) => r.textContent?.includes('SMA'))!;
    contextMenuOn(indicatorRow);
    expect(ui.menu.state.target?.kind).toBe('indicator');
    expect(ui.menu.state.target?.indicator).toBe(sma);
  });

  it('opens from the keyboard at the row and puts the focus on the first entry', async () => {
    await act(async () =>
      root.render(
        <>
          <ChartLegend ui={ui} />
          <ChartContextMenu ui={ui} />
        </>,
      ),
    );
    await flush();
    const row = host.querySelector('.mc-ui-legend-row')!;
    // Shift+F10 or the Menu key on a focused button: the browser sends a context menu at 0, 0.
    contextMenuOn(row.querySelector('button')!, 0, 0);
    expect(ui.menu.state.source).toBe('keyboard');
    expect(ui.menu.state.path[0]).toBe(0);
  });
});

describe('Context menu settings', () => {
  const panel = () => document.querySelector<HTMLElement>('[role="tabpanel"]')!;
  const groupOf = (name: string) =>
    [...panel().querySelectorAll('section')].find(
      (s) => s.querySelector('h3')?.textContent === name,
    )!;
  const rowOf = (group: HTMLElement, label: string) =>
    [...group.querySelectorAll('li')].find((li) => li.textContent?.includes(label))!;

  it('lists each target with its entries, hides one per target and changes the order', async () => {
    await act(async () =>
      root.render(<ChartSettings ui={ui} open category="contextMenu" onClose={() => undefined} />),
    );
    await flush();
    const names = [...panel().querySelectorAll('h3')].map((h) => h.textContent);
    for (const name of [
      'Chart background',
      'Candles and bars',
      'Price scale',
      'Time axis',
      'Legend',
    ])
      expect(names).toContain(name);
    // An entry offered on several targets is listed under each.
    expect(rowOf(groupOf('Chart background'), 'Reset chart view')).toBeDefined();
    expect(rowOf(groupOf('Candles and bars'), 'Reset chart view')).toBeDefined();

    const chartRow = rowOf(groupOf('Chart background'), 'Reset chart view');
    await act(async () => chartRow.querySelector<HTMLInputElement>('input')!.click());
    expect(ui.contextMenu.isHidden('chart.resetView', 'chart')).toBe(true);
    expect(ui.contextMenu.isHidden('chart.resetView', 'candlestick')).toBe(false);

    const scale = groupOf('Price scale');
    const before = ui.contextMenu.order('priceAxis');
    const second = rowOf(scale, 'Auto scale');
    const up = [...second.querySelectorAll('button')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('Move up'),
    )!;
    await act(async () => up.click());
    expect(ui.contextMenu.order('priceAxis').slice(0, 2)).toEqual([before[1], before[0]]);
    // The first entry cannot go higher.
    const first = rowOf(groupOf('Price scale'), 'Auto scale');
    expect(
      [...first.querySelectorAll('button')]
        .find((b) => b.getAttribute('aria-label')?.startsWith('Move up'))!
        .hasAttribute('disabled'),
    ).toBe(true);
  });
});
