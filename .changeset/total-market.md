---
'@market-chart/overview': minor
---

Total market and a cap-weighted index. `totalMarket` adds up the market caps and volumes your application passes in for each UTC day; `indexOf` computes a daily index of the largest assets weighted by market cap, rebalanced weekly, monthly, quarterly, yearly, on your own dates or never, with an optional limit for single weights, the changes on each rebalancing day and the newest weights. `createTotalMarket` draws a total with volume bars under it and `createMarketIndex` an index with its rebalancing days, on a linear or logarithmic scale; both are also React components. Colours, names, number formats and the height of the bars can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

The index is for display and analysis only, not a licensed or administered benchmark: see the package README and the legal notes before using such a value as the reference for a financial product.

Legends of a `TimePlotView` that contain values now wrap instead of cutting them off.
