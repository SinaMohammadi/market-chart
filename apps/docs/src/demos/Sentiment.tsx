import { useMemo, useState } from 'react';
import { sentimentComparisons, sentimentIndex } from '@market-chart/overview';
import { SentimentGaugeView, SentimentHistoryView } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { BARS, COMPONENTS } from './simulated-sentiment';

const INDEX = sentimentIndex(COMPONENTS);
const NAMES: Record<string, { en: string; fa: string }> = {
  volatility: { en: 'Volatility (inverted)', fa: 'نوسان (معکوس)' },
  momentum: { en: 'Momentum', fa: 'شتاب قیمت' },
  volume: { en: 'Volume on rising days', fa: 'حجم روزهای صعودی' },
  dominance: { en: 'Dominance (inverted)', fa: 'تسلط (معکوس)' },
};
const HEADERS = {
  en: ['Component', 'Weight', 'Score'],
  fa: ['مؤلفه', 'وزن', 'امتیاز'],
};

/**
 * A sentiment index computed from four SIMULATED measures, on the gauge, with each measure's score. Hover a
 * comparison for its card and its place on the scale, or Tab in and use the arrow keys; step through the days
 * to see the needle move. Below it, the index over time with the invented price on a second scale.
 */
export default function Sentiment() {
  const theme = useTheme();
  const [back, setBack] = useState(0);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const history = useMemo(() => INDEX.slice(0, INDEX.length - back), [back]);
  const data = useMemo(
    () => ({ ...history.at(-1)!, comparisons: sentimentComparisons(history) }),
    [history],
  );
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="Day">
        <button type="button" onClick={() => setBack(Math.min(365, back + 15))}>
          15 days earlier
        </button>
        <button type="button" disabled={back === 0} onClick={() => setBack(Math.max(0, back - 15))}>
          15 days later
        </button>
        <button
          type="button"
          aria-pressed={locale === 'fa'}
          onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        >
          فارسی
        </button>
        <span className="demo-note">SIMULATED market, not financial advice</span>
      </div>
      <SentimentGaugeView
        data={data}
        theme={theme}
        locale={locale}
        nativeDigits={locale === 'fa'}
        height={280}
      />
      <table className="demo-table" lang={locale} dir={locale === 'fa' ? 'rtl' : 'ltr'}>
        <thead>
          <tr>
            {HEADERS[locale].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.scores.map((s) => (
            <tr key={s.key}>
              <th scope="row">{NAMES[s.key]![locale]}</th>
              <td>{percent.format(s.weight)}</td>
              <td>{number.format(s.score)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SentimentHistoryView
        points={history}
        price={BARS}
        theme={theme}
        locale={locale}
        nativeDigits={locale === 'fa'}
        height={340}
      />
    </>
  );
}
