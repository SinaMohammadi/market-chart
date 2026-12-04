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
/** Bars back for the market map, and the heat map's `period` (undefined: `change`, the 1-day value). */
const PERIODS = {
  '1 day': { back: 1, period: undefined },
  '1 week': { back: 5, period: '1W' },
  '1 month': { back: 21, period: '1M' },
} as const;
const ORDERS = ['input', 'cluster', 'alphabetical'] as const;

/**
 * Market overview views of a SIMULATED market. Hover any tile or cell for its card (price, change, share of
 * its sector, recent values; sector breadth, best and worst; correlation strength), hover the colour legend to
 * light the tiles near a value, click a sector header to zoom in (Escape zooms out). Switch to Persian to see
 * the right-to-left layout and Persian digits.
 */
export default function MarketOverview() {
  const theme = useTheme();
  const [view, setView] = useState<(typeof VIEWS)[number]>('market map');
  const [period, setPeriod] = useState<keyof typeof PERIODS>('1 day');
  const [order, setOrder] = useState<(typeof ORDERS)[number]>('cluster');
  const [circles, setCircles] = useState(false);
  const [locale, setLocale] = useState<'en' | 'fa'>('en');
  const [selected, setSelected] = useState('');
  const { back, period: heatPeriod } = PERIODS[period];
  const mapItems = useMemo(() => marketMapItems(back), [back]);
  const gridItems = useMemo(() => heatMapItems(), []);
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
    height: 440,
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
        {view === 'correlation' ? (
          <>
            <select
              aria-label="Order"
              value={order}
              onChange={(e) => setOrder(e.target.value as (typeof ORDERS)[number])}
            >
              {ORDERS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <button type="button" aria-pressed={circles} onClick={() => setCircles(!circles)}>
              circles
            </button>
          </>
        ) : (
          <select
            aria-label="Period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as keyof typeof PERIODS)}
          >
            {Object.keys(PERIODS).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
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
          changeLabel="1D"
          period={heatPeriod ?? '1D'}
          onSelect={onSelect}
          {...common}
        />
      ) : (
        <CorrelationMatrixView
          series={series}
          correlation={{ returns: 'log', window: 120 }}
          order={order}
          cellShape={circles ? 'circle' : 'square'}
          theme={theme}
          locale={locale}
          nativeDigits={locale === 'fa'}
          height={440}
        />
      )}
    </>
  );
}
