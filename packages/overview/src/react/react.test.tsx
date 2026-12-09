// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartProvider } from '@market-chart/react';
import { installCanvasMock } from '@market-chart/testing';
import type { OutperformanceBars } from '../outperformance-bars.js';
import type { DominanceHistory } from '../dominance-history.js';
import type { MarketMap } from '../market-map.js';
import type { MarketMapItem } from '../market-map.js';
import type { SentimentGauge } from '../sentiment-gauge.js';
import type { SentimentHistory } from '../sentiment-history.js';
import {
  OutperformanceBarsView,
  OutperformanceHistoryView,
  OutperformanceScaleView,
  CorrelationMatrixView,
  DepthChartView,
  DominanceDonutView,
  DominanceHistoryView,
  HeatMapGridView,
  MarketIndexView,
  MarketMapView,
  MarketRsiGaugeView,
  MarketRsiScatterView,
  SentimentGaugeView,
  SentimentHistoryView,
  Sparkline,
  TotalMarketView,
} from './index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  restore();
});

// SIMULATED data.
const items: MarketMapItem[] = [
  { symbol: 'SYN.A', group: 'Tech', size: 3, change: 1 },
  { symbol: 'SYN.B', group: 'Tech', size: 2, change: -1 },
  { symbol: 'SYN.C', group: 'Energy', size: 1, change: 0.5 },
];

