# @market-chart/overview

Views of many symbols at once, of the whole market, and small views for tables:

- **Market map** (treemap): tiles sized by market cap or volume, coloured by change, grouped by sector, with
  drill-down into a sector.
- **Heat map grid**: equal tiles per symbol (a watchlist) or per sector, coloured by change.
- **Correlation matrix**: pairwise correlation of returns as a coloured grid.
- **Depth chart**: an order book's cumulative bids and asks as stepped areas around the mid price.
- **Sentiment gauge**: a 0 to 100 market sentiment value on a half circle, with earlier values to compare with.
- **Sentiment index**: one 0 to 100 value a day from market measures you supply (a pure function).
- **Sentiment history**: the value over time on its shaded bands, with an optional price on a second scale.
- **Outperformance index**: how many large assets did better than a benchmark, 0 to 100 a day (a pure function).
- **Outperformance views**: the index on a horizontal scale, each asset's change against the benchmark as sorted
  bars, and the index over time.
- **Market dominance**: the shares of the largest assets and the others in the total market cap, over time and as a
  donut.
- **Total market**: the market cap of all assets with volume bars, and a cap-weighted index of the largest ones with
  its rebalancing days.
- **Market-wide RSI**: the RSI of each asset as a scatter with oversold and overbought zones, and their average as a
  gauge.
- **Sparklines**: small line charts without axes for watchlists and tables.

They share the charts' canvas surfaces, themes (`dark`, `light` or your own), translations (English, Persian
and Arabic built in, right-to-left layouts, local digits) and accessibility conventions. Computations are pure
functions you can use on their own (`squarify`, `correlationMatrix`, `depthLevels`…). Nothing touches the DOM
at import time, so the package can be imported on a server.

```sh
npm install @market-chart/core @market-chart/overview
# optional: @market-chart/i18n (shared translations), @market-chart/react + react (components)
```

All data in the examples is **simulated**.

## Market map

```ts
import { createMarketMap } from '@market-chart/overview';

const map = createMarketMap(element, {
  theme: 'dark',
  sizeLabel: 'Market cap',
  colorScale: { range: 3 }, // ±3 % reaches the full up/down colour
});
map.setData([
  { symbol: 'SYN:AAA', name: 'Alpha (simulated)', group: 'Technology', size: 2.1e12, change: 1.4 },
  { symbol: 'SYN:BBB', group: 'Technology', size: 8.5e11, change: -0.6 },
  { symbol: 'SYN:CCC', group: 'Energy', size: 3.2e11, change: null }, // no change: neutral tile
]);
map.on('select', ({ item }) => {
  if (item.type === 'item') openChart(item.item.symbol);
});
map.on('drill', ({ group }) => console.log(group ?? 'all sectors'));
```

- Tiles are laid out with the squarified algorithm (near-square tiles, largest first) inside one rectangle per
  group; each group has a header with its size-weighted average change. Without `group` values, or with
  `grouped: false`, the map is one treemap.
- Clicking a group header (or Enter on it) shows only that group with a back bar; Escape or the back bar returns.
  `drillDown(group)`, `drillUp()` and `currentGroup()` do the same from code; `drillDown: false` turns it off.
- Labels shrink and drop the change line as tiles get smaller; tiny tiles stay unlabelled (the tooltip, the
  keyboard and the table still give their values).
- `formatSize` formats sizes (default compact: `2.1T`), `tileGap` and `groupGap` set the gaps, `maxItems`
  (default 5,000) bounds the input.
- Items may carry a `price` (drawn under the change on large tiles, `priceDecimals`, default 2) and a
  `history` of recent values (up to 1,000; non-finite values are dropped). Tiles at least 72 px wide and tall
  enough draw the history as a sparkline in their lower part; `tileSparklines: false` turns it off.
- Tiles are shaded with a light-to-dark gradient for depth; `shading: 'flat'` draws plain colours.
- Each sector header has a breadth bar: the share of its symbols that rose, were unchanged and fell
  (`group.breadth`, also `breadthOf(items)`).
- Opening and closing a sector zooms between its rectangle and the full map (320 ms, not with reduced motion,
  `animate: false` to turn it off). Hit-testing uses the final layout at once; `render()` finishes the zoom.

```ts
map.setData([
  {
    symbol: 'SYN:AAA',
    group: 'Technology',
    size: 2.1e12,
    change: 1.4,
    price: 182.3,
    history: lastCloses, // e.g. the last 30 closes
  },
]);
```

## Heat map grid

```ts
import { createHeatMapGrid } from '@market-chart/overview';

const grid = createHeatMapGrid(element, { mode: 'symbols', sort: 'change' });
grid.setData([
  { symbol: 'SYN:AAA', group: 'Technology', change: 1.4, value: 182.3 },
  { symbol: 'SYN:BBB', group: 'Finance', change: -0.6, value: 41.07 },
]);
grid.applyOptions({ mode: 'groups' }); // one tile per sector with the average change; select one to open it
```

Options: `mode` (`symbols` or `groups`), `sort` (`none`, `change`, `symbol`), `aspect` (preferred tile shape,
default 1.6), `columns`, `gap`, `valueDecimals`, `drillDown`, `shading`, `tileSparklines`.

Changes over several periods: give each item `changes` keyed by period, then switch with `period`. Colours,
sorting, labels and group averages all follow the period; an item without a value for it is neutral (not its
1-day `change`). `changeLabel` names the period of `change` itself, so `period` can switch back to it.

```ts
const grid = createHeatMapGrid(element, { changeLabel: '1D', period: '1D' });
grid.setData([
  { symbol: 'SYN:AAA', change: 1.4, changes: { '1W': -2.1, '1M': 5.3 }, value: 182.3, history },
]);
grid.applyOptions({ period: '1W' });
grid.changeOf(item); // the change used for the current period, or null
```

Period names are cleaned (`safeText`, at most 16 characters, at most 16 periods per item; `__proto__`,
`constructor` and `prototype` are dropped) and only an item's own keys are read. Tiles large enough
(110 × 64 px) are laid out like cards: symbol and change on top, the value, then a sparkline of `history`.
Group tiles show a breadth bar.

