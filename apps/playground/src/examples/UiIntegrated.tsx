import { useEffect, useMemo, useState } from 'react';
import { Chart, ChartProvider } from '@market-chart/react';
import { createSyntheticDatafeed, datafeedSession } from '@market-chart/datafeed';
import { createSymbolDrawings } from '@market-chart/drawing-tools';
import type { SymbolDrawings } from '@market-chart/drawing-tools';
import { DatafeedSeries } from '@market-chart/datafeed/react';
import type { DatafeedState } from '@market-chart/datafeed/react';
import {
  ChartPersistence,
  createLocalStorage,
  defaultSeriesResolver,
  indicatorsProvider,
  valueProvider,
} from '@market-chart/persistence';
import type { SaveStatus } from '@market-chart/persistence';
import { UiPreferencesStore, uiPreferencesProvider, validateUiPreferences } from '@market-chart/ui';
import type { UiPreferences } from '@market-chart/ui';
import { ChartInterface } from '@market-chart/ui/react';
import { useDemoChart } from './ui-common';

const SYMBOLS = ['SYN:BTCUSD', 'SYN:ETHUSD', 'SYN:EXAMPLE', 'SYN:EURUSD'];
const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1D'];

/**
 * Demo 9: everything together. A synthetic datafeed (symbol and timeframe from the header), indicators and
 * drawings, the context menu, settings, and one layout saved to localStorage: chart view, indicators, drawings
 * and interface preferences (language, toolbars, menus) through `ChartPersistence` providers. Each symbol keeps
 * its own drawings (`SymbolDrawings`).
 */
export function UiIntegratedExample() {
  return (
    <ChartProvider locale="en">
      <Inner />
    </ChartProvider>
  );
}

function Inner() {
  const datafeed = useMemo(() => createSyntheticDatafeed({ latencyMs: 120 }), []);
  const preferences = useMemo(
    () =>
      new UiPreferencesStore({
        storage: createLocalStorage<UiPreferences>({
          prefix: 'market-chart:playground:',
          validate: validateUiPreferences,
        }),
        id: 'ui-integrated-preferences',
      }),
    [],
  );
  const [symbol, setSymbol] = useState(SYMBOLS[0]!);
  const [timeframe, setTimeframe] = useState('1h');
  const [feed, setFeed] = useState<DatafeedState | null>(null);
  const [persistence, setPersistence] = useState<ChartPersistence | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const extra = useMemo(
    () => ({
      symbol: {
        value: () => symbol,
        options: () => SYMBOLS.map((s) => ({ value: s, label: s })),
        set: setSymbol,
      },
      timeframe: { value: () => timeframe, options: TIMEFRAMES, set: setTimeframe },
      ...(persistence ? { saveLayout: () => persistence.save() } : {}),
      // The symbol's trading session: VWAP and pivots use its days, and the time-axis menu offers
      // session breaks and shading (in the time zone chosen under Settings > Language).
      ...(feed?.controller ? { session: datafeedSession(feed.controller) } : {}),
      alerts: {
        create: ({ price }: { price: number }) =>
          demo.ui?.notify(`Alert created at ${price.toFixed(2)} (demo: no backend)`),
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [symbol, timeframe, persistence, feed?.controller],
  );
  const demo = useDemoChart({ preferences, extra });
  // Drawings per symbol: switching the symbol stores this one's drawings and shows the next one's.
  const [symbolDrawings, setSymbolDrawings] = useState<SymbolDrawings | null>(null);
  useEffect(() => {
    if (!demo.drawings) return;
    const store = createSymbolDrawings(demo.drawings);
    setSymbolDrawings(store);
    return () => {
      store.destroy();
      setSymbolDrawings(null);
    };
  }, [demo.drawings]);
  useEffect(() => symbolDrawings?.setSymbol(symbol), [symbolDrawings, symbol]);

  useEffect(() => {
    const { chart, indicators } = demo;
    const store = symbolDrawings;
    if (!chart || !indicators || !store || !feed?.series) return;
    const series = feed.series;
    const p = new ChartPersistence({
      chart,
      storage: createLocalStorage({ prefix: 'market-chart:playground:' }),
      id: 'ui-integrated-layout',
      debounceMs: 800,
      conflict: 'overwrite',
      getContext: () => ({ symbol, interval: timeframe }),
      providers: {
        indicators: indicatorsProvider(indicators, defaultSeriesResolver(chart)),
        drawings: valueProvider(
          () => store.snapshot(),
          (data) => store.load(data),
          (onChange) => store.on('change', onChange),
        ),
        ui: uiPreferencesProvider(preferences),
      },
    });
    const off = p.on('status', (e) => setStatus(e.status));
    void p.load().then((found) => {
      if (!found && indicators.list().length === 0)
        indicators.add('ema', series, { params: { length: 21 } });
    });
    setPersistence(p);
    return () => {
      off();
      p.destroy();
      setPersistence(null);
    };
    // The layout follows the chart and its main series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo.chart, demo.indicators, symbolDrawings, feed?.series, preferences]);

  return (
    <>
      <p className="desc">
        Layout {status}. Change language, toolbars or the sidebar in Settings, add indicators and
        drawings, then reload the page: everything comes back. Symbol and timeframe are header
        selects backed by the datafeed; each symbol keeps its own drawings.
      </p>
      <ChartInterface ui={demo.ui} height={600}>
        <Chart ref={demo.setChart} height="100%">
          <DatafeedSeries
            datafeed={datafeed}
            symbol={symbol}
            interval={timeframe}
            onStateChange={setFeed}
          />
        </Chart>
      </ChartInterface>
    </>
  );
}
