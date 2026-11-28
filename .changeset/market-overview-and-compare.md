---
'@market-chart/overview': minor
'@market-chart/core': minor
'@market-chart/charts': minor
'@market-chart/ui': minor
'@market-chart/i18n': minor
---

New package `@market-chart/overview` with views of many symbols at once and other views without a time axis: a market map (squarified treemap sized by market cap or volume, coloured by change, grouped by sector with drill-down), a heat map grid (equal tiles per symbol or per sector), a correlation matrix (pairwise correlation of returns aligned by time), an order-book depth chart (cumulative bids and asks around the mid price) and sparklines (`createSparkline`, or `drawSparkline` for many rows on one canvas). They share the charts' themes and translations (English, Persian and Arabic built in, mirrored right-to-left layouts, local digits, `i18n` to follow the interface), are keyboard accessible (arrow keys between items, Enter, Escape) with a live region and a hidden data table for screen readers, and have React components in `@market-chart/overview/react`. Layouts and computations (`squarify`, `gridLayout`, `correlationMatrix`, `depthLevels`, `sparklinePoints`, colour scales) are exported as pure functions.

Compare symbols: the core series option `rebase` measures a series on a percentage or indexed scale from its own first visible value, so a compared symbol starts at 0 % with the main one. `createCompare(chart)` in `@market-chart/charts` adds and removes comparisons (switching the scale to percentage and back), and `compareCapability(compare, load)` connects it to the interface: the header's "Compare symbol" button opens the symbol search in compare mode, and the legend lists each comparison with its value and a remove button (`compare.list`, `remove`, `subscribe`; `legend().comparisons`). Core also exports its canvas helpers (`canvas2dBackend`, `FrameScheduler`, `parseColor`, `contrastText`, `fontString`) for views like these.
