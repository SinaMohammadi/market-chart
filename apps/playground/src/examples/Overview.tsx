import { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickSeries, Chart } from '@market-chart/react';
import type { ChartApi, OhlcBar } from '@market-chart/core';
import { createCompare } from '@market-chart/charts';
import type { CompareController } from '@market-chart/charts';
import {
  createCorrelationMatrix,
  createDepthChart,
  createHeatMapGrid,
  createMarketMap,
} from '@market-chart/overview';
import type { MarketMapItem } from '@market-chart/overview';
import { Sparkline } from '@market-chart/overview/react';
import { DAY, createRandom, generateBars, generateOrderBooks } from '@market-chart/testing';

// SIMULATED market: invented symbols and sectors, seeded random walks.
const SECTORS = ['Technology', 'Finance', 'Energy', 'Health', 'Industry'];
const random = createRandom(7);
const STOCKS = Array.from({ length: 40 }, (_, i) => ({
  symbol: `SYN${String.fromCharCode(65 + (i % 26))}${i}`,
  sector: SECTORS[i % SECTORS.length]!,
  size: Math.round(2e9 * Math.exp(random() * 4)),
  bars: generateBars({
    count: 200,
    interval: DAY,
    startPrice: 20 + random() * 300,
    volatility: 0.012 + random() * 0.015,
    seed: 40 + i,
  }),
}));
const change = (bars: readonly OhlcBar[]) =>
  ((bars.at(-1)!.close - bars.at(-2)!.close) / bars.at(-2)!.close) * 100;
const items: MarketMapItem[] = STOCKS.map((s) => ({
  symbol: s.symbol,
  group: s.sector,
  size: s.size,
  change: change(s.bars),
  price: s.bars.at(-1)!.close,
  history: s.bars.slice(-30).map((b) => b.close),
}));

type Locale = 'en' | 'fa' | 'ar';

/** The framework-free views, created on plain elements. */
function Views({ locale, theme }: { locale: Locale; theme: 'dark' | 'light' }) {
  const map = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const matrix = useRef<HTMLDivElement>(null);
  const depth = useRef<HTMLDivElement>(null);
  const [log, setLog] = useState('');
  useEffect(() => {
    const common = { theme, locale, nativeDigits: locale !== 'en' } as const;
    const views = [
      createMarketMap(map.current!, common),
      createHeatMapGrid(grid.current!, { ...common, mode: 'groups', sort: 'change' }),
      createCorrelationMatrix(matrix.current!, { ...common, order: 'cluster' }),
      createDepthChart(depth.current!, { ...common, range: 0.015 }),
    ] as const;
    const [m, g, c, d] = views;
    m.setData(items);
    g.setData(items.map((i) => ({ symbol: i.symbol, group: i.group, change: i.change })));
    c.setSeries(
      STOCKS.slice(0, 8).map((s) => ({ symbol: s.symbol, data: s.bars })),
      { returns: 'log' },
    );
    let step = 0;
    const book = () =>
      generateOrderBooks([{ time: step, price: 100 + Math.sin(step / 3) * 0.3 }], {
        levels: 30,
        tickSize: 0.05,
        seed: 3 + step,
      })[0]!;
    d.setBook(book());
    const timer = setInterval(() => {
      step++;
      d.setBook(book());
    }, 1000);
    const offs = [
      m.on('select', ({ item }) =>
        setLog(item.type === 'item' ? `selected ${item.item.symbol}` : `opened ${item.type}`),
      ),
      m.on('drill', ({ group }) => setLog(group ? `drilled into ${group}` : 'all sectors')),
      g.on('select', ({ item }) => setLog(`heat map: ${item.type}`)),
      c.on('select', ({ item }) => setLog(`${item.a} / ${item.b}: ${item.value.toFixed(2)}`)),
    ];
    return () => {
      clearInterval(timer);
      offs.forEach((off) => off());
      views.forEach((v) => v.destroy());
    };
  }, [locale, theme]);
  const box = { height: 320, border: '1px solid #2a2e39' };
  return (
    <>
      <p data-testid="overview-log">{log || 'Click or use the keyboard on a view.'}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div ref={map} style={box} data-testid="market-map" />
        <div ref={grid} style={box} data-testid="heat-map" />
        <div ref={matrix} style={box} data-testid="correlation" />
        <div ref={depth} style={box} data-testid="depth" />
      </div>
    </>
  );
}

/** Compare symbols: two SIMULATED symbols over the main one, measured from the first visible bar. */
function CompareChart() {
  const [chart, setChart] = useState<ChartApi | null>(null);
  const [compare, setCompare] = useState<CompareController | null>(null);
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    if (!chart) return;
    const c = createCompare(chart);
    const off = c.on('change', ({ items }) => setList(items.map((i) => i.symbol)));
    setCompare(c);
    return () => {
      off();
      c.destroy();
    };
  }, [chart]);
  const main = useMemo(() => STOCKS[0]!.bars, []);
  return (
    <>
      <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>
        {STOCKS.slice(1, 5).map((s) => (
          <button
            key={s.symbol}
            type="button"
            aria-pressed={list.includes(s.symbol)}
            onClick={() =>
              compare?.has(s.symbol) ? compare.remove(s.symbol) : compare?.add(s.symbol, s.bars)
            }
          >
            Compare {s.symbol}
          </button>
        ))}
        <span data-testid="compare-list">{list.join(', ') || 'none'}</span>
      </div>
      <Chart ref={setChart} height={320}>
        <CandlestickSeries data={main} options={{ title: STOCKS[0]!.symbol }} />
      </Chart>
    </>
  );
}

export function OverviewExample() {
  const [locale, setLocale] = useState<Locale>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        {(['en', 'fa', 'ar'] as const).map((l) => (
          <button key={l} type="button" aria-pressed={locale === l} onClick={() => setLocale(l)}>
            {l}
          </button>
        ))}
        <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme} theme
        </button>
      </div>
      <Views locale={locale} theme={theme} />
      <h3>Watchlist sparklines</h3>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }} data-testid="sparklines">
        {STOCKS.slice(0, 6).map((s) => (
          <span key={s.symbol} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {s.symbol}
            <Sparkline
              data={s.bars.slice(-30)}
              label={s.symbol}
              theme={theme}
              locale={locale}
              nativeDigits={locale !== 'en'}
              width={140}
              height={36}
              curve="smooth"
              colorMode="baseline"
              valueLabel
              focusable
            />
          </span>
        ))}
      </div>
      <h3>Compare symbols</h3>
      <CompareChart />
    </div>
  );
}