## Correlation matrix

```ts
import { correlationMatrix, createCorrelationMatrix } from '@market-chart/overview';

const view = createCorrelationMatrix(element, { triangle: 'lower' });
view.setSeries(
  [
    { symbol: 'AAA', data: barsOfAaa }, // OHLC bars (closes) or { time, value } points
    { symbol: 'BBB', data: barsOfBbb },
  ],
  { returns: 'log', window: 120, minOverlap: 20 },
);

// Or compute it yourself (e.g. on a server or in a worker) and pass the result:
view.setMatrix(correlationMatrix(inputs, { returns: 'simple' }));
```

Returns are aligned by time for each pair (a symbol with a shorter history still correlates over its own
period); pairs with fewer than `minOverlap` shared returns are left empty. `returns: 'none'` correlates the
values as they are.

- `order`: `'input'` (default), `'alphabetical'`, or `'cluster'`, which puts symbols that move together next to
  each other (average-linkage clustering on 1 − ρ; also exported as `clusterOrder(values)`). Only the display
  changes: `matrix()` keeps the input order; `cells()` report display positions in `row` and `column`, with
  the symbols in `a` and `b`.
- `cellShape: 'circle'` draws a circle per cell whose area follows |ρ|, so strong pairs stand out.
- Hovering a cell lights its row and column and both labels, and dims the rest.
- `correlationStrength(value)` gives the message key of the strength in words (strong, moderate or weak,
  positive or negative, at |ρ| of 0.7, 0.4 and 0.2; below 0.2, no correlation).

## Depth chart

```ts
import { createDepthChart } from '@market-chart/overview';

const depth = createDepthChart(element, {
  range: 0.02,
  priceFormat: { type: 'price', precision: 2 },
});
depth.setBook({
  bids: [
    [100.0, 2],
    [99.9, 5],
  ],
  asks: [
    [100.1, 3],
    [100.2, 1],
  ],
});
```

Bids and asks are `[price, size]` levels in any order (`OrderBookSnapshot` from `@market-chart/charts` fits);
repeated prices are merged and unusable levels skipped. `range` keeps prices within a fraction of the mid price,
`maxLevels` the nearest levels. The plot is not mirrored in right-to-left layouts (prices rise to the right,
like the charts); its texts follow the language.

## Sentiment gauge

```ts
import { createSentimentGauge, sentimentComparisons } from '@market-chart/overview';

const gauge = createSentimentGauge(element, { theme: 'dark' });
gauge.setData({
  value: 72, // 0 (very low) to 100 (very high)
  time: Date.UTC(2026, 11, 5),
  comparisons: sentimentComparisons(history), // your own { time, value } points
});
gauge.on('select', ({ item }) => console.log(item.key, item.value, item.band));
```

- **Bands.** Very low, low, neutral, high and very high, each a fifth of the scale by default;
  `bounds` sets where the second to fifth start. A value on a bound belongs to the band above it.
  `sentimentBand(value, bounds)` gives the band on its own. Values are shown with `decimals` (0 to 8, default 0)
  and the band named is that of the number shown: 79.6 reads "80, Very high". `colors` replaces the five
  colours, which otherwise run from the theme's down colour over grey to its up colour.
- **No data.** A value that is missing or not from 0 to 100 shows "No data" instead of a made-up reading.
- **Comparisons.** `sentimentComparisons(history)` takes the newest point of a history and finds the values 1, 7
  and 30 days before it and the highest and lowest of the last 365 days (by UTC day; a day without a value uses
  the last one up to four days older, otherwise the comparison is left out). You can also pass your own:
  `{ key, label, value, time }`, at most 12. The keys `yesterday`, `lastWeek`, `lastMonth`, `yearHigh` and
  `yearLow` have names in English, Persian and Arabic.
- **Hover and keyboard.** Each comparison has a card with its date, value, band and the change since then, and a
  ring marks its place on the scale. Comparisons stand beside the dial when the view is wide (34 × the font
  size) and below it otherwise; rows that do not fit are still in the table for screen readers.
- **Needle.** It moves to a new value in 0.7 s (not with reduced motion; `animate: false` turns it off).
  `needle()` is the value it points at; `render()` finishes the movement.
- **Accessibility.** Besides the view's label, live region and table, the value is a `role="meter"` element with
  `aria-valuenow` and `aria-valuetext` ("72, High").
- **Right to left.** The comparisons swap sides; the scale does not (0 stays on the left, like the charts).
- Dates use UTC unless you set `timeZone`; `calendar` and `formatTime` work as for sparklines.

### Make it your own

Without options the gauge looks as described above. Everything can be changed, also while it runs
(`gauge.applyOptions({ … })`, or the React props); `undefined` brings a default back.

```ts
// Other words and colours for the same five bands.
gauge.applyOptions({
  messages: { 'overview.sentiment.high': 'Hot', 'overview.sentiment.veryHigh': 'On fire' },
  colors: ['#2563eb', '#60a5fa', '#9ca3af', '#fb923c', '#dc2626'],
});

// A gauge for something else: your own bands and scale.
gauge.applyOptions({
  range: [-100, 100],
  bands: [
    { key: 'weak', label: 'Weak', color: '#dc2626' },
    { key: 'balanced', from: -20, label: 'Balanced', color: '#7d8290' },
    { key: 'strong', from: 20, label: 'Strong', color: '#0d9488' },
  ],
  ring: 'gradient',
  caption: 'SYN:AAA',
});
```

