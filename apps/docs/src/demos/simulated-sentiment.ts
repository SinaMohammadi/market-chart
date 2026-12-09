/**
 * A SIMULATED market for the sentiment examples: prices and volumes from seeded random walks, and four measures
 * of them for `sentimentIndex`. None of it measures a real market.
 */
import { DAY, createRandom, generateBars } from '@market-chart/testing';
import type { SentimentComponent } from '@market-chart/overview';

const DAYS = 1300;
export const BARS = generateBars({
  count: DAYS,
  interval: DAY,
  start: Date.UTC(2026, 11, 5) - (DAYS - 1) * DAY,
  volatility: 0.025,
  seed: 21,
});

/** A measure of the `length` bars up to each day. */
const rolling = (length: number, measure: (bars: typeof BARS) => number) =>
  BARS.slice(length - 1).map((bar, i) => ({
    time: bar.time,
    value: measure(BARS.slice(i, i + length)),
  }));
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** An invented share of the largest asset, in percent. */
function dominance() {
  const random = createRandom(8);
  let share = 50;
  return BARS.map(({ time }) => {
    share += (50 - share) * 0.01 + (random() - 0.5);
    return { time, value: share };
  });
}

export const COMPONENTS: readonly SentimentComponent[] = [
  // Average daily move: large moves lower the reading.
  {
    key: 'volatility',
    data: rolling(30, (bars) => mean(bars.map((b) => Math.abs(Math.log(b.close / b.open))))),
    weight: 2,
    invert: true,
  },
  // The price against its average of 60 days.
  {
    key: 'momentum',
    data: rolling(60, (bars) => bars.at(-1)!.close / mean(bars.map((b) => b.close))),
    weight: 3,
  },
  // Share of the volume traded on rising days.
  {
    key: 'volume',
    data: rolling(
      20,
      (bars) =>
        mean(bars.map((b) => (b.close > b.open ? (b.volume ?? 0) : 0))) /
        mean(bars.map((b) => b.volume ?? 0)),
    ),
    weight: 2,
  },
  // A rising share of the largest asset lowers the reading.
  { key: 'dominance', data: dominance(), invert: true },
];
