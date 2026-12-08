import { useEffect, useMemo, useRef, useState } from 'react';
import { createMarketIndex, createTotalMarket, indexOf, totalMarket } from '@market-chart/overview';
import type { IndexAsset, IndexRebalance, TotalMarketAsset } from '@market-chart/overview';
import { DAY, generateBars } from '@market-chart/testing';

// SIMULATED coins: independent seeded random walks, not real assets. Each is listed 40 days after the one before.
const COINS: readonly (IndexAsset & TotalMarketAsset)[] = Array.from({ length: 25 }, (_, i) => {
  const count = 1200 - i * 40;
  const bars = generateBars({
    count,
    interval: DAY,
    start: Date.UTC(2026, 11, 5) - (count - 1) * DAY,
    volatility: 0.02,
    precision: 6,
    seed: i + 101,
  });
  const supply = 9e11 / (i + 1) ** 1.3 / bars[0]!.close;
  return {
    symbol: `SYN:${i + 1}`,
    data: bars,
    marketCap: bars.map((b) => ({ time: b.time, value: b.close * supply })),
    volume: bars.map((b) => ({
      time: b.time,
      value: (b.high - b.low + b.close * 0.01) * supply,
    })),
  };
});
const PERIODS = ['weekly', 'monthly', 'quarterly', 'yearly', 'never'] as const;

/** The total market and index charts on plain elements, wide and narrow, in three languages. */
export function TotalMarketExample() {
  const [top, setTop] = useState(10);
  const [rebalance, setRebalance] = useState<IndexRebalance>('monthly');
  const [locale, setLocale] = useState<'en' | 'fa' | 'ar'>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [log, setLog] = useState(false);
  const [custom, setCustom] = useState(false);
  const hosts = useRef<(HTMLDivElement | null)[]>([]);
  const { total, index, took } = useMemo(() => {
    const started = performance.now();
    const result = { total: totalMarket(COINS), index: indexOf(COINS, { top, rebalance }) };
    return { ...result, took: performance.now() - started };
  }, [top, rebalance]);

  useEffect(() => {
    const common = {
      theme,
      locale,
      nativeDigits: locale !== 'en',
      scale: log ? ('log' as const) : ('linear' as const),
      ...(custom
        ? {
            type: 'line' as const,
            color: '#db2777',
            volumeColor: '#0d9488',
            volumeHeight: 0.4,
            valueLabel: 'Everything',
            valueFormat: (v: number) => (v > 1e6 ? `${(v / 1e9).toFixed(0)} bn` : v.toFixed(1)),
            markers: false,
          }
        : {}),
    };
    const [wide, small, line, narrow] = hosts.current as HTMLDivElement[];
    const views = [
      ...[wide!, small!].map((el) => {
        const view = createTotalMarket(el, common);
        view.setData({ points: total });
        return view;
      }),
      ...[line!, narrow!].map((el) => {
        const view = createMarketIndex(el, common);
        view.setData(index);
        return view;
      }),
    ];
    return () => views.forEach((v) => v.destroy());
  }, [total, index, locale, theme, log, custom]);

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
        <button type="button" aria-pressed={log} onClick={() => setLog(!log)}>
          log scale
        </button>
        <button type="button" aria-pressed={custom} onClick={() => setCustom(!custom)}>
          custom look
        </button>
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={rebalance === p}
            onClick={() => setRebalance(p)}
          >
            {p}
          </button>
        ))}
        <label>
          Top {top}{' '}
          <input
            type="range"
            min={1}
            max={25}
            value={top}
            onChange={(e) => setTop(Number(e.target.value))}
          />
        </label>
      </div>
      <p data-testid="index-state">
        {index.points.length} days, {index.rebalances.length} rebalancing days, computed in{' '}
        {took.toFixed(0)} ms. Largest: {index.members[0]?.symbol}{' '}
        {index.members[0]?.weight.toFixed(1)}%.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        {box(0, 'total-market', 640, 300)}
        {box(1, 'total-market-small', 280, 300)}
        {box(2, 'market-index', 640, 260)}
        {box(3, 'market-index-small', 280, 260)}
      </div>
    </div>
  );
}
