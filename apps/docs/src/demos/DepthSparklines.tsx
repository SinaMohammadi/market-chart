import { useEffect, useState } from 'react';
import { DepthChartView, Sparkline } from '@market-chart/overview/react';
import { useTheme } from '../site';
import { SIMULATED_STOCKS, lastChange, simulatedBook } from './simulated-market';

const WATCHLIST = SIMULATED_STOCKS.slice(0, 6);

/**
 * A SIMULATED order book as a depth chart (it changes every second) and a watchlist with a sparkline per row.
 * Hover or use the arrow keys on the depth chart for each level's size and cumulative total.
 */
export default function DepthSparklines() {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const book = simulatedBook(100 + Math.sin(step / 4) * 0.4, step);
  return (
    <div className="demo-columns">
      <DepthChartView book={book} theme={theme} height={300} range={0.012} />
      <table className="demo-table">
        <caption>Watchlist (SIMULATED)</caption>
        <thead>
          <tr>
            <th scope="col">Symbol</th>
            <th scope="col">Last</th>
            <th scope="col">Change</th>
            <th scope="col">30 days</th>
          </tr>
        </thead>
        <tbody>
          {WATCHLIST.map((s) => {
            const last = s.bars[s.bars.length - 1]!.close;
            const change = lastChange(s.bars);
            return (
              <tr key={s.symbol}>
                <th scope="row">{s.symbol}</th>
                <td>{last.toFixed(2)}</td>
                <td data-trend={change >= 0 ? 'up' : 'down'}>
                  {change >= 0 ? '+' : ''}
                  {change.toFixed(2)}%
                </td>
                <td>
                  <Sparkline
                    data={s.bars.slice(-30)}
                    label={s.symbol}
                    theme={theme}
                    width={110}
                    height={26}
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
