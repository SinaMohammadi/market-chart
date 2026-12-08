import { useEffect, useMemo, useRef, useState } from 'react';
import {
  altcoinSeasonIndex,
  altcoinSeasonReturns,
  createAltcoinSeasonBars,
  createAltcoinSeasonHistory,
  createAltcoinSeasonScale,
  sentimentComparisons,
} from '@market-chart/overview';
import type { SeasonAsset } from '@market-chart/overview';
import { DAY, generateBars } from '@market-chart/testing';

// SIMULATED coins: independent seeded random walks, not real assets. Each is listed 10 days after the one before.
const coin = (symbol: string, seed: number, age = 800): SeasonAsset => ({
  symbol,
  data: generateBars({
    count: age,
    interval: DAY,
    start: Date.UTC(2026, 11, 5) - (age - 1) * DAY,
    volatility: 0.03,
    precision: 6,
    seed,
  }),
});
const BENCHMARK = coin('SYN:BASE', 1);
const COINS = Array.from({ length: 70 }, (_, i) => coin(`SYN:${i + 1}`, i + 2, 800 - i * 10));
const CUSTOM_BANDS = [
  { key: 'few', label: 'Few', color: '#0d9488' },
  { key: 'half', label: 'About half', color: '#7d8290' },
  { key: 'most', label: 'Most', color: '#7c3aed' },
];

/** The altcoin season views on plain elements, wide and narrow, in three languages. */
export function AltcoinSeasonExample() {
  const [topN, setTopN] = useState(50);
  const [windowDays, setWindowDays] = useState(90);
  const [locale, setLocale] = useState<'en' | 'fa' | 'ar'>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [custom, setCustom] = useState(false);
  const [log, setLog] = useState('');
  const hosts = useRef<(HTMLDivElement | null)[]>([]);
  const { index, latest, took } = useMemo(() => {
    const started = performance.now();
    const options = { topN, windowDays };
    return {
      index: altcoinSeasonIndex(COINS, BENCHMARK, options),
      latest: altcoinSeasonReturns(COINS, BENCHMARK, options),
      took: performance.now() - started,
    };
  }, [topN, windowDays]);

  useEffect(() => {
    const common = { theme, locale, nativeDigits: locale !== 'en' };
    const bands = custom ? CUSTOM_BANDS : undefined;
    const [wide, narrow, bars, smallBars, history] = hosts.current as HTMLDivElement[];
    const scales = [wide!, narrow!].map((el) =>
      createAltcoinSeasonScale(el, {
        ...common,
        bands,
        ...(custom ? { ring: 'gradient', pointer: 'needle', caption: 'SYN' } : {}),
      }),
    );
    const charts = [bars!, smallBars!].map((el) =>
      createAltcoinSeasonBars(el, {
        ...common,
        ...(custom
          ? {
              beatColor: '#7c3aed',
              lagColor: '#0d9488',
              baseline: 'benchmark',
              order: 'worst',
              maxChange: 60,
            }
          : {}),
      }),
    );
    const line = createAltcoinSeasonHistory(history!, { ...common, bands });
    for (const s of scales)
      s.setData({
        value: latest?.value ?? null,
        ...(latest ? { time: latest.time } : {}),
        comparisons: sentimentComparisons(index),
      });
    // The narrow chart shows five of them, with their symbols.
    charts.forEach((c, i) => {
      if (latest) c.setData(i ? { ...latest, assets: latest.assets.slice(0, 5) } : latest);
      c.on('select', ({ item }) => setLog(`${item.symbol} ${item.change.toFixed(1)}%`));
    });
    line.setData({ points: index });
    return () => [...scales, ...charts, line].forEach((v) => v.destroy());
  }, [index, latest, locale, theme, custom]);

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
        <button type="button" aria-pressed={custom} onClick={() => setCustom(!custom)}>
          custom look
        </button>
        <label>
          Top {topN}{' '}
          <input
            type="range"
            min={5}
            max={70}
            value={topN}
            onChange={(e) => setTopN(Number(e.target.value))}
          />
        </label>
        <label>
          {windowDays} days{' '}
          <input
            type="range"
            min={1}
            max={365}
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
          />
        </label>
        <span data-testid="season-log">{log || 'Click a bar.'}</span>
      </div>
      <p data-testid="season-latest">
        {latest
          ? `${latest.value.toFixed(1)} (${latest.season}): ${latest.beating} of ${latest.compared} beat ${latest.benchmarkChange.toFixed(1)}%. ${index.length} days, computed in ${took.toFixed(0)} ms.`
          : 'No value'}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        {box(0, 'season-scale', 640, 180)}
        {box(1, 'season-scale-small', 280, 240)}
        {box(2, 'season-bars', 640, 280)}
        {box(3, 'season-bars-small', 360, 240)}
        {box(4, 'season-history', 640, 280)}
      </div>
    </div>
  );
}
