import { useEffect, useRef, useState } from 'react';
import {
  createSentimentGauge,
  createSentimentHistory,
  sentimentComparisons,
  sentimentIndex,
} from '@market-chart/overview';
import type { SentimentGauge } from '@market-chart/overview';
import { DAY, createRandom, generateBars } from '@market-chart/testing';

// SIMULATED measures: seeded random walks that drift back to 0. They measure no market.
const measure = (seed: number) => {
  const random = createRandom(seed);
  let value = 0;
  return Array.from({ length: 800 }, (_, i) => {
    value += value * -0.03 + random() - 0.5;
    return { time: Date.UTC(2024, 8, 27) + i * DAY, value };
  });
};
const HISTORY = sentimentIndex([
  { key: 'volatility', data: measure(5), weight: 2, invert: true },
  { key: 'momentum', data: measure(6), weight: 3 },
  { key: 'volume', data: measure(7) },
]);
const COMPARISONS = sentimentComparisons(HISTORY);
const ZONES = [
  { key: 'low', label: 'Low', color: '#3b82f6' },
  { key: 'middle', label: 'Middle', from: 30, color: '#8b5cf6' },
  { key: 'high', label: 'High', from: 70, color: '#f97316' },
];
const PRICE = generateBars({
  count: 800,
  interval: DAY,
  start: Date.UTC(2024, 8, 27),
  volatility: 0.02,
  seed: 6,
});

/** A composite index on gauges on plain elements: wide, narrow and small, in three languages. */
export function SentimentExample() {
  const [custom, setCustom] = useState(false);
  const [locale, setLocale] = useState<'en' | 'fa' | 'ar'>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [value, setValue] = useState(Math.round(HISTORY.at(-1)!.value));
  const [log, setLog] = useState('');
  const wide = useRef<HTMLDivElement>(null);
  const narrow = useRef<HTMLDivElement>(null);
  const small = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const smallHistory = useRef<HTMLDivElement>(null);
  const [gauges, setGauges] = useState<readonly SentimentGauge[]>([]);
  useEffect(() => {
    const created = [wide, narrow, small].map((ref) =>
      createSentimentGauge(ref.current!, { theme, locale, nativeDigits: locale !== 'en' }),
    );
    for (const g of created)
      g.on('select', ({ item }) => setLog(`${item.key}: ${item.value.toFixed(1)} (${item.band})`));
    setGauges(created);
    const histories = [history, smallHistory].map((ref) =>
      createSentimentHistory(ref.current!, { theme, locale, nativeDigits: locale !== 'en' }),
    );
    for (const h of histories) {
      h.setData({ points: HISTORY, price: PRICE });
      h.on('period', ({ period }) => setLog(`period ${period}`));
      h.on('select', ({ item }) => setLog(`${new Date(item.time).toISOString()}: ${item.band}`));
    }
    return () => [...created, ...histories].forEach((v) => v.destroy());
  }, [locale, theme]);
  // The same views with other bands, or back to the defaults.
  useEffect(() => {
    for (const g of gauges)
      g.applyOptions(
        custom
          ? { bands: ZONES, ring: 'gradient', pointer: 'marker', arc: 260, caption: 'SYN:AAA' }
          : {
              bands: undefined,
              ring: undefined,
              pointer: undefined,
              arc: undefined,
              caption: undefined,
            },
      );
  }, [gauges, custom]);
  useEffect(() => {
    const time = HISTORY.at(-1)!.time;
    gauges.forEach((g, i) =>
      g.setData(i === 2 ? { value, time } : { value, time, comparisons: COMPARISONS }),
    );
  }, [gauges, value]);
  const box = (width: number, height: number) => ({ width, height, border: '1px solid #2a2e39' });
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8, alignItems: 'center' }}>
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
          Value{' '}
          <input
            type="range"
            min={0}
            max={100}
            value={value}
            onChange={(e) => setValue(Number(e.target.value))}
          />
        </label>
        <span data-testid="sentiment-log">{log || 'Click or use the keyboard on a gauge.'}</span>
      </div>
      <p data-testid="sentiment-scores">
        Latest index {HISTORY.at(-1)!.value.toFixed(1)}:{' '}
        {HISTORY.at(-1)!
          .scores.map((s) => `${s.key} ${s.score.toFixed(1)} × ${(s.weight * 100).toFixed(1)}%`)
          .join(', ')}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
        <div ref={wide} style={box(600, 280)} data-testid="gauge-wide" />
        <div ref={narrow} style={box(280, 360)} data-testid="gauge-narrow" />
        <div ref={small} style={box(140, 90)} data-testid="gauge-small" />
        <div ref={history} style={box(760, 340)} data-testid="history" />
        <div ref={smallHistory} style={box(280, 240)} data-testid="history-small" />
      </div>
    </div>
  );
}
