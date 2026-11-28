import { useMemo, useState } from 'react';
import {
  CorrelationMatrixView,
  HeatMapGridView,
  MarketMapView,
} from '@market-chart/overview/react';
import type { MarketMapNode } from '@market-chart/overview';
import { useTheme } from '../site';
import { SIMULATED_STOCKS, heatMapItems, marketMapItems } from './simulated-market';

const VIEWS = ['market map', 'heat map', 'sectors', 'correlation'] as const;
const PERIODS = { '1 day': 1, '1 week': 5, '1 month': 21 } as const;

/**
 * Market overview views of a SIMULATED market: the market map (sized by synthetic market cap, grouped by
 * sector; click a sector header to open it, Escape to go back), a heat map grid of symbols or sectors, and
 * the correlation of daily returns. Switch to Persian to see the right-to-left layout and Persian digits.
 */
export default function MarketOverview() {
  const theme = useTheme();
  const [view, setView] = useState<(typeof VIEWS)[number]>('market map');
  const [period, setPeriod] = useState<keyof typeof PERIODS>('1 day');
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const [selected, setSelected] = useState('');
  const back = PERIODS[period];
  const mapItems = useMemo(() => marketMapItems(back), [back]);
  const gridItems = useMemo(() => heatMapItems(back), [back]);
  const series = useMemo(
    () =>
      SIMULATED_STOCKS.filter((_, i) => i % 6 < 2)
        .slice(0, 10)
        .map((s) => ({ symbol: s.symbol.slice(4), data: s.bars })),
    [],
  );
  const common = {
    theme,
    locale,
    nativeDigits: locale === 'fa',
    height: 420,
    colorScale: { range: back === 1 ? 3 : back === 5 ? 6 : 12 },
  };
  const onSelect = (node: MarketMapNode | { type: string }) => {
    if ('item' in node && node.type === 'item') setSelected(node.item.symbol);
  };
  return (
    <>
      <div className="demo-toolbar" role="group" aria-label="View">
        {VIEWS.map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
        <select
          aria-label="Period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as keyof typeof PERIODS)}
        >
          {Object.keys(PERIODS).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <button
          type="button"
          aria-pressed={locale === 'fa'}
          onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        >
          فارسی
        </button>
        <span className="demo-note">
          SIMULATED market{selected ? ` · selected ${selected}` : ''}
        </span>
      </div>
      {view === 'market map' ? (
        <MarketMapView
          data={mapItems}
          sizeLabel="Market cap (synthetic)"
          onSelect={onSelect}
          {...common}
        />
      ) : view === 'heat map' || view === 'sectors' ? (
        <HeatMapGridView
          key={view}
          data={gridItems}
          mode={view === 'sectors' ? 'groups' : 'symbols'}
          sort="change"
          onSelect={onSelect}
          {...common}
        />
      ) : (
        <CorrelationMatrixView
          series={series}
          correlation={{ returns: 'log', window: 120 }}
          theme={theme}
          locale={locale}
          nativeDigits={locale === 'fa'}
          height={420}
        />
      )}
    </>
  );
}
