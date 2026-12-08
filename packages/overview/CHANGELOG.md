# @market-chart/overview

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
