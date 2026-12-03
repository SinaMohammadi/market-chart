// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartProvider } from '@market-chart/react';
import { installCanvasMock } from '@market-chart/testing';
import type { MarketMap } from '../market-map.js';
import type { MarketMapItem } from '../market-map.js';
import {
  CorrelationMatrixView,
  DepthChartView,
  HeatMapGridView,
  MarketMapView,
  Sparkline,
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
