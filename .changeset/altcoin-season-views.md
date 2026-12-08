---
'@market-chart/overview': minor
---

Altcoin season views, each also a React component: `createAltcoinSeasonScale` (a horizontal scale from bitcoin season to altcoin season with a marker and earlier values), `createAltcoinSeasonBars` (the sorted change of each asset with the benchmark as a line across them) and `createAltcoinSeasonHistory` (the index over time on its three seasons). Colours, limits, texts, order, baseline and the rest can be changed. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.

The sentiment gauge has `shape: 'line'`, a horizontal bar that takes the same options as the ring. Bands have `fromExclusive`, and `altcoinSeasonBands` gives the three seasons as bands for any of these views.
