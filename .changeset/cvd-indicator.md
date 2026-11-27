---
'@market-chart/indicators': minor
'@market-chart/charts': minor
'@market-chart/i18n': minor
---

Cumulative Volume Delta as a regular indicator (`cvd`), with the running CVD as a line and each bar's delta as a histogram. It resets every trading day (with a session), week or month, or never. With trade data it is exact: `IndicatorManager.setVolumeDelta(source)` and, from `@market-chart/charts`, `volumeDeltaFromTrades(trades, { interval })` (also takes live trades) or `volumeDeltaFromFootprint(bars)`. Without trade data it is estimated from each bar (`method: 'auto'` or `'range'`, or `'direction'`); `method: 'trades'` shows only bars with trade data. Names in English, Persian and Arabic.
