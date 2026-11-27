---
'@market-chart/charts': minor
---

Market structure from candles, without look-ahead: `computeMarketStructure(bars)` finds swings, breaks of structure (BOS) and changes of character (CHoCH), order blocks (until a close goes through), fair value gaps (until filled) and equal highs/lows (until swept). `addMarketStructure(chart, series, options)` draws them as zones, lines and labels, recomputes when the data changes, shows the latest `maxZones` active items of each kind and analyses the latest `lookback` bars. Label texts can be translated.
