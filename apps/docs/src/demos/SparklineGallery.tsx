import { useState } from 'react';
import { Sparkline } from '@market-chart/overview/react';
import type { SparklineHover, SparklineOptions } from '@market-chart/overview';
import { useTheme } from '../site';
import { SIMULATED_STOCKS } from './simulated-market';

const STYLES: readonly { title: string; options: Partial<SparklineOptions> }[] = [
  {
    title: 'Smooth area',
    options: { curve: 'smooth', markers: ['high', 'low', 'last'], markerLabels: true },
  },
  { title: 'Split at the first value', options: { curve: 'smooth', colorMode: 'baseline' } },
  { title: 'Step line', options: { curve: 'step', fill: false, markers: ['first', 'last'] } },
  { title: 'Mini candles', options: { type: 'candles', markers: [] } },
  { title: 'Columns', options: { type: 'columns', markers: [] } },
  { title: 'Win / loss', options: { type: 'winloss', markers: [] } },
];

/**
 * Sparkline styles on SIMULATED daily bars. Hover (or tab in and use the arrow keys) to scrub: a crosshair,
 * a floating tooltip with date, price, change, OHLC and volume, the value in the corner, and everything after
 * the point dimmed.
 */
export default function SparklineGallery() {
  const theme = useTheme();
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const [hovered, setHovered] = useState<{ title: string; point: SparklineHover } | null>(null);
  const bars = SIMULATED_STOCKS[3]!.bars.slice(-40);
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Options">
        <button
          type="button"
          aria-pressed={locale === 'fa'}
          onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        >
          فارسی
        </button>
        <span className="demo-note" aria-live="polite">
          {hovered
            ? `${hovered.title}: ${hovered.point.value.toFixed(2)} (${hovered.point.change >= 0 ? '+' : ''}${hovered.point.change.toFixed(2)})`
            : 'SIMULATED bars · hover a sparkline'}
        </span>
      </div>
      <div className="demo-sparklines">
        {STYLES.map(({ title, options }) => (
          <figure key={title}>
            <Sparkline
              data={bars}
              label={`${SIMULATED_STOCKS[3]!.symbol}, ${title}`}
              theme={theme}
              locale={locale}
              nativeDigits={locale === 'fa'}
              width={240}
              height={64}
              valueLabel
              focusable
              animate
              onHover={(point) => setHovered(point ? { title, point } : null)}
              {...options}
            />
            <figcaption>{title}</figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}