| Option                                | What it changes                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `messages`                            | Any text by its key (band names, "Now", "No data", …); every overview view has this option                                                                   |
| `bands`                               | 1 to 12 bands: `key`, and optionally `from` (`fromExclusive` leaves that value to the band below), `label` and `color`; without `from` they are equally wide |
| `range`                               | Lowest and highest value (default 0 and 100)                                                                                                                 |
| `bounds`, `colors`                    | Limits and colours of the five built-in bands                                                                                                                |
| `decimals`, `valueFormat`             | How values and the numbers of the scale are written                                                                                                          |
| `shape`                               | `arc`, or `line`: a horizontal bar with the value above it and the band names under it                                                                       |
| `ring`                                | `bands`, `gradient`, or `progress` (filled up to the value)                                                                                                  |
| `arc`, `thickness`, `bandGap`         | Shape of the ring: 180 to 300 degrees, share of the radius, gap in px                                                                                        |
| `inactiveOpacity`                     | How faint the bands are that the value is not in                                                                                                             |
| `pointer`, `pointerColor`             | `needle`, `marker` or `none`, and its colour                                                                                                                 |
| `showValue`, `showBand`, `valueColor` | The texts in the middle; `valueColor: 'band'` gives them the band's colour                                                                                   |
| `ticks`                               | The numbers on the scale: `false`, or your own values                                                                                                        |
| `caption`                             | A short line under the band's name                                                                                                                           |
| `comparisonPosition`                  | `auto`, `side`, `below` or `none`                                                                                                                            |
| `animate`                             | `false`, or the duration in milliseconds                                                                                                                     |
| `theme`, `fontFamily`, `fontSize`     | Background, text colour and font, as for every view                                                                                                          |

With your own bands, `item.band` is your `key`. A message replaces the text in every language, so pass the ones
for the language you show. With another range, pass it on: `sentimentComparisons(history, [-100, 100])`. Check
the contrast of your own colours against the background.

> **Not financial advice.** The gauge draws the number your application gives it. A sentiment value is a
> mathematical transformation of its input data: it can be wrong if the input is wrong, delayed or incomplete,
> and it does not predict prices.
>
> **Market data.** This package ships no market data and fetches none. If your application shows real data (or
> a value computed from it), your data provider's licence and terms apply to your application: attribution,
> display and redistribution limits. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Sentiment index

```ts
import { sentimentComparisons, sentimentIndex } from '@market-chart/overview';

// Your own measures: { time, value } readings in any unit.
const index = sentimentIndex(
  [
    { key: 'volatility', data: volatility, weight: 2, invert: true }, // a high reading lowers the index
    { key: 'momentum', data: momentum, weight: 3 },
    { key: 'volume', data: volume },
  ],
  { lookbackDays: 365 },
);
const today = index.at(-1); // { time, value, coverage, scores }
if (today) gauge.setData({ ...today, comparisons: sentimentComparisons(index) });
```

You choose the measures, their direction and their weights; the package suggests none. The method:

1. **One reading a day.** The last reading of each UTC day counts. On a day without one, a component keeps its
   last reading for up to four days (a weekend), then drops out.
2. **Score.** A reading is ranked among the component's readings of the last `lookbackDays` (2 to 3,650, default
   365), itself included. The score is the share of the other readings that are lower, equal ones counting
   half: the lowest reading scores 0, the highest 100, an unchanged series 50. So units do not matter, and one
   extreme day cannot stretch the scale. `invert: true` makes it 100 minus the score.
3. **Average.** The day's value is the average of the scores by `weight` (default 1). If a component has no
   score that day, its weight is shared among the others.

Only readings up to a day go into its value, so later days never change earlier ones. A score is relative to
the component's own past: 100 means "the highest of the lookback", not an absolute level.

- `minReadings` (default 30, or the lookback if shorter): daily readings a component needs before it counts.
- `minCoverage` (default 0.5): share of the total weight that must have a score, otherwise the day has no point.
  `coverage` gives that share; a component that joins or drops out can move the value by itself.
- `scores` lists each component's score and its share in the value.
- Bounds: at most 32 components with different keys, the last 100,000 readings of each and the newest 20,000
  days. Readings that are not finite numbers are skipped; invalid weights and options throw an `OverviewError`.

> **Not financial advice.** The index is a mathematical transformation of the measures your application gives
> it: it can be wrong if they are wrong, delayed or incomplete, and it does not predict prices.
>
> **Market data.** If the measures come from real market data, your data provider's licence and terms apply to
> your application, also to values computed from the data: attribution, display and redistribution limits. This
> package ships no market data and fetches none. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Sentiment history

```ts
import { createSentimentHistory } from '@market-chart/overview';

const view = createSentimentHistory(element, { period: 365, priceLabel: 'SYN:AAA' });
view.setData({
  points: index, // { time, value } from 0 to 100, e.g. the result of sentimentIndex
  price: bars, // optional: OHLC bars (closes) or { time, value } points
});
view.on('period', ({ period }) => console.log(period)); // 30, 365 or 'all'
```

- **Periods.** Buttons for 30 days, 1 year (the default) and everything, counted back from the newest value.
  `periods` sets others (whole days or `'all'`, at most 12; an empty list shows no buttons), `period` or
  `setPeriod()` the one shown.
- **Two scales.** The sentiment value always runs from 0 to 100 on the left; the price has its own scale on the
  right, fitted to the period. Where the two lines cross depends only on those scales and means nothing. The
  price shown for a daily value is the last one of that UTC day, or one up to four days older; for values
  closer together, the last one up to that time.
- **Crosshair.** Hovering shows the nearest value, its band, date and price in a card and on the scales. Left
  and Right step one value at a time, starting from the newest; Home and End jump to the ends.
- **Band names** stand at the left of the plot; a narrow plot leaves them out (the card names the band).
- **Gaps.** Lines break where two values are more than five usual steps apart.
- `range`, `bands`, `bounds`, `colors`, `decimals`, `valueFormat`, `messages`, `timeZone` (default UTC), `calendar` and `formatTime` work as for the gauge;
  `lineColor`, `priceColor` and `priceFormat` style the lines and the price.
- The newest 20,000 values are kept; invalid ones are skipped. The table for screen readers lists the newest
  values of the period first.
- **Right to left.** The buttons and the legend swap sides; time still runs to the right, like the charts.