describe('overview React components', () => {
  it('creates the view, follows the provider language and props, and destroys it', async () => {
    const ref = createRef<MarketMap | null>();
    const onSelect = vi.fn();
    await act(async () =>
      root.render(
        <ChartProvider locale="fa">
          <MarketMapView ref={ref} data={items} width={400} height={300} onSelect={onSelect} />
        </ChartProvider>,
      ),
    );
    const view = ref.current!;
    expect(view).not.toBeNull();
    expect(view.element().dir).toBe('rtl');
    expect(view.element().getAttribute('aria-roledescription')).toBe('نقشه بازار');
    view.render();
    expect(view.data()).toHaveLength(3);

    await act(async () =>
      root.render(
        <ChartProvider locale="fa">
          <MarketMapView
            ref={ref}
            data={items.slice(0, 2)}
            width={400}
            height={300}
            grouped={false}
            onSelect={onSelect}
          />
        </ChartProvider>,
      ),
    );
    expect(ref.current).toBe(view);
    expect(view.data()).toHaveLength(2);
    expect(view.groups()).toEqual([]);
    view.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    view.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onSelect).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<div />));
    expect(view.destroyed).toBe(true);
  });

  it('renders every view and the sparkline', async () => {
    await act(async () =>
      root.render(
        <>
          <HeatMapGridView data={items} height={200} />
          <CorrelationMatrixView
            matrix={{
              symbols: ['A', 'B'],
              values: [
                [1, 0.5],
                [0.5, 1],
              ],
              overlap: [
                [9, 9],
                [9, 9],
              ],
            }}
            height={200}
          />
          <DepthChartView book={{ bids: [[99, 1]], asks: [[101, 2]] }} height={200} />
          <Sparkline data={[1, 2, 3]} label="SYN.A" />
        </>,
      ),
    );
    const labels = [...container.querySelectorAll('[aria-roledescription]')].map((el) =>
      el.getAttribute('aria-roledescription'),
    );
    expect(labels).toEqual(['Heat map', 'Correlation matrix', 'Depth chart']);
    const spark = container.querySelector('[role="img"]')!;
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(spark.getAttribute('aria-label')).toBe('SYN.A: up +200.00%, low 1.00, high 3.00');
  });

  it('renders the sentiment gauge and passes new data and hovered readings on', async () => {
    const ref = createRef<SentimentGauge | null>();
    const onHover = vi.fn();
    const show = (value: number) =>
      act(async () =>
        root.render(
          <ChartProvider locale="fa">
            <SentimentGaugeView
              ref={ref}
              data={{ value, comparisons: [{ key: 'yesterday', value: 40 }] }}
              onHover={onHover}
              height={200}
            />
          </ChartProvider>,
        ),
      );
    await show(72);
    const view = ref.current!;
    view.resize(600, 200);
    view.render();
    const meter = container.querySelector('[role="meter"]')!;
    expect(meter.getAttribute('aria-valuenow')).toBe('72');
    expect(view.element().dir).toBe('rtl');
    await show(10);
    expect(ref.current).toBe(view);
    const { rect } = view.items()[1]!;
    expect(meter.getAttribute('aria-valuenow')).toBe('10');
    container
      .querySelector('canvas[data-layer="overlay"]')!
      .dispatchEvent(
        new MouseEvent('pointermove', { clientX: rect.x + 5, clientY: rect.y + 5, bubbles: true }),
      );
    expect(onHover).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'yesterday' }));
  });

  it('renders the sentiment history and keeps a pressed period when another prop changes', async () => {
    const ref = createRef<SentimentHistory | null>();
    const onPeriodChange = vi.fn();
    const points = Array.from({ length: 50 }, (_, i) => ({ time: i * 86_400_000, value: i }));
    const show = (theme: 'dark' | 'light', period: number) =>
      act(async () =>
        root.render(
          <SentimentHistoryView
            ref={ref}
            points={points}
            price={points}
            period={period}
            theme={theme}
            onPeriodChange={onPeriodChange}
          />,
        ),
      );
    await show('dark', 365);
    const view = ref.current!;
    view.resize(600, 300);
    expect(view.items()).toHaveLength(50);
    expect(view.items()[3]!.item.price).toBe(3);
    await act(async () => container.querySelector('button')!.click());
    expect(onPeriodChange).toHaveBeenCalledWith(30);
    await show('light', 365);
    expect(view.items()).toHaveLength(30);
    await show('light', 7);
    expect(view.items()).toHaveLength(7);
  });

  it('renders the outperformance views and reports clicks', async () => {
    const ref = createRef<OutperformanceBars | null>();
    const onSelect = vi.fn();
    const data = { benchmarkChange: 1, assets: [{ symbol: 'SYN.A', change: 5 }] };
    const points = [{ time: 0, value: 80 }];
    const show = async (locale: string) => {
      await act(async () =>
        root.render(
          <>
            <OutperformanceScaleView data={points[0]!} locale={locale} />
            <OutperformanceBarsView ref={ref} data={data} locale={locale} onSelect={onSelect} />
            <OutperformanceHistoryView points={points} locale={locale} />
          </>,
        ),
      );
      // The views draw in the next frame.
      await act(async () => new Promise((r) => setTimeout(r, 30)));
    };
    await show('en');
    const labels = () =>
      [...container.querySelectorAll('[aria-label][tabindex="0"]')].map((el) =>
        el.getAttribute('aria-label'),
      );
    expect(labels()).toEqual([
      'Outperformance index, 80, Others lead',
      'Changes against the benchmark, Benchmark +1.00%, Beats the benchmark 1 / 1',
      'Outperformance history, 80, Others lead',
    ]);
    const view = ref.current!;
    view.resize(400, 300);
    const { rect } = view.items()[0]!;
    const canvas = view.element().querySelector('canvas[data-layer="overlay"]')!;
    const at = { clientX: rect.x + rect.width / 2, clientY: rect.y + 1, bubbles: true };
    canvas.dispatchEvent(new MouseEvent('pointermove', at));
    canvas.dispatchEvent(new MouseEvent('click', at));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'SYN.A' }));
    await show('ar');
    expect(ref.current).toBe(view);
    expect(labels()[0]).toContain('التفوق');
  });

  it('renders the dominance views and reports the period and clicks', async () => {
    const ref = createRef<DominanceHistory | null>();
    const onSelect = vi.fn();
    const onPeriodChange = vi.fn();
    const data = { assets: [{ symbol: 'SYN.A' }], points: [{ time: 0, shares: [60] }] };
    const day = { assets: [{ symbol: 'SYN.A', marketCap: 6 }], others: { marketCap: 4 } };
    const show = async (theme: 'dark' | 'light') => {
      await act(async () =>
        root.render(
          <ChartProvider locale="fa">
            <DominanceHistoryView
              ref={ref}
              data={data}
              theme={theme}
              onSelect={onSelect}
              onPeriodChange={onPeriodChange}
            />
            <DominanceDonutView data={day} theme={theme} />
          </ChartProvider>,
        ),
      );
      // The views draw in the next frame.
      await act(async () => new Promise((r) => setTimeout(r, 30)));
    };
    await show('dark');
    const labels = [...container.querySelectorAll('.mc-overview')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['تاریخچه سلطه بازار، SYN.A ۶۰٫۰%', 'سلطه بازار، SYN.A ۶۰٫۰%']);
    const view = ref.current!;
    view.resize(400, 300);
    view.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    view.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ shares: [60], others: 40 }));
    await act(async () => container.querySelector('button')!.click());
    expect(onPeriodChange).toHaveBeenCalledWith(30);
    await show('light');
    expect(ref.current).toBe(view);
    expect(view.period()).toBe(30);
  });

  it('renders the total market and the market index', async () => {
    const onHover = vi.fn();
    const onPeriodChange = vi.fn();
    const data = { points: [{ time: 0, value: 2e12, volume: 5e10 }] };
    const index = { points: [{ time: 0, value: 100 }], rebalances: [] };
    await act(async () =>
      root.render(
        <>
          <TotalMarketView data={data} onHover={onHover} onPeriodChange={onPeriodChange} />
          <MarketIndexView data={index} valueLabel="Top 10" />
        </>,
      ),
    );
    // The views draw in the next frame.
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    const labels = [...container.querySelectorAll('.mc-overview')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['Total market cap, 2T', 'Market index, 100.00']);
    await act(async () => container.querySelector('button')!.click());
    expect(onPeriodChange).toHaveBeenCalledWith(30);
  });

  it('renders the RSI scatter and the gauge of the average', async () => {
    const onSelect = vi.fn();
    const data = { average: 60, assets: [{ symbol: 'SYN.A', rsi: 75 }] };
    await act(async () =>
      root.render(
        <>
          <MarketRsiScatterView data={data} width={400} height={300} onSelect={onSelect} />
          <MarketRsiGaugeView data={{ value: 60 }} rsiBounds={[40, 60]} />
        </>,
      ),
    );
    // The views draw in the next frame.
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    const labels = [...container.querySelectorAll('.mc-overview')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'RSI of the market, 1 symbols, Average 60.0, Oversold 0, Neutral 0, Overbought 1',
      'Average RSI, 60, Overbought',
    ]);
  });

  it('lets an explicit locale win over the provider language', async () => {
    const ref = createRef<MarketMap | null>();
    await act(async () =>
      root.render(
        <ChartProvider locale="en">
          <MarketMapView ref={ref} data={items} width={300} height={200} locale="fa" />
          <Sparkline data={[1, 2, 3]} label="SYN.A" locale="fa" nativeDigits />
        </ChartProvider>,
      ),
    );
    expect(ref.current!.element().dir).toBe('rtl');
    expect(ref.current!.element().getAttribute('aria-roledescription')).toBe('نقشه بازار');
    const spark = container.querySelector<HTMLElement>('.mc-sparkline')!;
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(spark.dir).toBe('rtl');
    expect(spark.getAttribute('aria-label')).toMatch(/^SYN\.A: افزایش/);
  });

  it('passes sparkline hover and select to the handlers', async () => {
    const onHover = vi.fn();
    const onSelect = vi.fn();
    await act(async () =>
      root.render(<Sparkline data={[1, 2, 3]} width={100} onHover={onHover} onSelect={onSelect} />),
    );
    const overlay = container.querySelector<HTMLCanvasElement>('canvas[data-layer="overlay"]')!;
    await act(async () => {
      overlay.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 99, clientY: 5, bubbles: true }),
      );
      overlay.dispatchEvent(new MouseEvent('click', { clientX: 99, clientY: 5, bubbles: true }));
    });
    expect(onHover).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2, value: 3 }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ index: 2 }));
  });

  it('renders a sized empty container on the server', () => {
    const html = renderToString(<MarketMapView data={items} height={320} />);
    expect(html).toBe('<div style="width:100%;height:320px"></div>');
    expect(renderToString(<Sparkline data={[1, 2]} />)).toContain('width:100px');
  });
});
