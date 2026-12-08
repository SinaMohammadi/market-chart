import { useMemo, useState } from 'react';
import {
  altcoinSeasonIndex,
  altcoinSeasonReturns,
  sentimentComparisons,
} from '@market-chart/overview';
import {
  AltcoinSeasonBarsView,
  AltcoinSeasonHistoryView,
  AltcoinSeasonScaleView,
} from '@market-chart/overview/react';
import { useTheme } from '../site';
import { ASSETS, BENCHMARK, STABLECOINS } from './simulated-altcoins';

const DAYS = { en: 'days', fa: 'روز' };

/**
 * The altcoin season index of 60 SIMULATED coins against an invented benchmark: its newest value on the scale,
 * the change of each coin against the benchmark, and the index over time. Hover any of them, or Tab in and use
 * the arrow keys.
 */
export default function AltcoinSeason() {
  const theme = useTheme();
  const [windowDays, setWindowDays] = useState(90);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const [fromBenchmark, setFromBenchmark] = useState(false);
  const { history, scale, latest } = useMemo(() => {
    const options = { windowDays, topN: 50, exclude: STABLECOINS };
    const index = altcoinSeasonIndex(ASSETS, BENCHMARK, options);
    const newest = altcoinSeasonReturns(ASSETS, BENCHMARK, options)!;
    return {
      history: index,
      scale: { ...newest, comparisons: sentimentComparisons(index) },
      latest: newest,
    };
  }, [windowDays]);
  const common = { theme, locale, nativeDigits: locale === 'fa' };
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Window">
        {[30, 90, 180].map((days) => (
          <button
            key={days}
            type="button"
            aria-pressed={windowDays === days}
            onClick={() => setWindowDays(days)}
          >
            <bdi>
              {new Intl.NumberFormat(locale).format(days)} {DAYS[locale]}
            </bdi>
          </button>
        ))}
        <button
          type="button"
          aria-pressed={fromBenchmark}
          onClick={() => setFromBenchmark(!fromBenchmark)}
        >
          Bars from the benchmark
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
      <AltcoinSeasonScaleView data={scale} {...common} height={190} />
      <AltcoinSeasonBarsView
        data={latest}
        benchmarkLabel={BENCHMARK.symbol}
        baseline={fromBenchmark ? 'benchmark' : 'zero'}
        {...common}
        height={300}
      />
      <AltcoinSeasonHistoryView points={history} {...common} height={300} />
    </>
  );
}
