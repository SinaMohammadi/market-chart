import { useMemo, useState } from 'react';
import { dominanceSnapshot, marketDominance } from '@market-chart/overview';
import { DominanceDonutView, DominanceHistoryView } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { COINS } from './simulated-dominance';

/**
 * Shares of the largest of 14 SIMULATED coins in their total market cap: over time, and on the newest day. Hover
 * either, or Tab in and use the arrow keys. Click a day to see it in the donut.
 */
export default function Dominance() {
  const theme = useTheme();
  const [top, setTop] = useState(5);
  const [lines, setLines] = useState(false);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const [time, setTime] = useState<number>();
  const data = useMemo(() => marketDominance(COINS, { top }), [top]);
  const day = useMemo(
    () => dominanceSnapshot(data, time === undefined ? {} : { time })!,
    [data, time],
  );
  const common = { theme, locale, nativeDigits: locale === 'fa' };
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Dominance">
        {[3, 5, 8].map((count) => (
          <button
            key={count}
            type="button"
            aria-pressed={top === count}
            onClick={() => setTop(count)}
          >
            Top {count}
          </button>
        ))}
        <button type="button" aria-pressed={lines} onClick={() => setLines(!lines)}>
          Lines
        </button>
        <button
          type="button"
          aria-pressed={locale === 'fa'}
          onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        >
          فارسی
        </button>
        {time !== undefined && (
          <button type="button" onClick={() => setTime(undefined)}>
            Newest day
          </button>
        )}
        <span className="demo-note">SIMULATED coins, not financial advice</span>
      </div>
      <DominanceHistoryView
        data={data}
        type={lines ? 'lines' : 'area'}
        onSelect={(item) => setTime(item.time)}
        {...common}
        height={340}
      />
      <DominanceDonutView data={day} {...common} height={260} />
    </>
  );
}
