---
'@market-chart/overview': minor
---

Market-wide RSI. `marketRsi` computes the relative strength index of each asset from the prices your application passes in, for days or other steps from a minute to a week, and their average over time, all alike or weighted by market cap. `createMarketRsiScatter` draws one dot per asset by market cap (or your own value) over oversold, neutral and overbought zones with the average as a line; `createMarketRsiGauge` shows the average on the sentiment gauge; both are also React components. Zones, colours, scales, texts and number formats can be changed, and `marketRsiBands` brings the zones to the other sentiment views. Cards, keyboard, screen-reader table, English, Persian and Arabic as in the other views.
