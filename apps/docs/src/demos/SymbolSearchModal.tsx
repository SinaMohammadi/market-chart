import { useEffect, useMemo, useState } from 'react';
import { CandlestickSeries, Chart } from '@market-chart/react';
import { compareCapability, createCompare } from '@market-chart/charts';
import type { CompareController } from '@market-chart/charts';
import { symbolSearch } from '@market-chart/ui';
import { ChartInterface } from '@market-chart/ui/react';
import { useTheme } from '../site';
import { SIMULATED, SYMBOL_GROUPS, simulatedBars, simulatedSearch } from './simulated';
import { useTradingChart } from './useTradingChart';

const features = [symbolSearch({ mode: 'modal', groupOrder: ['stocks', 'crypto', 'forex'] })];

/**
 * Search dialog over a server-like async search (latency, cancellation, errors: type "error"), group tabs,
 * favorites, recents, and "Compare symbol": the chosen symbol is drawn as percent change from the first
 * visible bar, listed in the legend with a remove button. Start typing on the chart to search.
 */
export default function SymbolSearchModal() {
  const theme = useTheme();
  const [symbol, setSymbol] = useState('SYN:ETHUSDT');
  const [compare, setCompare] = useState<CompareController | null>(null);
  const extra = useMemo(
    () => ({
      symbols: {
        value: () => symbol,
        set: setSymbol,
        search: simulatedSearch,
        groups: SYMBOL_GROUPS,
      },
      // The application loads the compared symbol's bars; here they are simulated.
      ...(compare
        ? { compare: compareCapability(compare, (s: string) => simulatedBars(s, 300)) }
        : {}),
    }),
    [symbol, compare],
  );
  const { chart, setChart, ui } = useTradingChart({ features, extra });
  useEffect(() => {
    if (!chart) return;
    const created = createCompare(chart, { maxItems: 4 });
    setCompare(created);
    return () => created.destroy();
  }, [chart]);
  return (
    <>
      <p className="demo-note">
        {SIMULATED}. Click the search button, press Ctrl/⌘+K or start typing on the chart; the
        compare button adds a comparison.
      </p>
      <ChartInterface ui={ui} height={440} sidebar={false}>
        <Chart ref={setChart} theme={theme} height="100%">
          <CandlestickSeries data={simulatedBars(symbol, 300)} />
        </Chart>
      </ChartInterface>
    </>
  );
}
