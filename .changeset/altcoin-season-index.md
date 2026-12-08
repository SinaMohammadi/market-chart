---
'@market-chart/overview': minor
---

Altcoin season index: `altcoinSeasonIndex(assets, benchmark, options)` gives, for each UTC day, the percentage of the largest `topN` assets (default 100) whose price did better than a benchmark such as bitcoin over `windowDays` (default 90). 75 or more is altcoin season and 25 or less bitcoin season (`bounds`, `altcoinSeason`). Your application passes the prices, the market caps that rank the assets (one number or a history) and the symbols to `exclude`, such as stablecoins and wrapped tokens. `altcoinSeasonReturns` lists each asset's change behind the newest value. Inputs are bounded.
