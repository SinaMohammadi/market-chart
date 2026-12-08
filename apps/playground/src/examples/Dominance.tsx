import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createDominanceDonut,
  createDominanceHistory,
  dominanceSnapshot,
  marketDominance,
} from '@market-chart/overview';
import type { DominanceAsset } from '@market-chart/overview';
import { DAY, generateBars } from '@market-chart/testing';

// SIMULATED market caps: independent seeded random walks, not real assets. Each is listed 30 days after the one before.
const COINS: readonly DominanceAsset[] = Array.from({ length: 30 }, (_, i) => {
  const count = 1200 - i * 30;
  const bars = generateBars({
    count,
    interval: DAY,
    start: Date.UTC(2026, 11, 5) - (count - 1) * DAY,
    volatility: 0.015,
    precision: 6,
    seed: i + 1,
  });
  const scale = 9e11 / (i + 1) ** 1.4 / bars[0]!.close;
  return {
    symbol: `SYN:${i + 1}`,
    name: `Coin ${i + 1}`,
    marketCap: bars.map((b) => ({ time: b.time, value: b.close * scale })),
  };
});

/** The dominance views on plain elements, wide and narrow, in three languages. */
export function DominanceExample() {
  const [top, setTop] = useState(5);
  const [locale, setLocale] = useState<'en' | 'fa' | 'ar'>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [lines, setLines] = useState(false);
  const [custom, setCustom] = useState(false);
  const [log, setLog] = useState('');
  const hosts = useRef<(HTMLDivElement | null)[]>([]);
  const { data, took } = useMemo(() => {
    const started = performance.now();
    const result = marketDominance(COINS, { top });
    return { data: result, took: performance.now() - started };
  }, [top]);

  useEffect(() => {
    const common = {
      theme,
      locale,
      nativeDigits: locale !== 'en',
      ...(custom
        ? {
            colors: ['#7c3aed', '#0d9488', '#db2777'],
            othersColor: '#b45309',
            othersLabel: 'Everything else',
            decimals: 2,
          }
        : {}),
    };
    const [wide, small, donut, pie, tiny] = hosts.current as HTMLDivElement[];
    const histories = [wide!, small!].map((el) =>
      createDominanceHistory(el, { ...common, type: lines ? 'lines' : 'area' }),
    );
    const donuts = [
      createDominanceDonut(donut!, {
        ...common,
        ...(custom
          ? { hole: 0.8, gap: 6, startAngle: 90, centerText: 'SYN', centerCaption: 'All' }
          : {}),
      }),
      createDominanceDonut(pie!, { ...common, hole: 0 }),
      createDominanceDonut(tiny!, { ...common, legend: false }),
    ];
    const day = dominanceSnapshot(data);
    for (const h of histories) {
      h.setData(data);
      h.on('select', ({ item }) => setLog(new Date(item.time).toISOString().slice(0, 10)));
    }
    for (const d of donuts) {
      if (day) d.setData(day);
      d.on('select', ({ item }) => setLog(`${item.symbol || 'others'} ${item.share.toFixed(1)}%`));
    }
    return () => [...histories, ...donuts].forEach((v) => v.destroy());
  }, [data, locale, theme, lines, custom]);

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
        <button type="button" aria-pressed={lines} onClick={() => setLines(!lines)}>
          lines
        </button>
        <button type="button" aria-pressed={custom} onClick={() => setCustom(!custom)}>
          custom look
        </button>
        <label>
          Top {top}{' '}
          <input
            type="range"
            min={1}
            max={20}
            value={top}
            onChange={(e) => setTop(Number(e.target.value))}
          />
        </label>
        <span data-testid="dominance-log">
          {log || 'Click a day or a slice.'} {data.points.length} days, computed in{' '}
          {took.toFixed(0)} ms.
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        {box(0, 'dominance-history', 700, 320)}
        {box(1, 'dominance-history-small', 300, 320)}
        {box(2, 'dominance-donut', 480, 260)}
        {box(3, 'dominance-pie', 240, 360)}
        {box(4, 'dominance-tiny', 90, 90)}
      </div>
    </div>
  );
}
