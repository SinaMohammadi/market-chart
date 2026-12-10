# @market-chart/overview

## 0.8.0

### Patch Changes

- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [cb743d1]
- Updated dependencies [caa894b]
  - @market-chart/core@0.8.0

## 0.7.0

### Minor Changes

- 508617d: Outperformance index: `outperformanceIndex(assets, benchmark, options)` gives, for each UTC day, the percentage of the largest `topN` assets (default 100) whose price did better than a benchmark over `windowDays` (default 90). At 75 or more the other assets lead and at 25 or less the benchmark leads (`bounds`, `outperformanceZone`). Your application passes the prices, the market caps that rank the assets (one number or a history) and the symbols to `exclude`, such as stablecoins and wrapped tokens. `outperformanceReturns` lists each asset's change behind the newest value. Inputs are bounded.
- 508617d: Outperformance views, each also a React component: `createOutperformanceScale` (a horizontal scale from the zone where the benchmark leads to the one where the others lead, with a marker and earlier values), `createOutperformanceBars` (the sorted change of each asset with the benchmark as a line across them) and `createOutperformanceHistory` (the index over time on its three zones). Colours, limits, texts, order, baseline and the rest can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

  The sentiment gauge has `shape: 'line'`, a horizontal bar that takes the same options as the ring. Bands have `fromExclusive`, and `outperformanceBands` gives the three zones as bands for any of these views.

- 508617d: Change everything about the sentiment gauge; the defaults look as before. `bands` sets 1 to 12 bands with your own names, colours and limits, `range` any scale, and `valueFormat` how values are written; the sentiment history takes the same options. The gauge also has `ring` (bands, gradient or progress), `arc`, `thickness`, `bandGap`, `inactiveOpacity`, `pointer`, `pointerColor`, `valueColor`, `showValue`, `showBand`, `ticks`, `caption`, `comparisonPosition` and a duration for `animate`. All of them can change while the view runs.

  Every overview view has a `messages` option that replaces any of its texts by key. `sentimentComparisons` takes the range of the history as its second argument.

- 508617d: Market dominance: `marketDominance` computes the share of the largest assets and of the others in the total market cap for each UTC day, from the market caps your application passes in, and `dominanceSnapshot` one day of it with the change of each share. `createDominanceHistory` draws the shares over time as stacked areas or lines, `createDominanceDonut` one day as a donut or a pie with a list; both are also React components. Colours, names, number formats, the hole, gaps, start angle and centre texts can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

  For your own views: rows of a card can have a colour (`ViewCardRow.color`), `CanvasView.hits` decides whether a point is on an item, and the legend of a `TimePlotView` wraps when it has more than two names.

- 508617d: Market-wide RSI. `marketRsi` computes the relative strength index of each asset from the prices your application passes in, for days or other steps from a minute to a week, and their average over time, all alike or weighted by market cap. `createMarketRsiScatter` draws one dot per asset by market cap (or your own value) over oversold, neutral and overbought zones with the average as a line; `createMarketRsiGauge` shows the average on the sentiment gauge; both are also React components. Zones, colours, scales, texts and number formats can be changed, and `marketRsiBands` brings the zones to the other sentiment views. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.
- 508617d: Sentiment gauge: `createSentimentGauge` and the React component `SentimentGaugeView` show a 0 to 100 value on a half circle with five bands (very low, low, neutral, high, very high), a needle that moves to new values (not with reduced motion), the band's name and earlier values to compare with, each with a hover card and its place on the scale. The value is a `role="meter"` for assistive technology. `sentimentBand` names the band of a value and `sentimentComparisons` finds yesterday, last week, last month and the year's high and low in a history. Texts in English, Persian and Arabic. The application supplies the values; the package fetches nothing.

  `CanvasView` has two new hooks for views of your own: `sameItem` (keep keyboard focus across data updates) and `outlineColor`. Dates of the sparkline and the gauge share the `DateOptions` type.

  Fixed: in right-to-left hover cards of every view, the sign of a number now stands in front of its digits; sparkline dates in Arabic with `nativeDigits` (without an `I18n`) now use Arabic digits.

- 508617d: Sentiment history: `createSentimentHistory` and the React component `SentimentHistoryView` draw a 0 to 100 sentiment value over time with its five bands shaded behind it and an optional price on a second scale. Buttons switch between 30 days, 1 year and everything (`periods`, `period`, `period` event); hovering or the arrow keys show a crosshair with both values and a card. Lines break at long gaps. Texts in English, Persian and Arabic; time runs to the right in every language. `TimePlotView` is the base class for views of your own with a time axis.

  `CanvasView` has two more hooks, `firstFocus` and `neighbour`, and leaves keys pressed on a control inside the view to that control. In every view, the arrow keys, Home and End now move the card even while the mouse rests on the view. The React components now pass only changed options to the view, so a period chosen with a button stays when another prop changes.

- 508617d: Composite sentiment index: `sentimentIndex(components, options)` turns measures your application supplies (volatility, momentum, volume, dominance and so on) into one 0 to 100 value per UTC day. Each reading is ranked among the component's readings of a lookback window (default 365 days), `invert` turns the ranks around, and the scores are averaged by `weight`. Every point lists the scores behind it and how much of the weight had data. Inputs are bounded, and later days never change earlier values.

  Fixed: in right-to-left layouts the market map, heat map and correlation matrix drew the sign and percent mark of a value behind its digits, and the depth chart drew its size axis over the plot. A Persian or Arabic name no longer reorders the change drawn after it, in any layout. `CanvasView` has a `drawText` helper for views of your own that does the same.