> **Not financial advice.** The chart draws the numbers your application gives it. A sentiment value is a
> mathematical transformation of its input data and does not predict prices, whatever the two lines seem to do
> together.
>
> **Market data.** This package ships no market data and fetches none. If your application shows real data (or
> values computed from it), your data provider's licence and terms apply to your application: attribution,
> display and redistribution limits. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Outperformance index

```ts
import { outperformanceIndex, outperformanceReturns } from '@market-chart/overview';

// Your own data: prices as { time, value } points or OHLC bars, all in the same currency.
const assets = [
  { symbol: 'SYN:AAA', data: prices, marketCap: caps }, // caps: a number or { time, value } points
  // …
];
const options = { exclude: ['SYN:USD', 'SYN:WRAPPED'] }; // stablecoins, wrapped tokens
const index = outperformanceIndex(assets, { symbol: 'SYN:BASE', data: benchmark }, options);
index.at(-1); // { time, value, zone, beating, compared, benchmarkChange }

const latest = outperformanceReturns(assets, { symbol: 'SYN:BASE', data: benchmark }, options);
latest?.assets; // [{ symbol, change, beats }, …], best first
```

The method, for each UTC day on which the benchmark has a price:

1. **Pick the assets.** The benchmark and the symbols in `exclude` are left out (upper and lower case are the
   same); the package has no list of its own. Of the assets with a price that day, the `topN` (1 to 1,000,
   default 100) with the largest market cap are used. Assets without a market cap come after those with one, in
   the order you pass them.
2. **Compare.** Each asset's price change over `windowDays` (1 to 3,650, default 90) is set against the
   benchmark's. Gaining more or losing less beats it; the same change does not. Assets younger than the window
   are not compared, and no smaller asset takes their place.
3. **Share.** The value is the percentage of the compared assets that beat the benchmark: 75 or more is
   `'others'` (the other assets lead), 25 or less `'benchmark'` (the benchmark leads), anything between `'mixed'`. `bounds` sets other limits and
   `outperformanceZone(value, bounds)` names any value.

- The last price of each UTC day counts. On a day without one, the last price is used for up to four more days;
  then the asset drops out.
- `minAssets` (default half of `topN`, or half of the assets if there are fewer): days with fewer assets to
  compare have no point.
- **The past depends on your list.** With market cap histories, and with assets that have since shrunk or
  disappeared, each day is ranked as it was. One market cap per asset, or a list of today's largest only, ranks
  the past with today's winners and makes earlier values too high.
- `change` and `benchmarkChange` are in percent. The points also work with `sentimentComparisons`.
- Bounds: at most 1,000 assets with different symbols, the last 100,000 prices of each and the newest 20,000
  days. Prices that are not positive numbers are skipped; invalid options throw an `OverviewError`.

> **Not financial advice.** The index counts price changes in the data your application gives it: it can be
> wrong if they are wrong, delayed or incomplete. It describes the past window and does not predict prices;
> "benchmark leads", "mixed" and "others lead" are names for parts of the scale.
>
> **Market data.** If the prices and market caps are real, your data provider's licence and terms apply to your
> application, also to values computed from the data: attribution, display and redistribution limits. This
> package ships no market data and fetches none. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Outperformance views

```ts
import {
  createOutperformanceBars,
  createOutperformanceHistory,
  createOutperformanceScale,
  sentimentComparisons,
} from '@market-chart/overview';

// `index` and `latest` from the section above.
const scale = createOutperformanceScale(scaleElement);
scale.setData({ value: 62, comparisons: sentimentComparisons(index) });

const bars = createOutperformanceBars(barsElement, { benchmarkLabel: 'SYN:BASE' });
if (latest) bars.setData(latest);

const history = createOutperformanceHistory(historyElement);
history.setData({ points: index, price: benchmark }); // the price is optional
```

