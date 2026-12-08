import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createMarketRsiGauge,
  createMarketRsiScatter,
  marketRsi,
  sentimentComparisons,
} from '@market-chart/overview';
import type { MarketRsiAsset } from '@market-chart/overview';
import { DAY, generateBars } from '@market-chart/testing';

// SIMULATED coins: independent seeded random walks, not real assets.
const DAYS = 600;
const COINS: readonly MarketRsiAsset[] = Array.from({ length: 300 }, (_, i) => {
  const bars = generateBars({
    count: DAYS,
    interval: DAY,
    start: Date.UTC(2026, 11, 5) - (DAYS - 1) * DAY,
    volatility: 0.03,
    precision: 6,
    seed: i + 501,
  });
  const supply = 9e11 / (i + 1) ** 1.6 / bars.at(-1)!.close;
  return {
    symbol: `SYN${i + 1}`,
    name: `Coin ${i + 1}`,
    data: bars,
    marketCap: bars.map((b) => ({ time: b.time, value: b.close * supply })),
  };
});

/** The RSI scatter and gauge on plain elements, wide and narrow, in three languages. */
export function MarketRsiExample() {
  const [count, setCount] = useState(80);
  const [locale, setLocale] = useState<'en' | 'fa' | 'ar'>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [order, setOrder] = useState(false);
  const [custom, setCustom] = useState(false);
  const hosts = useRef<(HTMLDivElement | null)[]>([]);
  const { rsi, took } = useMemo(() => {
    const started = performance.now();
    const result = marketRsi(COINS.slice(0, count));
    return { rsi: result, took: performance.now() - started };
  }, [count]);

  useEffect(() => {
    const bands = custom
      ? {
          bands: [
            { key: 'cold', label: 'Cold', color: '#0d9488' },
            { key: 'cool', label: 'Cool', from: 40, color: '#64748b' },
            { key: 'warm', label: 'Warm', from: 50, color: '#a16207' },
            { key: 'hot', label: 'Hot', from: 60, color: '#db2777' },
          ],
        }
      : {};
    const common = { theme, locale, nativeDigits: locale !== 'en', ...bands };
    const look = {
      ...common,
      ...(order ? { x: 'order' as const } : {}),
      ...(custom
        ? {
            x: (a: { rsi: number; previous?: number | null }) =>
              a.previous == null ? null : a.rsi - a.previous,
            xLabel: 'Change since yesterday',
            xFormat: (v: number) => v.toFixed(1),
            fit: false,
            dotSize: 14,
            averageLabel: 'Middle',
            averageColor: '#db2777',
          }
        : {}),
    };
    const [wide, small, dial, tiny] = hosts.current as HTMLDivElement[];
    const gaugeData = { value: rsi.average, comparisons: sentimentComparisons(rsi.points) };
    const views = [
      ...[wide!, small!].map((el) => {
        const view = createMarketRsiScatter(el, look);
        view.setData(rsi);
        return view;
      }),
      ...[dial!, tiny!].map((el) => {
        const view = createMarketRsiGauge(el, common);
        view.setData(gaugeData);
        return view;
      }),
    ];
    return () => views.forEach((v) => v.destroy());
  }, [rsi, locale, theme, order, custom]);

  const box = (i: number, id: string, width: number, height: number) => (
    <div
      ref={(el) => {
        hosts.current[i] = el;
      }}
      data-testid={id}
      style={{ width, height, border: '1px solid #2a2e39' }}
    />
  );
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        {(['en', 'fa', 'ar'] as const).map((l) => (
          <button key={l} type="button" aria-pressed={locale === l} onClick={() => setLocale(l)}>
            {l}
          </button>
        ))}
        <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme} theme
        </button>
        <button type="button" aria-pressed={order} onClick={() => setOrder(!order)}>
          evenly spread
        </button>
        <button type="button" aria-pressed={custom} onClick={() => setCustom(!custom)}>
          custom look
        </button>
        {[1, 20, 80, 300].map((n) => (
          <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}>
            {n} coins
          </button>
        ))}
      </div>
      <p data-testid="rsi-state">
        {rsi.assets.length} coins, {rsi.points.length} days, computed in {took.toFixed(0)} ms.
        Average: {rsi.average?.toFixed(2)}.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        {box(0, 'rsi-scatter', 640, 360)}
        {box(1, 'rsi-scatter-small', 280, 260)}
        {box(2, 'rsi-gauge', 640, 260)}
        {box(3, 'rsi-gauge-small', 280, 260)}
      </div>
    </div>
  );
}
