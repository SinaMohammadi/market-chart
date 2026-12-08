import { useMemo, useState } from 'react';
import { SentimentGaugeView } from '@market-chart/overview/react';
import type { SentimentGaugeProps } from '@market-chart/overview/react';
import { useTheme } from '../site';

type Band = { key: string; label: string; from: number; color: string };
const MOOD: Band[] = [
  { key: 'cold', label: 'Freezing', from: 0, color: '#3b82f6' },
  { key: 'mild', label: 'Mild', from: 35, color: '#8b5cf6' },
  { key: 'hot', label: 'On fire', from: 70, color: '#f97316' },
];
const COLORS = ['#14b8a6', '#eab308', '#ec4899', '#64748b'];
const RINGS = ['bands', 'gradient', 'progress'] as const;
const POINTERS = ['needle', 'marker', 'none'] as const;

/** Ready-made gauges for other purposes. All values are invented. */
const PRESETS: readonly (SentimentGaugeProps & { readonly title: string })[] = [
  {
    title: 'Oscillator zones',
    data: { value: 64 },
    caption: 'SYN:AAA',
    bands: [
      { key: 'oversold', label: 'Oversold', color: '#0d9488' },
      { key: 'middle', label: 'Between', from: 30, color: '#7d8290' },
      { key: 'overbought', label: 'Overbought', from: 70, color: '#dc2626' },
    ],
  },
  {
    title: 'Score from −100 to 100',
    data: { value: -35 },
    range: [-100, 100],
    ring: 'gradient',
    pointer: 'marker',
    messages: {
      'overview.sentiment.extremeFear': 'Very weak',
      'overview.sentiment.fear': 'Weak',
      'overview.sentiment.neutral': 'Balanced',
      'overview.sentiment.greed': 'Strong',
      'overview.sentiment.extremeGreed': 'Very strong',
    },
  },
  {
    title: 'Progress',
    data: { value: 0.42 },
    range: [0, 1],
    decimals: 2,
    valueFormat: (v) => `${Math.round(v * 100)}%`,
    bands: [{ key: 'used', label: 'Used', color: '#6366f1' }],
    ring: 'progress',
    pointer: 'none',
    arc: 270,
    thickness: 0.1,
    valueColor: 'band',
  },
];

/** Change every part of the sentiment gauge while it runs: bands, names, colours, ring and pointer. */
export default function CustomGauge() {
  const theme = useTheme();
  const [value, setValue] = useState(72);
  const [bands, setBands] = useState(MOOD);
  const [ring, setRing] = useState<(typeof RINGS)[number]>('bands');
  const [pointer, setPointer] = useState<(typeof POINTERS)[number]>('needle');
  const [arc, setArc] = useState(220);
  const [thickness, setThickness] = useState(0.15);
  const data = useMemo(() => ({ value }), [value]);
  const change = (index: number, patch: Partial<Band>) =>
    setBands(bands.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  /** One more or one fewer band, all equally wide. */
  const resize = (count: number) =>
    setBands(
      Array.from({ length: count }, (_, i) => ({
        ...(bands[i] ?? { key: `b${i}`, label: `Band ${i + 1}`, color: COLORS[i % 4]! }),
        from: Math.round((100 * i) / count),
      })),
    );
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Gauge">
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
        <label>
          Arc{' '}
          <input
            type="range"
            min={180}
            max={300}
            value={arc}
            onChange={(e) => setArc(Number(e.target.value))}
          />
        </label>
        <label>
          Thickness{' '}
          <input
            type="range"
            min={0.04}
            max={0.5}
            step={0.01}
            value={thickness}
            onChange={(e) => setThickness(Number(e.target.value))}
          />
        </label>
        <label>
          Ring{' '}
          <select value={ring} onChange={(e) => setRing(e.target.value as typeof ring)}>
            {RINGS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          Pointer{' '}
          <select value={pointer} onChange={(e) => setPointer(e.target.value as typeof pointer)}>
            {POINTERS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <SentimentGaugeView
        data={data}
        bands={bands}
        ring={ring}
        pointer={pointer}
        arc={arc}
        thickness={thickness}
        theme={theme}
        height={280}
        ariaLabel="Custom gauge"
      />
      <div className="demo-toolbar" role="group" aria-label="Bands">
        {bands.map((band, i) => (
          <span key={band.key}>
            <input
              type="color"
              aria-label={`Colour of band ${i + 1}`}
              value={band.color}
              onChange={(e) => change(i, { color: e.target.value })}
            />{' '}
            <input
              type="text"
              size={10}
              aria-label={`Name of band ${i + 1}`}
              value={band.label}
              onChange={(e) => change(i, { label: e.target.value })}
            />
          </span>
        ))}
        <button type="button" disabled={bands.length >= 7} onClick={() => resize(bands.length + 1)}>
          Add a band
        </button>
        <button type="button" disabled={bands.length <= 1} onClick={() => resize(bands.length - 1)}>
          Remove a band
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {PRESETS.map(({ title, ...props }) => (
          <div key={title} style={{ flex: '1 1 200px' }}>
            <strong>{title}</strong>
            <SentimentGaugeView {...props} theme={theme} height={180} ariaLabel={title} />
          </div>
        ))}
      </div>
    </>
  );
}