- **Scale.** A horizontal bar from the benchmark's zone to the others' zone with a marker, the value, its zone and
  earlier values to compare with. It is the [sentiment gauge](#sentiment-gauge) as a line: the same data,
  accessibility (`role="meter"`) and options, except `bounds`, `colors` and `range`. `shape: 'arc'` makes it a half
  circle.
- **Bars.** One bar per asset, best first, with the benchmark's change as a dashed line across them. Two colours
  and a count tell which assets beat it; the card adds the difference in percentage points and the rank. Options:

| Option                                    | What it changes                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `order`                                   | `best` first, `worst` first, or as `given`                                                                    |
| `baseline`                                | Bars start at `zero`, or at the `benchmark` line to show the difference                                       |
| `maxChange`                               | Cuts longer bars at this percentage and marks them with a gap; one extreme change otherwise flattens the rest |
| `beatColor`, `lagColor`, `benchmarkColor` | Colours: `#rgb`, `#rrggbb` or `rgb()`                                                                         |
| `benchmarkLabel`                          | Name of the benchmark                                                                                         |
| `labels`, `legend`, `gap`, `decimals`     | Symbols under the bars (only when they fit), the counts, space between bars, decimals of the changes          |

- **History.** The [sentiment history](#sentiment-history) with the three zones as bands: the same data,
  period buttons and options, except `bounds`, `colors` and `range`.
- **Zones.** `outperformanceBounds` (default 25 and 75) and `outperformanceColors` change the bands of the scale and the history,
  `bands` replaces them, and `messages` changes any text. Use the same limits as `bounds` of the index. The views name
  the zone of the number they show: 74.6 without decimals reads "75, Others lead".
- **Right to left.** The scale and time stay left to right; the bars start at the right.
- At most 1,000 bars are drawn; changes that are not numbers are skipped.

> **Not financial advice** and **market data**: the notes of the [outperformance index](#outperformance-index)
> apply to these views as well. They draw the numbers your application gives them.

## Market dominance

```ts
import {
  createDominanceDonut,
  createDominanceHistory,
  dominanceSnapshot,
  marketDominance,
} from '@market-chart/overview';

// Your own data: market caps as { time, value } points, all in the same currency.
const assets = [
  { symbol: 'SYN:BASE', name: 'Base Coin', color: '#257de0', marketCap: caps },
  // …
];
const dominance = marketDominance(assets, { top: 5 });
dominance.points.at(-1); // { time, total, shares: [52.1, 17.4, …], others }

const history = createDominanceHistory(historyElement);
history.setData(dominance);

const donut = createDominanceDonut(donutElement);
const today = dominanceSnapshot(dominance, { changeDays: 30 });
if (today) donut.setData(today);
```

The method, for each UTC day:

1. **Name the assets.** The `top` (1 to 20, default 5) assets with the largest market cap on the newest day get a
   share of their own on every day. `symbols` names them yourself, in your order.
2. **Find the total.** The sum of all assets you pass, or `total`: the market cap of the whole market over time.
   Symbols in `exclude` are left out of the sum; a `total` of your own is used as it is. If the named assets add up
   to more than it, their sum counts.
3. **Share.** Each named asset's market cap as a percentage of the total. The rest belongs to the others.

- The last market cap of each UTC day counts. On a day without one, the last one is used for up to four more days.
  An asset has no share before its first market cap and after that time.
- `dominanceSnapshot` gives one day (the newest, or the last one up to `time`) with each share's change over
  `changeDays` in percentage points.
- Bounds: at most 1,000 assets with different symbols, the last 100,000 market caps of each and the newest 20,000
  days. Values that are not positive numbers are skipped; invalid options throw an `OverviewError`.

The **history** stacks the shares up to 100, with period buttons, the newest shares in the legend and every share of
a day in its card. The **donut** shows one day with a list; its cards have the market cap and the change. Both also
take your own numbers, and everything about them can change at any time:

| Option                                       | View    | What it changes                                                                   |
| -------------------------------------------- | ------- | --------------------------------------------------------------------------------- |
| `colors`, `othersColor`                      | both    | Colours in the order of the assets; an asset's own `color` comes first            |
| `othersLabel`, `messages`                    | both    | Name of the others, and any other text                                            |
| `decimals`, `valueFormat`, `marketCapFormat` | both    | How shares and market caps are written                                            |
| `legend`                                     | both    | The names above the plot, or the list next to the donut                           |
| `type`                                       | history | `area`, or `lines` on a scale that fits the shares                                |
| `labels`, `period`, `periods`                | history | Symbols on the areas (only where they fit), the period shown, the period buttons  |
| `hole`, `gap`, `startAngle`                  | donut   | Size of the hole (0 is a pie), space between slices, where the first slice starts |
| `centerText`, `centerCaption`                | donut   | Texts in the hole (default: the first asset and its share)                        |

- **Colours.** Without a `color` of its own an asset takes the colour of its place, so it changes colour when the
  ranking changes: give your assets colours, or a fixed list of `symbols`. The eight default colours were checked
  for colour-blind readers and repeat after eight assets.
- **Right to left.** Time stays left to right and the donut clockwise; names, buttons and the list are mirrored.

> **Not financial advice.** The shares describe the market caps your application gives them: they can be wrong if
> those are wrong, delayed or incomplete, and they depend on which assets you count. They do not predict prices.
>
> **Market data.** If the market caps are real, your data provider's licence and terms apply to your application,
> also to values computed from the data: attribution, display and redistribution limits. This package ships no
> market data and fetches none. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Total market and index

```ts
import { createMarketIndex, createTotalMarket, indexOf, totalMarket } from '@market-chart/overview';

// Your own data as { time, value } points (prices also as OHLC bars), all in the same currency.
const assets = [
  { symbol: 'SYN:AAA', data: prices, marketCap: caps, volume: volumes },
  // …
];
const total = createTotalMarket(totalElement);
total.setData({ points: totalMarket(assets) });

const index = indexOf(assets, { top: 10, rebalance: 'monthly', exclude: ['SYN:USD'] });
index.points.at(-1); // { time, value }
index.members; // [{ symbol, weight }, …] on the newest day
index.rebalances; // [{ time, members, added, removed }, …]

const chart = createMarketIndex(indexElement);
chart.setData(index);
```

`totalMarket` adds up the assets you pass for each UTC day, without those in `exclude`. The last market cap of a day
counts and is used for up to four more days without one. Volumes are never carried over: pass one for each day.

`indexOf` works like a basket that is sorted again from time to time:

1. **Choose.** On the first day, the `top` (1 to 1,000, default 10) assets with the largest market caps are taken.
   An asset needs a price and a market cap that are at most four days old.
2. **Weight.** Each gets the weight of its market cap. `maxWeight` (percent) limits single weights; what is cut off
   goes to the other assets by their size. If there are too few assets for the limit, all get the same weight.
3. **Hold.** The index starts at `base` (default 100) and follows the value of that basket. Its amounts stay the same,
   so the weights drift with the prices.
4. **Rebalance.** On the first day with prices in each new UTC period (`weekly` from Monday, `monthly`, `quarterly`,
   `yearly`), or on your own dates (a list of UTC times), assets and weights are chosen again at that day's prices.
   They count from the next day on, so the index never jumps. `never` keeps the first basket.

- `start` sets the first day. Without it, the index starts on the first day with any price and market cap, possibly
  with few assets.
- An asset whose prices stop keeps its last price until the next rebalancing. If it became worthless, pass that price.
- Prices must be adjusted for splits and redenominations. Fees, trading costs and income such as dividends or staking
  are not counted.
- **The past depends on your list.** Also pass assets that have since shrunk or disappeared; a list of today's
  largest makes the past look better than it was.
- Bounds: at most 1,000 assets with different symbols, the last 100,000 values of each series, the newest 20,000 days
  and 5,000 dates. Values that are not positive numbers are skipped; invalid options throw an `OverviewError`.

Both charts have period buttons, the newest values in the legend, and a card with the value, its change since the
point before and since the start of the period. The index marks its rebalancing days with triangles and names what
was added and removed. They also take your own numbers, and everything about them can change at any time:

| Option                                                     | What it changes                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- |
| `type`, `scale`                                            | `area` or `line`; `linear` or `log` (positive values only)                |
| `color`, `volumeColor`, `volumeHeight`                     | Colours, and the bars' share of the height (0 to 0.6; 0 leaves them out)  |
| `valueLabel`, `volumeLabel`, `valueFormat`, `volumeFormat` | Names, and functions that write the numbers                               |
| `markers`, `legend`, `period`, `periods`, `messages`       | Triangles on rebalancing days, the legend, the periods and any other text |

> **Not a benchmark.** The index is for display and analysis only. It is not a licensed or administered benchmark.
> Using it as the reference for a financial product (a fund, a derivative and so on) can fall under financial
> regulation, such as benchmark rules, for whoever does so.
>
> **Not financial advice.** Totals and index describe the data your application gives them: they can be wrong if it
> is wrong, delayed or incomplete, and they do not predict prices. A past index value is not the result of a real
> investment.
>
> **Market data.** If the data is real, your data provider's licence and terms apply to your application, also to
> values computed from the data: attribution, display and redistribution limits, and sometimes rules for indexes.
> This package ships no market data and fetches none. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Market-wide RSI

```ts
import {
  createMarketRsiGauge,
  createMarketRsiScatter,
  marketRsi,
  sentimentComparisons,
} from '@market-chart/overview';

// Your own data as { time, value } points (prices also as OHLC bars).
const assets = [
  { symbol: 'SYN:AAA', name: 'Alpha', data: prices, marketCap: caps },
  // …
];
const rsi = marketRsi(assets, { period: 14, exclude: ['SYN:USD'] });
rsi.assets[0]; // { symbol, name, rsi: 61.4, previous: 58.9, zone: 'neutral', marketCap, time }
rsi.points.at(-1); // { time, value, count }: the average and how many assets are in it

const scatter = createMarketRsiScatter(scatterElement);
scatter.setData(rsi);

const gauge = createMarketRsiGauge(gaugeElement);
gauge.setData({ value: rsi.average, comparisons: sentimentComparisons(rsi.points) });
```

The relative strength index (RSI) compares how much a price rose with how much it fell lately:

1. **Take the prices.** The last price of each UTC day counts. `interval` sets another step in milliseconds, from a
   minute to a week (weeks start on Monday, 00:00 UTC). The newest step may still be running.
2. **Average the moves.** Rises and falls are averaged apart. The first averages take `period` changes (default 14);
   after that each new change counts for one part in `period`.
3. **Compare.** The RSI is the average rise as a percentage of both averages together: 100 without falls, 0 without
   rises. A price that never moved gets 50. (`rsi` in `@market-chart/indicators` gives 100 there.)
4. **Average the market.** All assets count alike, or by their market caps with `weight: 'marketCap'`, which leaves out
   assets without one.

- 30 or less is **oversold** and 70 or more **overbought**; `bounds` changes that, and `rsiZone(value)` names the zone.
- An asset needs at least `period` + 1 prices. Older prices still count a little, so values match other programs only
  with the same prices and a long enough history: pass some 100 prices more than you need.
- Without new prices a value stays in use for up to four days (one week with weekly steps). `assets` leaves out those
  without a recent value.
- Leave out stablecoins with `exclude`: their tiny moves give values that mean nothing.
- Bounds: at most 1,000 assets with different symbols, the last 100,000 values of each series and the newest 20,000
  steps. Prices that are not positive numbers are skipped; invalid options throw an `OverviewError`.

The **scatter** has one dot per asset: higher is a higher RSI, further right a larger market cap (logarithmic). Hover a
dot for its card, or use the arrow keys: left and right follow the market cap, up and down the RSI. The **gauge** is a
[sentiment gauge](#sentiment-gauge) with the three zones and takes all its options. For the average over time, use
`createSentimentHistory(element, { bands: marketRsiBands() })` with `rsi.points`. Everything can change at any time:

| Option                                | View    | What it changes                                                                                      |
| ------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `rsiBounds`, `rsiColors`              | both    | Where the zones start, and their colours                                                             |
| `bands`, `range`                      | both    | Your own zones (1 to 12, with names and colours) and scale, e.g. for another measure                 |
| `decimals`, `valueFormat`, `messages` | both    | How values are written, and any other text                                                           |
| `x`, `xScale`, `xLabel`, `xFormat`    | scatter | What places the dots from left to right: `marketCap`, `order` or your own function; its scale        |
| `fit`                                 | scatter | `false` shows the whole range instead of the part in use                                             |
| `dotSize`, `labels`, `legend`         | scatter | Size of the dots, symbols next to them, and the zones' names with their counts                       |
| `averageLabel`, `averageColor`        | scatter | The line of the average; without `average` in the data there is none. A dot can have its own `color` |

- Without a market cap for every asset the scatter spreads the dots evenly in the order given; with `x: 'marketCap'`
  it leaves out assets without one.
- A zone is that of the value as shown: with one decimal, 69.96 is written 70.0 and counts as overbought.
- The default colours can be told apart with the common kinds of colour blindness. The plot is not mirrored right to
  left; the names above it are.

> **Not financial advice.** "Oversold" and "overbought" only describe past price moves. They are not signals to buy or
> sell and do not predict prices; a value can stay in a zone for a long time. The values are wrong if the data is
> wrong, delayed or incomplete.
>
> **Market data.** If the prices are real, your data provider's licence and terms apply to your application, also to
> values computed from the data: attribution, display and redistribution limits. This package ships no market data
> and fetches none. See the project's
> [legal notes](https://github.com/SinaMohammadi/market-chart/blob/main/docs/LEGAL.md).

## Sparklines

```ts
import { createSparkline, drawSparkline } from '@market-chart/overview';

const spark = createSparkline(cell, {
  data: bars, // OHLC bars, { time, value } points or plain numbers
  label: 'SYN:AAA',
  width: 120,
  height: 32,
  curve: 'smooth',
  colorMode: 'baseline', // green above the first value (or `baseline`), red below
  markers: ['high', 'low', 'last'],
  markerLabels: true,
  valueLabel: true, // last value in the corner; the hovered value while scrubbing
});
spark.on('hover', ({ point }) => showInRow(point)); // { index, value, time, change, changePercent, bar }
spark.on('select', ({ point }) => openChart(point.time));

// Many rows on one canvas (context already scaled for the pixel ratio), without interaction:
rows.forEach((row, i) =>
  drawSparkline(
    ctx,
    row.closes,
    { x: 300, y: i * 32, width: 100, height: 28 },
    { curve: 'smooth' },
  ),
);
```

**Styles.** `type`: `line` (default), `columns` (coloured by the move from the previous value), `candles`
(mini OHLC candles from bars, scaled to their highs and lows) or `winloss` (equal bars up or down for each rise
or fall). `curve`: `linear`, `smooth` (monotone: never above the highest or below the lowest point between two
points, so it never shows a price that did not happen) or `step`. `colorMode`: `trend` (one colour by the
overall move) or `baseline` (split colour at the baseline). Also `fill`, `lineWidth`, `color`, `upColor`,
`downColor`, `background` (transparent by default), `priceFormat` and `theme`.

**Scrubbing.** Moving over the sparkline (or dragging on a touch screen; vertical scrolling still works) shows
a dashed crosshair and a haloed dot on the nearest point, dims everything after it, and opens a floating
tooltip with the date, the value, the change from the first value (amount and percent, in the up or down
colour) and, for bars, open, high, low, close and volume. The tooltip lives in the document body, so a table
cell's `overflow: hidden` does not cut it off; `tooltip: false` turns it off and `tooltipFormat` replaces its
lines. Dates use the language, its digits, `timeZone` and `calendar` (Gregorian by default, like the chart
axes); `formatTime` replaces them. A scrub stays on its point when new data arrives (realtime) and reports the
point's new value. `interactive: false` makes it a plain picture; `animate` draws the line in from the left
(not with reduced motion).

**Accessibility.** By default a sparkline is an image (`role="img"`) labelled with its trend, low and high
("SYN:AAA: up +3.20%, low 98.10, high 104.60") and takes no keyboard focus, so a table of hundreds stays quick
to move through. With `focusable: true` it becomes a focusable group: Left and Right arrows, Home and End scrub,
Enter selects, Escape leaves, and each point is announced ("Jan 5, 2024, 103.00, +3.00 (+3.00%)").

## Hover cards and colour legend

Hovering a tile or cell of the market map, heat map or correlation matrix shows a card instead of plain lines:

- Market map symbol: price, change badge, size, share of its sector and of the total (with a bar), and a
  sparkline of `history`.
- Sector (map or heat map): number of symbols, average change, size and share of the total (map), best and
  worst symbol, breadth (rising, unchanged, falling) and how to open it.
- Heat map symbol: value, the change of the current period as a badge, a row for `change` and for every period
  in `changes`, the range of `history` and a sparkline.
- Correlation cell: the pair, shared returns, the value and its strength in words, in the cell's colour.

Every text in a card goes in with `textContent`; colours come from the theme. `tooltip: false` turns cards off.
Views of your own (`CanvasView`) can return a `ViewCard` from `card(item)`.

Under the tiles a colour legend shows the scale (−range…+range, or −1…+1 for correlation). Hovering it marks
the value and dims every tile or cell far from it; clicking it selects nothing. `legend: false` removes it
and gives its height (font size + 18 px) back to the tiles. It is also left out when the view is under four
legend heights tall or 120 px wide, and on the market map and heat map when `colorScale` is a ready-made scale
(the view does not know its range) instead of `{ range, steps }`.

## React

```tsx
import {
  CorrelationMatrixView,
  DepthChartView,
  HeatMapGridView,
  MarketMapView,
  OutperformanceBarsView,
  OutperformanceHistoryView,
  OutperformanceScaleView,
  DominanceDonutView,
  DominanceHistoryView,
  MarketIndexView,
  MarketRsiGaugeView,
  MarketRsiScatterView,
  SentimentGaugeView,
  SentimentHistoryView,
  Sparkline,
  TotalMarketView,
} from '@market-chart/overview/react';

<MarketMapView data={items} height={420} onSelect={(node) => …} onDrill={(group) => …} />
<HeatMapGridView data={items} mode="groups" />
<CorrelationMatrixView series={inputs} correlation={{ returns: 'log' }} />
<DepthChartView book={book} range={0.02} />
<SentimentGaugeView data={{ value: 72, comparisons }} onSelect={(reading) => …} />
<OutperformanceScaleView data={{ value: 62, comparisons }} />
<OutperformanceBarsView data={latest} maxChange={300} onSelect={(bar) => …} />
<OutperformanceHistoryView points={index} />
<DominanceHistoryView data={dominance} type="lines" onSelect={(day) => …} />
<DominanceDonutView data={today} hole={0.7} />
<TotalMarketView data={{ points: total }} scale="log" />
<MarketIndexView data={index} valueLabel="Top 10" />
<MarketRsiScatterView data={rsi} onSelect={(dot) => …} />
<MarketRsiGaugeView data={{ value: rsi.average, comparisons }} />
<SentimentHistoryView points={index} price={bars} onPeriodChange={(period) => …} />
<Sparkline data={closes} label="SYN:AAA" width={110} height={26} onHover={(point) => …} />
```

Each component creates its view on mount, passes changed props with `applyOptions`, and destroys it on unmount;
a `ref` gives the view instance. Inside a `<ChartProvider>` the views use its language, direction and digits; a `locale` prop overrides it.
On a server they render an empty container of the given size.

## Languages, right to left and digits

```ts
createMarketMap(element, { i18n: ui.i18n }); // follows the interface's language, direction and digits
createMarketMap(element, { locale: 'fa', nativeDigits: true }); // without @market-chart/i18n
```

With an `I18n` the views add their texts for English, Persian and Arabic (without replacing texts you already
defined) and redraw when the language changes; other languages fall back to English, and you can `extend` your
own. In Persian and Arabic the market map and heat map are mirrored (first tile on the right), the correlation
matrix puts its labels on the right, and list separators and digits follow the language. `direction` overrides
the direction.

## Accessibility

Every view except the sparkline is one focusable element (`role="group"` with `aria-roledescription` such as
"Market map" and a label with the number of symbols):

- Arrow keys move between tiles, cells or levels by their position on screen (so they also work in mirrored
  layouts), Home and End jump to the first and last, Enter or Space selects (or opens a group), Escape goes back
  from a group.
- A polite live region announces the focused item ("SYN:AAA, Alpha, Technology, +1.40%, Market cap 2.1T").
- A visually hidden table lists the same data for screen readers browsing the page (`tableLimit`, default 500
  rows). The canvases are `aria-hidden`.
- Focus is drawn with a dashed outline only for keyboard focus (`:focus-visible`); hover draws a solid one.
- The hover card is decoration (`aria-hidden`). Its main values (symbol, name, group, price, change, size, the
  correlation value) are also in the announcement and the table; the derived figures (shares, best and worst,
  breadth, range, other periods, strength in words) and the legend highlight are not yet.

## Colours

```ts
import { changeColorScale, createColorScale } from '@market-chart/overview';

createMarketMap(element, { colorScale: changeColorScale(theme, { range: 5, steps: 5 }) });
createMarketMap(element, {
  colorScale: createColorScale({ domain: [-2, 0, 2], colors: ['#d32f2f', '#424242', '#2e7d32'] }),
});
```

## Security

Symbols, names and groups are drawn as plain text after removing control and bidirectional-control characters
(`safeText` from `@market-chart/core`), so a label from a server cannot reorder the text around it. Table and
tooltip texts are set with `textContent`. Inputs are bounded (`maxItems`, `maxSymbols`, 100,000 order-book
levels per side).

## API

| Export                                                                          | What it is                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------------- |
| `createMarketMap`, `MarketMap`                                                  | Market map view                                    |
| `createHeatMapGrid`, `HeatMapGrid`                                              | Heat map grid view                                 |
| `createCorrelationMatrix`, `CorrelationMatrix`                                  | Correlation matrix view                            |
| `createDepthChart`, `DepthChart`                                                | Depth chart view                                   |
| `createSentimentGauge`, `SentimentGauge`                                        | Sentiment gauge view                               |
| `createSentimentHistory`, `SentimentHistory`                                    | Sentiment history view                             |
| `TimePlotView`                                                                  | Base class for your own views with a time axis     |
| `sentimentBand`, `SENTIMENT_BANDS`, `DEFAULT_SENTIMENT_BOUNDS`                  | Bands of a 0 to 100 sentiment value                |
| `sentimentIndex`                                                                | Composite 0 to 100 index from your own measures    |
| `sentimentComparisons`                                                          | Earlier values and the year's range from a history |
| `createOutperformanceScale`, `OutperformanceScale`                              | Outperformance scale view                          |
| `createOutperformanceBars`, `OutperformanceBars`                                | Changes against a benchmark                        |
| `createOutperformanceHistory`, `OutperformanceHistory`                          | Outperformance history view                        |
| `outperformanceBands`, `DEFAULT_OUTPERFORMANCE_COLORS`                          | The three zones as bands                           |
| `createDominanceHistory`, `DominanceHistory`                                    | Shares of the market over time                     |
| `createDominanceDonut`, `DominanceDonut`                                        | Shares of the market on one day                    |
| `marketDominance`, `dominanceSnapshot`                                          | Shares of the largest assets and the others        |
| `createTotalMarket`, `TotalMarketChart`                                         | Total market cap with volume bars                  |
| `createMarketIndex`, `MarketIndexChart`                                         | Index with its rebalancing days                    |
| `totalMarket`, `indexOf`                                                        | Totals of the market, cap-weighted index           |
| `createMarketRsiScatter`, `MarketRsiScatter`                                    | RSI of many assets                                 |
| `createMarketRsiGauge`, `MarketRsiGauge`                                        | Gauge of the average RSI                           |
| `marketRsi`, `rsiZone`, `DEFAULT_RSI_BOUNDS`                                    | RSI of each asset and their average                |
| `marketRsiBands`, `DEFAULT_RSI_COLORS`                                          | The three RSI zones as bands                       |
| `outperformanceIndex`, `outperformanceReturns`                                  | Share of large assets that beat a benchmark        |
| `outperformanceZone`, `DEFAULT_OUTPERFORMANCE_BOUNDS`                           | Zone of an index value                             |
| `createSparkline`, `Sparkline`, `drawSparkline`                                 | Sparklines                                         |
| `squarify`, `gridLayout`, `insetRect`, `mirrorRect`                             | Layouts                                            |
| `correlationMatrix`, `pearson`, `returnsOf`, `clusterOrder`                     | Correlation                                        |
| `correlationStrength`                                                           | Strength of a correlation in words                 |
| `breadthOf`, `Breadth`                                                          | Rising, unchanged and falling counts               |
| `depthLevels`                                                                   | Cumulative order-book depth                        |
| `sparklinePoints`, `historyOf`                                                  | Sparkline geometry, cleaned history                |
| `createColorScale`, `changeColorScale`, `correlationColorScale`, `neutralColor` | Colour scales                                      |
| `overviewMessages…`, `installOverviewMessages`                                  | Texts in English, Persian and Arabic               |
| `CanvasView`, `ViewCard`, `ViewCardRow`, `ViewLegend`, `ViewTone`, `withAlpha`  | Base class for your own views of this kind         |
| `OverviewError`                                                                 | Thrown for invalid options and data                |

Every view has `element()`, `on(event, listener)` (`hover`, `select`, `focus`, plus `drill` for the map and
grid), `applyOptions(patch)`, `resize(width, height)`, `render()` (draw pending changes now), `itemAt(x, y)`,
`focusedItem()`, `focusItem(predicate)` and `destroy()`.

## License

MIT
