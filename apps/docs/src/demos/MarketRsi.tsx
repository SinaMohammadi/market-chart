import { useMemo, useState } from 'react';
import { marketRsi, sentimentComparisons } from '@market-chart/overview';
import { MarketRsiGaugeView, MarketRsiScatterView } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { COINS } from './simulated-total-market';

/**
 * The RSI of each SIMULATED coin that still trades, by market cap, and their average on a gauge with earlier values. Hover a dot, or
 * Tab in: left and right follow the market cap, up and down the RSI.
 */
export default function MarketRsi() {
  const theme = useTheme();
  const [period, setPeriod] = useState(14);
  const [weighted, setWeighted] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const rsi = useMemo(
    () => marketRsi(COINS, { period, weight: weighted ? 'marketCap' : 'equal' }),
    [period, weighted],
  );
  const average = useMemo(
    () => ({ value: rsi.average, comparisons: sentimentComparisons(rsi.points) }),
    [rsi],
  );
  const common = {
    theme,
    locale,
    nativeDigits: locale === 'fa',
    rsiBounds: narrow ? NARROW : undefined,
  };
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Market RSI">
        {[7, 14, 28].map((days) => (
          <button
            key={days}
            type="button"
            aria-pressed={period === days}
            onClick={() => setPeriod(days)}
          >
            {days} days
          </button>
        ))}
        <button type="button" aria-pressed={weighted} onClick={() => setWeighted(!weighted)}>
          Average by market cap
        </button>
        <button type="button" aria-pressed={narrow} onClick={() => setNarrow(!narrow)}>
          Zones at 40 and 60
        </button>
        <button
          type="button"
          aria-pressed={locale === 'fa'}
          onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        >
          فارسی
        </button>
        <span className="demo-note">SIMULATED coins, not financial advice</span>
      </div>
      <MarketRsiScatterView data={rsi} {...common} height={380} />
      <MarketRsiGaugeView data={average} {...common} height={260} />
    </>
  );
}

const NARROW = [40, 60] as const;
