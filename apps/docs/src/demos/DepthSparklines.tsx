import { useEffect, useState } from 'react';
import type { SparklineHover } from '@market-chart/overview';
import { DepthChartView, Sparkline } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { SIMULATED_STOCKS, lastChange, simulatedBook } from './simulated-market';

// The last 30 days per row, made once: the table re-renders every second for the depth chart.
const WATCHLIST = SIMULATED_STOCKS.slice(0, 6).map((s) => ({ ...s, recent: s.bars.slice(-30) }));

/**
 * A SIMULATED order book as a depth chart (it changes every second) and a watchlist with a sparkline per row.
 * Scrubbing a sparkline shows that day's close and change in its row; the depth chart gives each level's size
 * and cumulative total on hover or with the arrow keys.
 */
export default function DepthSparklines() {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const [scrub, setScrub] = useState<{ symbol: string; point: SparklineHover } | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setStep((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const book = simulatedBook(100 + Math.sin(step / 4) * 0.4, step);
  return (
    <div className="demo-columns">
      <DepthChartView book={book} theme={theme} height={300} range={0.012} />
      <table className="demo-table">
        <caption>Watchlist (SIMULATED) · hover a sparkline</caption>
        <thead>
          <tr>
            <th scope="col">Symbol</th>
            <th scope="col">Close</th>
            <th scope="col">Change</th>
            <th scope="col">30 days</th>
          </tr>
        </thead>
        <tbody>
          {WATCHLIST.map((s) => {
            const bars = s.recent;
            const point = scrub?.symbol === s.symbol ? scrub.point : null;
            const close = point ? point.value : bars[bars.length - 1]!.close;
            // While scrubbing: change since the first day shown; otherwise the last day's change.
            const change = point ? (point.changePercent ?? 0) : lastChange(s.bars);
            return (
              <tr key={s.symbol} data-scrubbing={point ? true : undefined}>
                <th scope="row">{s.symbol}</th>
                <td>{close.toFixed(2)}</td>
                <td data-trend={change >= 0 ? 'up' : 'down'}>
                  {change >= 0 ? '+' : ''}
                  {change.toFixed(2)}%
                </td>
                <td>
                  <Sparkline
                    data={bars}
                    label={s.symbol}
                    theme={theme}
                    width={120}
                    height={28}
                    curve="smooth"
                    colorMode="baseline"
                    markers={['last']}
                    onHover={(p) => setScrub(p ? { symbol: s.symbol, point: p } : null)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