- 508617d: Total market and a cap-weighted index. `totalMarket` adds up the market caps and volumes your application passes in for each UTC day; `indexOf` computes a daily index of the largest assets weighted by market cap, rebalanced weekly, monthly, quarterly, yearly, on your own dates or never, with an optional limit for single weights, the changes on each rebalancing day and the newest weights. `createTotalMarket` draws a total with volume bars under it and `createMarketIndex` an index with its rebalancing days, on a linear or logarithmic scale; both are also React components. Colours, names, number formats and the height of the bars can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

  The index is for display and analysis only, not a licensed or administered benchmark: see the package README and the legal notes before using such a value as the reference for a financial product.

  Legends of a `TimePlotView` that contain values now wrap instead of cutting them off.

### Patch Changes

- @market-chart/core@0.7.0

## 0.6.0

### Patch Changes

- @market-chart/core@0.6.0

## 0.5.0

### Minor Changes

- a65b7a7: Richer market map, heat map and correlation matrix. Hovering a tile or cell shows a card: price, change badge, size, share of the sector and of the total and a sparkline for a symbol; breadth (rising, unchanged, falling), best and worst symbol for a sector; the change of every period and the history's range on the heat map; the value and its strength in words for a correlation. A colour legend under each view marks the hovered value and dims the tiles far from it (`legend: false` to remove it). Market map items take `price` and `history` (drawn on large tiles with a sparkline), tiles get depth shading (`shading: 'flat'` for plain colours), sector headers a breadth bar, and opening or closing a sector zooms (`animate: false` to turn it off; not with reduced motion). The heat map takes `changes` per period and switches with `period` (`changeLabel` names the period of `change`), and large tiles are laid out like cards. The correlation matrix can order symbols by cluster or name (`order`), draw circles sized by strength (`cellShape: 'circle'`), and lights the hovered row and column. New exports: `clusterOrder`, `correlationStrength`, `breadthOf`, `historyOf`, `withAlpha` and the `ViewCard`, `ViewCardRow`, `ViewLegend` and `ViewTone` types.

  Behaviour changes: the legend is on by default and takes a strip (font size + 18 px) from the bottom of the market map, heat map and correlation matrix, so tiles and cells are a little shorter than before. In the correlation matrix, `cells()` now report `row` and `column` as display positions (the same as before with the default `order: 'input'`).

### Patch Changes

- @market-chart/core@0.5.0

## 0.4.0

### Minor Changes

- 78a14c8: Interactive sparklines: hovering scrubs through the points with a crosshair, a haloed dot, the rest of the line dimmed and a floating tooltip (date in the language, calendar and time zone; value; change from the first value; open, high, low, close and volume for bars), with `hover` and `select` events (`onHover`, `onSelect` in React), an optional value label that follows the scrub, and keyboard scrubbing with announcements when `focusable`. New styles: `type` `columns`, `candles` and `winloss`, `curve` `smooth` (monotone) and `step`, `colorMode: 'baseline'` (green above, red below), and high, low, first and last markers with labels. Sparklines are now transparent (they showed an opaque black background before), keep the scrub when new data arrives, and the aria label adds the low and high. In the React components an explicit `locale` now overrides the `<ChartProvider>` language, and `nativeDigits` with `locale: 'ar'` gives Arabic-Indic digits.
- 04ea34a: New package `@market-chart/overview` with views of many symbols at once and other views without a time axis: a market map (squarified treemap sized by market cap or volume, coloured by change, grouped by sector with drill-down), a heat map grid (equal tiles per symbol or per sector), a correlation matrix (pairwise correlation of returns aligned by time), an order-book depth chart (cumulative bids and asks around the mid price) and sparklines (`createSparkline`, or `drawSparkline` for many rows on one canvas). They share the charts' themes and translations (English, Persian and Arabic built in, mirrored right-to-left layouts, local digits, `i18n` to follow the interface), are keyboard accessible (arrow keys between items, Enter, Escape) with a live region and a hidden data table for screen readers, and have React components in `@market-chart/overview/react`. Layouts and computations (`squarify`, `gridLayout`, `correlationMatrix`, `depthLevels`, `sparklinePoints`, colour scales) are exported as pure functions.

  Compare symbols: the core series option `rebase` measures a series on a percentage or indexed scale from its own first visible value, so a compared symbol starts at 0 % with the main one. `createCompare(chart)` in `@market-chart/charts` adds and removes comparisons (switching the scale to percentage and back), and `compareCapability(compare, load)` connects it to the interface: the header's "Compare symbol" button opens the symbol search in compare mode, and the legend lists each comparison with its value and a remove button (`compare.list`, `remove`, `subscribe`; `legend().comparisons`). Core also exports its canvas helpers (`canvas2dBackend`, `FrameScheduler`, `parseColor`, `contrastText`, `fontString`) for views like these.

### Patch Changes

- Updated dependencies [04ea34a]
  - @market-chart/core@0.4.0
