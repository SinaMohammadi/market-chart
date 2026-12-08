import { useMemo, useState } from 'react';
import { indexOf, totalMarket } from '@market-chart/overview';
import { MarketIndexView, TotalMarketView } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { COINS } from './simulated-total-market';

const TOTAL = { points: totalMarket(COINS) };

/**
 * The market cap and volume of 40 SIMULATED coins together, and an index of the largest of them with its
 * rebalancing days and weights. Hover either chart, or Tab in and use the arrow keys.
 */
export default function TotalMarket() {
  const theme = useTheme();
  const [top, setTop] = useState(10);
  const [rebalance, setRebalance] = useState<'monthly' | 'quarterly' | 'never'>('monthly');
  const [limited, setLimited] = useState(false);
  const [log, setLog] = useState(false);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const index = useMemo(
    () => indexOf(COINS, { top, rebalance, maxWeight: limited ? 20 : 100 }),
    [top, rebalance, limited],
  );
  const common = {
    theme,
    locale,
    nativeDigits: locale === 'fa',
    scale: log ? ('log' as const) : ('linear' as const),
  };
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Total market">
        {[5, 10, 25].map((count) => (
          <button
            key={count}
            type="button"
            aria-pressed={top === count}
            onClick={() => setTop(count)}
          >
            Top {count}
          </button>
        ))}
        <select
          aria-label="Rebalancing"
          value={rebalance}
          onChange={(e) => setRebalance(e.target.value as typeof rebalance)}
        >
          <option value="monthly">Rebalanced monthly</option>
          <option value="quarterly">Rebalanced quarterly</option>
          <option value="never">Never rebalanced</option>
        </select>
        <button type="button" aria-pressed={limited} onClick={() => setLimited(!limited)}>
          At most 20% each
        </button>
        <button type="button" aria-pressed={log} onClick={() => setLog(!log)}>
          Log scale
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
      <TotalMarketView data={TOTAL} {...common} height={320} />
      <MarketIndexView data={index} {...common} height={280} />
      <p className="demo-note">
        Newest weights: {index.members.map((m) => `${m.symbol} ${m.weight.toFixed(1)}%`).join(', ')}
        . For display and analysis only, not a licensed or administered benchmark.
      </p>
    </>
  );
}
