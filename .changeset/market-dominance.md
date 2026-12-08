---
'@market-chart/overview': minor
---

Market dominance: `marketDominance` computes the share of the largest assets and of the others in the total market cap for each UTC day, from the market caps your application passes in, and `dominanceSnapshot` one day of it with the change of each share. `createDominanceHistory` draws the shares over time as stacked areas or lines, `createDominanceDonut` one day as a donut or a pie with a list; both are also React components. Colours, names, number formats, the hole, gaps, start angle and centre texts can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

For your own views: rows of a card can have a colour (`ViewCardRow.color`), `CanvasView.hits` decides whether a point is on an item, and the legend of a `TimePlotView` wraps when it has more than two names.
